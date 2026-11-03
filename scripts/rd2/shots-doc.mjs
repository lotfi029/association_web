#!/usr/bin/env node
// RD2-Z: docs/REDESIGN-V2-SHOTS.md - prototype v2 next to the result, per page and width (Z.4). Links only the files
// that exist; a missing one reads «—».
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../../', import.meta.url).pathname;
const shots = 'docs/redesign-shots';
const PAIRS = [
  ['قائمة المستفيدين', 'families', 'beneficiaries'],
  ['المستفيد — البيانات العامة', 'families_f0_general', 'family-general'],
  ['المستفيد — أفراد الأسرة', 'families_f0_members', 'family-members'],
  ['المستفيد — الدخل والمصروفات', 'families_f0_money', 'family-money'],
  ['المستفيد — الاحتياجات', 'families_f0_needs', 'family-needs'],
  ['المستفيد — السكن', 'families_f0_housing', 'family-housing'],
  ['المستفيد — رأي الباحث', 'families_f0_research', 'family-research'],
  ['المستفيد — الكفالات', 'families_f0_sponsorships', 'family-sponsorships'],
  ['المستفيد — المرفقات', 'families_f0_attachments', 'family-attachments'],
  ['المستفيد — السجل', 'families_f0_history', 'family-history'],
  ['قائمة الانتظار', 'waiting', 'waiting'],
  ['الكفلاء والمتبرعون', 'sponsors', 'sponsors'],
  ['الكافل — الكفالات', 'sponsors_s2_sponsorships', 'sponsor-sponsorships'],
  ['الكافل — المستحقات', 'sponsors_s2_dues', 'sponsor-dues'],
  ['الكافل — المدفوعات', 'sponsors_s2_payments', 'sponsor-payments'],
  ['الكافل — رعاية المطبخ', 'sponsors_s2_kitchen', 'sponsor-kitchen'],
  ['الكافل — البيانات والإعدادات', 'sponsors_s2_info', 'sponsor-info'],
  ['الكفالات (الحسابات)', 'sponsorships', 'sponsorships'],
  ['لوحة الكفالات', 'sponsorship-dashboard', 'sponsorship-dashboard'],
  ['إعدادات الوحدة — المحافظات', 'ben-settings_gov', 'ben-settings-gov'],
  ['إعدادات الوحدة — شجرة الاحتياجات', 'ben-settings_tree', 'ben-settings-tree'],
];
const cell = (path) => (existsSync(root + path) ? `![](${path.replace('docs/', '')})` : '—');
let sweep = [];
try { sweep = JSON.parse(readFileSync(root + `${shots}/after/sweep.json`, 'utf8')); } catch { /* none yet */ }
const fit = (name, w) => {
  const r = sweep.find((x) => x.name === name && x.width === w);
  return r ? (r.ok ? `${r.scrollWidth}/${r.innerWidth} ✓` : `${r.scrollWidth}/${r.innerWidth} ✗`) : '—';
};
const out = ['# Redesign v2 — prototype next to the result', '',
  'Left: the prototype v2 (`docs/BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html`, captured in R0). Right: the result after R1–R6 (dev data, `node e2e/cloud/rd2-shots.mjs after`). The last column is the responsive sweep (document scrollWidth / window width).', ''];
for (const w of [1440, 1100, 768, 390]) {
  out.push(`## ${w}px`, '', '| page | prototype v2 | result | sweep |', '|---|---|---|---|');
  for (const [label, proto, after] of PAIRS) out.push(`| ${label} | ${cell(`${shots}/proto-v2/${w}/${proto}.png`)} | ${cell(`${shots}/after/${w}/${after}.png`)} | ${fit(after, w)} |`);
  out.push('');
}
writeFileSync(root + 'docs/REDESIGN-V2-SHOTS.md', out.join('\n'));
console.log(`docs/REDESIGN-V2-SHOTS.md: ${PAIRS.length} pages × 4 widths; sweep rows ${sweep.length}`);
