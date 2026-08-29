// Security/robots header fixes: HSTS + X-Content-Type-Options, and disabling
// stray "X-Robots-Tag: noindex" lines found in webserver configs.
// Uses the shared configtest+reload discipline from redirects.js.

import { applyConfigAction, upsertMarkerBlock } from './redirects.js';

function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

function pickDocroot(stack) {
  if (stack && stack.cms === 'wordpress' && stack.wpPath) return stack.wpPath;
  return (stack && stack.docroots && stack.docroots[0] && stack.docroots[0].path) || '/var/www/html';
}

const NGINX_HEADERS_CONF = `# Managed by Local Pack Auditor (seo-headers). Safe to delete.
# NOTE: nginx add_header directives at http level are inherited only by
# server/location blocks that define no add_header of their own; if a header
# is missing on some responses, copy these two lines into that server block.
add_header Strict-Transport-Security "max-age=31536000" always;
add_header X-Content-Type-Options "nosniff" always;
`;

const APACHE_HEADERS_BLOCK = `<IfModule mod_headers.c>
Header always set Strict-Transport-Security "max-age=31536000"
Header always set X-Content-Type-Options "nosniff"
</IfModule>`;

export default {
  id: 'headers',
  title: 'Security headers (HSTS, nosniff) and stray X-Robots-Tag noindex',
  handles: [14, 42],

  async plan({ findings, stack, session }) {
    const actions = [];
    const ids = new Set((findings || []).map((f) => f.id));
    const web = stack && stack.webserver;

    if (web !== 'nginx' && web !== 'apache') {
      return (findings || []).map((f) => ({
        skipped: true,
        checkId: f.id,
        reason: `Automatic header rules are only supported on nginx/apache (detected: ${web || 'unknown'})`,
      }));
    }

    // --- HSTS + nosniff (check 42) ---
    if (ids.has(42)) {
      if (web === 'nginx') {
        const file = '/etc/nginx/conf.d/seo-headers.conf';
        let before = null;
        try { before = await session.readFile(file); } catch { before = null; }
        actions.push({
          actionId: 'security-headers',
          checkIds: [42],
          description: `Add Strict-Transport-Security (max-age=31536000) and X-Content-Type-Options: nosniff via ${file}. nginx -t runs before reload; reverted on failure.`,
          risk: 'low',
          file,
          newContent: NGINX_HEADERS_CONF,
          preview: { file, before: before == null ? '(new file)' : before, after: NGINX_HEADERS_CONF },
        });
      } else {
        const docroot = pickDocroot(stack);
        const file = `${docroot}/.htaccess`;
        let before = null;
        try { before = await session.readFile(file); } catch { before = null; }
        const after = upsertMarkerBlock(before, 'headers', APACHE_HEADERS_BLOCK);
        actions.push({
          actionId: 'security-headers',
          checkIds: [42],
          description: `Add Strict-Transport-Security (max-age=31536000) and X-Content-Type-Options: nosniff via mod_headers in ${file}.`,
          risk: 'low',
          file,
          newContent: after,
          preview: { file, before: before == null ? '(new file)' : before, after },
        });
      }
    }

    // --- Stray X-Robots-Tag noindex in configs (check 14) ---
    if (ids.has(14)) {
      let grep = { code: -1, stdout: '' };
      try {
        grep = await session.exec(
          "grep -RIn -i 'x-robots-tag' /etc/nginx /etc/apache2 /etc/httpd 2>/dev/null | head -40",
          { timeoutMs: 30000 }
        );
      } catch { /* leave empty */ }
      // Also inspect the docroot .htaccess (grep -R above does not cover it)
      const docroot = pickDocroot(stack);
      const htFile = `${docroot}/.htaccess`;
      let htHits = '';
      try {
        const htGrep = await session.exec(`grep -n -i 'x-robots-tag' ${shq(htFile)} 2>/dev/null | head -10`, { timeoutMs: 20000 });
        htHits = htGrep.stdout
          .split(/\r?\n/)
          .filter((l) => l.trim())
          .map((l) => `${htFile}:${l.trim()}`)
          .join('\n');
      } catch { /* ignore */ }

      const hits = `${grep.stdout}\n${htHits}`
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && /noindex/i.test(l));

      const byFile = new Map();
      for (const hit of hits) {
        const m = hit.match(/^(\/[^:]+):(\d+):/);
        if (!m) continue;
        if (!byFile.has(m[1])) byFile.set(m[1], []);
        byFile.get(m[1]).push(parseInt(m[2], 10));
      }

      if (byFile.size === 0) {
        actions.push({
          skipped: true,
          checkId: 14,
          reason: 'No "X-Robots-Tag … noindex" lines found in nginx/apache config files or .htaccess — the header may be set by a CDN/edge layer or the application',
        });
      }

      let n = 0;
      for (const [file, lineNos] of byFile) {
        if (n >= 10) break;
        let content = null;
        try { content = await session.readFile(file); } catch { content = null; }
        if (content == null) continue;
        const lines = content.split(/\r?\n/);
        let changed = 0;
        for (const ln of lineNos) {
          const idx = ln - 1;
          if (idx >= 0 && idx < lines.length && /x-robots-tag/i.test(lines[idx]) && /noindex/i.test(lines[idx]) && !/^\s*#/.test(lines[idx])) {
            lines[idx] = `# [seo-audit disabled — was sending X-Robots-Tag noindex] ${lines[idx]}`;
            changed++;
          }
        }
        if (!changed) continue;
        n++;
        const after = lines.join('\n');
        actions.push({
          actionId: `disable-noindex-${n}`,
          checkIds: [14],
          description: `Comment out ${changed} "X-Robots-Tag … noindex" line(s) in ${file}. Config is validated before reload; reverted on failure.`,
          risk: 'medium',
          file,
          newContent: after,
          preview: { file, before: content, after },
        });
      }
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
