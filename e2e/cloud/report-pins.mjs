// «المثبّتة» of «التقارير» live proof (association_docs#74): the reports a person pins, kept on the server, as Admin (every
// module) and as the inventory manager (one module; a storekeeper has no reports page), through the real /login.
//   1. Nothing pinned: no «المثبّتة». The pin button of a card pins it from the module view and from a search result.
//   2. A search hides «المثبّتة»; a pinned card names its module and opens its report.
//   3. Another device shows the same pins. A refused save puts the pin back and says so.
//   4. A pinned report the role may not run is not shown, and stays saved (inventory manager).
//   5. Unpinning inside «المثبّتة» moves the focus to the next pin, and after the last one to the search.
//   6. With a mouse a pin button shows on hover and on focus; on a touch phone every one shows, at least 44px.
// Writes only the two users' own `reportPins`, put back as they were in a `finally`.
//   node e2e/cloud/report-pins.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('report-pins');
const PREFERENCES = '/api/employees/me/preferences';
const NOT_SAVED = 'لم يُحفظ تغيير المثبّتة، فعادت كما كانت.';
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const savedPins = async (role) => (await must(role, 'GET', PREFERENCES)).reportPins;
const savePins = (role, ids) => must(role, 'PUT', `${PREFERENCES}/reportPins`, { ids });

const PINS = '[data-testid="report-pins"]';
const shownPins = (page) => page.$$eval(`${PINS} [data-pinned-report]`, (els) => els.map((e) => e.getAttribute('data-pinned-report')));
const pinModules = (page) => page.$$eval(`${PINS} [data-pinned-report] .rcat__desc`, (els) => els.map((e) => e.textContent.trim()));
const cardPin = (page, report) => page.locator(`.rcat__box:has([data-report="${report}"]) ams-pin-button button`);
const listPin = (page, id) => page.locator(`${PINS} .rcat__box:has([data-pinned-report="${id}"]) ams-pin-button button`);
const isPut = (r) => r.url().endsWith(`${PREFERENCES}/reportPins`) && r.request().method() === 'PUT';
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/report-pins-${s.role}-${name}.png` }) : null);
const opacity = (locator) => locator.evaluate((e) => getComputedStyle(e).opacity);

async function open(page, path = '/reports') {
  await visit(page, path);
  await page.locator('.hub--catalog[data-catalog-ready]').waitFor({ timeout: 15000 });
}

/** Presses a pin button and waits for the answer to the save. */
async function press(page, button, act = 'click') {
  await Promise.all([page.waitForResponse(isPut), button[act]()]);
  await page.waitForTimeout(100);
}

async function search(page, text) {
  await page.getByTestId('report-search').fill(text);
  await page.waitForTimeout(200);
}

/** `first` is pinned from its module's view, `second` from a search result. */
async function desk(browser, role, [first, second]) {
  const ids = [first.id, second.id];
  await savePins(role, []);
  const s = await login(browser, role);
  const { page } = s;
  await open(page, `/reports?m=${first.module}`);
  proof.check(`${role}: nothing pinned, no «المثبّتة»`, (await page.locator(PINS).count()) === 0, '');

  const button = cardPin(page, first.report);
  await page.mouse.move(0, 0);
  const rest = await opacity(button);
  await page.locator(`[data-report="${first.report}"]`).hover();
  const hovered = await opacity(button);
  await page.mouse.move(0, 0);
  await button.focus();
  proof.check(`${role}: with a mouse the button waits for the hover or the focus`, rest === '0' && hovered === '1' && (await opacity(button)) === '1', `${rest} ${hovered}`);

  await press(page, button);
  proof.check(`${role}: a card's button pins its report`, eq(await shownPins(page), [first.id]) && (await button.getAttribute('aria-pressed')) === 'true', (await shownPins(page)).join(', '));
  await search(page, second.search);
  proof.check(`${role}: a search hides «المثبّتة»`, (await page.locator(PINS).count()) === 0, '');
  await press(page, cardPin(page, second.report));
  await search(page, '');
  proof.check(`${role}: a report pinned from a result is there after the search, each with its module`, eq(await shownPins(page), ids) && eq(await pinModules(page), [first.name, second.name]), (await pinModules(page)).join(' | '));
  proof.check(`${role}: the server has both`, eq(await savedPins(role), ids), (await savedPins(role)).join(', '));
  const latin = await latinWords(page, 'main');
  proof.check(`${role}: Arabic only`, latin.length === 0, latin.join(' '));
  await shot(s, 'desktop');
  await proof.axe(s, '/reports (reports pinned)');
  await proof.sweep(s, `report-pins-${role}`, {});

  const other = await login(browser, role);
  await open(other.page);
  proof.check(`${role}: another device shows the same pins`, eq(await shownPins(other.page), ids), (await shownPins(other.page)).join(', '));
  await other.context.close();

  await page.route(`**${PREFERENCES}/reportPins`, (route) => route.abort());
  await listPin(page, first.id).click();
  await page.locator('ams-toast').getByText(NOT_SAVED).waitFor({ timeout: 10000 });
  proof.check(`${role}: a failed save says so and puts the pin back`, eq(await shownPins(page), ids), (await shownPins(page)).join(', '));
  await page.unroute(`**${PREFERENCES}/reportPins`);

  await press(page, listPin(page, first.id));
  proof.check(`${role}: unpinned from «المثبّتة», the focus on the next pin`, eq(await shownPins(page), [second.id]) && (await listPin(page, second.id).evaluate((e) => e === document.activeElement)), (await shownPins(page)).join(', '));
  await press(page, listPin(page, second.id));
  proof.check(`${role}: after the last one «المثبّتة» goes and the search has the focus`, (await page.locator(PINS).count()) === 0 && (await page.getByTestId('report-search').evaluate((e) => e === document.activeElement)) && eq(await savedPins(role), []), '');
  await proof.step(s, 'pinned reports on a desktop', { expectUrl: '/reports' });

  await savePins(role, [first.id]);
  await open(page);
  await page.locator(`[data-pinned-report="${first.id}"]`).click();
  await page.locator('.hub--report').waitFor({ timeout: 15000 });
  const at = new URL(page.url()).searchParams;
  proof.check(`${role}: a pinned card opens its report`, at.get('m') === first.module && at.get('r') === first.report, page.url());
  await page.waitForLoadState('networkidle');
  await proof.step(s, 'a pinned report opened', { expectUrl: '/reports' });
  await s.context.close();
}

