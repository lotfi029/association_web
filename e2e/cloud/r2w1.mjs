// R2W1 proof (Finance rev. 2 data layer, node only): one GET per new client against the dev API as FinanceManager; each
// reply's JSON keys are diffed against the TypeScript model the client declares (`src/app/data/finance/models/*.ts`,
// read from source — one truth). Any extra or missing key is a failure. Nothing is written. R2W-FU adds the R2-FIX-1 /
// R2-FIX-2 reads (pending, collections, purchase candidates, payroll accounts).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { api } from './api.mjs';
import { log, Proof } from './login.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODELS = join(HERE, '..', '..', 'src', 'app', 'data', 'finance', 'models');
const proof = new Proof('r2w1');

/** interface name → its field names, from every rev. 2 model file. */
const fields = new Map();
for (const file of ['loan.model.ts', 'loan-setup.model.ts', 'entry.model.ts', 'asset.model.ts', 'payroll.model.ts', 'position.model.ts']) {
  const src = readFileSync(join(MODELS, file), 'utf8');
  for (const m of src.matchAll(/export interface (\w+) \{([\s\S]*?)\n\}/g)) {
    fields.set(m[1], [...m[2].matchAll(/^\s*readonly (\w+)\??:/gm)].map((f) => f[1]));
  }
}

function diff(label, obj, iface) {
  const want = fields.get(iface);
  if (!want) return proof.fail(`${label}: no model ${iface}`);
  if (!obj || typeof obj !== 'object') return proof.fail(`${label}: no object to compare (${JSON.stringify(obj)?.slice(0, 80)})`);
  const got = Object.keys(obj);
  const extra = got.filter((k) => !want.includes(k));
  const missing = want.filter((k) => !got.includes(k));
  proof.check(`${label} = ${iface}`, extra.length === 0 && missing.length === 0, `extra [${extra}] missing [${missing}]`);
}

const FM = 'FinanceManager';
const get = async (path) => {
  const r = await api(FM, 'GET', path);
  if (r.status !== 200) proof.fail(`GET ${path} → ${r.status}`);
  return r.data;
};

