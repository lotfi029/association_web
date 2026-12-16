// RETIRED (NOAPP, review 2026-12-16): this proof drove the retirement approve route (NOAPP: one-step retirement); those routes answer 410 Approval.RouteGone.
// The one-step actions are proved by the API's scripts/kproof/noapp/probe.mjs. Kept as history; it exits without running.
console.log('lrw3.mjs is retired (NOAPP) - the approval steps it drove were removed.');
process.exit(0);
// Linux cloud container only. LR W3 (docs/LENDING-RETIREMENT-PLAN.md §8–§9): the donor's «أجهزة معارة» tab and the lending
// reports, on a fresh KPROOF-LR world (the API repo's `tools/proofs/lending/lrlib.mjs`): donor 1 gives 3 wheelchairs, one
// is lent to household A, one retired. As Admin:
//   1. /sponsors/<donor 1>/lending: units 3 · on loan 1 · retired 1 · households 1 - each equal to psql;
//   2. Reports «سجل الإعارات» filtered to household A: the one lending, no GUID, Arabic only; its CSV downloads;
//   3. «سجل إعارات الصنف» (needs the product): the row count = psql; «التكهين»: the approved request listed;
//   3b. «استخدام الأجهزة» and «الأجهزة حسب المتبرع» render, named;
//   4. «حركة المخزون»: the lending movements read «إعارة» (not the enum name).

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WEB_URL, launch, latinWords, log, login, plainText, visibleGuids, visit } from './login.mjs';

const API_DIR = process.env.AMS_API_DIR ?? join(process.cwd(), '..', 'association_api');
const lr = await import(pathToFileURL(join(API_DIR, 'tools/proofs/lending/lrlib.mjs')).href);
const { uploadPledge } = await import(pathToFileURL(join(API_DIR, 'tools/proofs/lending/upload.mjs')).href);

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const w = await lr.world();
const t = w.tokens;
await w.lendable(w.ids.wheelchair);
await w.receipt(w.ids.w1, w.ids.d1, [[w.ids.wheelchair, 3, 1500]]);
const units = await w.units(w.ids.wheelchair, w.ids.w1);
const draft = await lr.api('POST', '/api/inventory/lendings', t.admin, {
  familyId: w.ids.famA, beneficiaryId: null, needLineId: null, warehouseId: w.ids.w1, purpose: 'KPROOF-LR تنقل', periodType: 'Open',
  lentOn: null, expectedReturnDate: null, receiverName: 'KPROOF مستلم', receiverNationalId: null, receiverPhone: null, isHistorical: false,
  notes: null, unitIds: [units[0].id],
}, [201]);
await uploadPledge(t.admin, draft.id);
await lr.api('PUT', `/api/inventory/lendings/${draft.id}/handover`, t.admin, {}, [204]);
const rtr = await lr.api('POST', '/api/inventory/retirement-requests', t.sk, {
  warehouseId: w.ids.w1, reason: 'Damaged', details: 'KPROOF-LR', disposalMethod: null, unitIds: [units[1].id], lines: [],
}, [200, 201]);
await lr.api('PUT', `/api/inventory/retirement-requests/${rtr.id}/approve`, t.admin, { note: null, disposalMethod: 'Scrap' }, [204]);
const q = (s) => lr.sql1(s);
const sqlUnits = q(`select count(*) from inv."LendableUnits" where "SupplierId"='${w.ids.d1}' and "Status"<>6`);
const sqlOnLoan = q(`select count(*) from inv."LendableUnits" where "SupplierId"='${w.ids.d1}' and "Status"=2`);
const sqlRetired = q(`select count(*) from inv."LendableUnits" where "SupplierId"='${w.ids.d1}' and "Status"=5`);
log(`world ${w.tag}: donor units ${sqlUnits}, on loan ${sqlOnLoan}, retired ${sqlRetired}`);

