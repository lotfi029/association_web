// «المثبّتة» live proof (association_docs#71): the menu's pinned pages, kept on the server for each employee, as Admin and
// as the storekeeper, through the real /login.
//   1. A pin shows at once, is saved, is there on another device, and is removed by the same button. A device that was open
//      all along saves its change on top of what the other one changed.
//   2. A refused save puts the pin back and says so.
//   3. Two pinned pages with one name each say their module (Admin).
//   4. A pinned page the role may not open is not shown, and stays saved (storekeeper).
//   5. The pins an older version kept in the browser are sent once, when the server has none (storekeeper).
//   6. The collapsed menu lists the pins from one button; Escape gives it the focus back.
//   7. On a touch tablet held sideways the menu is collapsed: a module's list and «المثبّتة» pin and unpin by touch, stay
//      open, and a press outside closes them.
//   8. On a touch phone the pin buttons are visible, at least 44px, and the pins of every module are listed.
// Writes only the two users' own `menuPins`, put back as they were in a `finally`.
//   node e2e/cloud/menu-pins.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must, tokenFor } from './api.mjs';
import { expectedNav, latinWords, launch, log, login, Proof, readUntil, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('menu-pins');
const PREFERENCES = '/api/employees/me/preferences';
const NOT_SAVED = 'لم يُحفظ تغيير المثبّتة، فعادت كما كانت.';
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const savedPins = async (role) => (await must(role, 'GET', PREFERENCES)).menuPins;
const savePins = (role, ids) => must(role, 'PUT', `${PREFERENCES}/menuPins`, { ids });
const claims = async (role) => JSON.parse(Buffer.from((await tokenFor(role)).split('.')[1], 'base64url').toString('utf8'));

const PINS = '[data-testid="sb-pins"] [data-pin-nav-id]';
const shownPins = (page) => page.$$eval(PINS, (els) => els.filter((e) => e.offsetWidth > 0).map((e) => e.getAttribute('data-pin-nav-id')));
const pinNames = (page) => page.$$eval(`${PINS} .sb__label`, (els) => els.map((e) => e.textContent.trim()));
const pinButton = (page, id) => page.locator(`.sb__row:has([data-nav-id="${id}"]) ams-pin-button button`);
const isPut = (r) => r.url().endsWith(`${PREFERENCES}/menuPins`) && r.request().method() === 'PUT';
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/menu-pins-${s.role}-${name}.png` }) : null);

/** Presses a page's pin button in its module's list and waits for the answer to the save. */
async function press(page, module, id) {
  const head = page.locator(`[data-mod-id="${module}"]`);
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  await page.locator(`[data-nav-id="${id}"]`).hover();
  const [res] = await Promise.all([page.waitForResponse(isPut), pinButton(page, id).click()]);
  return res.status();
}

async function desk(browser, role, pages) {
  const [first, second] = pages;
  const ids = pages.map((p) => p.id);
  await savePins(role, []);
  const s = await login(browser, role);
  const { page } = s;
  await visit(page, '/home');
  proof.check(`${role}: nothing pinned, no «المثبّتة»`, !(await page.locator('[data-testid="sb-pins"]').isVisible()) && eq(await shownPins(page), []), '');

  for (const p of pages) await press(page, p.module, p.id);
  await proof.until(`${role}: two pages pinned, in the order they were pinned`, async () => eq(await shownPins(page), ids), async () => (await shownPins(page)).join(', '));
  proof.check(`${role}: the server has them`, eq(await savedPins(role), ids), (await savedPins(role)).join(', '));
  await shot(s, 'open');
  await proof.axe(s, '/home (pages pinned)');

  const other = await login(browser, role);
  await visit(other.page, '/home');
  proof.check(`${role}: another device shows the same pins`, eq(await shownPins(other.page), ids), (await shownPins(other.page)).join(', '));

  await savePins(role, [second.id]); // unpinned on a third device: the open pages do not know
  await press(other.page, second.module, second.id);
  await proof.until(`${role}: a change made elsewhere is not undone by the next save here`, async () => eq(await savedPins(role), []) && eq(await shownPins(other.page), []), async () => (await savedPins(role)).join(', '));
  await other.context.close();
  await savePins(role, ids);

  await page.route(`**${PREFERENCES}/menuPins`, (route) => route.abort());
  await page.locator(`[data-nav-id="${first.id}"]`).hover();
  await pinButton(page, first.id).click();
  await page.locator('ams-toast').getByText(NOT_SAVED).waitFor({ timeout: 10000 });
  await proof.until(`${role}: a failed save says so and puts the pin back`, async () => eq(await shownPins(page), ids), async () => (await shownPins(page)).join(', '));
  await page.unroute(`**${PREFERENCES}/menuPins`);

  // collapsed: one button, its list, Escape
  await page.click('[data-testid="sb-collapse"] button');
  await page.waitForTimeout(300);
  const rail = page.getByTestId('sb-rail-pins');
  await rail.focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-testid="sb-flyout"][data-flyout-group-id="pins"]').waitFor();
  const listed = await page.$$eval('[data-testid="sb-flyout"] [data-flyout-nav-id]', (els) => els.map((e) => e.getAttribute('data-flyout-nav-id')));
  proof.check(`${role}: collapsed: «المثبّتة» lists the pinned pages`, eq(listed, ids), listed.join(', '));
  await shot(s, 'collapsed');
  await proof.axe(s, '/home (collapsed, the pins open)');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await proof.until(`${role}: collapsed: Escape closes the list, focus back on «المثبّتة»`, async () => (await page.getByTestId('sb-flyout').count()) === 0 && (await rail.evaluate((e) => e === document.activeElement)));
  await page.click('[data-testid="sb-collapse"] button');
  await page.waitForTimeout(300);

  await press(page, first.module, first.id);
  await proof.until(`${role}: the same button unpins`, async () => eq(await shownPins(page), [second.id]) && eq(await savedPins(role), [second.id]), async () => (await savedPins(role)).join(', '));
  const latin = await latinWords(page, 'app-sidebar');
  proof.check(`${role}: Arabic only`, latin.length === 0, latin.join(' '));
  await proof.step(s, 'pins on a desktop', { expectUrl: '/home' });
  await s.context.close();
}

async function sameName(browser) {
  await savePins('Admin', ['bset', 'ksetup']);
  const s = await login(browser, 'Admin');
  await visit(s.page, '/home');
  proof.check('Admin: two pages named «الإعدادات» each say their module', eq(await pinNames(s.page), ['الإعدادات · الأسر والكفالات', 'الإعدادات · المطبخ']), (await pinNames(s.page)).join(' | '));
  await s.context.close();
}

async function lostAndOld(browser, role) {
  await savePins(role, ['kprod', 'docs']);
  const s = await login(browser, role);
  const { page } = s;
  await visit(page, '/home');
  proof.check(`${role}: a pinned page the role may not open is not shown, and stays saved`, eq(await shownPins(page), ['docs']) && eq(await savedPins(role), ['kprod', 'docs']), (await shownPins(page)).join(', '));

  await savePins(role, []);
  const id = (await claims(role)).sub;
  await page.evaluate((me) => {
    localStorage.removeItem(`ams.pins.${me}`);
    localStorage.setItem(`ams.sidebar.pins.${me}`, JSON.stringify(['docs']));
  }, id);
  await page.reload();
  await page.waitForLoadState('networkidle');
  const left = await page.evaluate((me) => localStorage.getItem(`ams.sidebar.pins.${me}`), id);
  proof.check(`${role}: the browser's old pins are sent to the server and leave the browser`, eq(await savedPins(role), ['docs']) && eq(await shownPins(page), ['docs']) && left === null, `left ${left}`);
  await proof.step(s, 'a lost page, and the old pins', { expectUrl: '/home' });
  await s.context.close();
}

