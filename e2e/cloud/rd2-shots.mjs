// Linux cloud container only. RD2 (redesign v2): screenshots + the responsive sweep (scrollWidth ≤ innerWidth) of every
// in-scope page at 390 / 768 / 1100 / 1440, as Admin through the real /login. Read-only.
//   node e2e/cloud/rd2-shots.mjs before|after
// Output: docs/redesign-shots/<phase>/<width>/<name>.png and docs/redesign-shots/<phase>/sweep.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, log, login, visit } from './login.mjs';

const phase = process.argv[2] ?? 'before';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'redesign-shots', phase);
const BEFORE = [
  ['families', '/families'], ['waiting', '/families?tab=waiting'], ['suppliers', '/suppliers'],
  ['sponsorships', '/finance/sponsorships?tab=sponsorships'], ['sponsorship-dashboard', '/finance/sponsorships?tab=dashboard'],
  ['settings-ben-lookups', '/beneficiaries/settings/gov'], ['settings-finance', '/settings?s=finance'],
];
const AFTER = [
  ['beneficiaries', '/beneficiaries'], ['waiting', '/beneficiaries/waiting'], ['sponsors', '/sponsors'],
  ['sponsorships', '/finance/sponsorships?tab=sponsorships'], ['sponsorship-dashboard', '/finance/sponsorships?tab=dashboard'],
  ['ben-settings-gov', '/beneficiaries/settings/gov'], ['ben-settings-tree', '/beneficiaries/settings/tree'],
  ['settings-hub', '/settings'], ['settings-finance', '/settings?s=finance'],
];
const FAMILY_TABS_BEFORE = ['info', 'members', 'needs', 'money', 'housing', 'research', 'fin', 'dst', 'att', 'hist'];
const FAMILY_TABS_AFTER = ['general', 'members', 'money', 'needs', 'housing', 'research', 'sponsorships', 'distributions', 'attachments', 'history'];

const browser = await launch();
const results = [];
async function sweep(page, name) {
  for (const width of [390, 768, 1100, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.waitForTimeout(400);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    mkdirSync(join(OUT, String(width)), { recursive: true });
    await page.screenshot({ path: join(OUT, String(width), `${name}.png`), fullPage: true });
    results.push({ name, width, scrollWidth: m.sw, innerWidth: m.iw, ok: m.sw <= m.iw });
    log(`${m.sw <= m.iw ? 'ok  ' : 'FAIL'} ${name} @${width}: ${m.sw}/${m.iw}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}
try {
  const s = await login(browser, 'Admin');
  const pages = phase === 'before' ? BEFORE : AFTER;
  for (const [name, path] of pages) { await visit(s.page, path); await sweep(s.page, name); }
  // one family: the first row of the list
  const listPath = phase === 'before' ? '/families' : '/beneficiaries';
  const [res] = await Promise.all([s.page.waitForResponse((r) => r.url().includes('/api/families?')), visit(s.page, listPath)]);
  const rows = await res.json();
  const id = rows[0]?.id;
  if (id) {
    for (const t of phase === 'before' ? FAMILY_TABS_BEFORE : FAMILY_TABS_AFTER) {
      await visit(s.page, phase === 'before' ? `/families/${id}?section=${t}` : `/beneficiaries/${id}/${t}`);
      await sweep(s.page, `family-${t}`);
    }
  }
  if (phase !== 'before') {
    // the sponsor with the most sponsorships, every tab of its page
    const [sres] = await Promise.all([s.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/finance/sponsors'), visit(s.page, '/sponsors')]);
    const sid = (await sres.json())[0]?.id;
    if (sid) {
      for (const t of ['sponsorships', 'dues', 'payments', 'kitchen', 'info', 'history']) {
        await visit(s.page, `/sponsors/${sid}/${t}`);
        await sweep(s.page, `sponsor-${t}`);
      }
    }
  }
  await s.context.close();
} finally {
  await browser.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'sweep.json'), JSON.stringify(results, null, 2));
  const bad = results.filter((r) => !r.ok);
  log(`${results.length} shots, ${bad.length} overflowing`);
}
