// «ماذا تريد أن تضيف؟» live proof (Home). As Admin and the storekeeper through the real /login: Home offers exactly the
// types the role may create (`core/nav/create-types.ts`), every link opens its create window, the search finds, finds
// nothing and clears with Escape, and a phone has the same types in one sheet. No window is saved: it must create nothing.
// The pins (association_docs#77), as both roles:
//   1. The first change starts from the usual buttons on screen; a pin adds a button and an unpin removes it.
//   2. A line says how many of six are pinned; a seventh is refused in words, seen and read out (axe checks the contrast).
//   3. Another device shows the same buttons, in the same order.
//   4. A pinned type the role may not create is not shown nor counted, and stays saved (storekeeper).
//   5. On a touch phone the sheet's pins are visible and at least 44px, and the refusal is at its foot.
// Writes only the two users' own `createPins`, put back as they were in a `finally`.
//   node e2e/cloud/home-create.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { expectedCreate, launch, log, login, Proof, tokenClaims, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('home-create');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const id = (t) => `[data-testid="${t}"]`;
/** The types shown under `root`, once the page has drawn the last click or text. */
const ids = async (page, root) => {
  await page.waitForTimeout(200);
  return page.$$eval(`${root} [data-create-id]`, (els) => els.map((e) => e.getAttribute('data-create-id')));
};

const PREFERENCES = '/api/employees/me/preferences';
const FULL = 'أزرارك ستة. أزل واحدًا أولًا.';
const savedPins = async (role) => (await must(role, 'GET', PREFERENCES)).createPins;
const savePins = (role, pins) => must(role, 'PUT', `${PREFERENCES}/createPins`, { ids: pins });
const pinOf = (root, type) => root.locator(`li:has([data-create-id="${type}"]) ams-pin-button button`);

/** What the window of each type is called on its own screen. */
const TITLES = {
  'stock-receipt': 'استلام جديد',
  'stock-issue': 'صرف جديد',
  'stock-transfer': 'تحويل جديد',
  'stock-adjustment': 'تسوية جديد',
  lending: 'إعارة جديدة',
  'purchase-order': 'أمر شراء جديد',
  'opening-balance': 'رصيد أول المدة جديد',
  income: 'قبض جديد',
  expense: 'صرف جديد',
  'money-transfer': 'تحويل جديد',
  entry: 'تسوية جديدة',
  'loan-collection': 'تحصيل قسط',
  loan: 'قرض جديد',
  'cash-count': 'جرد خزينة',
  'production-line': 'بند إنتاج جديد',
  'meal-distribution': 'صرف وجبات',
  'meal-waste': 'هدر وجبات',
  'material-return': 'صادر جديد',
  'material-write-off': 'صادر جديد',
  family: 'أسرة جديدة',
  employee: 'موظف جديد',
};