async function tablet(browser, role, [first, second]) {
  await savePins(role, [second.id]);
  const s = await login(browser, role, { viewport: { width: 1100, height: 800 }, touch: true });
  const { page } = s;
  await visit(page, '/home');
  const list = page.getByTestId('sb-flyout');
  const listPin = (id) => list.locator(`.sb__row:has([data-flyout-nav-id="${id}"]) ams-pin-button button`);
  /** Taps a pin in the open list, waits for the save, then longer than a list takes to close. */
  const tapPin = async (id) => {
    await Promise.all([page.waitForResponse(isPut), listPin(id).tap()]);
    await page.waitForTimeout(500);
  };

  await page.locator(`[data-mod-id="${first.module}"]`).tap();
  await list.waitFor();
  const buttons = await list.locator('ams-pin-button button').evaluateAll((els) =>
    els.map((e) => ({ seen: getComputedStyle(e).opacity === '1', w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height })),
  );
  proof.check(`${role}: tablet: every pin button of the list is visible and at least 44px`, buttons.length > 0 && buttons.every((b) => b.seen && b.w >= 44 && b.h >= 44), JSON.stringify(buttons));
  await tapPin(first.id);
  proof.check(`${role}: tablet: a page is pinned from its module's list, which stays open`, (await list.isVisible()) && eq(await savedPins(role), [second.id, first.id]), (await savedPins(role)).join(', '));
  await shot(s, 'tablet');
  await proof.axe(s, '/home (tablet, a list open)');
  await tapPin(first.id);
  proof.check(`${role}: tablet: and unpinned from the same place`, (await list.isVisible()) && eq(await savedPins(role), [second.id]), (await savedPins(role)).join(', '));
  await tapPin(first.id);
  await page.locator('#home-greeting').tap(); // words, not a link: the rows of «الرئيسية» are links
  await page.waitForTimeout(200);
  await proof.until(`${role}: tablet: a press outside closes the list`, async () => (await list.count()) === 0);

  await page.getByTestId('sb-rail-pins').tap();
  await list.waitFor();
  await tapPin(second.id);
  proof.check(`${role}: tablet: «المثبّتة» unpins and stays open`, (await list.isVisible()) && eq(await savedPins(role), [first.id]), (await savedPins(role)).join(', '));
  await tapPin(first.id);
  await proof.until(`${role}: tablet: with the last pin gone, so are the list and its button`, async () => (await list.count()) === 0 && (await page.getByTestId('sb-rail-pins').count()) === 0 && eq(await savedPins(role), []), async () => (await savedPins(role)).join(', '));
  await proof.step(s, 'pins on a tablet', { expectUrl: '/home' });
  await s.context.close();
}

