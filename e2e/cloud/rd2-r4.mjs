// Linux cloud container only. RD2-R4 (redesign v2, A4): the beneficiaries' settings moved from Settings →
// «البيانات الأساسية للمستفيدين» into the module («إعدادات الوحدة», /beneficiaries/settings/<section>). Proves:
// the redirects, the main hub's notice, every section loads through the SAME API as before (network log), add / edit /
// disable / enable through the small dialog on one section (KPROOF data, never a delete), the permission matrix, the
// sweep at 4 widths. Writes one KPROOF-RD2 education status per run.
//   node e2e/cloud/rd2-r4.mjs
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectNav, launch, log, login, Proof, visit } from './login.mjs';

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'redesign-shots', 'r4');
mkdirSync(SHOTS, { recursive: true });
const proof = new Proof('rd2-r4');
const tag = Date.now().toString(36).slice(-5);

// section → the API path its list reads (the same services the old cards used).
const SECTIONS = [
  ['gov', '/api/governorates'],
  ['centers', '/api/centers'],
  ['villages', '/api/villages'],
  ['ct', '/api/case-types'],
  ['prio', '/api/beneficiary-priorities'],
  ['is', '/income'],
  ['social', '/api/social-statuses'],
  ['edu', '/education'],
  ['work', '/work'],
  ['health', '/health'],
  ['inc', '/api/income-types'],
  ['exp', '/api/expense-types'],
  ['tree', '/api/need-categories/tree'],
  ['doc', '/api/document-types'],
];

