// KW0: the 410-route gate for Kitchen V2. API `kitchen-v2` answers 410 on the old kitchen routes listed in
// `src/app/data/kitchen/kv2-baseline.ts` (`removedPrefixes`). This gate fails when any source file under `src/` names one
// (comments included - a stale route in a comment misleads the next reader). It also fails on the old availability and
// season-sponsor report routes, which share a prefix with live ones and are matched as whole patterns.
//
//   node scripts/kv2-route-gate.mjs

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = join(ROOT, 'src/app/data/kitchen/kv2-baseline.ts');
const block = readFileSync(BASELINE, 'utf8').match(/removedPrefixes:\s*\[([\s\S]*?)\]/);
if (!block) {
  console.error('kv2-route-gate: removedPrefixes not found in kv2-baseline.ts');
  process.exit(2);
}
const prefixes = [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const patterns = [
  new RegExp(`(${prefixes.sort((a, b) => b.length - a.length).map(escape).join('|')})(?=[/?'"\`$\\s]|$)`, 'm'),
  /\/api\/kitchen\/meals\/[^'"`\s]*\/availability/,
  /\/api\/kitchen\/reports\/season\/[^'"`\s]*\/sponsor\//,
];

const walk = (dir, acc = []) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc);
    else if (/\.(ts|html)$/.test(name) && path !== BASELINE) acc.push(path);
  }
  return acc;
};

const offenders = walk(join(ROOT, 'src')).filter((file) => {
  const text = readFileSync(file, 'utf8');
  return patterns.some((p) => p.test(text));
});
if (offenders.length) {
  console.error(`kv2-route-gate: ${offenders.length} file(s) name a removed kitchen route:`);
  for (const f of offenders) console.error(`  ${relative(ROOT, f).split('\\').join('/')}`);
  process.exit(1);
}
console.log(`kv2-route-gate: no source file names a removed kitchen route (${prefixes.length} prefixes + 2 patterns).`);