async function phone(browser, role, pages) {
  await savePins(role, pages.map((p) => p.id));
  const s = await login(browser, role, { viewport: { width: 390, height: 844 }, touch: true });
  const { page } = s;
  await visit(page, '/home');
  await page.tap('.tb__menu button');
  await page.waitForTimeout(400);
  await proof.until(`${role}: phone: the pinned pages of every module are listed`, async () => eq(await shownPins(page), pages.map((p) => p.id)), async () => (await shownPins(page)).join(', '));
  const head = page.locator('[data-mod-id]').first();
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.tap();
  await readUntil(async () => (await head.getAttribute('aria-expanded')) === 'true');
  const buttons = await page.$$eval('app-sidebar ams-pin-button button', (els) =>
    els.filter((e) => e.offsetWidth > 0).map((e) => ({ seen: getComputedStyle(e).opacity === '1', w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height })),
  );
  proof.check(`${role}: phone: every pin button is visible and at least 44px`, buttons.length > 0 && buttons.every((b) => b.seen && b.w >= 44 && b.h >= 44), JSON.stringify(buttons));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${role}: phone: no sideways scroll`, wide <= 0, `${wide}px`);
  await shot(s, 'phone');
  await proof.axe(s, '/home (phone, menu open)');
  await proof.step(s, 'pins on a phone', { expectUrl: '/home' });
  await s.context.close();
}

const before = new Map();
const browser = await launch();
try {
  for (const role of ['Admin', 'Storekeeper']) before.set(role, await savedPins(role));
  const own = expectedNav([(await claims('Storekeeper')).permissions].flat()).inv.slice(0, 2).map((id) => ({ module: 'inv', id }));
  const pages = { Admin: [{ module: 'kit', id: 'kprod' }, { module: 'fin', id: 'floan' }], Storekeeper: own };
  for (const role of ['Admin', 'Storekeeper']) {
    await desk(browser, role, pages[role]);
    await tablet(browser, role, pages[role]);
    await phone(browser, role, pages[role]);
  }
  await sameName(browser);
  await lostAndOld(browser, 'Storekeeper');
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  for (const [role, ids] of before) await savePins(role, ids).catch((e) => proof.fail(`${role}: the pins were not put back: ${e.message}`));
  log(`pins put back for ${[...before.keys()].join(', ')}`);
  await browser.close();
  proof.finish();
}
