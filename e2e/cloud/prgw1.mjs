// SE-1 web proof (sponsorship programs, phase 1), through the real /login. Needs the API with SE-1 (`/api/finance/programs`).
//   1. FinanceManager: «الكفالات» → «البرامج» lists programs (the default program of a fund included); «برنامج جديد» creates a
//      KPROOF program in the header fund and opens its drawer.
//   2. In the drawer: plan it, add a commitment (a donor, fixed amount), enroll a family, set a 60 % share, then open the
//      history tab - each step with no 403, no 5xx, no GUID and no Latin word.
import { latinWords, launch, log, login, Proof, tabSel, visit } from './login.mjs';

const proof = new Proof('prgw1');
const browser = await launch();
const tag = `KPROOF-PRG-${Date.now().toString(36)}`;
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
  await s.page.waitForLoadState('networkidle');
  await proof.step(s, 'programs list');
  await latin(s, 'programs list');

  await s.page.getByRole('button', { name: 'برنامج جديد' }).click();
  const dlg = s.page.getByRole('dialog');
  await dlg.getByLabel('اسم البرنامج').fill(tag);
  await dlg.getByRole('button', { name: 'إنشاء البرنامج' }).click();
  const drawer = s.page.locator('app-program-drawer [role="dialog"]');
  await drawer.waitFor({ timeout: 15000 });
  await drawer.getByText(tag).first().waitFor({ timeout: 15000 });
  await s.page.waitForLoadState('networkidle');
  await proof.step(s, 'create program → drawer');
  proof.check('drawer shows the new program', (await drawer.innerText()).includes(tag));

  await drawer.getByRole('button', { name: 'تخطيط' }).click();
  await s.page.waitForLoadState('networkidle');
  await proof.step(s, 'plan');

  await drawer.getByRole('tab', { name: 'الكفلاء' }).click();
  await drawer.getByRole('button', { name: 'إضافة كافل' }).click();
  await pick(drawer, 'KPROOF');
  await drawer.getByLabel('المبلغ الشهري').fill('300');
  await drawer.getByRole('button', { name: 'إضافة الكافل' }).click();
  await s.page.waitForLoadState('networkidle');
  await proof.step(s, 'add commitment');
  await latin(s, 'sponsors tab');

  await drawer.getByRole('tab', { name: 'المستفيدون' }).click();
  await drawer.getByRole('button', { name: 'تسجيل مستفيد' }).click();
  await pick(drawer, 'BEN');
  await drawer.getByRole('button', { name: 'تسجيل', exact: true }).click();
  await s.page.waitForLoadState('networkidle');
  await proof.step(s, 'enroll family');
  await latin(s, 'enrollments tab');
  await drawer.getByRole('button', { name: 'الأنصبة' }).first().click();
  const shareInput = drawer.locator('[data-testid="shares-form"] input').first();
  await shareInput.fill('60');
  await drawer.getByRole('button', { name: 'حفظ الأنصبة' }).click();
  await s.page.waitForLoadState('networkidle');
  await proof.step(s, 'set 60 % share');

  await drawer.getByRole('tab', { name: 'السجل' }).click();
  await drawer.locator('[aria-label="السجل"] tbody tr').nth(2).waitFor({ timeout: 15000 });
  await proof.step(s, 'history');
  await latin(s, 'history tab');
  const history = await drawer.innerText();
  proof.check('history lists the commitment and the enrollment', history.includes('أُضيف كافل') && history.includes('سُجّل مستفيد') && history.includes('مخطط'), history.slice(0, 200));
  await s.context.close();
} catch (e) {
  proof.fail(`exception: ${e.message}`);
} finally {
  await browser.close();
  proof.finish();
  log(tag);
}
