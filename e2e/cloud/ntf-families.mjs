// The families' kinds of the notification center (association_docs#298), each opened from its notification, through the real /login:
//   7. The storekeeper, on a computer and on a phone: «تسليم» opens the confirmation of that need, and nothing is made before it.
//   8. The accountant: «صرف» opens the same confirmation for a money need.
//   9. The researcher: a late need opens in its window on the needs page.
//  10. The researcher: «إكمال» opens the research of the family at its form, once, filled with what is saved.
// Each notification names the family only. Arabic only, no id on the page, no failed call, axe on every step.
// The morning comes when the day the kinds were told on is moved back in the stack's database (as ntflib.mjs of the API does).
// Data: one KPROOF-NTF warehouse, unit and group (reused), a box with money for the needs, and four families with a need or a research each run (never deleted, BR-007).
//   node e2e/cloud/ntf-families.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must, tokenFor } from './api.mjs';
import { finlib, lib } from './chain.mjs';
import { createFamily, familyHead } from './famlib.mjs';
import { failedCalls, latinWords, launch, login, Proof, readUntil, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf-families');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const day = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
const list = (data) => (Array.isArray(data) ? data : data.items);
const { sql } = lib;
const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();

// ─── data ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const same = async (path, body, make) => list(await must('Admin', 'GET', path)).find((x) => x.nameAr === body.nameAr)?.id ?? (await must('Admin', 'POST', make ?? path, body)).id;

async function seed() {
  const unit = await same('/api/inventory/uoms', { nameAr: 'KPROOF-NTF وحدة', symbol: null, allowsFractions: true });
  const group = await same('/api/inventory/item-groups', { nameAr: 'KPROOF-NTF قسم', parentId: null });
  const category = list(await must('Admin', 'GET', '/api/inventory/warehouse-categories')).find((c) => c.isGeneral);
  const store = await same('/api/inventory/warehouses?includeInactive=true&kind=All', { code: 'KPNTF', nameAr: 'KPROOF-NTF مخزن', warehouseType: 'Branch', categoryId: category.id, address: null, notes: 'KPROOF-NTF' }, '/api/inventory/warehouses');
  const vendor = await same('/api/suppliers', { nameAr: 'KPROOF-NTF مورد', supplierType: 'Vendor', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF-NTF' });
  const { id: item } = await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr: `KPROOF-NTF غسالة ${run}`, itemGroupId: group, stockUomId: unit, isTemplate: false, attributeIds: null, description: null });
  const { id: receipt } = await must('Admin', 'POST', '/api/inventory/purchase-receipts', {
    header: {
      postingDate: today, sourceWarehouseId: null, targetWarehouseId: store, receiptKind: 'Purchase', supplierId: vendor, issueTo: null, familyId: null,
      beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: 'KPROOF-NTF',
    },
    lines: [{ itemId: item, uomId: null, qty: 5, rate: 1, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null, autoNumber: false, unitIds: null, notes: null }],
  });
  await must('Admin', 'POST', `/api/inventory/purchase-receipts/${receipt}/submit`, {});

  const socialStatusId = await same('/api/social-statuses', { nameAr: 'KPROOF-NTF حالة' });
  const caseTypeIds = [await same('/api/case-types', { nameAr: 'KPROOF-NTF نوع' })];
  const categoryId = sql(`select c."Id" from ben."NeedCategories" c where c."ParentId" = '0f1c0205-0000-7000-8000-000003000000' and c."IsSelectable" and c."IsActive" order by c."Id" limit 1`);
  // A box with money of the fund that serves the needs: the confirmation refuses what the box or the fund cannot pay.
  await (await finlib()).feedNeeds(await tokenFor('Admin'), 1000);
  const accountId = sql('select "Id" from fin."FinancialAccounts" where "IsActive" order by "Balance" desc limit 1');
  const expenseCategoryId = sql(`select "Id" from fin."TransactionCategories" where "IsActive" and "Direction" = 2 and "Kind" = 0 and "Code" not like 'SPONSOR%' order by "Code" limit 1`);
  const family = async (name) => {
    const nameAr = `KPROOF-NTF ${name} ${run}`;
    const { id } = await createFamily((m, path, body) => must('Admin', m, path, body), { fullNameAr: nameAr, socialStatusId, caseTypeIds, head: familyHead(nameAr) });
    return { id, nameAr };
  };
  const need = async (household, fields) => ({
    ...household,
    needId: (await must('Admin', 'POST', `/api/families/${household.id}/needs`, {
      beneficiaryId: null, categoryId, kind: 'Inventory', itemId: null, quantity: null, warehouseId: null, receiverName: null, receiverNationalId: null,
      receiverPhone: null, periodType: null, amount: null, accountId: null, expenseCategoryId: null, description: 'KPROOF وصف الاحتياج', priority: null, neededBy: null, notes: null, ...fields,
    })).id,
  });
  const deliver = await need(await family('أسرة أولى'), { itemId: item, quantity: 1 });
  const pay = await need(await family('أسرة ثانية'), { kind: 'Finance', amount: 731, accountId, expenseCategoryId });
  const late = await need(await family('أسرة ثالثة'), { itemId: item, quantity: 50, neededBy: day(-2) });
  const study = await family('أسرة رابعة');
  await must('Admin', 'PUT', `/api/families/${study.id}/research`, {
    researcherName: 'KPROOF باحث', researchDate: null, researcherOpinion: 'NeedsCompletion', aidInKind: true, aidCash: false, researcherNotes: null, reviewerName: null, reviewDate: null, reviewerNotes: null,
  });
  sql(`update shared.audit_logs set "timestamp" = "timestamp" - interval '8 days' where entity_name = 'FamilyResearch' and entity_id = '${study.id}';
       update ben."FamilyResearch" set "CreatedAtUtc" = "CreatedAtUtc" - interval '8 days' where "FamilyId" = '${study.id}';
       update ntf."Mornings" set "ToldOn" = "ToldOn" - 1 where "Kind" in (9, 10)`);
  return { deliver, pay, late, study };
}
const told = (role, kind, household) =>
  readUntil(async () => list(await must(role, 'GET', '/api/notifications?pageSize=50')).find((n) => n.kind === kind && !n.isDone && n.lineAr.includes(household.nameAr)), Boolean, 60000);

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });

