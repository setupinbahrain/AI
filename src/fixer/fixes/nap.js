// Consistent footer NAP block (plain crawlable HTML: name, address, tel: link)
// from audit.options.business — WordPress mu-plugin footer hook, or static
// insertion before the closing </footer> (else </body>) tag.

import { isWordPress } from './wordpress.js';

function pickDocroot(stack) {
  if (stack && stack.cms === 'wordpress' && stack.wpPath) return stack.wpPath;
  return (stack && stack.docroots && stack.docroots[0] && stack.docroots[0].path) || '/var/www/html';
}

function htmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function napHtml(business) {
  const name = htmlEscape(business.name);
  const addressParts = [business.address, business.city].filter(Boolean).map(htmlEscape);
  const phone = business.phone ? String(business.phone).trim() : null;
  const telHref = phone ? phone.replace(/[^\d+]/g, '') : null;
  const lines = [`  <strong>${name}</strong>`];
  if (addressParts.length) lines.push(`  <br>${addressParts.join(', ')}`);
  if (phone) lines.push(`  <br>Phone: <a href="tel:${htmlEscape(telHref)}">${htmlEscape(phone)}</a>`);
  return `<!-- BEGIN seo-audit-nap -->\n<div class="seo-audit-nap">\n${lines.join('\n')}\n</div>\n<!-- END seo-audit-nap -->`;
}

const NAP_RE = /<!-- BEGIN seo-audit-nap -->[\s\S]*?<!-- END seo-audit-nap -->/;

/** Insert or replace the NAP block before </footer>, else </body>, else append. */
export function insertNap(html, block) {
  const cur = String(html == null ? '' : html);
  if (NAP_RE.test(cur)) return cur.replace(NAP_RE, block);
  const footerIdx = cur.toLowerCase().lastIndexOf('</footer>');
  if (footerIdx !== -1) return cur.slice(0, footerIdx) + block + '\n' + cur.slice(footerIdx);
  const bodyIdx = cur.toLowerCase().lastIndexOf('</body>');
  if (bodyIdx !== -1) return cur.slice(0, bodyIdx) + block + '\n' + cur.slice(bodyIdx);
  return cur + '\n' + block + '\n';
}

function muPluginPhp(block) {
  const phpSafe = block.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `<?php
/**
 * Plugin Name: SEO Audit — footer NAP block
 * Description: Crawlable name/address/phone in the footer, byte-identical sitewide. Managed by Local Pack Auditor; safe to delete.
 */
add_action('wp_footer', function () {
    echo '${phpSafe}' . "\\n";
});
`;
}

async function resolveHtmlFile(session, docroot, url) {
  let pathName;
  try { pathName = new URL(url).pathname; } catch { return null; }
  const candidates = [];
  if (pathName.endsWith('/')) candidates.push(`${docroot}${pathName}index.html`, `${docroot}${pathName}index.htm`);
  else if (/\.html?$/i.test(pathName)) candidates.push(`${docroot}${pathName}`);
  else candidates.push(`${docroot}${pathName}/index.html`, `${docroot}${pathName}.html`);
  for (const file of candidates) {
    if (!/\.html?$/i.test(file)) continue;
    try {
      const content = await session.readFile(file);
      if (content != null && /<html[\s>]/i.test(content)) return { file, content };
    } catch { /* try next */ }
  }
  return null;
}

export default {
  id: 'nap',
  title: 'Inject consistent footer NAP block',
  handles: [95, 174, 180, 717, 718],

  async plan({ findings, stack, session, audit }) {
    const checkIds = [...new Set((findings || []).map((f) => f.id))];
    const business = audit && audit.options && audit.options.business;
    if (!business || !business.name) {
      // Planner records these as skipped with the reason.
      return (findings || []).map((f) => ({
        skipped: true,
        checkId: f.id,
        reason: 'No business NAP declared (audit options.business) — set name/phone/address/city in Settings and re-plan',
      }));
    }

    const block = napHtml(business);

    if (isWordPress(stack)) {
      const file = `${stack.wpPath}/wp-content/mu-plugins/seo-audit-nap.php`;
      let before = null;
      try { before = await session.readFile(file); } catch { before = null; }
      const after = muPluginPhp(block);
      return [{
        actionId: 'mu-plugin',
        checkIds,
        description: `Install must-use plugin ${file} echoing a crawlable NAP block (name, address, tel: link) on wp_footer — identical on every page. Ensure it matches your GBP listing byte-for-byte.`,
        risk: 'low',
        file,
        newContent: after,
        mkdir: `${stack.wpPath}/wp-content/mu-plugins`,
        preview: { file, before: before == null ? '(new file)' : before, after },
      }];
    }

    // Static: homepage + resolvable affected pages (cap 10 files)
    const docroot = pickDocroot(stack);
    const targets = [];
    const seen = new Set();
    let homeUrl = 'https://example.com/';
    try { homeUrl = new URL(audit.url).origin + '/'; } catch { /* keep default */ }
    targets.push(homeUrl);
    seen.add(homeUrl);
    for (const f of findings || []) {
      for (const a of (f.result && f.result.affected) || []) {
        if (a && a.url && !seen.has(a.url)) {
          seen.add(a.url);
          targets.push(a.url);
        }
      }
    }

    const actions = [];
    let count = 0;
    const doneFiles = new Set();
    for (const url of targets) {
      if (count >= 10) break;
      let resolved = null;
      try { resolved = await resolveHtmlFile(session, docroot, url); } catch { resolved = null; }
      if (!resolved || doneFiles.has(resolved.file)) continue;
      doneFiles.add(resolved.file);
      const after = insertNap(resolved.content, block);
      if (after === resolved.content) continue;
      count += 1;
      actions.push({
        actionId: `nap-${count}`,
        checkIds,
        description: `Insert the NAP block before the closing footer/body tag of ${resolved.file} (idempotent — an existing seo-audit-nap block is replaced)`,
        risk: 'low',
        file: resolved.file,
        newContent: after,
        preview: { file: resolved.file, before: resolved.content, after },
      });
    }

    if (!actions.length) {
      return (findings || []).map((f) => ({
        skipped: true,
        checkId: f.id,
        reason: 'No editable static HTML files could be resolved under the docroot for NAP insertion',
      }));
    }
    return actions;
  },

  async apply({ session, actions }) {
    const results = [];
    for (const action of actions || []) {
      try {
        if (action.mkdir) {
          const q = `'${String(action.mkdir).replace(/'/g, `'\\''`)}'`;
          await session.exec(`mkdir -p ${q}`, { timeoutMs: 20000 });
        }
        if (!action.file || action.newContent == null) {
          results.push({ actionId: action.actionId, ok: false, output: 'action missing file/content', backupPath: null });
          continue;
        }
        const w = await session.writeFile(action.file, action.newContent, { backup: true });
        results.push({ actionId: action.actionId, ok: true, output: `wrote ${action.file}`, backupPath: (w && w.backupPath) || null });
      } catch (err) {
        results.push({ actionId: action.actionId, ok: false, output: String((err && err.message) || err), backupPath: null });
      }
    }
    return results;
  },
};
