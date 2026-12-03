// Linux cloud container only. KH (option ز): the kitchen home «اللوحة» and the operational board, as Admin, KitchenManager
// and Cook at 1440 / 1024 / 768 / 390 px:
//   1. no page is wider than the screen; 2. no failed (4xx/5xx) call, no visible GUID, no foreign date, no Latin word;
//   3. the home shows its tiles and «بانتظار قرارك»; 4. a decision's first action opens a window or another page;
//   5. at 390 px at most three decisions show until «عرض الباقي».
//   node e2e/cloud/kh.mjs [--shots <dir>]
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
  ['home', '/kitchen'],
  ['board', '/kitchen?tab=board'],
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
        await page.waitForTimeout(600);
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
        if (name === 'home') {
          if (!(await page.getByTestId('home-tiles').count())) fail(`${role} home @${w}: no tiles`);
          if (!(await page.getByTestId('home-decisions').count())) fail(`${role} home @${w}: no decisions column`);
          if (w === 390) {
            const shown = await page.locator('[data-testid="home-decision"]:visible').count();
            if (shown > 3) fail(`${role} home @390: ${shown} decisions visible before «عرض الباقي»`);
          }
        }
        if (SHOTS) await page.screenshot({ path: join(SHOTS, `${role}-${name}-${w}.png`), fullPage: true });
      }
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await visit(page, '/kitchen');
    await page.waitForTimeout(600);
    const decisions = await page.getByTestId('home-decision').count();
    const first = page.getByTestId('home-decision').first().locator('ams-button button').first();
    if (decisions && (await first.count())) {
      const label = (await first.innerText()).trim();
      const url = page.url();
      if (label !== 'تأجيل للغد' && !label.startsWith('نسخ') && label !== 'طلب تمويل') {
        await first.click();
        await page.waitForTimeout(1000);
        const opened = (await page.locator('[role="dialog"]').count()) > 0 || page.url() !== url;
        if (!opened) fail(`${role}: «${label}» opened nothing`);
        if (SHOTS) await page.screenshot({ path: join(SHOTS, `${role}-decision-action.png`) });
      }
    }
    log(`${role}: ${decisions} decision(s)`);

    await s.context.close();
  }
} finally {
  await browser.close();
}
log(failures.length ? `kh: ${failures.length} failure(s)` : 'kh: all checks passed');
process.exit(failures.length ? 1 : 0);
