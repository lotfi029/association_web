// Linux cloud container only. WT (the white ERP theme): every nav page as Admin at 1440 / 1024 / 768 / 390 px -
//   1. no page is wider than the screen (scrollWidth ≤ clientWidth);
//   2. every button's label sits in the middle of the button (the label's box centre within 3 px of the button's).
// Sidebar / menu / list rows are left out: their text starts at the edge by design. Read-only.
//   node e2e/cloud/wt.mjs [--shots <dir>]
import { mkdirSync } from 'node:fs';
import { collectNav, launch, log, login, visit } from './login.mjs';

const WIDTHS = [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [390, 844],
];
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

/** In the page: the buttons whose label is off-centre, and the page overflow. */
function audit() {
  // Start-aligned by design: the sidebar and its flyout, menus, list rows, the settings side list (.hside), role cards.
  const skip = '.sb, [role="menu"], [role="listbox"], .sb__flyout, ams-entity-picker, tr, .ams-field, label, .hside, .hside__item, .roles-list, .rcard';
  const offenders = [];
  for (const el of document.querySelectorAll('button, a.ams-btn, [role="button"]')) {
    if (el.closest(skip)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 16 || getComputedStyle(el).visibility === 'hidden') continue;
    const text = (el.innerText || '').trim();
    if (!text) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const t = range.getBoundingClientRect();
    if (!t.width) continue;
    const cs = getComputedStyle(el);
    const left = r.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
    const right = r.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
    const room = right - left - t.width;
    const off = (t.left + t.right) / 2 - (left + right) / 2;
    if (room > 6 && Math.abs(off) > 3) {
      offenders.push({ text: text.slice(0, 40), cls: (el.className || '').toString().slice(0, 60), off: Math.round(off), w: Math.round(r.width) });
    }
  }
  const de = document.documentElement;
  return { offenders, scrollWidth: de.scrollWidth, clientWidth: de.clientWidth };
}

const browser = await launch();
const failures = [];
try {
  const s = await login(browser, 'Admin');
  const nav = await collectNav(s.page);
  const paths = [...new Set(Object.values(nav.hrefs))].filter((p) => p && p.startsWith('/'));
  log(`${paths.length} pages`);
  await s.context.close();
  for (const [w, h] of WIDTHS) {
    const v = await login(browser, 'Admin', { viewport: { width: w, height: h } });
    for (const path of paths) {
      await visit(v.page, path);
      const a = await v.page.evaluate(audit);
      const over = a.scrollWidth > a.clientWidth + 1;
      if (over) failures.push(`@${w} ${path}: page ${a.scrollWidth}px wide on a ${a.clientWidth}px screen`);
      for (const o of a.offenders) failures.push(`@${w} ${path}: «${o.text}» off by ${o.off}px (${o.cls}, ${o.w}px)`);
      if (SHOTS) await v.page.screenshot({ path: `${SHOTS}/${w}${path.replaceAll('/', '_')}.png` });
    }
    log(`@${w}: done`);
    await v.context.close();
  }
} finally {
  await browser.close();
}
log(`wt: ${failures.length} findings`);
for (const f of failures) log(`  - ${f}`);
if (failures.length) process.exitCode = 1;
