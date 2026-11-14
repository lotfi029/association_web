// Linux cloud container only. UIA-W live-proof data, idempotent: enough KPROOF-UIA rows that the paged lists have more
// than one page (a fresh cloud database has none). Creates only, never deletes (BR-007). UTF-8 JSON from node.
//   node e2e/cloud/uia-seed.mjs
import { familyHead } from './famlib.mjs';
import { execFileSync } from 'node:child_process';
import { api, client, must, tokenFor } from './api.mjs';
import { log } from './login.mjs';

const TAG = 'KPROOF-UIA';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const list = (d) => (Array.isArray(d) ? d : (d?.items ?? []));

async function ensureLookup(path, name) {
  const rows = list(await must('Admin', 'GET', `${path}?includeInactive=true`));
  return rows.find((r) => r.nameAr === name)?.id ?? (await must('Admin', 'POST', path, { nameAr: name })).id;
}

// ─── beneficiaries: 45 (lists page at 20) ─────────────────────────────────────────────────────────────────────────
// INV3-W: through `/api/families` (the FC body: family + head, a governorate, the social status on the person), not the
// one-release `/api/beneficiaries` alias. UIA_BEN_TAG / UIA_BEN_COUNT let a probe run prove the body on a fresh tag.
const BEN_TAG = process.env.UIA_BEN_TAG ?? TAG;
const BEN_COUNT = Number(process.env.UIA_BEN_COUNT ?? 45);
const statusId = await ensureLookup('/api/social-statuses', `${TAG} حالة`);
const caseTypeId = await ensureLookup('/api/case-types', `${TAG} نوع`);
const governorateId = list(await must('Admin', 'GET', '/api/governorates')).find((g) => g.isActive !== false)?.id;
if (!governorateId) throw new Error('uia-seed: no active governorate - add one in «إعدادات الوحدة» first');
const bens = list(await must('Admin', 'GET', `/api/families?includeInactive=true&searchText=${encodeURIComponent(BEN_TAG)}`));
for (let i = bens.length + 1; i <= BEN_COUNT; i++) {
  const nn = String(i).padStart(2, '0');
  await must('Admin', 'POST', '/api/families', {
    family: {
      nameAr: `${BEN_TAG} مستفيد ${nn}`,
      phone: null,
      declaredHouseholdSize: 1,
      address: null,
      notes: BEN_TAG,
      caseTypeIds: [caseTypeId],
      priorityId: null,
      incomeStatusId: null,
      monthlyIncome: null,
      incomeSources: null,
      governorateId,
    },
    head: { ...familyHead(`${BEN_TAG} رب ${nn}`), socialStatusId: statusId },
  });
}
log(`beneficiaries: ${Math.max(BEN_COUNT, bens.length)} ${BEN_TAG}`);

// ─── inventory: 200 draft purchase receipts in the Storekeeper's store (the documents list's page 3; d8 needs > 200) ──
// INV3-W: V3 has no stock entries - a receipt is a purchase receipt (PR, Donation) document. The INV2 store
// «KPROOF-MAIN» was deleted with the INV2 data (D11), so the drafts live in their own KPROOF-UIA warehouse the
// Storekeeper keeps (not the shared KPROOF-INV3 fixture's main, whose document counts other proofs read). The line's
// item is a KPROOF-UIA item in its own group and unit (V3 items need both).
const sql1 = (q) => execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', process.env.AMS_CR_DB ?? 'ams_modular', '-AtX', '-c', q], { encoding: 'utf8', env: process.env }).trim().split('\n')[0];
const WH_CODE = 'KPROOF-UIA-MAIN';
const warehousesAll = list(await must('Admin', 'GET', '/api/inventory/warehouses?includeInactive=true&kind=All'));
const whId = warehousesAll.find((w) => w.code === WH_CODE)?.id
  ?? (await must('Admin', 'POST', '/api/inventory/warehouses', { code: WH_CODE, nameAr: `${TAG} مخزن`, warehouseType: 'Main', address: null, notes: TAG })).id;
const skId = sql1(`select "Id" from hr."AspNetUsers" where lower("Email") = lower('kproof.storekeeper@local') limit 1`);
if (!(await must('Admin', 'GET', `/api/inventory/warehouses/${whId}/keepers`)).some((k) => k.employeeId === skId)) {
  await must('Admin', 'POST', `/api/inventory/warehouses/${whId}/keepers`, { employeeId: skId });
}
const wh = { id: whId, code: WH_CODE };
const groupName = `${TAG} مجموعة`;
const groupId = list(await must('Admin', 'GET', '/api/inventory/item-groups?includeInactive=true')).find((g) => g.nameAr === groupName)?.id
  ?? (await must('Admin', 'POST', '/api/inventory/item-groups', { nameAr: groupName, parentId: null })).id;
const uomName = `${TAG} وحدة`;
const uomId = list(await must('Admin', 'GET', '/api/inventory/uoms?includeInactive=true')).find((u) => u.nameAr === uomName)?.id
  ?? (await must('Admin', 'POST', '/api/inventory/uoms', { nameAr: uomName, symbol: 'و', allowsFractions: false })).id;
