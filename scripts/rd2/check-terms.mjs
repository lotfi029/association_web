#!/usr/bin/env node
// RD2 (A5): every key of core/terms/terms.ts is used somewhere in src/ (TERMS.<key>), and the v2 terms gate:
// rg "رب الأسرة|الأسر والمستفيدون|تسجيل أسرة" src = 0 outside terms.ts comments and the legacy redirects. Exit 1 on either.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const root = new URL('../../', import.meta.url).pathname;
const terms = readFileSync(root + 'src/app/core/terms/terms.ts', 'utf8');
const keys = [...terms.matchAll(/^\s{2}(\w+): '/gm)].map((m) => m[1]);
const rg = (args) => { try { return execFileSync('rg', args, { cwd: root, encoding: 'utf8' }); } catch (e) { return e.stdout ?? ''; } };
let bad = 0;
// A key is used as `TERMS.key` (code) or `T.key` (a template's `protected readonly T = TERMS`), anywhere - terms.ts's
// own helpers (householdStatusLabel) included, its specs excluded.
for (const k of keys) {
  if (!rg(['-l', `(TERMS|\\bT)\\.${k}\\b`, 'src', '--glob', '!*.spec.ts']).trim()) { console.log(`[check-terms] unused key: ${k}`); bad++; }
}
const hits = rg(['-n', 'رب الأسرة|الأسر والمستفيدون|تسجيل أسرة', 'src', '--glob', '!*.spec.ts']).split('\n').filter(Boolean)
  .filter((l) => !l.startsWith('src/app/core/terms/terms.ts') && !l.startsWith('src/app/core/router/legacy-map.ts'));
for (const h of hits) console.log(`[check-terms] old term: ${h}`);
// SPM F4: the API's enum label twins (when the API repo sits next to this one) - NeedTarget is «المستفيد» / «فرد», the
// relation is «العائل»; the web twin NEED_TARGET_LABELS is checked too.
const apiRoot = process.env.AMS_API_DIR ?? root + '../association_api/';
const twins = [
  [apiRoot + 'src/Modules/Beneficiaries/Beneficiaries.Domain/Needs/NeedEnums.cs', /NeedTarget\.(Family|Beneficiary) => "(الأسرة|مستفيد)"/],
  [apiRoot + 'src/Modules/Beneficiaries/Beneficiaries.Domain/FamilyEnums.cs', /رب الأسرة/],
  [root + 'src/app/data/beneficiaries/models/need.model.ts', /(Family|Beneficiary): '(الأسرة|مستفيد)'/],
];
let twinHits = 0;
for (const [file, re] of twins) {
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch { console.log(`[check-terms] skipped (not found): ${file}`); continue; }
  if (re.test(text)) { console.log(`[check-terms] old term in ${file}`); twinHits++; }
}
console.log(`[check-terms] ${keys.length} keys, ${bad} unused; ${hits.length} old-term hits; ${twinHits} enum-label twin hits`);
process.exit(bad || hits.length || twinHits ? 1 : 0);
