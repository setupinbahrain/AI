// LocalBusiness JSON-LD injection, served server-side:
// - WordPress: mu-plugin echoing the <script> on wp_footer
// - Static sites: insert before </head> of index.html
// Built from audit.options.business (name/phone/address/city) + site origin.

import { isWordPress } from './wordpress.js';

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

export function buildLocalBusinessJsonLd(business, origin) {
  const node = {
    '@type': 'LocalBusiness',
    '@id': `${origin}/#localbusiness`,
    name: business.name,
    url: `${origin}/`,
  };
  if (business.phone) node.telephone = business.phone;
  if (business.address || business.city) {
    node.address = { '@type': 'PostalAddress' };
    if (business.address) node.address.streetAddress = business.address;
    if (business.city) node.address.addressLocality = business.city;
  }
  // Placeholder — fill with the real hours (see the TODO comment at the injection site).
  node.openingHoursSpecification = [];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      node,
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: `${origin}/`,
        name: business.name,
        publisher: { '@id': `${origin}/#localbusiness` },
      },
    ],
  };
}

const MARKER_BEGIN = '<!-- BEGIN seo-audit-schema (TODO: fill openingHoursSpecification with real opening hours) -->';
const MARKER_END = '<!-- END seo-audit-schema -->';

function staticInject(html, json) {
  const block = `${MARKER_BEGIN}\n<script type="application/ld+json">\n${json}\n</script>\n${MARKER_END}`;
  const cur = String(html == null ? '' : html);
  const re = /<!-- BEGIN seo-audit-schema[\s\S]*?<!-- END seo-audit-schema -->/;
  if (re.test(cur)) return cur.replace(re, block);
  if (/<\/head>/i.test(cur)) return cur.replace(/<\/head>/i, `${block}\n</head>`);
  return cur + '\n' + block + '\n';
}

function muPluginPhp(json) {
  return `<?php
/**
 * Plugin Name: SEO Audit — LocalBusiness schema
 * Description: Server-side LocalBusiness JSON-LD on wp_footer. Managed by Local Pack Auditor; safe to delete.
 */
// TODO: fill openingHoursSpecification (currently an empty placeholder) with real opening hours.
add_action('wp_footer', function () {
    $json = <<<'SEOAUDITJSONLD'
${json}
SEOAUDITJSONLD;
    echo '<script type="application/ld+json">' . $json . '</script>' . "\\n";
});
`;
}

export default {
  id: 'schema',
  title: 'Inject LocalBusiness JSON-LD (server-side)',
  handles: [132, 232, 671],

  async plan({ findings, stack, session, audit }) {
    const checkIds = [...new Set((findings || []).map((f) => f.id))];
    const business = audit && audit.options && audit.options.business;
    if (!business || !business.name) {
      return (findings || []).map((f) => ({
        skipped: true,
        checkId: f.id,
        reason: 'No business NAP declared (audit options.business) — set name/phone/address/city in Settings and re-plan',
      }));
    }

    const origin = originOf(audit);
    const json = JSON.stringify(buildLocalBusinessJsonLd(business, origin), null, 2);

    if (isWordPress(stack)) {
      const file = `${stack.wpPath}/wp-content/mu-plugins/seo-audit-schema.php`;
      let before = null;
      try { before = await session.readFile(file); } catch { before = null; }
      const after = muPluginPhp(json);
      return [{
        actionId: 'mu-plugin',
        checkIds,
        description: `Install must-use plugin ${file} echoing a LocalBusiness JSON-LD block (with @id graph) on wp_footer — served server-side on every page. openingHoursSpecification is a placeholder to fill in.`,
        risk: 'low',
        file,
        newContent: after,
        mkdir: `${stack.wpPath}/wp-content/mu-plugins`,
        preview: { file, before: before == null ? '(new file)' : before, after },
      }];
    }

    const docroot = pickDocroot(stack);
    const file = `${docroot}/index.html`;
    let current = null;
    try { current = await session.readFile(file); } catch { current = null; }
    if (current == null) {
      return (findings || []).map((f) => ({
        skipped: true,
        checkId: f.id,
        reason: `Could not read ${file} to inject JSON-LD — docroot detection may be wrong`,
      }));
    }
    const after = staticInject(current, json);
    return [{
      actionId: 'static-head',
      checkIds,
      description: `Insert a LocalBusiness JSON-LD <script> (with @id graph; openingHoursSpecification placeholder) before </head> of ${file}. Idempotent — an existing seo-audit-schema block is replaced.`,
      risk: 'low',
      file,
      newContent: after,
      preview: { file, before: current, after },
    }];
  },

  async apply({ session, actions }) {
    const results = [];
    for (const action of actions || []) {
      try {
        if (action.mkdir) {
          const q = `'${String(action.mkdir).replace(/'/g, `'\\''`)}'`;
          await session.exec(`mkdir -p ${q}`, { timeoutMs: 20000 });
        }
        const content = action.newContent != null ? action.newContent : action.preview && action.preview.after;
        if (!action.file || content == null) {
          results.push({ actionId: action.actionId, ok: false, output: 'action missing file/content', backupPath: null });
          continue;
        }
        const w = await session.writeFile(action.file, content, { backup: true });
        results.push({ actionId: action.actionId, ok: true, output: `wrote ${action.file}`, backupPath: (w && w.backupPath) || null });
      } catch (err) {
        results.push({ actionId: action.actionId, ok: false, output: String((err && err.message) || err), backupPath: null });
      }
    }
    return results;
  },
};
