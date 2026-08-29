// Redirect fixes: canonical host/protocol 301s + flattening of known chains.
// nginx: snippet files under /etc/nginx; apache: marker blocks in .htaccess.
// Discipline: after every config write run the config test; on failure restore
// the backup (or remove the new file) and DO NOT reload; on success reload.

function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function originOf(audit) {
  try {
    const u = new URL(audit && audit.url);
    if (u.protocol === 'http:') u.protocol = 'https:';
    return u.origin;
  } catch {
    return 'https://example.com';
  }
}

function pickDocroot(stack) {
  if (stack && stack.cms === 'wordpress' && stack.wpPath) return stack.wpPath;
  return (stack && stack.docroots && stack.docroots[0] && stack.docroots[0].path) || '/var/www/html';
}

/** Insert or replace a `# BEGIN seo-audit-<name> … # END` block. New blocks go on top. */
function upsertMarkerBlock(current, name, body) {
  const begin = `# BEGIN seo-audit-${name}`;
  const end = `# END seo-audit-${name}`;
  const block = `${begin}\n${body.trim()}\n${end}`;
  const cur = current == null ? '' : String(current);
  const re = new RegExp(`${escapeRe(begin)}[\\s\\S]*?${escapeRe(end)}`);
  if (re.test(cur)) return cur.replace(re, block);
  return block + '\n' + (cur ? '\n' + cur : '');
}

function sudoPrefix(stack) {
  return stack && stack.sudo ? 'sudo -n ' : '';
}

async function configTest(session, stack) {
  const sudo = sudoPrefix(stack);
  try {
    if (stack && stack.webserver === 'nginx') {
      const r = await session.exec(`${sudo}nginx -t 2>&1`, { timeoutMs: 30000 });
      return { ok: r.code === 0, output: (r.stdout + '\n' + r.stderr).trim() };
    }
    if (stack && stack.webserver === 'apache') {
      for (const cmd of [`${sudo}apachectl configtest 2>&1`, `${sudo}apache2ctl configtest 2>&1`, `${sudo}httpd -t 2>&1`]) {
        const r = await session.exec(cmd, { timeoutMs: 30000 });
        const out = (r.stdout + '\n' + r.stderr).trim();
        if (r.code !== 0 && /not found|no such file/i.test(out)) continue;
        return { ok: r.code === 0 || /Syntax OK/i.test(out), output: out };
      }
      return { ok: false, output: 'no apache configtest binary found' };
    }
    return { ok: true, output: `no config test available for webserver '${stack && stack.webserver}'` };
  } catch (err) {
    return { ok: false, output: String((err && err.message) || err) };
  }
}

async function reloadWebserver(session, stack) {
  const sudo = sudoPrefix(stack);
  const services = stack && stack.webserver === 'apache' ? ['apache2', 'httpd'] : ['nginx'];
  for (const svc of services) {
    try {
      let r = await session.exec(`${sudo}systemctl reload ${svc} 2>&1`, { timeoutMs: 30000 });
      if (r.code === 0) return { ok: true, output: `systemctl reload ${svc}` };
      r = await session.exec(`${sudo}service ${svc} reload 2>&1`, { timeoutMs: 30000 });
      if (r.code === 0) return { ok: true, output: `service ${svc} reload` };
    } catch { /* try next */ }
  }
  return { ok: false, output: 'reload failed — apply the change with a manual reload' };
}

/**
 * Shared apply for webserver-config actions: write file → config test →
 * restore-on-failure → reload-on-success. Also used by headers/performance.
 */