/** Leaves the open window with nothing saved: Escape, then «تجاهل» when it asks. */
async function leave(page) {
  for (let i = 0; i < 4 && (await page.getByRole('dialog').count()); i++) {
    const discard = page.getByRole('button', { name: 'تجاهل', exact: true });
    if (await discard.count()) await discard.last().click();
    else await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
}

/** Every write but the sign-in and the two kinds of POST that only read. */
const writes = (net) => net.filter((c) => c.method !== 'GET' && !/^\/api\/auth\/|\/(preview|resolve)\b/.test(c.path)).map((c) => `${c.method} ${c.path}`);

async function desk(browser, role) {
  const s = await login(browser, role);
  const { page } = s;
  const want = expectedCreate((await tokenClaims(page)).permissions);
  await visit(page, '/home');
  proof.check(`${role}: the large buttons are its usual types`, eq(await ids(page, id('home-create-usual')), want.usual), want.usual.join(' '));
  await page.click(`${id('home-create-all')} button`);
  proof.check(`${role}: the full list is every type it may create`, eq(await ids(page, id('home-create-groups')), want.types.map((t) => t.id)), `${want.types.length} types`);
  if (shots) await page.screenshot({ path: `${shots}/${role}-all.png` });
  await proof.axe(s, 'the full list');

  const box = page.locator(id('home-create-search'));
  const first = want.types[0];
  await box.fill(first.label);
  proof.check(`${role}: the search finds «${first.label}»`, (await ids(page, id('home-create-results'))).includes(first.id));
  await box.fill('ززز');
  await page.waitForTimeout(200);
  proof.check(`${role}: no match is said`, (await page.locator(id('home-create')).getByRole('status').innerText()) === 'لا يوجد مستند بهذا الاسم.');
  await box.press('Escape');
  await page.waitForTimeout(200);
  const after = { text: await box.inputValue(), list: await page.locator(id('home-create-groups')).count(), focus: await box.evaluate((e) => e === document.activeElement) };
  proof.check(`${role}: Escape clears the search, closes the list and keeps the focus`, after.text === '' && after.list === 0 && after.focus, JSON.stringify(after));
  await proof.step(s, 'Home');

  for (const t of want.types) {
    try {
      await visit(page, '/home');
      await page.click(`${id('home-create-all')} button`);
      await page.locator(`${id('home-create-groups')} [data-create-id="${t.id}"]`).click();
      const win = page.getByRole('dialog').last();
      await win.waitFor({ timeout: 12000 });
      const text = await win.innerText();
      // The three money windows ask much the same, so only the heading tells which one is open.
      const heading = (await win.locator('h2').first().innerText()).trim();
      const named = ['income', 'expense', 'money-transfer'].includes(t.id) ? heading === TITLES[t.id] : text.includes(TITLES[t.id]);
      proof.check(`${role}: «${t.label}» opens its window`, named, `${new URL(page.url()).pathname}: ${text.split('\n')[0]}`);
      await page.waitForLoadState('networkidle');
      await proof.step(s, t.id);
      await leave(page);
      proof.check(`${role}: «${t.label}» closes and does not open again`, (await page.getByRole('dialog').count()) === 0 && !new URL(page.url()).searchParams.has('new'), page.url());
    } catch (e) {
      proof.check(`${role}: «${t.label}» opens its window`, false, String(e).split('\n')[0]);
    }
  }
  proof.check(`${role}: nothing was created`, writes(s.net).length === 0, writes(s.net).join(', ') || 'no write');
  await s.context.close();
}

async function phone(browser, role) {
  const s = await login(browser, role, { viewport: { width: 390, height: 844 } });
  const { page } = s;
  const want = expectedCreate((await tokenClaims(page)).permissions);
  await visit(page, '/home');
  proof.check(`${role} (phone): the buttons are its usual types`, eq(await ids(page, id('home-create-usual')), want.usual), want.usual.join(' '));
  await page.click(`${id('home-create-all')} button`);
  const sheet = page.getByRole('dialog');
  await sheet.waitFor();
  await page.waitForTimeout(400);
  const seen = [];
  let low = 0;
  for (const tab of await sheet.getByRole('tab').all()) {
    await tab.click();
    seen.push(...(await ids(page, '[role="dialog"]')));
    low += await sheet.locator('[data-create-id]').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).length);
  }
  proof.check(`${role} (phone): the sheet's tabs hold every type`, eq(seen, want.types.map((t) => t.id)), `${seen.length} types`);
  proof.check(`${role} (phone): each row is at least 44px`, low === 0, `${low} lower`);
  if (shots) await page.screenshot({ path: `${shots}/${role}-sheet.png` });
  await proof.axe(s, 'the sheet');
  const box = sheet.locator(id('home-create-search'));
  const last = want.types.at(-1);
  await box.fill(last.label);
  proof.check(`${role} (phone): the search covers every tab`, (await ids(page, '[role="dialog"]')).includes(last.id));
  await sheet.getByRole('tab').first().click();
  await page.waitForTimeout(200);
  proof.check(`${role} (phone): choosing a tab clears the text`, (await box.inputValue()) === '');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached', timeout: 5000 });
  proof.check(`${role} (phone): no sideways scroll`, (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  await proof.step(s, 'Home on a phone');
  proof.check(`${role} (phone): nothing was created`, writes(s.net).length === 0, writes(s.net).join(', ') || 'no write');
  await s.context.close();
}

/** Presses a type's pin and waits for the answer to the save. */
async function pressPin(page, root, type) {
  await Promise.all([page.waitForResponse((r) => r.url().endsWith(`${PREFERENCES}/createPins`) && r.request().method() === 'PUT'), pinOf(root, type).click()]);
  await page.waitForTimeout(100);
}

async function pins(browser, role) {
  await savePins(role, []);
  const s = await login(browser, role);
  const { page } = s;
  const want = expectedCreate((await tokenClaims(page)).permissions);
  const usual = id('home-create-usual');
  const list = page.locator(id('home-create-groups'));
  const count = page.locator(id('home-create-count'));
  const others = want.types.map((t) => t.id).filter((t) => !want.usual.includes(t));
  await visit(page, '/home');
  await page.click(`${id('home-create-all')} button`);
  proof.check(`${role}: the line counts the buttons on screen`, (await count.innerText()).includes(`${want.usual.length} من 6`), await count.innerText());

  const [gone, ...kept] = want.usual;
  await pressPin(page, list, gone);
  proof.check(`${role}: the first change keeps the other usual buttons`, eq(await savedPins(role), kept), (await savedPins(role)).join(' '));
  await pressPin(page, list, others[0]);
  const now = [...kept, others[0]];
  proof.check(`${role}: a pin is saved after the ones there`, eq(await savedPins(role), now), now.join(' '));

  if (now.length === 6) {
    await pinOf(list, others[1]).click();
    await page.waitForTimeout(200);
    const said = await page.locator(id('home-create')).getByRole('status').innerText();
    proof.check(`${role}: a seventh is refused, in sight and read out`, (await count.innerText()).includes(FULL) && (await count.getByText(FULL).isVisible()) && said === FULL && eq(await savedPins(role), now), said);
    await proof.axe(s, 'the full list with the refusal');
  }
  if (shots) await page.screenshot({ path: `${shots}/${role}-pins.png` });
  await page.click(`${id('home-create-all')} button`);
  proof.check(`${role}: the buttons are the pins`, eq(await ids(page, usual), now), now.join(' '));

  const other = await login(browser, role);
  await visit(other.page, '/home');
  proof.check(`${role}: another device shows the same buttons`, eq(await ids(other.page, usual), now), now.join(' '));
  await other.context.close();
  await proof.step(s, 'the pins');
  await s.context.close();
}

/** The storekeeper opens no loan: a pin on one is left from another job. */
async function lostPin(browser, role) {
  const [mine] = expectedCreate((await claimsOf(browser, role)).permissions).usual;
  await savePins(role, ['loan', mine]);
  const s = await login(browser, role);
  await visit(s.page, '/home');
  proof.check(`${role}: a pinned type it may not create is not shown, and stays saved`, eq(await ids(s.page, id('home-create-usual')), [mine]) && eq(await savedPins(role), ['loan', mine]), mine);
  await s.page.click(`${id('home-create-all')} button`);
  proof.check(`${role}: nor is it counted`, (await s.page.locator(id('home-create-count')).innerText()).includes('1 من 6'), '');
  await proof.step(s, 'a lost pin');
  await s.context.close();
}

async function claimsOf(browser, role) {
  const s = await login(browser, role);
  const claims = await tokenClaims(s.page);
  await s.context.close();
  return claims;
}

async function pinsOnPhone(browser, role) {
  await savePins(role, []);
  const s = await login(browser, role, { viewport: { width: 390, height: 844 }, touch: true });
  const { page } = s;
  const want = expectedCreate((await tokenClaims(page)).permissions);
  await visit(page, '/home');
  await page.tap(`${id('home-create-all')} button`);
  const sheet = page.getByRole('dialog');
  await sheet.waitFor();
  await page.waitForTimeout(400);
  const buttons = await sheet.locator('ams-pin-button button').evaluateAll((els) => els.map((e) => ({ seen: getComputedStyle(e).opacity === '1', w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height })));
  proof.check(`${role} (phone): every pin is visible and at least 44px`, buttons.length > 0 && buttons.every((b) => b.seen && b.w >= 44 && b.h >= 44), JSON.stringify(buttons));
  // The first tab's types: one that is no button yet.
  const free = (await ids(page, '[role="dialog"]')).find((t) => !want.usual.includes(t));
  const foot = sheet.locator(id('home-create-count'));
  if (want.usual.length === 6) {
    await pinOf(sheet, free).tap();
    await page.waitForTimeout(200);
    proof.check(`${role} (phone): a seventh is refused at the foot of the sheet`, (await foot.getByText(FULL).isVisible()) && eq(await savedPins(role), []), await foot.innerText());
  } else {
    await pressPin(page, sheet, free);
    proof.check(`${role} (phone): a pin is saved and counted`, eq(await savedPins(role), [...want.usual, free]) && (await foot.innerText()).includes(`${want.usual.length + 1} من 6`), await foot.innerText());
  }
  await proof.axe(s, 'the sheet with the pins');
  if (shots) await page.screenshot({ path: `${shots}/${role}-sheet-pins.png` });
  proof.check(`${role} (phone): no sideways scroll with the pins`, (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  await proof.step(s, 'the pins on a phone');
  await s.context.close();
}

const before = new Map();
const browser = await launch();
try {
  for (const role of ['Admin', 'Storekeeper']) before.set(role, await savedPins(role));
  for (const role of before.keys()) {
    await savePins(role, []);
    await desk(browser, role);
    await phone(browser, role);
    await pins(browser, role);
    await pinsOnPhone(browser, role);
  }
  await lostPin(browser, 'Storekeeper');
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  for (const [role, own] of before) await savePins(role, own).catch((e) => proof.fail(`${role}: the pins were not put back: ${e.message}`));
  log(`pins put back for ${[...before.keys()].join(', ')}`);
  await browser.close();
  log('home-create: the windows were opened and left, none saved');
  proof.finish();
}
