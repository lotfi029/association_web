// Linux cloud container only. K-R4 (kitchen redesign): the planning week grid
// (planning B) and the kitchen cards (setup A), as Admin, KitchenManager and Cook at 1440 / 1024 / 768 / 390 px:
//   1. no page is wider than the screen; 2. no failed (4xx/5xx) call, no visible GUID, no foreign date, no Latin word;
//   The production board is gone (association_docs#103): «المطبخ» has its own proof, kh.mjs.
//   node e2e/cloud/kr4.mjs [--shots <dir>]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { foreignDates, latinWords, launch, log, login, visibleGuids, visit } from './login.mjs';

const WIDTHS = [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [390, 844],
];
const PAGES = [
  ['week', '/kitchen/planning?tab=schedule'],
  ['kitchens', '/kitchen/setup?tab=kitchens'],
];
const ROLES = ['Admin', 'KitchenManager', 'Cook'];
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const failures = [];
const fail = (msg) => {
  failures.push(msg);
  log(`FAIL ${msg}`);
};

const browser = await launch();
try {
  for (const role of ROLES) {
    const s = await login(browser, role);
    const { page, net } = s;
    for (const [name, path] of PAGES) {
      for (const [w, h] of WIDTHS) {
        await page.setViewportSize({ width: w, height: h });
        const from = net.length;
        await visit(page, path);
        await page.waitForTimeout(400);
        const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        if (sw > cw) fail(`${role} ${name} @${w}: page ${sw}px wider than ${cw}px`);
        const bad = net.slice(from).filter((c) => c.status >= 400);
        if (bad.length) fail(`${role} ${name} @${w}: ${bad.map((c) => `${c.status} ${c.method} ${c.path}`).join(', ')}`);
        const guids = await visibleGuids(page);
        if (guids.length) fail(`${role} ${name} @${w}: GUIDs ${guids.join(', ')}`);
        const dates = await foreignDates(page);
        if (dates.length) fail(`${role} ${name} @${w}: dates ${dates.join(', ')}`);
        const latin = await latinWords(page, '#main');
        if (latin.length) fail(`${role} ${name} @${w}: Latin ${latin.join(', ')}`);
        if (SHOTS) await page.screenshot({ path: join(SHOTS, `${role}-${name}-${w}.png`), fullPage: true });
      }
    }

    await s.context.close();
  }
} finally {
  await browser.close();
}
log(failures.length ? `kr4: ${failures.length} failure(s)` : 'kr4: all checks passed');
process.exit(failures.length ? 1 : 0);
