// INV3-W0: the removed-route gate. API V3 (association_api `inv-v3`) removed the INV2 inventory routes listed in
// `src/app/data/inventory/inv3-baseline.ts` (`removedPrefixes`). This gate fails when a source file under `src/` names one
// of them, unless the file is on `scripts/inv3-route-offenders.txt` (the files W1–W6 still have to rewrite). It also fails
// when a listed file no longer names one, so the list only ever shrinks; W6 ends with it empty.
//
//   node scripts/inv3-route-gate.mjs            exit 1 on a new caller or a stale list entry
//   node scripts/inv3-route-gate.mjs --list     print every file that names a removed route (to rebuild the list)
//
// A prefix matches only on a path boundary: `/api/inventory/stock` matches `/api/inventory/stock`, `/stock/…`, `/stock?`
// and a quote or template end, never `/api/inventory/stock-issues` (a V3 route).

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = join(ROOT, 'src/app/data/inventory/inv3-baseline.ts');
const LIST = join(ROOT, 'scripts/inv3-route-offenders.txt');

const block = readFileSync(BASELINE, 'utf8').match(/removedPrefixes:\s*\[([\s\S]*?)\]/);
if (!block) {
  console.error('inv3-route-gate: removedPrefixes not found in inv3-baseline.ts');
  process.exit(2);
}
const prefixes = [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Longest first, so `/stock-entries` is reported as itself rather than as `/stock`.
const pattern = new RegExp(`(${prefixes.sort((a, b) => b.length - a.length).map(escape).join('|')})(?=[/?'"\`$]|$)`, 'm');

const walk = (dir, acc = []) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc);
    else if (/\.(ts|html)$/.test(name) && path !== BASELINE) acc.push(path);
  }
  return acc;
};

const callers = walk(join(ROOT, 'src'))
  .filter((file) => pattern.test(readFileSync(file, 'utf8')))
  .map((file) => relative(ROOT, file).split('\\').join('/'))
  .sort();

if (process.argv.includes('--list')) {
  console.log(callers.join('\n'));
  process.exit(0);
}

const listed = readFileSync(LIST, 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));
const fresh = callers.filter((f) => !listed.includes(f));
const stale = listed.filter((f) => !callers.includes(f));

for (const f of fresh) console.error(`inv3-route-gate: ${f} calls a route API V3 removed (see inv3-baseline.ts removedPrefixes)`);
for (const f of stale) console.error(`inv3-route-gate: ${f} no longer calls a removed route — delete it from scripts/inv3-route-offenders.txt`);
if (fresh.length || stale.length) process.exit(1);
console.log(`inv3-route-gate: ok (${callers.length} listed file(s) still to rewrite, ${prefixes.length} removed prefixes)`);