async function applyConfigAction(session, stack, action) {
  const actionId = action.actionId;
  const file = action.file || (action.preview && action.preview.file) || null;

  if (!file && action.preview && action.preview.command) {
    try {
      const r = await session.exec(action.preview.command, { timeoutMs: 60000 });
      return { actionId, ok: r.code === 0, output: (r.stdout + '\n' + r.stderr).trim().slice(0, 2000), backupPath: null };
    } catch (err) {
      return { actionId, ok: false, output: String((err && err.message) || err), backupPath: null };
    }
  }
  if (!file) return { actionId, ok: false, output: 'action has no target file', backupPath: null };

  const content = action.newContent != null ? action.newContent : action.preview && action.preview.after;
  if (content == null) return { actionId, ok: false, output: 'action has no content to write', backupPath: null };

  let backupPath = null;
  try {
    const w = await session.writeFile(file, content, { backup: true });
    backupPath = (w && w.backupPath) || null;
  } catch (err) {
    return { actionId, ok: false, output: `write failed: ${String((err && err.message) || err)}`, backupPath: null };
  }

  const isServerConf = /^\/etc\//.test(file);
  const isApacheStack = stack && stack.webserver === 'apache';
  // ALWAYS validate after writing (for .htaccess the test still catches an
  // instance whose base config was already broken before we reload anything).
  if (isServerConf || isApacheStack) {
    const t = await configTest(session, stack);
    if (!t.ok) {
      const sudo = sudoPrefix(stack);
      let restored;
      if (backupPath) {
        const r = await session.exec(`cp -a ${shq(backupPath)} ${shq(file)} || ${sudo}cp -a ${shq(backupPath)} ${shq(file)}`, { timeoutMs: 30000 });
        restored = r.code === 0 ? 'backup restored' : 'RESTORE FAILED — restore manually from ' + backupPath;
      } else {
        const r = await session.exec(`rm -f ${shq(file)} || ${sudo}rm -f ${shq(file)}`, { timeoutMs: 30000 });
        restored = r.code === 0 ? 'new file removed' : 'REMOVAL FAILED — delete manually: ' + file;
      }
      return { actionId, ok: false, output: `config test failed (${restored}); not reloaded. ${t.output}`.slice(0, 2000), backupPath };
    }
    if (isServerConf) {
      const rl = await reloadWebserver(session, stack);
      return { actionId, ok: true, output: `config test passed; ${rl.ok ? 'reloaded via ' + rl.output : 'written but ' + rl.output}`, backupPath };
    }
    return { actionId, ok: true, output: 'written; config test passed (.htaccess applies immediately, no reload needed)', backupPath };
  }
  return { actionId, ok: true, output: `written ${file}`, backupPath };
}

export { applyConfigAction, configTest, reloadWebserver, upsertMarkerBlock };

function nginxCanonicalConf(canonicalHost, altHost) {
  return `# Managed by Local Pack Auditor (seo-canonical). Safe to delete.
# Canonical host: https://${canonicalHost}
server {
    listen 80;
    listen [::]:80;
    server_name ${canonicalHost} ${altHost};
    return 301 https://${canonicalHost}$request_uri;
}
# NOTE: to also 301 https://${altHost} -> https://${canonicalHost}, add
# "if ($host = ${altHost}) { return 301 https://${canonicalHost}$request_uri; }"
# inside your existing ssl server block (it holds the certificate), or add a
# dedicated ssl server block for ${altHost} referencing your certificate files.
`;
}

function apacheCanonicalBlock(canonicalHost) {
  const esc = canonicalHost.replace(/\./g, '\\.');
  return `<IfModule mod_rewrite.c>
RewriteEngine On
RewriteCond %{HTTPS} off [OR]
RewriteCond %{HTTP_HOST} !^${esc}$ [NC]
RewriteCond %{REQUEST_URI} !^/\\.well-known/
RewriteRule ^(.*)$ https://${canonicalHost}/$1 [L,R=301]
</IfModule>`;
}

