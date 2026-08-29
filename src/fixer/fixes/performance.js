// Performance fixes (check 56): enable gzip compression and long-lived
// immutable Cache-Control for content-hashed static assets.
// Uses the shared configtest+reload discipline from redirects.js.

import { applyConfigAction, upsertMarkerBlock } from './redirects.js';

function pickDocroot(stack) {
  if (stack && stack.cms === 'wordpress' && stack.wpPath) return stack.wpPath;
  return (stack && stack.docroots && stack.docroots[0] && stack.docroots[0].path) || '/var/www/html';
}

const NGINX_PERF_CONF = `# Managed by Local Pack Auditor (seo-performance). Safe to delete.

# --- Compression (gzip; enable brotli via the ngx_brotli module if available) ---
gzip on;
gzip_comp_level 5;
gzip_min_length 1024;
gzip_proxied any;
gzip_vary on;
gzip_types
    text/plain
    text/css
    text/xml
    application/json
    application/javascript
    application/xml
    application/xml+rss
    application/rss+xml
    image/svg+xml
    font/ttf
    font/otf
    application/vnd.ms-fontobject
    application/x-font-ttf;

# --- Immutable caching for content-hashed static assets ---
# Matches filenames carrying a >=8-char hex hash, e.g. app.3f9d2c1a.js
map $request_uri $seo_cache_control {
    default "";
    "~*\\.[0-9a-f]{8,}\\.(css|js|woff2?|png|jpe?g|gif|svg|webp|avif)(\\?|$)" "public, max-age=31536000, immutable";
}
# add_header is skipped when the value is empty, so this only fires on hashed assets.
add_header Cache-Control $seo_cache_control;
`;

const APACHE_PERF_BLOCK = `<IfModule mod_deflate.c>
AddOutputFilterByType DEFLATE text/html text/plain text/css text/xml application/json application/javascript application/xml application/rss+xml image/svg+xml font/ttf font/otf application/vnd.ms-fontobject
</IfModule>
<IfModule mod_headers.c>
# Immutable caching for content-hashed static assets (e.g. app.3f9d2c1a.js)
<FilesMatch "\\.[0-9a-f]{8,}\\.(css|js|woff2?|png|jpe?g|gif|svg|webp|avif)$">
Header set Cache-Control "public, max-age=31536000, immutable"
</FilesMatch>
</IfModule>`;

export default {
  id: 'performance',
  title: 'Enable compression and immutable asset caching',
  handles: [56],

  async plan({ findings, stack, session }) {
    const ids = new Set((findings || []).map((f) => f.id));
    const web = stack && stack.webserver;
    const actions = [];
    if (!ids.size) return actions;

    if (web === 'nginx') {
      const file = '/etc/nginx/conf.d/seo-performance.conf';
      let before = null;
      try { before = await session.readFile(file); } catch { before = null; }
      actions.push({
        actionId: 'compression-caching',
        checkIds: [...ids],
        description: `Enable gzip (level 5, text/asset types) and "Cache-Control: public, max-age=31536000, immutable" for hash-named static assets via ${file}. nginx -t runs before reload; reverted on failure. Brotli needs the ngx_brotli module and is not enabled automatically.`,
        risk: 'medium',
        file,
        newContent: NGINX_PERF_CONF,
        preview: { file, before: before == null ? '(new file)' : before, after: NGINX_PERF_CONF },
      });
    } else if (web === 'apache') {
      const docroot = pickDocroot(stack);
      const file = `${docroot}/.htaccess`;
      let before = null;
      try { before = await session.readFile(file); } catch { before = null; }
      const after = upsertMarkerBlock(before, 'performance', APACHE_PERF_BLOCK);
      actions.push({
        actionId: 'compression-caching',
        checkIds: [...ids],
        description: `Enable mod_deflate compression and immutable Cache-Control for hash-named static assets via ${file}. Config is validated after writing; reverted on failure.`,
        risk: 'medium',
        file,
        newContent: after,
        preview: { file, before: before == null ? '(new file)' : before, after },
      });
    } else {
      return (findings || []).map((f) => ({
        skipped: true,
        checkId: f.id,
        reason: `Automatic compression/caching config is only supported on nginx/apache (detected: ${web || 'unknown'})`,
      }));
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
