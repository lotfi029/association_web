// BS-W4 live proof (delete a beneficiary, BS-A4 — BR-007 exception #1), against the API in data/reference/bs-baseline.ts
// (7f2cadd):
// 1. Admin on an ACTIVE beneficiary: no «حذف الأسرة»; InventoryManager on an INACTIVE one: none either (no
//    Inventory.Beneficiaries.Delete);
// 2. an inactive KPROOF beneficiary whose only link is a cancelled sponsorship: «حذف الأسرة» → the confirm dialog →
//    «حذف» → 409 Beneficiary.InUse; the drawer shows the server's sentence and «المالية — كفالات: 1 (منها 1 ملغاة)», equal
//    to psql; the row stays;
// 3. an inactive, unlinked KPROOF beneficiary with an attachment: «رجوع» first (no DELETE), then «حذف» → 204, the page goes
//    to /beneficiaries, psql has no beneficiary / case-type / attachment row, and the audit log has its Delete row with
//    `deleteSnapshot` (the attachment's title, the case type's name);
// 4. a finance link to a deleted beneficiary reads its own Arabic text, not «خارج صناديقك» (checked through the API code).
// Test data: KPROOF- names only; the only delete is the approved one, of this proof's own beneficiary.
import { familyHead } from './famlib.mjs';
import { execFileSync } from 'node:child_process';
import { launch, latinWords, log, login, plainText, Proof, visit } from './login.mjs';

const { API_URL, loginAdmin } = await import(`${process.env.AMS_API_DIR ?? '/home/user/association_api'}/scripts/lib/ams-client.mjs`);
const proof = new Proof('bsw4');
const token = await loginAdmin();
const call = async (method, path, body) => {
  const r = await fetch(API_URL + path, {
    method,
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json; charset=utf-8' }) },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  const text = await r.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: r.status, data };
};
const api = async (method, path, body) => {
  const r = await call(method, path, body);
  if (r.status >= 300) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);
  return r.data;
};
const psql = (sql) =>
  execFileSync('psql', ['-h', 'localhost', '-p', process.env.AMS_PG_PORT ?? '5544', '-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-F', '|', '-c', sql], {
    env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD ?? 'postgres' },
    encoding: 'utf8',
  }).trim();
const tag = `BS4${Date.now().toString(36).slice(-4).toUpperCase()}`;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

// --- data -------------------------------------------------------------------------------------------------------------------
const statuses = await api('GET', '/api/beneficiaries/lookups/social-statuses');
const caseTypes = (await api('GET', '/api/beneficiaries/lookups/case-types')).filter((c) => c.isActive);
const newBeneficiary = async (label) =>
  (await api('POST', '/api/beneficiaries', {
    fullNameAr: `KPROOF-مستفيد ${label} ${tag}`,
    socialStatusId: statuses.find((s) => s.isActive).id,
    caseTypeIds: [caseTypes[0].id],
    notes: 'KPROOF BS-W4',
    head: familyHead(`KPROOF-رب ${label} ${tag}`),
  })).id;
// FC A1: the family's state is a status (`POST /api/families/{id}/status`), no longer the FAM `/active` toggle.
const deactivate = (id) => api('POST', `/api/families/${id}/status`, { status: 'Inactive', reason: 'KPROOF BS-W4 غير نشطة' });
const active = await newBeneficiary('نشط');
const linked = await newBeneficiary('مكفول');
const free = await newBeneficiary('للحذف');

// the linked one: a cancelled sponsorship (a Donor sponsor), then deactivated
const suppliers = await api('GET', '/api/suppliers');
const donor = (suppliers.items ?? suppliers).find((x) => x.isActive && x.supplierType.startsWith('Donor') && x.nameAr.startsWith('KPROOF'));
const { id: sponsorshipId } = await api('POST', '/api/finance/sponsorships', {
  sponsorSupplierId: donor.id, familyId: linked, fundId: null, categoryId: null, amount: 100, preset: 'Monthly', intervalUnit: null,
  intervalCount: null, startDate: today, endDate: today, purpose: `KPROOF-BS4 ${tag}`, notes: null,
});
let cancel = await call('POST', `/api/finance/sponsorships/${sponsorshipId}/cancel`, { reason: `KPROOF-BS4 إلغاء ${tag}` });
if (cancel.status === 409) {
  await api('POST', `/api/finance/sponsorships/${sponsorshipId}/activate`, {});
  cancel = await call('POST', `/api/finance/sponsorships/${sponsorshipId}/cancel`, { reason: `KPROOF-BS4 إلغاء ${tag}` });
}
if (cancel.status >= 300) throw new Error(`cancel → ${cancel.status} ${JSON.stringify(cancel.data)}`);
await deactivate(linked);