function extractUrls(text) {
  const m = String(text || '').match(/https?:\/\/[^\s"'<>)\]]+/g);
  return (m || []).map((u) => u.replace(/[.,;]+$/, ''));
}

/** Build chain-start -> final-URL map from findings (checks 36/39), cap 50. */
function buildChainMap(findings) {
  const map = new Map();
  for (const f of findings || []) {
    if (f.id !== 36 && f.id !== 39) continue;
    for (const a of (f.result && f.result.affected) || []) {
      if (map.size >= 50) break;
      const urls = extractUrls(a.note);
      let start = null;
      let final = null;
      if (urls.length >= 2) {
        start = urls[0];
        final = urls[urls.length - 1];
      } else if (urls.length === 1 && a.url && a.url !== urls[0]) {
        start = a.url;
        final = urls[0];
      }
      if (!start || !final || start === final) continue;
      try {
        const s = new URL(start);
        const fin = new URL(final);
        if (s.pathname === fin.pathname && s.host === fin.host) continue;
        if (!map.has(s.pathname)) map.set(s.pathname, fin.href);
      } catch { /* skip unparseable */ }
    }
  }
  return map;
}

export default {
  id: 'redirects',
  title: 'Canonical-host 301s and redirect-chain flattening',
  handles: [35, 36, 37, 39],

  async plan({ findings, stack, session, audit }) {
    const actions = [];
    const ids = new Set((findings || []).map((f) => f.id));
    const origin = originOf(audit);
    const canonicalHost = new URL(origin).host;
    const altHost = canonicalHost.startsWith('www.') ? canonicalHost.slice(4) : `www.${canonicalHost}`;
    const web = stack && stack.webserver;

    if (web !== 'nginx' && web !== 'apache') {
      return (findings || []).map((f) => ({
        skipped: true,
        checkId: f.id,
        reason: `Automatic redirect rules are only supported on nginx/apache (detected: ${web || 'unknown'})`,
      }));
    }

    // --- Canonical host + protocol (check 35) ---
    if (ids.has(35)) {
      if (web === 'nginx') {
        const file = '/etc/nginx/conf.d/seo-canonical.conf';
        let before = null;
        try { before = await session.readFile(file); } catch { before = null; }
        const after = nginxCanonicalConf(canonicalHost, altHost);
        actions.push({
          actionId: 'canonical-host',
          checkIds: [35],
          description: `301 http://${canonicalHost}, http://${altHost} → https://${canonicalHost} via ${file}. nginx -t runs before reload; the change is reverted if the test fails.`,
          risk: 'medium',
          file,
          newContent: after,
          preview: { file, before: before == null ? '(new file)' : before, after },
        });
      } else {
        const docroot = pickDocroot(stack);
        const file = `${docroot}/.htaccess`;
        let before = null;
        try { before = await session.readFile(file); } catch { before = null; }
        const after = upsertMarkerBlock(before, 'canonical', apacheCanonicalBlock(canonicalHost));
        actions.push({
          actionId: 'canonical-host',
          checkIds: [35],
          description: `301 all non-canonical host/protocol variants to https://${canonicalHost} via RewriteRules in ${file}. Config is validated after writing; reverted on failure.`,
          risk: 'medium',
          file,
          newContent: after,
          preview: { file, before: before == null ? '(new file)' : before, after },
        });
      }
    }

    // --- Flatten known redirect chains (checks 36, 39) ---
    if (ids.has(36) || ids.has(39)) {
      const chains = buildChainMap(findings);
      if (chains.size === 0) {
        for (const id of [36, 39]) {
          if (ids.has(id)) actions.push({ skipped: true, checkId: id, reason: 'Could not derive chain-start → final-URL pairs from the audit evidence' });
        }
      } else if (web === 'nginx') {
        const file = '/etc/nginx/snippets/seo-audit-redirects.conf';
        let before = null;
        try { before = await session.readFile(file); } catch { before = null; }
        const rules = [...chains.entries()]
          .map(([p, target]) => `location = ${p} { return 301 ${target}; }`)
          .join('\n');
        const after = `# Managed by Local Pack Auditor (flattened redirect chains).\n# ACTIVATE by adding inside your main server block:\n#   include snippets/seo-audit-redirects.conf;\n${rules}\n`;
        actions.push({
          actionId: 'flatten-chains',
          checkIds: [36, 39].filter((i) => ids.has(i)),
          description: `Flatten ${chains.size} redirect chain(s) to single 301s via ${file}. The snippet is inert until you include it in your server block (stated in the file header) — writing it cannot break the running config.`,
          risk: 'medium',
          file,
          newContent: after,
          preview: { file, before: before == null ? '(new file)' : before, after },
        });
      } else {
        const docroot = pickDocroot(stack);
        const file = `${docroot}/.htaccess`;
        let before = null;
        try { before = await session.readFile(file); } catch { before = null; }
        const rules = [...chains.entries()]
          .map(([p, target]) => `Redirect 301 ${p} ${target}`)
          .join('\n');
        const after = upsertMarkerBlock(before, 'redirect-chains', rules);
        actions.push({
          actionId: 'flatten-chains',
          checkIds: [36, 39].filter((i) => ids.has(i)),
          description: `Flatten ${chains.size} redirect chain(s) to single 301s in ${file}.`,
          risk: 'medium',
          file,
          newContent: after,
          preview: { file, before: before == null ? '(new file)' : before, after },
        });
      }
    }

    // --- Loops (37): cannot be auto-resolved safely ---
    if (ids.has(37)) {
      actions.push({
        skipped: true,
        checkId: 37,
        reason: 'Redirect loops need a human decision about the intended final URL — review the loop members listed in the audit evidence',
      });
    }

    return actions;
  },

  async apply({ session, actions, stack }) {
    const results = [];
    for (const action of actions || []) {
      results.push(await applyConfigAction(session, stack, action));
    }
    return results;
  },
};
