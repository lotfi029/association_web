// «ماذا تريد أن تضيف؟» live proof (Home). As Admin and the storekeeper through the real /login: Home offers exactly the
// types the role may create (`core/nav/create-types.ts`), every link opens its create window, the search finds, finds
// nothing and clears with Escape, and a phone has the same types in one sheet. No window is saved: it must create nothing.
//   node e2e/cloud/home-create.mjs [shots dir]
import { mkdirSync } from 'node:fs';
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

/** What the window of each type is called on its own screen. */
const TITLES = {
  'stock-receipt': 'استلام جديد',
  'stock-issue': 'صرف جديد',
  'stock-transfer': 'تحويل جديد',
  'stock-adjustment': 'تسوية جديد',
  lending: 'إعارة جديدة',
  'purchase-order': 'أمر شراء يدوي',
  'opening-balance': 'رصيد أول المدة جديد',
  income: 'قبض تبرع أو إيراد',
  expense: 'صرف مصروف',
  'money-transfer': 'تحويل بين حسابين',
  entry: 'تسوية جديدة',
  'loan-collection': 'تحصيل قسط',
  loan: 'قرض جديد',
  'cash-count': 'جرد خزينة جديد',
  'production-line': 'بند إنتاج جديد',
  'meal-distribution': 'صرف وجبات',
  'meal-waste': 'هدر وجبات',
  'material-return': 'مرتجع جديد للمخزن',
  'material-write-off': 'إتلاف مواد',
  family: 'أسرة جديدة',
  employee: 'إضافة موظف',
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
  await page.click(id('home-create-all'));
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
      await page.click(id('home-create-all'));
      await page.locator(`${id('home-create-groups')} [data-create-id="${t.id}"]`).click();
      const win = page.getByRole('dialog').last();
      await win.waitFor({ timeout: 12000 });
      const text = await win.innerText();
      proof.check(`${role}: «${t.label}» opens its window`, text.includes(TITLES[t.id]), `${new URL(page.url()).pathname}: ${text.split('\n')[0]}`);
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
  await page.click(id('home-create-all'));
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

const browser = await launch();
try {
  for (const role of ['Admin', 'Storekeeper']) {
    await desk(browser, role);
    await phone(browser, role);
  }
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log('home-create: the windows were opened and left, none saved');
  proof.finish();
}
