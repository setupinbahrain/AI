// robots.txt repair — conservative, line-level edits of the existing file.
// Wholesale replacement happens ONLY when the file does not exist.

const RETRIEVAL_BOTS = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Perplexity-User',
  'Bingbot',
  'Googlebot',
];

// Disallow values that block CSS/JS/fonts/asset paths.
const ASSET_RE = /(?:^|[\/.=_-])(?:css|js|fonts?|assets?|static|wp-includes)(?:$|[\/*?.])|\.(?:css|js|woff2?|ttf|otf|svg)\*?\s*$/i;

function defaultRobots(origin) {
  return `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;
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

/**
 * Pure line-level repair. ops: {assets, crawlDelay, noindex, sitemap, bots,
 * googleExtended, blanket} — each op is only applied when true.
 * -> { text, removed:[lines], added:[lines] }
 */
export function repairRobots(content, origin, ops = {}) {
  const lines = String(content == null ? '' : content).split(/\r?\n/);
  const out = [];
  const removed = [];
  const added = [];
  let curAgents = [];
  let lastWasAgent = false;

  for (const line of lines) {
    const m = line.match(/^\s*([A-Za-z][A-Za-z-]*)\s*:\s*(.*?)\s*(?:#.*)?$/);
    const key = m ? m[1].toLowerCase() : null;
    const val = m ? m[2].trim() : '';

    if (key === 'user-agent') {
      if (!lastWasAgent) curAgents = [];
      curAgents.push(val.toLowerCase());
      lastWasAgent = true;
      out.push(line);
      continue;
    }
    if (key) lastWasAgent = false;

    if (key === 'crawl-delay' && ops.crawlDelay) { removed.push(line); continue; }
    if (key === 'noindex' && ops.noindex) { removed.push(line); continue; }
    if (key === 'disallow') {
      const isBlanket = /^\/\s*$/.test(val);
      if (ops.googleExtended && curAgents.includes('google-extended') && isBlanket) {
        removed.push(line);
        out.push('Allow: /');
        added.push('Allow: / (Google-Extended)');
        continue;
      }
      if (ops.blanket && isBlanket && !curAgents.includes('google-extended')) {
        removed.push(line);
        continue;
      }
      if (ops.assets && val && !isBlanket && ASSET_RE.test(val)) {
        removed.push(line);
        continue;
      }
    }
    if (key === 'sitemap' && ops.sitemap && !/^https:\/\//i.test(val)) {
      // drop relative / non-https sitemap references; an absolute HTTPS one is (re)added below
      removed.push(line);
      continue;
    }
    out.push(line);
  }

  if (ops.sitemap) {
    const has = out.some((l) => /^\s*sitemap\s*:\s*https:\/\//i.test(l));
    if (!has) {
      if (out.length && out[out.length - 1].trim() !== '') out.push('');
      const sm = `Sitemap: ${origin}/sitemap.xml`;
      out.push(sm);
      added.push(sm);
    }
  }

  if (ops.bots) {
    const agents = new Set();
    for (const l of out) {
      const m = l.match(/^\s*user-agent\s*:\s*(.+?)\s*$/i);
      if (m) agents.add(m[1].toLowerCase());
    }
    for (const bot of RETRIEVAL_BOTS) {
      // Check 317 wants explicit Allow blocks for retrieval bots, so add one
      // for every named bot that has no group of its own (a '*' group alone
      // is not an explicit allowance and may carry disallows).
      if (!agents.has(bot.toLowerCase())) {
        if (out.length && out[out.length - 1].trim() !== '') out.push('');
        out.push(`User-agent: ${bot}`, 'Allow: /');
        added.push(`User-agent: ${bot} / Allow: /`);
      }
    }
  }

  let text = out.join('\n').replace(/\n{3,}/g, '\n\n');
  if (!text.endsWith('\n')) text += '\n';
  return { text, removed, added };
}

export default {
  id: 'robots',
  title: 'Repair robots.txt',
  handles: [1, 2, 3, 4, 5, 6, 317, 319],

  async plan({ findings, stack, session, audit }) {
    const actions = [];
    const ids = new Set((findings || []).map((f) => f.id));
    const origin = originOf(audit);
    const docroot = pickDocroot(stack);
    const file = `${docroot}/robots.txt`;

    let current = null;
    try { current = await session.readFile(file); } catch { current = null; }
    const missing = current == null;
    const base = missing ? defaultRobots(origin) : current;

    // Safe repair ops (line-level, low risk)
    const safeOps = {
      assets: ids.has(2) || ids.has(1),
      crawlDelay: ids.has(5) || ids.has(1),
      noindex: ids.has(6) || ids.has(1),
      sitemap: true, // always ensure an absolute-HTTPS Sitemap line (idempotent)
      bots: ids.has(317),
      googleExtended: ids.has(319),
    };
    const safeCheckIds = [1, 2, 4, 5, 6, 317, 319].filter((id) => ids.has(id));

    const safe = repairRobots(base, origin, safeOps);
    if (missing || safe.text !== base || safeCheckIds.length) {
      const changes = [];
      if (safe.removed.length) changes.push(`remove ${safe.removed.length} harmful line(s): ${safe.removed.map((l) => l.trim()).join(' | ').slice(0, 300)}`);
      if (safe.added.length) changes.push(`add: ${safe.added.join(' | ').slice(0, 300)}`);
      actions.push({
        actionId: 'repair',
        checkIds: safeCheckIds.length ? safeCheckIds : [1],
        description: missing
          ? `Create ${file} (missing) with an allow-all baseline, Sitemap directive and explicit Allow rules for AI retrieval bots.`
          : `Conservative line-level repair of ${file}: ${changes.join('; ') || 'normalize file'}. Existing rules are preserved.`,
        risk: 'low',
        file,
        origin,
        ops: safeOps,
        preview: { file, before: missing ? '(file not present)' : current, after: safe.text },
      });
    }

    // Blanket "Disallow: /" removal — separate, explicitly high-risk action.
    if (ids.has(3)) {
      const hasBlanket = base.split(/\r?\n/).some((l) => {
        const m = l.match(/^\s*disallow\s*:\s*(.*?)\s*(?:#.*)?$/i);
        return m && /^\/\s*$/.test(m[1]);
      });
      if (hasBlanket) {
        const blanketOps = { ...safeOps, blanket: true };
        const full = repairRobots(base, origin, blanketOps);
        actions.push({
          actionId: 'remove-blanket-disallow',
          checkIds: [3],
          description: `HIGH RISK — remove blanket "Disallow: /" from ${file}. This makes the entire site crawlable; only apply on production, never on a staging host that must stay blocked.`,
          risk: 'high',
          file,
          origin,
          ops: { blanket: true },
          preview: { file, before: missing ? '(file not present)' : current, after: full.text },
        });
      }
    }

    return actions;
  },

  async apply({ session, actions }) {
    const results = [];
    for (const action of actions || []) {
      try {
        let current = null;
        try { current = await session.readFile(action.file); } catch { current = null; }
        const base = current == null ? defaultRobots(action.origin || 'https://example.com') : current;
        // Re-apply the same deterministic ops against the live file so that
        // multiple selected robots actions compose instead of clobbering.
        const { text } = repairRobots(base, action.origin || 'https://example.com', action.ops || {});
        const w = await session.writeFile(action.file, text, { backup: true });
        results.push({
          actionId: action.actionId,
          ok: true,
          output: current == null ? `created ${action.file}` : `updated ${action.file}`,
          backupPath: (w && w.backupPath) || null,
        });
      } catch (err) {
        results.push({ actionId: action.actionId, ok: false, output: String((err && err.message) || err), backupPath: null });
      }
    }
    return results;
  },
};
