// «إعدادات الإشعارات» (association_docs#296), as «مدير النظام» on a computer and as the storekeeper on a phone, through the real /login.
//   1. The gear of the list opens it over the list, and its close leaves the list, with the focus back on the gear.
//   2. «ما يصلني»: a kind is turned off and on with its switch, for the person alone, and it stays so after the page is loaded again.
//   3. «المواعيد للجميع»: every number with its place; a change is saved when the field is left or on Enter, in the center and in the settings
//      of lending, and «ما يصلني» says it; a number outside the limits is not sent.
//   4. The storekeeper has no tabs, and nothing of the days is asked.
// It changes settings that everyone has, and puts each back. It makes no records.
//   node e2e/cloud/ntf-settings.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { failedCalls, latinWords, launch, login, Proof, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf-settings');
const [LOW_STOCK, RETURN, NEED] = [11, 13, 6];
const KINDS = '/api/notifications/kinds';
const DAYS = '/api/notifications/days';

const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });
const settings = (page) => page.getByRole('dialog', { name: 'إعدادات الإشعارات', exact: true });
const gear = (page) => listWindow(page).getByRole('button', { name: 'إعدادات الإشعارات' });
const row = (page, kind) => settings(page).locator(`[data-kind="${kind}"]`);
const turnOf = (page, kind) => row(page, kind).getByRole('switch');
const field = (page, kind) => row(page, kind).locator('input');
const toast = (page, text) => page.locator('ams-toast').getByText(text, { exact: true });
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/ntf-settings-${s.role}-${name}.png` }) : null);
const isOn = async (role, kind) => (await must(role, 'GET', KINDS)).find((k) => k.kind === kind).isOn;
const daysOf = async (kind) => (await must('Admin', 'GET', DAYS)).find((d) => d.kind === kind).days;
const lending = async () => (await must('Admin', 'GET', '/api/inventory/settings')).find((s) => s.key === 'Lending.DueSoonDays').value;
const setLending = (value) => must('Admin', 'PUT', '/api/inventory/settings/Lending.DueSoonDays', { value });

async function openSettings(page) {
  await visit(page, '/home');
  await page.locator('[data-testid="bell"] button').click();
  await listWindow(page).locator('[data-notification], .ams-empty').first().waitFor({ timeout: 20000 });
  await gear(page).click();
  await settings(page).locator('[data-kind]').first().waitFor({ timeout: 20000 });
  await settled(page);
}

/** The window as one looks at it: Arabic only, nothing beside the screen, and on a phone every target is 44px. */
async function looks(s, name, phone) {
  const { page, role } = s;
  const latin = await latinWords(page, '[role="dialog"]');
  proof.check(`${role}: ${name}: Arabic only`, latin.length === 0, latin.join(' '));
  proof.check(`${role}: ${name}: no sideways scroll`, (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  if (phone) {
    const small = await settings(page).locator('button, input').filter({ visible: true }).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.getAttribute('aria-label') ?? e.textContent.trim()));
    proof.check(`${role}: ${name}: every target is at least 44px`, small.length === 0, small.join(' | '));
  }
  await shot(s, name);
  await proof.axe(s, name);
}

/** «ما يصلني»: off, after a reload still off, on again. */
async function turns(s) {
  const { page, role } = s;
  await turnOf(page, LOW_STOCK).click();
  await toast(page, 'لن يصلك هذا الإشعار بعد الآن').waitFor({ timeout: 10000 });
  proof.check(`${role}: the switch is off`, (await turnOf(page, LOW_STOCK).getAttribute('aria-checked')) === 'false');
  proof.check(`${role}: and the API has it`, (await isOn(role, LOW_STOCK)) === false);
  await openSettings(page);
  proof.check(`${role}: still off after the page is loaded again`, (await turnOf(page, LOW_STOCK).getAttribute('aria-checked')) === 'false');
  await turnOf(page, LOW_STOCK).click();
  await toast(page, 'سيصلك هذا الإشعار').waitFor({ timeout: 10000 });
  proof.check(`${role}: on again`, (await turnOf(page, LOW_STOCK).getAttribute('aria-checked')) === 'true' && (await isOn(role, LOW_STOCK)));
}

const browser = await launch();
const before = { need: await daysOf(NEED), lending: await lending() };
try {
  await must('Admin', 'PUT', `${DAYS}/${NEED}`, { days: 3 });
  await setLending('7');
  for (const role of ['Admin', 'Storekeeper']) await must(role, 'PUT', `${KINDS}/${LOW_STOCK}`, { isOn: true });

  const admin = await login(browser, 'Admin');
  {
    const { page } = admin;
    await openSettings(page);
    const lowStock = spaces(await row(page, LOW_STOCK).innerText());
    proof.check('Admin: a kind says when it is sent', lowStock === 'صنف تحت حد الطلب عند النقص', lowStock);
    await looks(admin, 'mine', false);
    await turns(admin);
    proof.check('Admin: nothing changed for the storekeeper', await isOn('Storekeeper', LOW_STOCK));

    await settings(page).getByRole('tab', { name: 'المواعيد للجميع' }).click();
    await field(page, NEED).waitFor({ timeout: 20000 });
    await settled(page);
    const shown = await settings(page).locator('[data-kind]').evaluateAll((els) => els.map((e) => Number(e.dataset.kind)));
    proof.check('Admin: every kind that has a number', [1, 3, 4, 5, 6, 9, 10, 13, 14, 29, 35, 36, 37, 38, 39].every((k) => shown.includes(k)), shown.join(' '));
    await looks(admin, 'days', false);

    await field(page, NEED).fill('11');
    await field(page, NEED).press('Tab');
    await toast(page, 'حُفظ').first().waitFor({ timeout: 10000 });
    proof.check('Admin: saved when the field is left', (await daysOf(NEED)) === 11, String(await daysOf(NEED)));
    const need = spaces(await row(page, NEED).innerText());
    proof.check('Admin: and said in its right form', need === 'احتياج بلا كفالة بعد 11 يومًا', need);

    await field(page, RETURN).fill('2');
    await field(page, RETURN).press('Enter');
    await proof.until('Admin: a number of lending is saved in its settings, on Enter', async () => (await lending()) === '2', lending);

    await field(page, NEED).fill('366');
    await field(page, NEED).press('Tab');
    proof.check('Admin: a number outside the limits is refused under it', spaces(await row(page, NEED).innerText()).includes('اكتب رقمًا من 1 إلى 365.') && (await daysOf(NEED)) === 11);
    await shot(admin, 'refused');

    await settings(page).getByRole('tab', { name: 'ما يصلني' }).click();
    await turnOf(page, RETURN).waitFor({ timeout: 20000 });
    const loan = spaces(await row(page, RETURN).innerText());
    proof.check('Admin: «ما يصلني» says the new number', loan === 'موعد إرجاع جهاز قبل الموعد بيومين، ثم عند التأخر', loan);

    await page.keyboard.press('Escape');
    await settings(page).waitFor({ state: 'detached', timeout: 10000 });
    proof.check('Admin: Escape leaves the list', (await listWindow(page).count()) === 1);
    await proof.until('Admin: and the focus is on the gear', () => gear(page).evaluate((e) => e === document.activeElement));
    await proof.step(admin, 'the settings');
  }

  const keeper = await login(browser, 'Storekeeper', { viewport: { width: 390, height: 844 }, touch: true });
  {
    const { page, net } = keeper;
    await openSettings(page);
    proof.check('Storekeeper: no tabs', (await settings(page).getByRole('tab').count()) === 0);
    const kinds = await settings(page).locator('[data-kind]').evaluateAll((els) => els.map((e) => Number(e.dataset.kind)));
    proof.check('Storekeeper: what they can receive', kinds.includes(LOW_STOCK) && kinds.includes(RETURN) && !kinds.includes(34), kinds.join(' '));
    await looks(keeper, 'mine', true);
    await turns(keeper);
    await settings(page).getByRole('button', { name: 'إغلاق' }).click();
    await settings(page).waitFor({ state: 'detached', timeout: 10000 });
    proof.check('Storekeeper: closing leaves the list', (await listWindow(page).count()) === 1);
    const asked = net.filter((c) => c.path.startsWith(DAYS) || c.path.startsWith('/api/settings/exception-notice') || c.path.startsWith('/api/inventory/settings'));
    proof.check('Storekeeper: nothing of the days is asked', asked.length === 0, asked.map((c) => c.path).join(' '));
    await proof.step(keeper, 'the settings');
  }

  for (const s of [admin, keeper]) proof.check(`${s.role}: no failed call`, failedCalls(s.net).length === 0, failedCalls(s.net).join(' '));
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  await must('Admin', 'PUT', `${DAYS}/${NEED}`, { days: before.need });
  await setLending(before.lending);
  await browser.close();
}
proof.finish();