const browser = await launch();
try {
  const s = await login(browser, 'Admin');
  const apiCalls = [];
  s.page.on('request', (r) => {
    if (r.url().includes('/api/')) apiCalls.push(`${r.method()} ${new URL(r.url()).pathname}${new URL(r.url()).search}`);
  });

  for (const [from, to] of [
    ['/settings?s=ben-lookups', '/beneficiaries/settings/gov'],
    ['/beneficiaries/lookups', '/beneficiaries/settings/gov'],
    ['/beneficiaries/settings', '/beneficiaries/settings/gov'],
  ]) {
    const at = await visit(s.page, from);
    proof.check(`redirect ${from} → ${to}`, at === to, at);
  }

  // the main hub: no beneficiaries section, a notice that links to the module
  await visit(s.page, '/settings?s=finance');
  const notice = s.page.getByTestId('hub-notice');
  await notice.waitFor();
  proof.check('Settings hub shows «… انتقلت إلى وحدتها»', (await notice.innerText()).includes('انتقلت إلى وحدتها'));
  proof.check('Settings hub lists no beneficiaries section', (await s.page.locator('[data-tab-id="ben-lookups"]').count()) === 0);
  await s.page.screenshot({ path: join(SHOTS, 'settings-hub-notice.png') });
  await notice.getByRole('link').click();
  await s.page.waitForURL('**/beneficiaries/settings/gov');
  proof.check('the notice link opens إعدادات الوحدة', s.page.url().endsWith('/beneficiaries/settings/gov'), s.page.url());

  const nav = await collectNav(s.page);
  proof.check('Admin: the module group holds إعدادات الوحدة', (nav.items.bensup ?? []).includes('bset'), JSON.stringify(nav.items.bensup));

  for (const [id, api] of SECTIONS) {
    apiCalls.length = 0;
    await visit(s.page, `/beneficiaries/settings/${id}`);
    await s.page.locator(id === 'tree' ? '[data-testid="need-tree-card"]' : `[data-testid="ben-settings-${id}"]`).waitFor({ timeout: 15000 });
    await s.page.waitForTimeout(400);
    const hit = apiCalls.find((c) => c.startsWith('GET') && c.includes(api));
    proof.check(`section ${id} reads ${api}`, !!hit, hit ?? apiCalls.join(' | '));
    await s.page.screenshot({ path: join(SHOTS, `section-${id}.png`) });
  }
  await proof.step(s, 'every section');

  // add / edit / disable / enable through the dialog (education - a family lookup)
  await visit(s.page, '/beneficiaries/settings/edu');
  const sec = s.page.getByTestId('ben-settings-edu');
  await sec.waitFor();
  const name = `KPROOF-RD2 تعليم ${tag}`;
  await s.page.getByTestId('ben-settings-add-edu').click();
  const dialog = s.page.getByTestId('ben-settings-form-edu');
  await dialog.waitFor();
  await dialog.getByRole('button', { name: 'حفظ' }).click();
  const nameErr = await dialog.getByText('الاسم بالعربية مطلوب').waitFor({ timeout: 3000 }).then(() => true, () => false);
  proof.check('empty save shows the name error inline', nameErr, await dialog.innerText());
  await dialog.getByLabel('الاسم بالعربية').fill(name);
  const [created] = await Promise.all([s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/education')), dialog.getByRole('button', { name: 'حفظ' }).click()]);
  proof.check('add → POST 2xx', created.ok(), String(created.status()));
  await sec.getByText(name).waitFor();
  const row = sec.locator('tr, [role="row"], .ams-row, li').filter({ hasText: name }).first();
  await row.getByRole('button', { name: 'تعديل' }).click();
  await dialog.waitFor();
  await dialog.getByLabel('الاسم بالعربية').fill(`${name} م`);
  const [edited] = await Promise.all([s.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/education')), dialog.getByRole('button', { name: 'حفظ' }).click()]);
  proof.check('edit → PUT 2xx', edited.ok(), String(edited.status()));
  const row2 = sec.locator('tr, [role="row"], .ams-row, li').filter({ hasText: `${name} م` }).first();
  await row2.waitFor();
  const [off] = await Promise.all([s.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/education')), row2.getByRole('button', { name: 'تعطيل' }).click()]);
  proof.check('disable → PUT 2xx', off.ok() && JSON.parse(off.request().postData() ?? '{}').isActive === false, off.request().postData());
  await row2.getByText('معطّل').waitFor();
  const [on] = await Promise.all([s.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/education')), row2.getByRole('button', { name: 'تفعيل' }).click()]);
  proof.check('enable → PUT 2xx', on.ok() && JSON.parse(on.request().postData() ?? '{}').isActive === true, on.request().postData());
  proof.check('no DELETE was ever sent', !apiCalls.some((c) => c.startsWith('DELETE')), '');
  // dirty dialog: Escape asks «تجاهل التغييرات؟»
  await s.page.getByTestId('ben-settings-add-edu').click();
  await dialog.getByLabel('الاسم بالعربية').fill('x');
  await s.page.keyboard.press('Escape');
  const discard = s.page.getByTestId('dialog-discard');
  const asked = await discard.waitFor({ timeout: 3000 }).then(() => true, () => false);
  proof.check('Escape on a dirty dialog asks «تجاهل التغييرات؟»', asked && (await discard.innerText()).includes('تجاهل التغييرات'), asked ? await discard.innerText() : await dialog.innerText());
  if (asked) await discard.getByRole('button', { name: /تجاهل/ }).first().click();
  await s.page.screenshot({ path: join(SHOTS, 'edu-after.png') });
  await proof.step(s, 'edu add/edit/toggle');

  // centres filtered by a governorate
  await visit(s.page, '/beneficiaries/settings/centers');
  const parent = s.page.getByTestId('ben-settings-parent-centers').locator('select');
  await parent.waitFor();
  const options = await parent.locator('option').allInnerTexts();
  proof.check('centres: a governorate filter with «كل المحافظات»', options[0]?.includes('كل المحافظات') && options.length > 1, options.slice(0, 3).join(' | '));

  await proof.sweep(s, 'ben-settings-gov', {});
  await visit(s.page, '/beneficiaries/settings/gov');
  await proof.axe(s, 'ben-settings-gov');
  await s.context.close();

  // permission matrix: the Storekeeper (Beneficiaries.View, no Settings.View) neither sees nor opens it
  const k = await login(browser, 'Storekeeper');
  const knav = await collectNav(k.page);
  proof.check('Storekeeper: no إعدادات الوحدة in the nav', !(knav.items.bensup ?? []).includes('bset'), JSON.stringify(knav.items.bensup));
  const at = await visit(k.page, '/beneficiaries/settings/gov');
  proof.check('Storekeeper: /beneficiaries/settings/gov → /not-authorized', at.startsWith('/not-authorized'), at);
  await proof.step(k, 'storekeeper blocked', { allow403: true });
  await k.context.close();
} finally {
  await browser.close();
  proof.finish();
}
