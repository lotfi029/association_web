// SE-2 web proof (support entries and the due list), through the real /login. Needs the API with SE-2.
//   1. FinanceManager creates a KPROOF program, plans and activates it, and enrolls a family (as prgw1).
//   2. «بنود الدعم»: adds a monthly cash entry for that family; the row shows «نقدي», «شهريًا» and «نشط».
//   3. «المستحقات»: the next 30 days list the family's occurrence with the cash totals - no 403, no 5xx, no GUID, no Latin.
//   4. Pauses the entry from «بنود الدعم»; the row reads «موقوف».
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('prgw2');
const browser = await launch();
const tag = `KPROOF-PRG2-${Date.now().toString(36)}`;
const latin = async (s, label) => {
  const words = await latinWords(s.page);
  proof.check(`Arabic-only: ${label}`, words.length === 0, words.join(', ') || 'none');
};
const pick = async (scope, search) => {
  const input = scope.locator('.ams-entity-picker__input').first();
  await input.fill(search);
  const option = scope.locator('[role="option"]').first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
};
try {
  const s = await login(browser, 'FinanceManager');
  await visit(s.page, '/finance/sponsorships?tab=programs');
  await s.page.locator('ams-table, .ams-table').first().waitFor({ timeout: 15000 });
  await s.page.getByRole('button', { name: 'برنامج جديد' }).click();
  const dlg = s.page.getByRole('dialog');
  await dlg.getByLabel('اسم البرنامج').fill(tag);
  await dlg.getByRole('button', { name: 'إنشاء البرنامج' }).click();
  const drawer = s.page.locator('app-program-drawer [role="dialog"]');
  await drawer.getByText(tag).first().waitFor({ timeout: 15000 });
  await drawer.getByRole('button', { name: 'تخطيط' }).click();
  await s.page.waitForLoadState('networkidle');
  await drawer.getByRole('button', { name: 'تفعيل' }).click();
  await drawer.getByText('نشط').first().waitFor({ timeout: 15000 });
  await s.page.waitForLoadState('networkidle');

  await drawer.getByRole('tab', { name: 'المستفيدون' }).click();
  await drawer.getByRole('button', { name: 'تسجيل مستفيد' }).click();
  await pick(drawer, 'BEN');
  await drawer.getByRole('button', { name: 'تسجيل', exact: true }).click();
  await drawer.locator('[data-testid="program-enrollments"] tbody').getByText('BEN_').first().waitFor({ timeout: 15000 });
  await s.page.waitForLoadState('networkidle');
  const family = (await drawer.locator('[data-testid="program-enrollments"] tbody tr td').first().innerText()).split('\n')[0].trim();
  await proof.step(s, 'enroll family');

  await drawer.getByRole('tab', { name: 'بنود الدعم' }).click();
  await drawer.getByRole('button', { name: 'إضافة بند دعم' }).click();
  const form = drawer.locator('[data-testid="entry-form"]');
  // One active enrollment: the required select picks it (the field's W1 rule).
  proof.check('the family is offered', (await form.getByLabel('المستفيد').innerText()).includes('BEN_'));
  await form.getByLabel('المبلغ').fill('250');
  await s.page.waitForLoadState('networkidle');
  await proof.step(s, 'entry form');
  await latin(s, 'entry form');
  await drawer.getByRole('button', { name: 'حفظ', exact: true }).click();
  const entries = drawer.locator('[data-testid="program-entries"] tbody');
  await entries.getByText('شهريًا').first().waitFor({ timeout: 15000 });
  await s.page.waitForLoadState('networkidle');
  await proof.step(s, 'entry added');
  const entryText = await entries.innerText();
  proof.check('entry row shows cash, monthly, active', entryText.includes('نقدي') && entryText.includes('شهريًا') && entryText.includes('نشط'), entryText.slice(0, 200));
  await latin(s, 'entries tab');

  await drawer.getByRole('tab', { name: 'المستحقات' }).click();
  const due = drawer.locator('[data-testid="due-rows"] tbody');
  await due.locator('tr').first().waitFor({ timeout: 15000 });
  await s.page.waitForLoadState('networkidle');
  await proof.step(s, 'due list');
  const dueText = await due.innerText();
  proof.check('due list shows the family', dueText.includes(family), `${family} / ${dueText.slice(0, 200)}`);
  const totals = await drawer.locator('[data-testid="due-totals"]').innerText();
  // A monthly entry from today has two occurrences in today … today + 30 (this day and the same day next month).
  const dueRows = await due.locator('tr').count();
  proof.check('two monthly occurrences, 2 × 250 required', dueRows === 2 && totals.includes('500'), `${dueRows} rows / ${totals}`);
  await latin(s, 'due tab');

  await drawer.getByRole('tab', { name: 'بنود الدعم' }).click();
  await entries.getByRole('button', { name: 'إيقاف' }).first().click();
  await entries.getByText('موقوف').first().waitFor({ timeout: 15000 });
  await proof.step(s, 'entry paused');
  proof.check('entry paused', (await entries.innerText()).includes('موقوف'));
  await s.context.close();
} catch (e) {
  proof.fail(`exception: ${e.message}`);
} finally {
  await browser.close();
  proof.finish();
  log(tag);
}
