// Sitemap generation from the audit's crawl data (indexable, 200, self-canonical
// pages), split at 50k URLs with an index file, plus the idempotent robots.txt
// "Sitemap:" line edit.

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

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function stripSlash(u) {
  return String(u || '').replace(/\/+$/, '');
}

/** Collect indexable 200 self-canonical page URLs from whatever crawl data the audit carries. */
export function collectSitemapUrls(audit) {
  const pages = (audit && ((audit.crawl && audit.crawl.pages) || audit.pages)) || [];
  const urls = [];
  const seen = new Set();
  for (const p of pages) {
    if (!p || p.status !== 200) continue;
    if (p.isHtml === false) continue;
    const doc = p.doc || null;
    if (doc) {
      if (doc.metaRobots && doc.metaRobots.noindex) continue;
      if (p.xRobotsTag && /noindex/i.test(String(p.xRobotsTag))) continue;
      const canon = doc.canonical && (doc.canonical.absolute || doc.canonical.href);
      if (canon && stripSlash(canon) !== stripSlash(p.url)) continue; // not self-canonical
    }
    const u = p.url;
    if (!u || seen.has(u)) continue;
    seen.add(u);
    urls.push({ loc: u, lastmod: p.fetchedAt ? String(p.fetchedAt).slice(0, 10) : null });
  }
  return urls;
}

function urlsetXml(entries) {
  const body = entries
    .map((e) => `  <url>\n    <loc>${xmlEscape(e.loc)}</loc>${e.lastmod ? `\n    <lastmod>${xmlEscape(e.lastmod)}</lastmod>` : ''}\n  </url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

function indexXml(origin, names) {
  const today = new Date().toISOString().slice(0, 10);
  const body = names
    .map((n) => `  <sitemap>\n    <loc>${xmlEscape(`${origin}/${n}`)}</loc>\n    <lastmod>${today}</lastmod>\n  </sitemap>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
}

/** -> [{name, xml}] — single sitemap.xml, or index + parts when over 50k URLs. */
export function buildSitemapFiles(entries, origin) {
  const MAX = 50000;
  if (entries.length <= MAX) return [{ name: 'sitemap.xml', xml: urlsetXml(entries) }];
  const files = [];
  const names = [];
  for (let i = 0; i < entries.length; i += MAX) {
    const name = `sitemap-${files.length + 1}.xml`;
    names.push(name);
    files.push({ name, xml: urlsetXml(entries.slice(i, i + MAX)) });
  }
  files.unshift({ name: 'sitemap.xml', xml: indexXml(origin, names) });
  return files;
}

function capPreview(text) {
  const s = String(text == null ? '' : text);
  return s.length > 100000 ? s.slice(0, 100000) + '\n… (truncated preview — the full file is written)' : s;
}

export default {
  id: 'sitemap',
  title: 'Generate XML sitemap from crawl data',
  handles: [4, 23, 24],

  async plan({ findings, stack, session, audit }) {
    const actions = [];
    const checkIds = [...new Set((findings || []).map((f) => f.id))];
    const origin = originOf(audit);
    const docroot = pickDocroot(stack);

    let entries = collectSitemapUrls(audit);
    let limited = false;
    if (!entries.length) {
      entries = [{ loc: `${origin}/`, lastmod: new Date().toISOString().slice(0, 10) }];
      limited = true;
    }

    const files = buildSitemapFiles(entries, origin);
    let n = 0;
    for (const f of files) {
      n += 1;
      const file = `${docroot}/${f.name}`;
      let before = null;
      try { before = await session.readFile(file); } catch { before = null; }
      actions.push({
        actionId: `write-${f.name}`,
        checkIds,
        description: limited
          ? `Write ${file} (homepage only — the audit carried no crawl page list; re-run the audit and re-plan for a full sitemap)`
          : `Write ${file} with ${f.name === 'sitemap.xml' && files.length > 1 ? `an index of ${files.length - 1} sitemap parts` : `${Math.min(entries.length, 50000)} indexable 200 self-canonical URLs from the crawl`}`,
        risk: 'low',
        file,
        newContent: f.xml,
        preview: { file, before: before == null ? '(new file)' : capPreview(before), after: capPreview(f.xml) },
      });
      if (n >= 25) break; // sanity cap on number of files
    }

    // Idempotent robots.txt Sitemap: line
    const robotsFile = `${docroot}/robots.txt`;
    let robots = null;
    try { robots = await session.readFile(robotsFile); } catch { robots = null; }
    const sitemapLine = `Sitemap: ${origin}/sitemap.xml`;
    const hasLine = robots != null && robots.split(/\r?\n/).some((l) => l.trim().toLowerCase() === sitemapLine.toLowerCase());
    if (!hasLine) {
      let after;
      if (robots == null) {
        after = `User-agent: *\nAllow: /\n\n${sitemapLine}\n`;
      } else {
        after = robots.replace(/\s*$/, '') + `\n\n${sitemapLine}\n`;
      }
      actions.push({
        actionId: 'robots-sitemap-line',
        checkIds,
        description: `${robots == null ? `Create ${robotsFile} with` : `Append to ${robotsFile}`} "${sitemapLine}" (idempotent — skipped when the exact line is already present)`,
        risk: 'low',
        file: robotsFile,
        newContent: after,
        preview: { file: robotsFile, before: robots == null ? '(file not present)' : robots, after },
      });
    }

    return actions;
  },

  async apply({ session, actions }) {
    const results = [];
    for (const action of actions || []) {
      try {
        const content = action.newContent != null ? action.newContent : action.preview && action.preview.after;
        if (!action.file || content == null) {
          results.push({ actionId: action.actionId, ok: false, output: 'action missing file/content', backupPath: null });
          continue;
        }
        // Re-check idempotency for the robots line at apply time
        if (action.actionId === 'robots-sitemap-line') {
          let live = null;
          try { live = await session.readFile(action.file); } catch { live = null; }
          const line = (content.match(/^Sitemap:.*$/m) || [''])[0].trim().toLowerCase();
          if (live != null && line && live.split(/\r?\n/).some((l) => l.trim().toLowerCase() === line)) {
            results.push({ actionId: action.actionId, ok: true, output: 'Sitemap line already present — no change', backupPath: null });
            continue;
          }
          if (live != null) {
            const merged = live.replace(/\s*$/, '') + '\n\n' + (content.match(/^Sitemap:.*$/m) || [''])[0] + '\n';
            const w = await session.writeFile(action.file, merged, { backup: true });
            results.push({ actionId: action.actionId, ok: true, output: `appended Sitemap line to ${action.file}`, backupPath: (w && w.backupPath) || null });
            continue;
          }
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
