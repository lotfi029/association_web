#!/usr/bin/env node
// RD2 R0 §0.1: capture BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html (in-memory router: go(route)) at 1440/1100/768/390,
// then open every form it offers ([data-act] buttons, menus included) at 1440 and 390, and the facet states.
// Output: docs/redesign-shots/proto-v2/<width>/<name>.png + docs/redesign-shots/PROTO-V2-INDEX.md
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(new URL('../..', import.meta.url).pathname);
const FILE = `file://${ROOT}/docs/BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html`;
const OUT = `${ROOT}/docs/redesign-shots/proto-v2`;
const WIDTHS = [1440, 1100, 768, 390];
const ROUTES = ['families', 'families/f0/general', 'families/f0/members', 'families/f0/money', 'families/f0/needs',
  'families/f0/housing', 'families/f0/research', 'families/f0/sponsorships', 'families/f0/attachments',
  'families/f0/history', 'waiting', 'sponsors', 'sponsors/s2/sponsorships', 'sponsors/s2/dues', 'sponsors/s2/payments',
  'sponsors/s2/kitchen', 'sponsors/s2/info', 'sponsorships', 'sponsorships/sp41', 'sponsorship-dashboard',
  'ben-settings/gov', 'ben-settings/centers', 'ben-settings/prio', 'ben-settings/tree', 'settings', 'fin-settings'];
const FORM_ROUTES = ['families', 'families/f0/general', 'families/f0/members', 'families/f0/money', 'families/f0/needs',
  'families/f0/housing', 'families/f0/research', 'families/f0/attachments', 'ben-settings/ct', 'ben-settings/tree',
  'sponsors', 'sponsors/s2/info'];
const slug = (s) => s.replaceAll('/', '_');
const index = [];

const browser = await chromium.launch();
async function open(width) {
  const page = await browser.newPage({ viewport: { width, height: width <= 390 ? 844 : 900 }, deviceScaleFactor: 1 });
  await page.goto(FILE);
  await page.waitForFunction(() => typeof go === 'function');
  return page;
}
async function go(page, route) { await page.evaluate((r) => go(r), route); await page.waitForTimeout(150); }
async function shot(page, width, name, note) {
  mkdirSync(`${OUT}/${width}`, { recursive: true });
  await page.screenshot({ path: `${OUT}/${width}/${name}.png`, fullPage: true });
  index.push({ width, name, note });
}

for (const w of WIDTHS) {
  const page = await open(w);
  for (const r of ROUTES) { await go(page, r); await shot(page, w, slug(r), `route ${r}`); }
  // facet states
  await go(page, 'families');
  if (w === 1440) {
    const boxes = page.locator('.facets input[type=checkbox], aside input[type=checkbox]');
    const n = await boxes.count();
    for (let i = 0; i < Math.min(2, n); i++) await boxes.nth(i).check({ force: true }).catch(() => {});
    await shot(page, w, 'families_facets-2', 'families with 2 facets ticked');
  } else {
    const btn = page.getByRole('button', { name: /فلاتر/ }).first();
    if (await btn.count()) { await btn.click().catch(() => {}); await page.waitForTimeout(200); await shot(page, w, 'families_filters-open', 'families «فلاتر» open'); }
  }
  await page.close();
}

for (const w of [1440, 390]) {
  const page = await open(w);
  for (const r of FORM_ROUTES) {
    await go(page, r);
    const acts = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-act]')].map((e) => e.getAttribute('data-act')))]);
    for (const a of acts) {
      if (/^(sp-|pay)/.test(a)) continue; // finance forms are not redesigned
      await go(page, r);
      const clicked = await page.evaluate((act) => { const el = document.querySelector(`[data-act="${act}"]`); if (!el) return false; el.click(); return true; }, a);
      if (!clicked) continue;
      await page.waitForTimeout(250);
      await shot(page, w, `form_${slug(r)}_${a}`, `form ${a} on ${r}`);
      // wizard: the review (last) step, by clicking the last step button if present
      const steps = page.locator('.vstep, [data-step]');
      if ((await steps.count()) > 2) { await steps.last().click({ force: true }).catch(() => {}); await page.waitForTimeout(150); await shot(page, w, `form_${slug(r)}_${a}_last`, `form ${a}: last step`); }
      await page.keyboard.press('Escape').catch(() => {});
    }
  }
  await page.close();
}
await browser.close();

const lines = ['# Prototype v2 screenshots (RD2-R0)', '', 'Captured from `docs/BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html` by `node scripts/rd2/proto-shots.mjs`',
  '(router `go(route)`, sample data and the «معاينة» switcher are prototype-only).', '', '| width | file | what |', '|---|---|---|',
  ...index.map((i) => `| ${i.width} | \`proto-v2/${i.width}/${i.name}.png\` | ${i.note} |`)];
writeFileSync(`${ROOT}/docs/redesign-shots/PROTO-V2-INDEX.md`, lines.join('\n') + '\n');
console.log(`${index.length} shots`);
