// All whitelisted fix modules, keyed by autoFix vocabulary id.
// ONLY modules in this map can ever run — this is the fixer whitelist.

import robots from './robots.js';
import redirects from './redirects.js';
import headers from './headers.js';
import meta from './meta.js';
import schema from './schema.js';
import sitemap from './sitemap.js';
import performance from './performance.js';
import images from './images.js';
import nap from './nap.js';
import llms from './llms.js';
import hreflang from './hreflang.js';
import content from './content.js';
import wordpress from './wordpress.js';

export const fixModules = {
  robots,
  redirects,
  headers,
  meta,
  schema,
  sitemap,
  performance,
  images,
  nap,
  llms,
  hreflang,
  content,
  wordpress,
};
