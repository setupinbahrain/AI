// Merged 752-check registry. Each engineerN.js is authored from
// docs/checklist/engineerN.md and MUST contain every numbered check.
import e1 from './engineer1.js';
import e2 from './engineer2.js';
import e3 from './engineer3.js';
import e4 from './engineer4.js';
import e5 from './engineer5.js';
import e6 from './engineer6.js';

export const ENGINEER_NAMES = {
  1: 'Classic Organic SEO',
  2: 'Local, International, E-commerce, Enterprise',
  3: 'The AI Answer Layer (AEO / GEO)',
  4: 'Non-Google Surfaces',
  5: 'Measurement and Infrastructure',
  6: 'Digital PR, Entity, Brand, CRO, Reputation',
};

export const ENGINEER_RANGES = {
  1: [1, 143],
  2: [144, 316],
  3: [317, 424],
  4: [425, 517],
  5: [518, 639],
  6: [640, 752],
};

const VALID_PRIORITIES = new Set(['P0', 'P1', 'P2']);
const VALID_DETECTION = new Set(['auto', 'assisted', 'manual']);
const VALID_SCOPE = new Set(['site', 'page']);
const VALID_FLAGS = new Set(['LP', 'AI']);
const VALID_AUTOFIX = new Set([
  'robots', 'sitemap', 'redirects', 'headers', 'meta', 'schema', 'content',
  'images', 'performance', 'hreflang', 'llms', 'nap', 'wordpress',
]);

export function validateRegistry(list) {
  const errors = [];
  const seen = new Set();
  for (const c of list) {
    const where = `check ${c && c.id}`;
    if (!Number.isInteger(c.id) || c.id < 1 || c.id > 752) errors.push(`${where}: bad id`);
    if (seen.has(c.id)) errors.push(`${where}: duplicate id`);
    seen.add(c.id);
    const [lo, hi] = ENGINEER_RANGES[c.engineer] || [];
    if (!lo || c.id < lo || c.id > hi) errors.push(`${where}: engineer ${c.engineer} does not own this id range`);
    if (!VALID_PRIORITIES.has(c.priority)) errors.push(`${where}: bad priority ${c.priority}`);
    if (!Array.isArray(c.flags) || c.flags.some((f) => !VALID_FLAGS.has(f))) errors.push(`${where}: bad flags`);
    if (!c.title || typeof c.title !== 'string') errors.push(`${where}: missing title`);
    for (const f of ['requirement', 'howToCheck', 'issue', 'fix']) {
      if (!c[f] || typeof c[f] !== 'string' || c[f].length < 10) errors.push(`${where}: missing/short ${f}`);
    }
    if (!c.section || typeof c.section !== 'string' || c.section.length < 2) errors.push(`${where}: missing section`);
    if (!VALID_DETECTION.has(c.detection)) errors.push(`${where}: bad detection ${c.detection}`);
    if (!VALID_SCOPE.has(c.scope)) errors.push(`${where}: bad scope ${c.scope}`);
    if (c.autoFix !== null && !VALID_AUTOFIX.has(c.autoFix)) errors.push(`${where}: bad autoFix ${c.autoFix}`);
  }
  for (let i = 1; i <= 752; i++) if (!seen.has(i)) errors.push(`missing check ${i}`);
  return errors;
}

export const registry = [...e1, ...e2, ...e3, ...e4, ...e5, ...e6].sort((a, b) => a.id - b.id);
export const registryById = new Map(registry.map((c) => [c.id, c]));
export default registry;
