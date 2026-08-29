// Meta fixes (titles, descriptions, meta-robots noindex, canonicals).
// WordPress preferred path: WP-CLI + the detected SEO plugin's meta keys.
// Static-HTML path: conservative single-tag surgery on the resolved file.

import { isWordPress, wp, detectSeoPlugin, urlToPostId } from './wordpress.js';

function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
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

function humanizeSlug(url) {
  try {
    const p = new URL(url).pathname.replace(/\/+$/, '');
    const last = decodeURIComponent(p.split('/').pop() || '');
    const base = last.replace(/\.(html?|php)$/i, '').replace(/[-_]+/g, ' ').trim();
    if (!base) return null;
    return base.charAt(0).toUpperCase() + base.slice(1);
  } catch {
    return null;
  }
}

/** Prefer an explicit suggestion embedded in the audit note; else derive one. */
function suggestedFromNote(note) {
  const m = String(note || '').match(/suggest(?:ed|ion)?\s*[:=]?\s*["“]([^"”]{8,300})["”]/i);
  return m ? m[1].trim() : null;
}

function brandOf(audit) {
  const b = audit && audit.options && audit.options.business;
  if (b && b.name) return b.name;
  try { return new URL(audit.url).host.replace(/^www\./, ''); } catch { return 'Our site'; }
}

export function suggestTitle(url, note, audit) {
  const fromNote = suggestedFromNote(note);
  if (fromNote) return fromNote.slice(0, 60);
  const brand = brandOf(audit);
  const b = audit && audit.options && audit.options.business;
  const city = b && b.city ? b.city : null;
  let core = humanizeSlug(url);
  if (!core) core = city ? `${brand} in ${city}` : `${brand} — Official Site`;
  let title = `${core} | ${brand}`;
  if (title.length > 60) title = title.slice(0, 60).replace(/\s+\S*$/, '').trim();
  if (title.length < 50 && city && !title.toLowerCase().includes(city.toLowerCase())) {
    const withCity = `${core} in ${city} | ${brand}`;
    if (withCity.length <= 60) title = withCity;
  }
  return title;
}

export function suggestDescription(url, note, audit) {
  const fromNote = suggestedFromNote(note);
  if (fromNote) return fromNote.slice(0, 155);
  const brand = brandOf(audit);
  const b = audit && audit.options && audit.options.business;
  const city = b && b.city ? ` in ${b.city}` : '';
  const core = humanizeSlug(url) || brand;
  let desc = `${core} — ${brand}${city}. Find details, answers to common questions and how to contact us.`;
  if (desc.length < 120) desc += ' Get directions, opening hours and up-to-date information on this page.';
  if (desc.length > 155) desc = desc.slice(0, 155).replace(/\s+\S*$/, '').trim().replace(/[,;:]$/, '') + '.';
  return desc;
}

/** Resolve a URL to an editable .html file under docroot. Returns {file, content}|null. */
async function resolveHtmlFile(session, docroot, url) {
  let pathName;
  try { pathName = new URL(url).pathname; } catch { return null; }
  const candidates = [];
  if (pathName.endsWith('/')) candidates.push(`${docroot}${pathName}index.html`, `${docroot}${pathName}index.htm`);
  else if (/\.html?$/i.test(pathName)) candidates.push(`${docroot}${pathName}`);
  else candidates.push(`${docroot}${pathName}/index.html`, `${docroot}${pathName}.html`, `${docroot}${pathName}/index.htm`);
  for (const file of candidates) {
    if (!/\.html?$/i.test(file)) continue; // only static HTML — never edit .php templates
    try {
      const content = await session.readFile(file);
      if (content != null && /<html[\s>]/i.test(content)) return { file, content };
    } catch { /* try next */ }
  }
  return null;
}

function headExcerpt(html) {
  const m = String(html).match(/<head[\s\S]*?<\/head>/i);
  const text = m ? m[0] : String(html).slice(0, 1500);
  return text.length > 6000 ? text.slice(0, 6000) + '\n…' : text;
}

/**
 * Conservative single-tag surgery. edits: {title?, desc?, removeNoindex?, canonical?}
 * -> { content, changed:[what] }
 */
export function editHtmlHead(html, url, edits, origin) {
  let out = String(html);
  const changed = [];
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const insertIntoHead = (tag) => {
    if (/<head[^>]*>/i.test(out)) {
      out = out.replace(/<head([^>]*)>/i, (m0, attrs) => `<head${attrs}>\n  ${tag}`);
      return true;
    }
    return false;
  };

  if (edits.title) {
    const titleRe = /<title[^>]*>[\s\S]*?<\/title>/i;
    if (titleRe.test(out)) {
      out = out.replace(titleRe, `<title>${esc(edits.title)}</title>`);
      changed.push('title replaced');
    } else if (insertIntoHead(`<title>${esc(edits.title)}</title>`)) {
      changed.push('title inserted');
    }
  }

  if (edits.desc) {
    const descRe = /<meta\s+[^>]*name=["']description["'][^>]*\/?>/i;
    const tag = `<meta name="description" content="${esc(edits.desc)}">`;
    if (descRe.test(out)) {
      out = out.replace(descRe, tag);
      changed.push('meta description replaced');
    } else if (insertIntoHead(tag)) {
      changed.push('meta description inserted');
    }
  }

  if (edits.removeNoindex) {
    const robotsRe = /[ \t]*<meta\s+[^>]*name=["']robots["'][^>]*\/?>[ \t]*\r?\n?/gi;
    let removedAny = false;
    out = out.replace(robotsRe, (tag) => {
      if (/noindex/i.test(tag)) { removedAny = true; return ''; }
      return tag;
    });
    if (removedAny) changed.push('meta robots noindex removed');
  }

  if (edits.canonical) {
    let href;
    try {
      const u = new URL(url);
      href = `${origin}${u.pathname}`;
    } catch {
      href = origin;
    }
    const canonRe = /<link\s+[^>]*rel=["']canonical["'][^>]*\/?>/i;
    const tag = `<link rel="canonical" href="${esc(href)}">`;
    if (canonRe.test(out)) {
      if (!out.match(canonRe)[0].includes(`href="${href}"`)) {
        out = out.replace(canonRe, tag);
        changed.push('canonical replaced');
      }
    } else if (insertIntoHead(tag)) {
      changed.push('canonical inserted');
    }
  }

  return { content: out, changed };
}

export default {
  id: 'meta',
  title: 'Titles, meta descriptions, meta-robots and canonicals',
  handles: [13, 59, 77, 80, 81],

  async plan({ findings, stack, session, audit }) {
    const actions = [];
    const ids = new Set((findings || []).map((f) => f.id));
    const origin = originOf(audit);

    // ---------- WordPress path ----------
    if (isWordPress(stack) && stack.wpCli) {
      const wpPath = stack.wpPath;

      if (ids.has(13)) {
        const cmd = `wp option update blog_public 1 --path=${shq(wpPath)} --allow-root`;
        actions.push({
          actionId: 'wp-blog-public',
          checkIds: [13],
          description: 'Turn OFF WordPress "Discourage search engines from indexing this site" (wp option update blog_public 1). Per-page noindex set by an SEO plugin must be reviewed in that plugin.',
          risk: 'medium',
          preview: { command: cmd },
        });
      }

      let seo = null;
      try { seo = await detectSeoPlugin(session, wpPath); } catch { seo = null; }

      for (const f of (findings || []).filter((x) => x.id === 77 || x.id === 80)) {
        if (!seo) {
          actions.push({
            skipped: true,
            checkId: f.id,
            reason: 'No supported SEO plugin (Yoast / Rank Math / AIOSEO) active — per-page titles/descriptions cannot be set safely via WP-CLI',
          });
          continue;
        }
        const affected = ((f.result && f.result.affected) || []).slice(0, 10);
        for (const a of affected) {
          if (!a || !a.url) continue;
          let postId = 0;
          try { postId = await urlToPostId(session, wpPath, a.url); } catch { postId = 0; }
          if (!postId) continue;
          const isTitle = f.id === 77;
          const value = isTitle ? suggestTitle(a.url, a.note, audit) : suggestDescription(a.url, a.note, audit);
          const key = isTitle ? seo.titleKey : seo.descKey;
          const cmd = `wp post meta update ${postId} ${key} ${shq(value)} --path=${shq(wpPath)} --allow-root`;
          actions.push({
            actionId: `wp-${isTitle ? 'title' : 'desc'}-${postId}`,
            checkIds: [f.id],
            description: `Set ${isTitle ? 'SEO title' : 'meta description'} for ${a.url} (post ${postId}, via ${seo.plugin}) to: "${value}" — auto-generated; review and refine the wording afterwards.`,
            risk: 'medium',
            preview: { command: cmd },
          });
        }
      }

      if (ids.has(59)) {
        actions.push({ skipped: true, checkId: 59, reason: 'Canonical URLs on WordPress are emitted by the SEO plugin — fix permalink/canonical settings there' });
      }
      if (ids.has(81)) {
        actions.push({ skipped: true, checkId: 81, reason: 'H1 changes are content edits — use the Content Creator or edit the page/template' });
      }
      return actions;
    }

    // ---------- Static-HTML path ----------
    const docroot = pickDocroot(stack);
    const perUrl = new Map(); // url -> {title?, desc?, removeNoindex?, canonical?, checkIds:Set, notes:[]}
    for (const f of findings || []) {
      if (![13, 59, 77, 80].includes(f.id)) continue;
      for (const a of ((f.result && f.result.affected) || []).slice(0, 20)) {
        if (!a || !a.url) continue;
        const e = perUrl.get(a.url) || { checkIds: new Set(), notes: [] };
        if (f.id === 77) e.title = suggestTitle(a.url, a.note, audit);
        if (f.id === 80) e.desc = suggestDescription(a.url, a.note, audit);
        if (f.id === 13) e.removeNoindex = true;
        if (f.id === 59) e.canonical = true;
        e.checkIds.add(f.id);
        if (a.note) e.notes.push(a.note);
        perUrl.set(a.url, e);
      }
    }

    let count = 0;
    for (const [url, e] of perUrl) {
      if (count >= 20) break;
      let resolved = null;
      try { resolved = await resolveHtmlFile(session, docroot, url); } catch { resolved = null; }
      if (!resolved) continue;
      const { file, content } = resolved;
      const edited = editHtmlHead(content, url, e, origin);
      if (!edited.changed.length) continue;
      count += 1;
      actions.push({
        actionId: `html-${count}`,
        checkIds: [...e.checkIds],
        description: `${url}: ${edited.changed.join(', ')} in ${file}. Generated text is a reviewed-preview suggestion — refine wording after applying.`,
        risk: 'medium',
        file,
        newContent: edited.content,
        preview: { file, before: headExcerpt(content), after: headExcerpt(edited.content) },
      });
    }

    if (ids.has(81)) {
      actions.push({ skipped: true, checkId: 81, reason: 'H1 changes are content edits — use the Content Creator or edit the page manually' });
    }
    if (isWordPress(stack) && !stack.wpCli) {
      for (const id of [13, 77, 80]) {
        if (ids.has(id) && !actions.some((a) => a.checkIds && a.checkIds.includes && a.checkIds.includes(id))) {
          actions.push({ skipped: true, checkId: id, reason: 'WordPress detected but WP-CLI is not installed — install wp-cli or edit meta via the dashboard' });
        }
      }
    }
    return actions;
  },

  async apply({ session, actions }) {
    const results = [];
    for (const action of actions || []) {
      try {
        if (action.preview && action.preview.command && !action.file) {
          const r = await session.exec(action.preview.command, { timeoutMs: 60000 });
          results.push({
            actionId: action.actionId,
            ok: r.code === 0,
            output: (r.stdout + (r.stderr ? '\n' + r.stderr : '')).trim().slice(0, 2000) || (r.code === 0 ? 'ok' : `exit ${r.code}`),
            backupPath: null,
          });
          continue;
        }
        const content = action.newContent != null ? action.newContent : action.preview && action.preview.after;
        if (!action.file || content == null) {
          results.push({ actionId: action.actionId, ok: false, output: 'action missing file/content', backupPath: null });
          continue;
        }
        const w = await session.writeFile(action.file, content, { backup: true });
        results.push({ actionId: action.actionId, ok: true, output: `updated ${action.file}`, backupPath: (w && w.backupPath) || null });
      } catch (err) {
        results.push({ actionId: action.actionId, ok: false, output: String((err && err.message) || err), backupPath: null });
      }
    }
    return results;
  },
};
