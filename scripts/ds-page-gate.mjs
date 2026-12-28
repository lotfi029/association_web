// DS (association_docs#60): every shared part in src/app/ui is shown on /design-system. Fails with the names of the missing
// ones. A part that only works inside another one is listed below with the part that shows it.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app');
const INSIDE = {
  AmsCalendar: 'ams-field (date) and ams-date-range',
  AmsDateInput: 'ams-field (date)',
  AmsDrawerPage: 'renders a record window as a page; needs a real record',
  AmsFitRows: 'ams-list-frame',
  AmsRovingRadio: 'ams-segmented and ams-permission-matrix',
  AmsTableGroup: 'ams-report-shell',
};

const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
const sources = (dir) => files(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts')).map((f) => readFileSync(f, 'utf8'));

const page = sources(join(APP, 'features', 'design-system')).join('\n');
const parts = sources(join(APP, 'ui')).flatMap((t) => [...t.matchAll(/^@(?:Component|Directive)\([\s\S]*?^export class (\w+)/gm)].map((m) => m[1]));
const missing = parts.filter((p) => !(p in INSIDE) && !new RegExp(`\\b${p}\\b`).test(page));
const stale = Object.keys(INSIDE).filter((p) => !parts.includes(p));

if (missing.length || stale.length) {
  if (missing.length) console.error(`ds-page-gate: not shown on /design-system: ${missing.join(', ')}`);
  if (stale.length) console.error(`ds-page-gate: listed as an inner part but gone: ${stale.join(', ')}`);
  process.exit(1);
}
console.log(`ds-page-gate: ok (${parts.length} shared parts)`);
