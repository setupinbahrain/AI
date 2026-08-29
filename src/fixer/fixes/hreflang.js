// hreflang fixes — STATIC SITES ONLY: add missing x-default and self-reference
// <link rel="alternate" hreflang> tags to pages that already carry hreflang
// markup (cluster pages). WordPress: hand off to the multilingual plugin.

import { isWordPress } from './wordpress.js';

function pickDocroot(stack) {
  if (stack && stack.cms === 'wordpress' && stack.wpPath) return stack.wpPath;
  return (stack && stack.docroots && stack.docroots[0] && stack.docroots[0].path) || '/var/www/html';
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

function htmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function headExcerpt(html) {
  const m = String(html).match(/<head[\s\S]*?<\/head>/i);
  const text = m ? m[0] : String(html).slice(0, 1500);
  return text.length > 6000 ? text.slice(0, 6000) + '\n…' : text;
}

/** Language of a page: <html lang>, else a 2-letter path prefix like /en/. */
export function detectPageLang(html, url) {
  const m = String(html).match(/<html[^>]*\blang=["']([A-Za-z]{2}(?:-[A-Za-z]{2,4})?)["']/i);
  if (m) return m[1].toLowerCase();
  try {
    const seg = new URL(url).pathname.match(/^\/([a-z]{2})(?:-[a-z]{2})?\//i);
    if (seg) return seg[0].replace(/\//g, '').toLowerCase();
  } catch { /* ignore */ }
  return null;
}

/**
 * Pure transform: add self-reference and x-default hreflang links to a page
 * that already has >=1 hreflang tag. -> {content, added:[tags]}
 */
export function addHreflangTags(html, url, origin) {
  const src = String(html);
  const tagRe = /<link\b[^>]*\bhreflang=["']([^"']+)["'][^>]*>/gi;
  const existing = [];
  let m;
  let lastTag = null;
  while ((m = tagRe.exec(src)) !== null) {
    existing.push(m[1].toLowerCase());
    lastTag = m[0];
  }
  if (!existing.length) return { content: src, added: [] }; // not a cluster page — leave alone

  const langs = new Set(existing);
  const pageLang = detectPageLang(src, url);
  const toAdd = [];

  if (pageLang && !langs.has(pageLang)) {
    toAdd.push(`<link rel="alternate" hreflang="${htmlEscape(pageLang)}" href="${htmlEscape(url)}">`);
  }
  if (!langs.has('x-default')) {
    // x-default: the page itself when it is the default-language / unprefixed
    // variant, otherwise the site root.
    let isDefaultVariant = false;
    try {
      const p = new URL(url).pathname;
      isDefaultVariant = !/^\/[a-z]{2}(?:-[a-z]{2})?\//i.test(p) || (pageLang || '').startsWith('en');
    } catch { /* ignore */ }
    const href = isDefaultVariant ? url : `${origin}/`;
    toAdd.push(`<link rel="alternate" hreflang="x-default" href="${htmlEscape(href)}">`);
  }
  if (!toAdd.length) return { content: src, added: [] };

  let content;
  if (lastTag) {
    const idx = src.lastIndexOf(lastTag) + lastTag.length;
    content = src.slice(0, idx) + '\n  ' + toAdd.join('\n  ') + src.slice(idx);
  } else if (/<\/head>/i.test(src)) {
    content = src.replace(/<\/head>/i, `  ${toAdd.join('\n  ')}\n</head>`);
  } else {
    return { content: src, added: [] };
  }
  return { content, added: toAdd };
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
  id: 'hreflang',
  title: 'hreflang self-reference and x-default (static sites)',
  handles: [68, 276, 277],

  async plan({ findings, stack, session, audit }) {
    if (isWordPress(stack)) {
      return (findings || []).map((f) => ({
        skipped: true,
        checkId: f.id,
        reason: 'use your multilingual plugin settings',
      }));
    }

    const origin = originOf(audit);
    const docroot = pickDocroot(stack);
    const urls = [];
    const seen = new Set();
    for (const f of findings || []) {
      for (const a of (f.result && f.result.affected) || []) {
        if (a && a.url && !seen.has(a.url)) {
          seen.add(a.url);
          urls.push({ url: a.url, checkId: f.id });
        }
      }
    }

    const actions = [];
    let count = 0;
    const doneFiles = new Set();
    for (const { url } of urls) {
      if (count >= 20) break;
      let resolved = null;
      try { resolved = await resolveHtmlFile(session, docroot, url); } catch { resolved = null; }
      if (!resolved || doneFiles.has(resolved.file)) continue;
      doneFiles.add(resolved.file);
      const { content, added } = addHreflangTags(resolved.content, url, origin);
      if (!added.length) continue;
      count += 1;
      actions.push({
        actionId: `hreflang-${count}`,
        checkIds: [...new Set((findings || []).map((f) => f.id))],
        description: `${url}: add ${added.join(' and ')} to ${resolved.file} (page already carries hreflang markup)`,
        risk: 'medium',
        file: resolved.file,
        newContent: content,
        preview: { file: resolved.file, before: headExcerpt(resolved.content), after: headExcerpt(content) },
      });
    }

    if (!actions.length) {
      return (findings || []).map((f) => ({
        skipped: true,
        checkId: f.id,
        reason: 'No static cluster pages (files already carrying hreflang tags) could be resolved under the docroot',
      }));
    }
    return actions;
  },

  async apply({ session, actions }) {
    const results = [];
    for (const action of actions || []) {
      try {
        if (!action.file || action.newContent == null) {
          results.push({ actionId: action.actionId, ok: false, output: 'action missing file/content', backupPath: null });
          continue;
        }
        const w = await session.writeFile(action.file, action.newContent, { backup: true });
        results.push({ actionId: action.actionId, ok: true, output: `updated ${action.file}`, backupPath: (w && w.backupPath) || null });
      } catch (err) {
        results.push({ actionId: action.actionId, ok: false, output: String((err && err.message) || err), backupPath: null });
      }
    }
    return results;
  },
};