// the free one: an attachment, then deactivated
const form = new FormData();
form.append('title', `KPROOF-مرفق للحذف ${tag}`);
form.append('file', new Blob([Buffer.from('%PDF-1.4\n%%EOF\n')], { type: 'application/pdf' }), `ملف ${tag}.pdf`);
await api('POST', `/api/beneficiaries/${free}/attachments`, form);
await deactivate(free);
log(`data: active ${active}, linked ${linked} (sponsorship ${sponsorshipId}, ${psql(`select "Status" from fin."Sponsorships" where "Id" = '${sponsorshipId}'`)}), free ${free}`);

const browser = await launch();
try {
  // RD2: «حذف الأسرة» (`ben-delete`) is now the «المزيد» menu's «حذف المستفيد» item (`profile-more`).
  const more = (page) => page.getByTestId('profile-more');
  const deleteItems = async (page) => {
    if (!(await more(page).count())) return 0;
    await more(page).click();
    const n = await page.getByRole('button', { name: /حذف المستفيد/ }).count();
    await page.keyboard.press('Escape');
    return n;
  };
  const clickDelete = async (page) => {
    await more(page).click();
    await page.getByRole('button', { name: /حذف المستفيد/ }).click();
  };
  const headerButtons = async (page) => (await page.getByTestId('beneficiary-profile').innerText()).replace(/\s+/g, ' ');

  // --- 1. who sees the button ---------------------------------------------------------------------------------------------
  const ad = await login(browser, 'Admin');
  await visit(ad.page, `/families/${active}`);
  await ad.page.getByTestId('beneficiary-profile').waitFor();
  await more(ad.page).waitFor();
  proof.check('Admin, an ACTIVE beneficiary: no «حذف المستفيد»', (await deleteItems(ad.page)) === 0, 'header: ' + (await headerButtons(ad.page)));
  await proof.step(ad, 'active beneficiary');

  const im = await login(browser, 'InventoryManager');
  await visit(im.page, `/families/${free}`);
  await im.page.getByTestId('family-status-open').waitFor(); // FC W1: «تغيير حالة الأسرة» replaced «تفعيل»
  proof.check('InventoryManager, an INACTIVE beneficiary: no «حذف المستفيد» (no Inventory.Beneficiaries.Delete)', (await deleteItems(im.page)) === 0, await headerButtons(im.page));
  await proof.step(im, 'inactive, no delete permission');
  await im.context.close();

  // --- 2. 409 InUse --------------------------------------------------------------------------------------------------------
  await visit(ad.page, `/families/${linked}`);
  await more(ad.page).waitFor();
  await clickDelete(ad.page);
  const dialog = ad.page.getByRole('dialog', { name: 'حذف المستفيد' });
  await dialog.waitFor();
  const [inUse] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().endsWith(`/api/families/${linked}`)),
    dialog.getByRole('button', { name: 'حذف المستفيد' }).click(),
  ]);
  const body = await inUse.json();
  const panel = ad.page.getByTestId('ben-delete-error');
  await panel.waitFor();
  const panelText = plainText(await panel.innerText()).replace(/\s+/g, ' ');
  const sqlCount = psql(`select count(*), count(*) filter (where "Status" = 5) from fin."Sponsorships" where "FamilyId" = '${linked}'`);
  const [count, cancelled] = sqlCount.split('|').map(Number);
  proof.check(
    '409 Beneficiary.InUse: the server sentence + «المالية — كفالات: 1 (منها 1 ملغاة)» = psql; the dialog closed, the row stays',
    inUse.status() === 409 && body.title === 'Beneficiary.InUse' && panelText.includes(body.detail) && panelText.includes(`كفالات: ${count} (منها ${cancelled} ملغاة)`) && count === 1 && cancelled === 1 && (await dialog.count()) === 0 && psql(`select count(*) from ben."Families" where "Id" = '${linked}'`) === '1',
    `${inUse.status()} «${panelText}»; psql sponsorships ${count}, cancelled ${cancelled}; usages ${JSON.stringify(body.usages)}`,
  );
  const words = await latinWords(ad.page, '[data-testid="ben-delete-error"]');
  proof.check('the refusal panel: Arabic only', words.length === 0, words.join(', ') || 'none');
  await proof.step(ad, 'delete refused (InUse)');

  // --- 3. the approved delete ----------------------------------------------------------------------------------------------
  const deletes = [];
  ad.page.on('request', (r) => {
    if (r.method() === 'DELETE') deletes.push(r.url());
  });
  await visit(ad.page, `/families/${free}`);
  await more(ad.page).waitFor();
  await clickDelete(ad.page);
  await dialog.waitFor();
  const desc = plainText(await dialog.locator('p').innerText());
  await dialog.getByRole('button', { name: 'رجوع' }).click();
  await dialog.waitFor({ state: 'detached' });
  await ad.page.waitForTimeout(200);
  proof.check('«رجوع» keeps the beneficiary: no DELETE, focus back on «المزيد» (the menu that opened it)', deletes.length === 0 && (await more(ad.page).evaluate((el) => el.contains(document.activeElement) || el === document.activeElement)), `«${desc}»`);
  await clickDelete(ad.page);
  await dialog.waitFor();
  const [gone] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().endsWith(`/api/families/${free}`)),
    dialog.getByRole('button', { name: 'حذف المستفيد' }).click(),
  ]);
  await ad.page.waitForURL((u) => u.pathname === '/beneficiaries', { timeout: 10000 });
  const rows = psql(
    `select (select count(*) from ben."Families" where "Id" = '${free}'), (select count(*) from ben."FamilyCaseTypes" where "FamilyId" = '${free}'), (select count(*) from ben."Attachments" where "FamilyId" = '${free}')`,
  );
  const audit = psql(
    `select action, old_values -> 'deleteSnapshot' ->> 'fullNameAr', old_values -> 'deleteSnapshot' -> 'attachments' -> 0 ->> 'title', old_values -> 'deleteSnapshot' -> 'caseTypesAr' ->> 0 from shared.audit_logs where entity_name in ('Family', 'Beneficiary') and entity_id = '${free}' and action = 3`,
  );
  proof.check(
    '«حذف المستفيد» → DELETE 204 → /beneficiaries; psql: beneficiary 0, case types 0, attachments 0; audit Delete row with deleteSnapshot',
    gone.status() === 204 && rows === '0|0|0' && audit.startsWith('3|') && audit.includes(`KPROOF-مرفق للحذف ${tag}`) && audit.includes(caseTypes[0].nameAr),
    `${gone.status()}; psql ${rows}; audit ${audit}`,
  );
  await proof.step(ad, 'beneficiary deleted');
  const listed = await ad.page.locator('tr.ams-table-row', { hasText: `KPROOF-مستفيد للحذف ${tag}` }).count();
  proof.check('the list no longer shows it', listed === 0, `rows ${listed}`);

  // --- 4. a finance link to the deleted beneficiary --------------------------------------------------------------------------
  const accounts = await api('GET', '/api/finance/accounts');
  const cash = (accounts.items ?? accounts).find((a) => a.isActive && a.fundKind !== 'Kitchen' && a.fundKind !== 'Loan');
  const generalExp = psql(`select "Id" from fin."TransactionCategories" where "Code" = 'GENERAL-EXP'`);
  const payee = await call('POST', '/api/finance/expenses', {
    date: today, amount: 10, accountId: cash?.id ?? null, categoryId: generalExp, paymentMethod: null, payeeSupplierId: null, payeeFamilyId: free,
    payeeText: null, reference: null, notes: 'KPROOF-BS4', kitchenId: null, seasonId: null, productionOrderId: null,
  });
  proof.check('a finance link to the deleted beneficiary → 404 Finance.BeneficiaryNotFound (the web names it, not «خارج صناديقك»)', payee.status === 404 && payee.data?.title === 'Finance.BeneficiaryNotFound', `${payee.status} ${payee.data?.title} «${payee.data?.detail}»`);
  await ad.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`tag ${tag}`);
  proof.finish();
}
