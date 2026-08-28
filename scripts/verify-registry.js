// Validates the merged registry: all 752 ids present, unique, well-formed.
import { registry, validateRegistry } from '../src/registry/index.js';

const errors = validateRegistry(registry);
if (errors.length) {
  console.error(`REGISTRY INVALID — ${errors.length} error(s):`);
  for (const e of errors.slice(0, 100)) console.error(' -', e);
  process.exit(1);
}
const byDetection = { auto: 0, assisted: 0, manual: 0 };
const byPriority = { P0: 0, P1: 0, P2: 0 };
let fixable = 0;
for (const c of registry) {
  byDetection[c.detection]++;
  byPriority[c.priority]++;
  if (c.autoFix) fixable++;
}
console.log(`REGISTRY OK: ${registry.length} checks`);
console.log('detection:', byDetection, 'priority:', byPriority, 'autoFixable:', fixable);