/** Opens the notification of this family from the bell, as a person does; one that holds more families is opened at this one. */
async function open(s, kind, household, record, button, title) {
  const { page, net } = s;
  const row = await told(s.role, kind, household);
  await visit(page, '/home');
  await page.locator('[data-testid="bell"] button').click();
  const at = listWindow(page).locator(`[data-notification="${row.id}"]`);
  await at.waitFor({ timeout: 20000 });
  await settled(page);
  const text = spaces(await at.innerText());
  proof.check(`${s.role}: ${kind} says «${title}» and the family`, text.includes(title) && text.includes(household.nameAr) && !/غسالة|731|وصف الاحتياج/.test(text), text);
  const latin = await latinWords(page, '[role="dialog"]');
  proof.check(`${s.role}: Arabic only`, latin.length === 0, latin.join(' '));
  if (shots) await page.screenshot({ path: `${shots}/ntf-families-${s.name}-${kind}-list.png` });
  const from = net.length;
  await at.locator('[data-testid="notification-open"]').click();
  if (row.total > 1) await page.locator(`[data-record="${record}"]`).getByRole('button', { name: button }).click();
  return () => net.slice(from).filter((c) => c.method !== 'GET' && !c.path.startsWith('/api/notifications') && !c.path.endsWith('/preview')).map((c) => `${c.method} ${c.path}`);
}
async function finish(s, name, wrote) {
  await settled(s.page);
  proof.check(`${s.role}: and nothing is written`, wrote().length === 0, wrote().join(' '));
  if (shots) await s.page.screenshot({ path: `${shots}/ntf-families-${s.name}-${name}.png` });
  await proof.axe(s, name);
  await proof.step(s, name);
}

/** The confirmation of one need: its effect, and the button that is not pressed. */
async function confirmation(s, kind, household, button, title) {
  const wrote = await open(s, kind, household, household.needId, button, title);
  const { page } = s;
  await proof.until(`${s.role}: «${button}» opens the confirmation of the need`, async () => new URL(page.url()).pathname === '/beneficiaries/needs/execute' && (await page.locator('[data-testid="press-doc"]').count()) === 1, () => page.url());
  proof.check(`${s.role}: with the family's document`, spaces(await page.locator('[data-testid="press-doc"]').innerText()).includes(household.nameAr));
  proof.check(`${s.role}: ready to confirm`, await page.locator('[data-testid="press-page-confirm"] button, button[data-testid="press-page-confirm"]').first().isEnabled());
  await finish(s, `confirm-${kind}`, wrote);
}

const browser = await launch();
try {
  const d = await seed();
  const phone = { viewport: { width: 390, height: 844 }, touch: true };
  const keeper = Object.assign(await login(browser, 'Storekeeper'), { name: 'keeper' });
  await confirmation(keeper, 7, d.deliver, 'تسليم', 'للتسليم');
  const mobile = Object.assign(await login(browser, 'Storekeeper', phone), { name: 'keeper-phone' });
  await confirmation(mobile, 7, d.deliver, 'تسليم', 'للتسليم');
  const accountant = Object.assign(await login(browser, 'Accountant'), { name: 'accountant' });
  await confirmation(accountant, 8, d.pay, 'صرف', 'بانتظار الصرف');

  const officer = Object.assign(await login(browser, 'BeneficiaryOfficer'), { name: 'officer' });
  const { page } = officer;
  let wrote = await open(officer, 9, d.late, d.late.needId, 'عرض', 'تأخر تلبية');
  await proof.until('the late need opens in its window on the needs page', async () => page.url().endsWith(`/beneficiaries/needs?open=${d.late.needId}`) && (await page.getByRole('dialog').filter({ hasText: d.late.nameAr }).count()) === 1, () => page.url());
  await finish(officer, 'need', wrote);

  wrote = await open(officer, 10, d.study, d.study.id, 'إكمال', 'بانتظار الإكمال');
  const form = page.locator('[data-testid="research-form"]');
  await form.waitFor({ timeout: 30000 }).catch(() => {}); // it opens once the research has come, which a busy machine takes its time for
  await proof.until('«إكمال» opens the research at its form', async () => (await form.count()) === 1, () => page.url());
  await proof.until('and the address keeps the research alone', () => new URL(page.url()).pathname === `/beneficiaries/${d.study.id}/research` && !page.url().includes('do='), () => page.url());
  proof.check('filled with what is saved', (await form.locator('select').first().inputValue()) === 'NeedsCompletion' && (await form.locator('input').first().inputValue()) === 'KPROOF باحث');
  await finish(officer, 'research', wrote);
  await form.getByRole('button', { name: 'إلغاء' }).click();
  await form.waitFor({ state: 'detached', timeout: 10000 });
  await page.reload();
  await settled(page);
  proof.check('and it opens once: a reload shows the file alone', (await form.count()) === 0);

  for (const s of [keeper, mobile, accountant, officer]) {
    const failed = failedCalls(s.net);
    proof.check(`${s.name}: no failed call`, failed.length === 0, JSON.stringify(failed));
    await s.context.close();
  }
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  await browser.close();
  proof.finish();
}
