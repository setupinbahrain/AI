// node scripts/syntax-check.js — runs `node --check` over every .js source file.
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['server.js', 'src', 'scripts', 'public'];
const files = [];
function walk(p) {
  const st = statSync(p, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isDirectory()) for (const f of readdirSync(p)) walk(join(p, f));
  else if (p.endsWith('.js')) files.push(p);
}
roots.forEach(walk);
let failed = 0;
for (const f of files) {
  try {
    execFileSync('node', ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    failed++;
    console.error(`SYNTAX FAIL ${f}\n${e.stderr}`);
  }
}
console.log(`${files.length - failed}/${files.length} files pass syntax check`);
process.exit(failed ? 1 : 0);