try {
  // loans-api
  const loans = await get('/api/finance/loans?page=0&pageSize=5');
  diff('GET /loans [0]', loans[0], 'LoanListItem');
  diff('GET /loans [0].figures', loans[0]?.figures, 'LoanFigures');
  const active = (await get('/api/finance/loans?lifecycle=Active&page=0&pageSize=1'))[0];
  const detail = await get(`/api/finance/loans/${active.id}`);
  diff('GET /loans/{id}', detail, 'LoanDetail');
  diff('GET /loans/{id} schedule[0]', detail.schedule[0], 'LoanInstallmentItem');
  // a loan with payments and one with contacts (the fin11 fixtures)
  let paid = null;
  let contacted = null;
  for (const l of await get('/api/finance/loans?page=0&pageSize=60')) {
    const d = await get(`/api/finance/loans/${l.id}`);
    if (!paid && d.payments.length) paid = d;
    if (!contacted && d.contacts.length) contacted = d;
    if (paid && contacted) break;
  }
  diff('GET /loans/{id} payments[0]', paid?.payments[0], 'LoanPaymentItem');
  diff('GET /loans/{id}/contacts [0]', contacted ? (await get(`/api/finance/loans/${contacted.loan.id}/contacts`))[0] : null, 'LoanContactItem');
  const preview = await get(`/api/finance/loans/${active.id}/collections/preview?amount=1`);
  diff('GET /loans/{id}/collections/preview', preview, 'LoanCollectionPreview');
  if (preview.coverage[0]) diff('… coverage[0] (I-5: no paidBefore)', preview.coverage[0], 'CoverageLineItem');
  const dash = await get('/api/finance/loans/dashboard');
  diff('GET /loans/dashboard', dash, 'LoanDashboard');
  diff('… overall', dash.overall, 'LoanOverallKpis');
  diff('… month', dash.month, 'LoanMonthKpis');
  if (dash.requiredThisMonth[0]) diff('… requiredThisMonth[0]', dash.requiredThisMonth[0], 'LoanRequiredRow');
  diff('… byCenter[0]', dash.byCenter[0], 'LoanGroupRow');
  diff('… last12Months[0]', dash.last12Months[0], 'LoanMonthRow');
  if (dash.topLate[0]) diff('… topLate[0]', dash.topLate[0], 'LoanLateRow');
  const fs = await get('/api/finance/loans/fund-summary');
  diff('GET /loans/fund-summary', fs, 'LoanFundSummary');
  if (fs.donors[0]) diff('… donors[0]', fs.donors[0], 'LoanDonorRow');

  // borrowers-api
  const borrowers = await get('/api/finance/borrowers?page=0&pageSize=1');
  diff('GET /borrowers [0]', borrowers[0], 'BorrowerItem');
  diff('GET /borrowers/{id}', await get(`/api/finance/borrowers/${active.borrowerId}`), 'BorrowerDetail');

  // loan-setup-api
  diff('GET /loans/centers [0]', (await get('/api/finance/loans/centers?includeInactive=true'))[0], 'LoanCenterItem');
  diff('GET /loans/villages [0]', (await get('/api/finance/loans/villages?includeInactive=true'))[0], 'LoanVillageItem');
  diff('GET /loans/projects [0]', (await get('/api/finance/loans/projects?includeInactive=true'))[0], 'LoanProjectItem');
  const products = await get('/api/finance/loans/products?includeInactive=true');
  diff('GET /loans/products [0]', products[0], 'LoanProductItem');
  diff('GET /loans/products/{id}', await get(`/api/finance/loans/products/${products[0].id}`), 'LoanProductItem');
  diff('GET /loans/settings', await get('/api/finance/loans/settings'), 'LoanSettings');
  diff('GET /loans/lookups/accounts [0]', (await get('/api/finance/loans/lookups/accounts'))[0], 'LoanAccountLookupItem');
  diff('GET /loans/lookups/centers [0]', (await get('/api/finance/loans/lookups/centers'))[0], 'LoanCenterItem');
  diff('GET /loans/lookups/villages [0]', (await get('/api/finance/loans/lookups/villages'))[0], 'LoanVillageItem');
  diff('GET /loans/lookups/projects [0]', (await get('/api/finance/loans/lookups/projects'))[0], 'LoanProjectItem');
  diff('GET /loans/lookups/products [0]', (await get('/api/finance/loans/lookups/products'))[0], 'LoanProductLookupItem');

  // entries-api
  const entries = await get('/api/finance/entries?page=0&pageSize=1');
  diff('GET /entries [0]', entries[0], 'EntryItem');
  diff('GET /entries/{id}', await get(`/api/finance/entries/${entries[0].id}`), 'EntryItem');
  const weOwe = await get('/api/finance/entries/open?side=weOwe');
  diff('GET /entries/open?side=weOwe [0]', weOwe[0], 'OpenAmountItem');

  // assets-api
  diff('GET /assets/categories [0]', (await get('/api/finance/assets/categories?includeInactive=true'))[0], 'AssetCategoryItem');
  const reg = await get('/api/finance/assets?page=0&pageSize=1');
  diff('GET /assets', reg, 'AssetRegister');
  diff('GET /assets items[0]', reg.items[0], 'AssetItem');
  const asset = await get(`/api/finance/assets/${reg.items[0].id}`);
  diff('GET /assets/{id}', asset, 'AssetDetail');
  const withDep = (await get('/api/finance/assets?page=0&pageSize=50')).items.find((a) => a.lastYear);
  if (withDep) diff('GET /assets/{id} depreciation[0]', (await get(`/api/finance/assets/${withDep.id}`)).depreciation[0], 'AssetDepreciationRow');
  diff('GET /assets/{id}/history [0]', (await get(`/api/finance/assets/${reg.items[0].id}/history`))[0], 'AssetHistoryItem');

  // payroll-api
  let sheet = null;
  for (let y = 2090; y <= 2099 && !sheet; y++) sheet = (await get(`/api/finance/payroll?year=${y}`)).find((p) => p.lines.length && p.documents.length) ?? null;
  diff('GET /payroll?year [posted]', sheet, 'PayrollItem');
  diff('… lines[0]', sheet?.lines[0], 'PayrollLineItem');
  diff('… documents[0]', sheet?.documents[0], 'PayrollDocumentItem');
  diff('GET /payroll/{id}', await get(`/api/finance/payroll/${sheet.id}`), 'PayrollItem');

  // position-api
  const pos = await get('/api/finance/reports/position');
  diff('GET /reports/position', pos, 'PositionReport');
  diff('… funds[0]', pos.funds[0], 'PositionFundRow');

  // R2W-FU (API master f8110ac): the R2-FIX-1 / R2-FIX-2 reads the web now uses
  const pending = await get('/api/finance/loans/pending');
  diff('GET /loans/pending', pending, 'LoanPendingWork');
  for (const [key, iface] of [['payouts', 'PendingLoanPayout'], ['collections', 'PendingLoanCollection'], ['reviewed', 'ReviewPendingCollection'], ['concurrentLoans', 'PendingConcurrentLoan'], ['writeOffs', 'PendingLoanWriteOff']]) {
    if (pending[key]?.[0]) diff(`… ${key}[0]`, pending[key][0], iface);
    else log(`/loans/pending ${key}: no row to compare`);
  }
  if (pending.concurrentLoans?.[0]?.otherLoans?.[0]) diff('… concurrentLoans[0].otherLoans[0]', pending.concurrentLoans[0].otherLoans[0], 'BorrowerOtherLoan');
  const cols = await get('/api/finance/loans/collections?page=1&pageSize=1');
  diff('GET /loans/collections', cols, 'LoanCollectionPage');
  diff('… items[0]', cols.items[0], 'LoanCollectionRow');
  const candidates = await get('/api/finance/assets/purchase-candidates');
  if (candidates[0]) diff('GET /assets/purchase-candidates [0]', candidates[0], 'AssetPurchaseCandidate');
  else log('/assets/purchase-candidates: no row to compare');
  let draft = null;
  for (let y = 2090; y <= 2105 && !draft; y++) draft = (await get(`/api/finance/payroll?year=${y}`)).find((p) => p.status === 'Draft' && p.net > 0) ?? null;
  if (draft) {
    const groups = await get(`/api/finance/payroll/${draft.id}/accounts`);
    diff('GET /payroll/{id}/accounts [0]', groups[0], 'PayrollFundAccounts');
    if (groups[0]?.accounts[0]) diff('… accounts[0]', groups[0].accounts[0], 'PayrollAccountOption');
  } else log('/payroll/{id}/accounts: no Draft sheet with a net to compare');

  // X-Total-Count on the 0-based lists (ServerPaging)
  const r = await api(FM, 'GET', '/api/finance/loans?page=0&pageSize=1');
  log(`loans X-Total-Count is read by ServerPaging; rows on hand ${r.data.length}`);
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  proof.finish();
}
