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
console.log(`[check-terms] ${keys.length} keys, ${bad} unused; ${hits.length} old-term hits`);
process.exit(bad || hits.length ? 1 : 0);