const itemName = `${TAG} صنف`;
const lineItem = list(await must('Admin', 'GET', `/api/inventory/items?includeInactive=true&search=${encodeURIComponent(itemName)}`)).find((i) => i.nameAr === itemName)?.id
  ?? (await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr: itemName, itemGroupId: groupId, stockUomId: uomId, isTemplate: false, attributeIds: null, description: null })).id;
const suppliers = list(await must('Admin', 'GET', '/api/suppliers'));
const donor = suppliers.find((s) => s.isActive && s.supplierType !== 'Vendor');
// the list is a bare array + X-Total-Count (0-based page): count this store's Draft receipts, top up to 200
const draftsRes = await fetch(`${client.API_URL}/api/inventory/purchase-receipts?warehouseId=${wh.id}&status=Draft&page=0&pageSize=1`, {
  headers: { Authorization: `Bearer ${await tokenFor('Storekeeper')}` },
});
if (draftsRes.status !== 200) throw new Error(`draft receipts count: ${draftsRes.status}`);
const drafts = Number(draftsRes.headers.get('x-total-count'));
const receipts = { length: drafts };
let made = 0;
for (let i = drafts + 1; i <= 200; i++, made++) {
  await must('Storekeeper', 'POST', '/api/inventory/purchase-receipts', {
    header: {
      postingDate: today, sourceWarehouseId: null, targetWarehouseId: wh.id, receiptKind: 'Donation', supplierId: donor.id,
      issueTo: null, familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: `${TAG}-${i}`,
      notes: `${TAG} ${i}`,
    },
    lines: [{
      itemId: lineItem, uomId: null, qty: 1, rate: 1, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null,
      serialNumbers: null, autoNumber: false, unitIds: null, notes: null,
    }],
  });
}
log(`receipts: ${receipts.length} found, ${made} created in ${wh.code}`);

// ─── employees: up to 30 (the employees pager shows above 20) ────────────────────────────────────────────────────────
const emps = await must('HR', 'GET', '/api/employees?page=0&pageSize=200');
const dep = list(await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
const job = list(await must('Admin', 'GET', '/api/job-titles')).find((j) => j.isActive);
const contract = list(await must('Admin', 'GET', '/api/contract-types')).find((c) => c.isActive);
for (let i = emps.totalCount + 1; i <= 30; i++) {
  await must('Admin', 'POST', '/api/employees', {
    firstNameAr: 'KPROOF', lastNameAr: `UIA موظف ${i}`,
    nationalId: `2900101017${String(100 + i).padStart(3, '0')}1`,
    jobTitleId: job.id, departmentId: dep.id, contractTypeId: contract.id, hireDate: '2026-01-01', notes: TAG,
  });
}
log(`employees: ${Math.max(30, emps.totalCount)}`);

// ─── finance: a general-fund cash account and 45 pending incomes (transactions + the approval queue) ────────────────
const funds = await must('Admin', 'GET', '/api/finance/funds');
const gen = funds.find((f) => f.code === 'GEN');
let accounts = await must('Admin', 'GET', '/api/finance/accounts');
let account = accounts.find((a) => a.nameAr === `${TAG} خزينة`);
if (!account) {
  await must('Admin', 'POST', '/api/finance/accounts', {
    nameAr: `${TAG} خزينة`, type: 'Cash', fundId: gen.id, bankName: null, bankBranch: null, accountNumber: null, iban: null,
    custodianEmployeeId: null, openingBalance: 0, openingDate: today, notes: TAG,
  });
  accounts = await must('Admin', 'GET', '/api/finance/accounts');
  account = accounts.find((a) => a.nameAr === `${TAG} خزينة`);
}
const cats = await must('Accountant', 'GET', `/api/finance/lookups/categories?fundId=${gen.id}`);
const donations = cats.find((c) => c.code === 'DONATIONS') ?? cats.find((c) => c.direction === 'Income');
const existing = await must('Accountant', 'GET', `/api/finance/transactions?search=${encodeURIComponent(TAG)}&size=1`);
for (let i = existing.totalCount + 1; i <= 45; i++) {
  const r = await api('Accountant', 'POST', '/api/finance/incomes', {
    date: today, amount: 10 + i, accountId: account.id, categoryId: donations.id, paymentMethod: null, sourceSupplierId: null,
    sourceText: `${TAG} متبرع ${i}`, reference: `${TAG}-${i}`, notes: TAG, kitchenId: null, seasonId: null,
  });
  if (r.status >= 300) throw new Error(`income ${i}: ${r.status} ${JSON.stringify(r.data)}`);
}
log(`incomes: ${Math.max(45, existing.totalCount)} ${TAG}`);

// 30 of them submitted, so FinanceManager's approval queue has more than one page (the Accountant has no queue).
const all = await must('Accountant', 'GET', `/api/finance/transactions?search=${encodeURIComponent(TAG)}&size=100`);
const pending = all.items.filter((t) => t.status === 'PendingApproval').length;
for (const t of all.items.filter((x) => x.status === 'Draft').slice(0, Math.max(0, 30 - pending))) {
  await must('Accountant', 'POST', `/api/finance/transactions/${t.id}/submit`);
}
log(`pending approval: ${(await must('FinanceManager', 'GET', '/api/finance/approvals?page=1&size=1')).totalCount}`);
