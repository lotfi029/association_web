// NWF N5: the need-line gate. API NWF N1 replaced need lines with needs (one item with a type); the old routes
// (`/need-lines`, `/lendings/need-links`) answer 410 and every `needLineId` field is gone from the bodies. This gate fails
// when any source file under `src/` names one (comments included - a stale route in a comment misleads the next reader).
//
//   node scripts/nwf-route-gate.mjs

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const patterns = [/\/need-lines\b/, /\/need-links\b/, /\bneedLineId\b/, /\bNeedLineLendingLink\b/];

const walk = (dir, acc = []) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc);
    else if (/\.(ts|html)$/.test(name)) acc.push(path);
  }
  return acc;
};

const offenders = walk(join(ROOT, 'src')).filter((file) => {
  const text = readFileSync(file, 'utf8');
  return patterns.some((p) => p.test(text));
});
if (offenders.length) {
  console.error(`nwf-route-gate: ${offenders.length} file(s) name a removed need-line route or field:`);
  for (const f of offenders) console.error(`  ${relative(ROOT, f).split('\\').join('/')}`);
  process.exit(1);
}
console.log(`nwf-route-gate: no source file names a removed need-line route or field (${patterns.length} patterns).`);