const browser = await launch();
try {
  const admin = await login(browser, 'Admin');
  const page = admin.page;

  // 1. donor tab
  await visit(page, `/sponsors/${w.ids.d1}/lending`);
  await page.getByTestId('sponsor-lending').waitFor({ timeout: 15000 });
  const kpi = plainText(await page.getByTestId('sponsor-lending').innerText()).replace(/\s+/g, ' ');
  const val = (label) => (kpi.match(new RegExp(`(\\d+) ${label}`)) ?? [])[1];
  check('1.1 donor units / on loan / retired = psql', val('وحدات مُتبرَّع بها') === sqlUnits && val('معارة الآن') === sqlOnLoan && val('مُكهّنة') === sqlRetired, kpi);
  check('1.2 no GUID, Arabic only', (await visibleGuids(page)).length === 0 && (await latinWords(page)).length === 0, (await latinWords(page)).join(','));

  // 2. RP2
  await visit(page, `/reports?m=inventory&r=lendings&f.familyId=${w.ids.famA}`);
  await page.getByText(draft.number).first().waitFor({ timeout: 20000 });
  check('2.1 «سجل الإعارات» lists the household\'s lending', true, draft.number);
  check('2.2 no GUID, Arabic only', (await visibleGuids(page)).length === 0 && (await latinWords(page)).length === 0, (await latinWords(page)).join(','));
  const exportBtn = page.getByRole('button', { name: /تصدير/ }).first();
  if (await exportBtn.count()) {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), exportBtn.click()]);
    check('2.3 CSV downloads', dl.suggestedFilename().endsWith('.csv'), dl.suggestedFilename());
  } else {
    check('2.3 CSV button present', false);
  }

  // 3. RP7 + RP5
  // INV3-W: «سجل إعارات الصنف» is the item page's «العُهدة» now; the old report link redirects there.
  await visit(page, `/reports?m=inventory&r=product-lending-history&f.productId=${w.ids.wheelchair}`);
  await page.getByTestId('item-lending').waitFor({ timeout: 20000 });
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/lending/history')),
    page.getByTestId('item-lending-subs').getByRole('radio', { name: 'سجل الإعارات', exact: true }).click(),
  ]);
  await page.waitForTimeout(500);
  await page.getByTestId('item-lending-list').getByText(units[0].unitNumber).first().waitFor({ timeout: 20000 });
  const rows = await page.locator('[data-testid="item-lending-list"] tbody tr').count();
  const sqlRows = q(`select count(*) from inv."LendingItems" i join inv."Lendings" l on l."Id"=i."LendingId" join inv."LendableUnits" u on u."Id"=i."UnitId"
    where u."ItemId"='${w.ids.wheelchair}' and i."HandedOverAtUtc" is not null`);
  check('3.1 «سجل إعارات الصنف» rows = psql', String(rows) === sqlRows, `${rows} vs ${sqlRows}`);
  await visit(page, `/reports?m=inventory&r=retirements&f.warehouseId=${w.ids.w1}`);
  const rtrNumber = q(`select "Number" from inv."RetirementRequests" where "Id"='${rtr.id}'`);
  await page.getByText(rtrNumber).first().waitFor({ timeout: 20000 });
  check('3.2 «التكهين» lists the approved request', true, rtrNumber);

  // 3b. RP4 / RP6
  await visit(page, `/reports?m=inventory&r=lending-utilisation&f.productId=${w.ids.wheelchair}`);
  await page.getByText(`كرسي متحرك ${w.tag}`).first().waitFor({ timeout: 20000 });
  check('3.3 «استخدام الأجهزة» lists the product', true);
  await visit(page, `/reports?m=inventory&r=lending-by-donor&f.supplierId=${w.ids.d1}`);
  await page.getByText(`مؤسسة الخير ${w.tag}`).first().waitFor({ timeout: 20000 });
  check('3.4 «الأجهزة حسب المتبرع» names the donor (no id)', (await visibleGuids(page)).length === 0);

  // 4. stock movement labels - INV3-W5: the V3 ledger report (voucher words from the API's VoucherTypeAr).
  await visit(page, `/reports?m=inventory&r=stock-ledger&f.itemId=${w.ids.wheelchair}`);
  await page.waitForTimeout(2500);
  const text = plainText(await page.locator('main').innerText());
  check('4.1 the ledger reads «تسليم عهدة» / «تكهين», no enum names', text.includes('تسليم عهدة') && text.includes('تكهين') && !/LendingOut|Retirement/.test(text));
  check('no 403 / 5xx', !admin.net.some((x) => x.status === 403 || x.status >= 500), admin.net.filter((x) => x.status === 403 || x.status >= 500).map((x) => `${x.status} ${x.path}`).join(','));
} finally {
  await browser.close();
}
log(`${failures === 0 ? 'ALL PASS' : `${failures} FAILED`} (${WEB_URL})`);
process.exit(failures === 0 ? 0 : 1);
