// Stack detection over SSH — safe, read-only probes only.
// Every probe is individually try/caught: one failing probe never aborts detection.

import { exec, getSession, setSessionStack } from './ssh.js';

function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

/**
 * detectStack(sessionId)
 * -> { os, webserver:'nginx'|'apache'|'litespeed'|'caddy'|'unknown', webserverConf:[paths],
 *      docroots:[{path, domain}], cms:'wordpress'|'static'|'unknown', wpCli:bool, wpPath:string|null,
 *      sudo:bool, phpVersion:string|null }
 * Result is cached on the session.
 */
export async function detectStack(sessionId) {
  const sess = getSession(sessionId);
  if (sess.stack) return sess.stack;

  const stack = {
    os: 'unknown',
    webserver: 'unknown',
    webserverConf: [],
    docroots: [],
    cms: 'unknown',
    wpCli: false,
    wpPath: null,
    sudo: false,
    phpVersion: null,
  };

  const run = async (cmd, timeoutMs = 20000) => {
    try {
      return await exec(sessionId, cmd, { timeoutMs });
    } catch (err) {
      return { code: -1, stdout: '', stderr: String((err && err.message) || err) };
    }
  };
  const hasBin = async (bin) => (await run(`command -v ${bin} >/dev/null 2>&1 && echo yes || echo no`)).stdout.includes('yes');

  // --- OS ---
  try {
    const r = await run('cat /etc/os-release 2>/dev/null');
    if (r.code === 0 && r.stdout) {
      const pretty = r.stdout.match(/^PRETTY_NAME="?([^"\n]+)"?/m);
      if (pretty) stack.os = pretty[1].trim();
      else {
        const id = r.stdout.match(/^ID="?([^"\n]+)"?/m);
        const ver = r.stdout.match(/^VERSION_ID="?([^"\n]+)"?/m);
        if (id) stack.os = `${id[1]}${ver ? ' ' + ver[1] : ''}`.trim();
      }
    }
  } catch { /* keep unknown */ }

  // --- Webserver: process list first, then installed binaries ---
  let procs = '';
  try {
    procs = (await run('ps -eo comm= 2>/dev/null | sort -u')).stdout.toLowerCase();
  } catch { /* ignore */ }
  try {
    const nginxBin = await hasBin('nginx');
    const apacheBin = (await hasBin('apache2ctl')) || (await hasBin('apachectl')) || (await hasBin('httpd'));
    if (/(^|\n)nginx/.test(procs)) stack.webserver = 'nginx';
    else if (/(^|\n)(apache2|httpd)/.test(procs)) stack.webserver = 'apache';
    else if (/(^|\n)(litespeed|lshttpd|lswsctrl|openlitespeed)/.test(procs)) stack.webserver = 'litespeed';
    else if (/(^|\n)caddy/.test(procs)) stack.webserver = 'caddy';
    else if (nginxBin) stack.webserver = 'nginx';
    else if (apacheBin) stack.webserver = 'apache';
    else if (await hasBin('caddy')) stack.webserver = 'caddy';
  } catch { /* keep unknown */ }

  // --- Conf paths ---
  const confDirs = [];
  try {
    if (stack.webserver === 'nginx') {
      const t = await run('nginx -t 2>&1 || sudo -n nginx -t 2>&1');
      const m = (t.stdout + '\n' + t.stderr).match(/configuration file (\S+?)(?:\s|:)/);
      if (m && m[1]) stack.webserverConf.push(m[1]);
      confDirs.push('/etc/nginx/sites-enabled', '/etc/nginx/conf.d');
    } else if (stack.webserver === 'apache') {
      confDirs.push('/etc/apache2/sites-enabled', '/etc/apache2/conf-enabled', '/etc/httpd/conf.d');
      const t = await run('test -f /etc/apache2/apache2.conf && echo /etc/apache2/apache2.conf; test -f /etc/httpd/conf/httpd.conf && echo /etc/httpd/conf/httpd.conf');
      for (const line of t.stdout.split(/\r?\n/)) if (line.trim()) stack.webserverConf.push(line.trim());
    } else {
      confDirs.push('/etc/nginx/sites-enabled', '/etc/nginx/conf.d', '/etc/apache2/sites-enabled', '/etc/httpd/conf.d');
    }
    for (const dir of confDirs) {
      const ls = await run(`ls -1 ${shq(dir)} 2>/dev/null | head -20`);
      if (ls.code === 0 && ls.stdout.trim()) {
        for (const f of ls.stdout.split(/\r?\n/)) {
          if (f.trim()) stack.webserverConf.push(`${dir}/${f.trim()}`);
        }
      }
    }
    stack.webserverConf = [...new Set(stack.webserverConf)].slice(0, 40);
  } catch { /* ignore */ }

  // --- Docroots: parse conf files (best-effort), then common-path existence ---
  const docroots = new Map(); // path -> domain|null
  try {
    const confFiles = stack.webserverConf.filter((p) => !/nginx\.conf$|apache2\.conf$|httpd\.conf$/.test(p)).slice(0, 12);
    for (const file of confFiles) {
      const g = await run(`grep -E '^[[:space:]]*(root|DocumentRoot|server_name|ServerName)[[:space:]]' ${shq(file)} 2>/dev/null | head -20`);
      if (g.code !== 0 || !g.stdout.trim()) continue;
      let domain = null;
      let root = null;
      for (const raw of g.stdout.split(/\r?\n/)) {
        const line = raw.trim();
        let m = line.match(/^root\s+([^;\s]+)\s*;?/);
        if (m) { if (!root) root = m[1]; continue; }
        m = line.match(/^DocumentRoot\s+"?([^"\s]+)"?/);
        if (m) { if (!root) root = m[1]; continue; }
        m = line.match(/^server_name\s+([^;]+);?/);
        if (m) { if (!domain) domain = m[1].trim().split(/\s+/).find((d) => d && d !== '_') || null; continue; }
        m = line.match(/^ServerName\s+(\S+)/);
        if (m) { if (!domain) domain = m[1]; continue; }
      }
      if (root && root.startsWith('/')) {
        if (!docroots.has(root) || (domain && !docroots.get(root))) docroots.set(root, domain || docroots.get(root) || null);
      }
    }
  } catch { /* ignore */ }
  try {
    const candidates = ['/var/www/html', '/usr/share/nginx/html'];
    const globbed = await run('ls -d /var/www/*/public_html 2>/dev/null | head -10');
    for (const line of globbed.stdout.split(/\r?\n/)) if (line.trim().startsWith('/')) candidates.push(line.trim());
    for (const c of candidates) {
      if (docroots.has(c)) continue;
      const t = await run(`test -d ${shq(c)} && echo yes || echo no`);
      if (t.stdout.includes('yes')) {
        const m = c.match(/^\/var\/www\/([^/]+)\/public_html$/);
        docroots.set(c, m ? m[1] : null);
      }
    }
  } catch { /* ignore */ }
  stack.docroots = [...docroots.entries()].map(([p, domain]) => ({ path: p, domain })).slice(0, 20);

  // --- CMS ---
  try {
    for (const d of stack.docroots) {
      const t = await run(`test -f ${shq(d.path + '/wp-config.php')} && echo yes || echo no`);
      if (t.stdout.includes('yes')) {
        stack.cms = 'wordpress';
        stack.wpPath = d.path;
        break;
      }
    }
    if (stack.cms !== 'wordpress' && stack.docroots.length) {
      const t = await run(`test -f ${shq(stack.docroots[0].path + '/index.html')} && echo yes || echo no`);
      if (t.stdout.includes('yes')) stack.cms = 'static';
    }
  } catch { /* ignore */ }

  // --- wp-cli / php / sudo ---
  try { stack.wpCli = await hasBin('wp'); } catch { /* ignore */ }
  try {
    const r = await run('php -v 2>/dev/null');
    const m = r.stdout.match(/^PHP\s+([0-9][0-9a-z._-]*)/im);
    if (m) stack.phpVersion = m[1];
  } catch { /* ignore */ }
  try {
    const r = await run('sudo -n true 2>/dev/null && echo yes || echo no');
    stack.sudo = r.stdout.includes('yes');
  } catch { /* ignore */ }

  try { setSessionStack(sessionId, stack); } catch { /* session may have expired mid-detect */ }
  return stack;
}