async function lost(browser, role, own, refused) {
  await savePins(role, [refused, own]);
  const s = await login(browser, role);
  await open(s.page);
  proof.check(`${role}: a pinned report the role may not run is not shown, and stays saved`, eq(await shownPins(s.page), [own]) && eq(await savedPins(role), [refused, own]), (await shownPins(s.page)).join(', '));
  await proof.step(s, 'a lost report', { expectUrl: '/reports' });
  await s.context.close();
}

async function phone(browser, role, [first, second]) {
  await savePins(role, [first.id]);
  const s = await login(browser, role, { viewport: { width: 390, height: 844 }, touch: true });
  const { page } = s;
  await open(page, `/reports?m=${second.module}`);
  const buttons = await page.$$eval('app-report-catalog ams-pin-button button', (els) =>
    els.map((e) => ({ seen: getComputedStyle(e).opacity === '1', w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height })),
  );
  const cards = await page.locator('.rcat__box').count();
  proof.check(`${role}: phone: every card has its pin button, visible and at least 44px`, buttons.length > 1 && buttons.length === cards && buttons.every((b) => b.seen && b.w >= 44 && b.h >= 44), JSON.stringify(buttons));
  await press(page, cardPin(page, second.report), 'tap');
  proof.check(`${role}: phone: a tap pins`, eq(await shownPins(page), [first.id, second.id]), (await shownPins(page)).join(', '));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${role}: phone: no sideways scroll`, wide <= 0, `${wide}px`);
  await shot(s, 'phone');
  await proof.axe(s, '/reports (phone, reports pinned)');
  await proof.step(s, 'pinned reports on a phone', { expectUrl: '/reports' });
  await s.context.close();
}

const pin = (module, name, report, text) => ({ id: `${module}:${report}`, module, name, report, search: text });
const REPORTS = {
  Admin: [pin('kitchen', 'المطبخ', 'production-cost', 'تكلفة'), pin('inventory', 'المخزون', 'low-stock', 'الحد الأدنى')],
  InventoryManager: [pin('inventory', 'المخزون', 'stock-ledger', 'دفتر حركة'), pin('inventory', 'المخزون', 'low-stock', 'الحد الأدنى')],
};

const before = new Map();
const browser = await launch();
try {
  for (const role of Object.keys(REPORTS)) before.set(role, await savedPins(role));
  for (const [role, reports] of Object.entries(REPORTS)) {
    await desk(browser, role, reports);
    await phone(browser, role, reports);
  }
  await lost(browser, 'InventoryManager', 'inventory:low-stock', 'finance:register');
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  for (const [role, ids] of before) await savePins(role, ids).catch((e) => proof.fail(`${role}: the pins were not put back: ${e.message}`));
  log(`report pins put back for ${[...before.keys()].join(', ')}`);
  await browser.close();
  proof.finish();
}
