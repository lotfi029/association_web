// Linux cloud container only. UIA-W live-proof data, idempotent: enough KPROOF-UIA rows that the paged lists have more
// than one page (a fresh cloud database has none). Creates only, never deletes (BR-007). UTF-8 JSON from node.
//   node e2e/cloud/uia-seed.mjs
import { familyHead } from './famlib.mjs';
import { api, must } from './api.mjs';
import { log } from './login.mjs';

const TAG = 'KPROOF-UIA';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const list = (d) => (Array.isArray(d) ? d : (d?.items ?? []));

async function ensureLookup(path, name) {
  const rows = list(await must('Admin', 'GET', `${path}?includeInactive=true`));
  return rows.find((r) => r.nameAr === name)?.id ?? (await must('Admin', 'POST', path, { nameAr: name })).id;
}

// ─── beneficiaries: 45 (lists page at 20) ─────────────────────────────────────────────────────────────────────────
const statusId = await ensureLookup('/api/social-statuses', `${TAG} حالة`);
const caseTypeId = await ensureLookup('/api/case-types', `${TAG} نوع`);
const bens = list(await must('Admin', 'GET', `/api/beneficiaries?includeInactive=true&searchText=${encodeURIComponent(TAG)}`));
for (let i = bens.length + 1; i <= 45; i++) {
  await must('Admin', 'POST', '/api/beneficiaries', {
    fullNameAr: `${TAG} مستفيد ${String(i).padStart(2, '0')}`,
    socialStatusId: statusId,
    caseTypeIds: [caseTypeId],
    notes: TAG,
    head: familyHead(`${TAG} رب ${String(i).padStart(2, '0')}`),
  });
}
log(`beneficiaries: ${Math.max(45, bens.length)} ${TAG}`);

// ─── inventory: 200 draft receipts in the Storekeeper's store (stock entries page 3; d8 needs > 200 for Admin) ──────
const mine = await must('Storekeeper', 'GET', '/api/inventory/warehouses/mine');
const wh = mine.warehouses.find((w) => w.code === 'KPROOF-MAIN') ?? mine.warehouses[0];
const suppliers = list(await must('Admin', 'GET', '/api/suppliers'));
const donor = suppliers.find((s) => s.isActive);
// INV2-S8: a receipt is a stock entry (Receipt / Donation; the old ones were migrated with their ids, D5). Draft
// receipts in this store are counted through the stock entries list (it can't search notes), topped up to 200.
const drafts = (await must('Storekeeper', 'GET', `/api/inventory/stock-entries?warehouseId=${wh.id}&type=Receipt&status=Draft&page=1&pageSize=1`)).totalCount;
const receipts = { length: drafts };
// a Draft needs a line (StockEntry.NoItems): any active, non-lendable, untracked product
const products = list(await must('Admin', 'GET', '/api/inventory/products'));
const lineProduct = products.find((p) => p.isActive && !p.isLendable && !p.isBatchTracked);
let made = 0;
for (let i = drafts + 1; i <= 200; i++, made++) {
  await must('Storekeeper', 'POST', '/api/inventory/stock-entries', {
    header: {
      entryType: 'Receipt', purpose: 'Donation', postingDate: today, sourceWarehouseId: null, targetWarehouseId: wh.id, supplierId: donor.id,
      familyId: null, beneficiaryId: null, kitchenId: null, kitchenRequestId: null, purchaseOrderId: null, sourceEntryId: null,
      stockSource: null, stockSourceSupplierId: null, reason: null, referenceNumber: `${TAG}-${i}`, notes: `${TAG} ${i}`,
    },
    lines: [{ productId: lineProduct.id, quantity: 1 }],
    submit: false,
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
