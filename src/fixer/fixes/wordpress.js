// WordPress helper module. The default export is a placeholder fix module
// (WP-specific remediation is performed by meta/schema/nap through the named
// helpers below); the named exports are shared WP-CLI utilities.

function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

/** True when the detected stack is a WordPress site. */
export function isWordPress(stack) {
  return !!(stack && stack.cms === 'wordpress' && stack.wpPath);
}

/**
 * Run a WP-CLI command against the given WordPress install path.
 * `args` is the already-quoted argument string after `wp `.
 * Returns {code, stdout, stderr}; never throws for non-zero exit.
 */
export async function wp(session, args, path) {
  const cmd = `wp ${args} --path=${shq(path)} --allow-root`;
  try {
    return await session.exec(cmd, { timeoutMs: 60000 });
  } catch (err) {
    return { code: -1, stdout: '', stderr: String((err && err.message) || err) };
  }
}

/**
 * Detect the active SEO plugin and its post-meta keys for title/description.
 * -> {plugin:'yoast'|'rankmath'|'aioseo', titleKey, descKey} | null
 */
export async function detectSeoPlugin(session, path) {
  try {
    const r = await wp(session, 'plugin list --status=active --field=name', path);
    if (r.code !== 0) return null;
    const names = new Set(r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
    if (names.has('wordpress-seo') || names.has('wordpress-seo-premium')) {
      return { plugin: 'yoast', titleKey: '_yoast_wpseo_title', descKey: '_yoast_wpseo_metadesc' };
    }
    if (names.has('seo-by-rank-math') || names.has('seo-by-rank-math-pro')) {
      return { plugin: 'rankmath', titleKey: 'rank_math_title', descKey: 'rank_math_description' };
    }
    if (names.has('all-in-one-seo-pack') || names.has('all-in-one-seo-pack-pro')) {
      return { plugin: 'aioseo', titleKey: '_aioseo_title', descKey: '_aioseo_description' };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Resolve a public URL to a WordPress post ID via url_to_postid().
 * -> positive integer, or 0 when unresolvable.
 */
export async function urlToPostId(session, path, url) {
  try {
    const phpUrl = `"${String(url).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$')}"`;
    const r = await wp(session, `eval ${shq(`echo url_to_postid(${phpUrl});`)}`, path);
    if (r.code !== 0) return 0;
    const id = parseInt(r.stdout.trim(), 10);
    return Number.isFinite(id) && id > 0 ? id : 0;
  } catch {
    return 0;
  }
}

export default {
  id: 'wordpress',
  title: 'WordPress (WP-CLI helpers)',
  handles: [],
  async plan() { return []; },
  async apply() { return []; },
};
