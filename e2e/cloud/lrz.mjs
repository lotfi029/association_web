// RETIRED (NOAPP, review 2026-12-16): this proof drove the retirement «اعتماد» step by a second person (one-step since NOAPP: Retirement.Request finishes it); those routes answer 410 Approval.RouteGone.
// The one-step actions are proved by the API's scripts/kproof/noapp/probe.mjs. Kept as history; it exits without running.
console.log('lrz.mjs is retired (NOAPP) - the approval steps it drove were removed.');
process.exit(0);
// Linux cloud container only. LR Z: the owner's acceptance walk (docs/LENDING-RETIREMENT-PLAN.md §14, items 1–12) per role -
// Storekeeper, InventoryManager, Admin and the Beneficiaries-only viewer (`kproof.benviewer`, R10; create it first with the
// API repo's `tools/proofs/lending/benviewer.mjs`). Data: a fresh KPROOF-LR world (`tools/proofs/lending/lrlib.mjs`).
// Item 3 needs a loan past its date: LR-FIX-1 makes it through the API - a «قرض قائم» (opening loan) dated 40 days ago,
// due 3 days ago (no SQL date move any more; LR-DEV-Z3 retired).
// Screenshots: e2e/cloud/out/lrz-*.png (git-ignored; the run report copies the ones it cites).

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
// Screenshots go next to this script, whatever the working directory (e2e/cloud/out/, git-ignored).
const OUT = new URL('./out/', import.meta.url).pathname;
import { ROLES, WEB_URL, fillDate, launch, latinWords, log, login, plainText, visibleGuids, visit } from './login.mjs';

ROLES.BenViewer = 'kproof.benviewer@local';
const API_DIR = process.env.AMS_API_DIR ?? join(process.cwd(), '..', 'association_api');
const lr = await import(pathToFileURL(join(API_DIR, 'tools/proofs/lending/lrlib.mjs')).href);
const { uploadPledge } = await import(pathToFileURL(join(API_DIR, 'tools/proofs/lending/upload.mjs')).href);
const ROOT = '0f1c0205-0000-7000-8000-000003000000'; // «أجهزة»
const CATEGORY = '0f1c0205-0000-7000-8000-000003010000';

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const q = (s) => lr.sql1(s);
const text = async (loc) => plainText(await loc.innerText()).replace(/\s+/g, ' ');

const w = await lr.world();
const t = w.tokens;
const { ids } = w;
for (const p of [ids.wheelchair, ids.crutch, ids.bed]) await w.lendable(p);
// 1. three wheelchairs from donor 1; crutches and a bed from donor 2; blankets (ordinary) for item 7.
await w.receipt(ids.w1, ids.d1, [[ids.wheelchair, 3, 2500]]);
await w.receipt(ids.w1, ids.d2, [[ids.crutch, 2, 300], [ids.bed, 1, 6000], [ids.blanket, 10, 50]]);
const wheelchairs = await w.units(ids.wheelchair, ids.w1);
check('A1 three AST_ units with the donor; stock 3',
  wheelchairs.length === 3 && wheelchairs.every((u) => /^AST_\d{6}$/.test(u.unitNumber) && u.supplierId === ids.d1) && w.stock(ids.wheelchair, ids.w1) === 3);
const line = await lr.api('POST', `/api/families/${ids.famA}/need-lines`, t.admin, {
  rootId: ROOT, beneficiaryId: null, categoryId: CATEGORY, description: 'KPROOF كرسي متحرك', quantity: 1, unit: null, unitCost: 2500,
  frequency: 'OneTime', startDate: lr.today(), neededBy: null, providerOrPlace: null, priority: 'Normal', status: 'Open', notes: null,
}, [200, 201]);

const lendApi = async (token, body, units, { pledge = true } = {}) => {
  const d = await lr.api('POST', '/api/inventory/lendings', token, {
    familyId: ids.famA, beneficiaryId: null, needLineId: null, warehouseId: ids.w1, purpose: 'KPROOF-LR', periodType: 'Fixed', lentOn: null,
    expectedReturnDate: lr.dayOffset(30), receiverName: 'KPROOF مستلم', receiverNationalId: null, receiverPhone: '01000000002', isHistorical: false,
    notes: null, unitIds: units, ...body,
  }, [201]);
  if (pledge) await uploadPledge(token, d.id);
  await lr.api('PUT', `/api/inventory/lendings/${d.id}/handover`, token, {}, [204]);
  return d;
};

const browser = await launch();
try {
  // ─── Storekeeper: items 2, 4, 5, 6 (refusal), 9 ───
  const sk = await login(browser, 'Storekeeper');
  let page = sk.page;
  await visit(page, `/beneficiaries/${ids.famA}/needs`);
  await page.getByTestId(`need-line-lend-${line.lineId}`).click();
  const wiz = page.getByTestId('lnd-wizard');
  await page.getByTestId('lnd-commitment-strip').waitFor({ timeout: 15000 });
  await page.getByTestId('wizard-next').click();
  await wiz.getByLabel('المخزن').selectOption({ label: `KPROOF-LR مخزن 1 ${w.tag}` });
  await wiz.getByTestId('lnd-unit-results').getByText(wheelchairs[0].unitNumber).click();
  await page.waitForTimeout(500);
  await page.getByTestId('wizard-next').click();
  const purpose = await wiz.getByLabel('الغرض').inputValue();
  check('A2.0 the purpose is NOT prefilled from the need line (LR-FIX-1, D15 - a medical category must not reach it)', purpose === '', purpose);
  await wiz.getByLabel('الغرض').fill('KPROOF-LR تنقل');
  await page.getByTestId('wizard-next').click();
  // «حفظ مسودة» first, print the pledge from the draft, then hand over with the signed copy (item 2's order).
  await wiz.getByText('حفظ مسودة', { exact: false }).first().click();
  await page.getByTestId('wizard-next').click();
  await page.getByTestId('wizard-save').click();
  await page.getByTestId('lnd-lending-page').waitFor({ timeout: 20000 });
  const [pledgePdf] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.getByRole('button', { name: 'طباعة الإقرار للتوقيع' }).click()]);
  check('A2.1 draft from the need line; the pledge prints (PDF)', pledgePdf.suggestedFilename().endsWith('.pdf'), pledgePdf.suggestedFilename());
  await page.getByTestId('lnd-handover').click();
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'pledge-signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% KPROOF\n%%EOF\n') });
  await page.getByRole('dialog').getByRole('button', { name: 'حفظ' }).click();
  await page.waitForTimeout(1500);
  const lendingA = new URL(page.url()).searchParams.get('open');
  for (let i = 0; i < 30 && q(`select "Status" from ben."NeedLines" where "Id"='${line.lineId}'`) !== '4'; i++) await new Promise((r) => setTimeout(r, 500));
  check('A2.2 handover: unit «لدى المستفيد», stock 2, need line «تم», a LendingOut ledger row',
    q(`select "Status" from inv."LendableUnits" where "Id"='${wheelchairs[0].id}'`) === '2' && w.stock(ids.wheelchair, ids.w1) === 2
      && q(`select "Status" from ben."NeedLines" where "Id"='${line.lineId}'`) === '4'
      // INV3-W: the V3 ledger - VoucherType 6 = LendingOut.
      && q(`select count(*) from inv."StockLedgerEntries" where "ItemId"='${ids.wheelchair}' and "WarehouseId"='${ids.w1}' and "VoucherType"=6 and not "IsReversal"`) === '1');
  await page.screenshot({ path: OUT + 'lrz-storekeeper-lending.png' });

  // 4. extend 30 days with a reason
  await page.getByTestId('lnd-period').click();
  const dlg = page.getByRole('dialog');
  const newDate = lr.dayOffset(120); // the default period is 90 days (Lending.DefaultPeriodDays)
  await fillDate(dlg.getByLabel('تاريخ الإرجاع الجديد'), newDate);
  await dlg.getByLabel('السبب', { exact: true }).fill('KPROOF-LR تمديد للعلاج');
  await dlg.getByRole('button', { name: 'حفظ' }).click();
  await page.waitForTimeout(1500);
  if (await dlg.count()) log(`period dialog still open: ${await text(dlg)}`);
  const pageText = await text(page.getByTestId('lnd-lending-page'));
  check('A4.1 extension: «تعديلات المدة» shows old → new date with the reason', pageText.includes('تعديلات المدة') && pageText.includes('KPROOF-LR تمديد للعلاج'));

  // 5. crutches: lend 2, return 1 good → PartiallyReturned; the other damaged → Returned, RTR pending, can't be lent
  const crutches = await w.units(ids.crutch, ids.w1);
  const lc = await lendApi(t.sk, {}, crutches.map((u) => u.id));
  const det = await lr.api('GET', `/api/inventory/lendings/${lc.id}`, t.sk);
  await lr.api('POST', `/api/inventory/lendings/${lc.id}/returns`, t.sk, { returnedOn: lr.today(), returnedByName: 'KPROOF', warehouseId: ids.w1, notes: null,
    lines: [{ lendingItemId: det.items[0].id, conditionIn: 'Good', outcome: 'ToStock', note: null }] }, [200, 201]);
  const partial = q(`select "Status" from inv."Lendings" where "Id"='${lc.id}'`);
  const damagedUnit = det.items[1].unitId;
  const ret = await lr.api('POST', `/api/inventory/lendings/${lc.id}/returns`, t.sk, { returnedOn: lr.today(), returnedByName: 'KPROOF', warehouseId: ids.w1, notes: null,
    lines: [{ lendingItemId: det.items[1].id, conditionIn: 'Damaged', outcome: 'ToRetirement', note: 'KPROOF مكسور' }] }, [200, 201]);
  check('A5 return 1 good → «مُعاد جزئيًا» (+1 stock); the other damaged → «مُعاد», RTR pending, unit not lendable',
    partial === '3' && q(`select "Status" from inv."Lendings" where "Id"='${lc.id}'`) === '4' && !!ret.retirementRequestId
      && q(`select "Status" from inv."LendableUnits" where "Id"='${damagedUnit}'`) === '4', `${partial} → ${q(`select "Status" from inv."Lendings" where "Id"='${lc.id}'`)}`);

  // 6. the Storekeeper can't approve
  await visit(page, `/inventory/lending?tab=retirement&open=${ret.retirementRequestId}`);
  await page.getByTestId('rtr-page').waitFor({ timeout: 15000 });
  check('A6.1 Storekeeper: no «اعتماد» on the request', (await page.getByTestId('rtr-approve').count()) === 0);

  // 9. the unit page history in order
  await visit(page, `/inventory/lending?tab=units&open=${wheelchairs[0].id}`);
  await page.getByTestId('lnd-unit-history').waitFor({ timeout: 15000 });
  const hist = await text(page.getByTestId('lnd-unit-history'));
  check('A9.1 «سجل الجهاز»: received, then handed over, each with its document', hist.indexOf('استلام') >= 0 && hist.indexOf('استلام') < hist.indexOf('تسليم') && hist.includes(wheelchairs[0].unitNumber) === false, hist.slice(0, 160));
  check('A no 403 / 5xx for Storekeeper', !sk.net.some((x) => x.status === 403 || x.status >= 500), sk.net.filter((x) => x.status === 403 || x.status >= 500).map((x) => `${x.status} ${x.path}`).join(','));
  await sk.context.close();

  // ─── InventoryManager: items 3, 4b, 6, 7, 11 ───
  const im = await login(browser, 'InventoryManager');
  page = im.page;
  // 3. a loan past its date for household B - a «قرض قائم» (LR-FIX-1), no SQL
  const lb = await lr.api('POST', '/api/inventory/lendings/opening', t.im, {
    familyId: ids.famB, beneficiaryId: null, needLineId: null, warehouseId: ids.w1, productId: ids.wheelchair, supplierId: ids.d1, count: 1,
    serialNumbers: null, condition: 'Good', unitValue: 2500, purpose: 'KPROOF-LR قرض قائم', periodType: 'Fixed', lentOn: lr.dayOffset(-40),
    expectedReturnDate: lr.dayOffset(-3), receiverName: 'KPROOF مستلم', receiverNationalId: null, receiverPhone: '01011112222', notes: null,
  }, [201]);
  await visit(page, '/inventory/lending?tab=dash');
  await page.getByText(lb.number).first().waitFor({ timeout: 15000 });
  const dash = await text(page.locator('main'));
  check('A3.1 dashboard «متأخرة» lists the loan with a call / WhatsApp link to the household\'s phone (LR-FIX-1: household first)',
    dash.includes(lb.number) && (await page.locator('[data-testid="lnd-dash-overdue"] a[href*="1000000000"]').count()) > 0);
  await visit(page, `/beneficiaries/${ids.famB}`);
  await page.getByTestId('profile-lending-overdue').waitFor({ timeout: 15000 });
  check('A3.2 profile chip «متأخر 1»', (await text(page.getByTestId('profile-lending-overdue'))).includes('متأخر 1'));

  // 4b. a bed «مفتوحة حتى الإرجاع» → never overdue; returned → من / إلى and the days
  const [bed] = await w.units(ids.bed, ids.w1);
  const lo = await lendApi(t.im, { familyId: ids.famC, periodType: 'Open', expectedReturnDate: null }, [bed.id]);
  const openRow = await lr.api('GET', `/api/inventory/lendings/${lo.id}`, t.im);
  const od = await lr.api('GET', `/api/inventory/lendings/${lo.id}`, t.im);
  await lr.api('POST', `/api/inventory/lendings/${lo.id}/returns`, t.im, { returnedOn: lr.today(), returnedByName: 'KPROOF', warehouseId: ids.w1, notes: null,
    lines: [{ lendingItemId: od.items[0].id, conditionIn: 'Good', outcome: 'ToStock', note: null }] }, [200, 201]);
  await visit(page, `/beneficiaries/${ids.famC}/lendings`);
  await page.getByTestId('family-lendings').waitFor({ timeout: 15000 });
  await page.locator('ams-paged-table').getByText(bed.unitNumber).first().waitFor({ timeout: 15000 });
  const famC = await text(page.getByTestId('family-lendings'));
  check('A4.2 Open loan never overdue; once returned «السجل» shows من / إلى and the days',
    openRow.lending.expectedReturnDate === null && openRow.lending.isOverdue === false && famC.includes(bed.unitNumber) && famC.includes('يومًا'));

  // 6. the InventoryManager approves the damaged crutch
  await visit(page, `/inventory/lending?tab=retirement&open=${ret.retirementRequestId}`);
  await page.getByTestId('rtr-approve').click();
  await page.getByRole('dialog').getByRole('button', { name: 'حفظ' }).click();
  await page.waitForTimeout(1500);
  check('A6.2 InventoryManager approves → unit «مُكهَّن»', q(`select "Status" from inv."LendableUnits" where "Id"='${damagedUnit}'`) === '5');
  await visit(page, `/reports?m=inventory&r=retirements&f.warehouseId=${ids.w1}`);
  const rtrNo = q(`select "Number" from inv."RetirementRequests" where "Id"='${ret.retirementRequestId}'`);
  await page.getByText(rtrNo).first().waitFor({ timeout: 15000 });
  check('A6.3 the retirement report lists it with reason and value', (await text(page.locator('main'))).includes(rtrNo));

  // 7. five blankets (a quantity line) - requested in the UI (LR-FIX-1), approved by another person (the Admin)
  const before = w.stock(ids.blanket, ids.w1);
  await visit(page, '/inventory/lending?tab=retirement');
  await page.getByTestId('rtr-new').click();
  const rdlg = page.getByRole('dialog');
  await rdlg.getByLabel('المخزن').selectOption({ label: `KPROOF-LR مخزن 1 ${w.tag}` });
  await rdlg.getByLabel('السبب').selectOption('Expired');
  await rdlg.getByTestId('quick-more').locator('button').click(); // FW: the request's details are under «المزيد من التفاصيل»
  await rdlg.getByLabel('التفاصيل').fill('KPROOF-LR بطاطين منتهية');
  await rdlg.getByTestId('rtr-add-line').click();
  const blanketOption = rdlg.getByLabel('الصنف', { exact: true }).locator('option', { hasText: `بطانية ${w.tag}` }).first();
  await blanketOption.waitFor({ state: 'attached', timeout: 15000 });
  await rdlg.getByLabel('الصنف', { exact: true }).selectOption({ label: (await blanketOption.innerText()).trim() });
  await rdlg.getByLabel('الكمية').fill('5');
  await rdlg.getByRole('button', { name: 'إرسال للاعتماد' }).click();
  await page.getByTestId('rtr-page').waitFor({ timeout: 15000 });
  const rqId = new URL(page.url()).searchParams.get('open');
  await lr.api('PUT', `/api/inventory/retirement-requests/${rqId}/approve`, t.admin, { note: null, disposalMethod: 'Scrap' }, [204]);
  check('A7 five blankets retired → stock −5', w.stock(ids.blanket, ids.w1) === before - 5, `${before} → ${w.stock(ids.blanket, ids.w1)}`);

  // 11. facet «متأخرة» and the wizard warning
  await visit(page, '/beneficiaries?f.lending=overdue');
  await page.getByPlaceholder('ابحث بالاسم أو رقم المستفيد', { exact: false }).fill(w.tag);
  await page.waitForTimeout(2000);
  const list = await text(page.locator('main'));
  check('A11.1 facet «متأخرة» → household B only', list.includes(`أسرة ب ${w.tag}`) && !list.includes(`أسرة أ ${w.tag}`) && !list.includes(`أسرة ج ${w.tag}`));
  await visit(page, `/inventory/lending?tab=lendings&new=1&familyId=${ids.famB}`);
  await page.getByTestId('lnd-overdue-warning').waitFor({ timeout: 15000 });
  check('A11.2 the wizard warns «لديه عهدة متأخرة»', (await text(page.getByTestId('lnd-overdue-warning'))).includes('لديه عهدة متأخرة'));
  await page.keyboard.press('Escape');
  check('A no 403 / 5xx for InventoryManager', !im.net.some((x) => x.status === 403 || x.status >= 500), im.net.filter((x) => x.status === 403 || x.status >= 500).map((x) => `${x.status} ${x.path}`).join(','));
  await im.context.close();

  // ─── Admin: items 8, 9b, 10 ───
  const admin = await login(browser, 'Admin');
  page = admin.page;
  await visit(page, `/sponsors/${ids.d1}/lending`);
  const kpi = await text(page.getByTestId('sponsor-lending'));
  const val = (label) => (kpi.match(new RegExp(`(\\d+) ${label}`)) ?? [])[1];
  // LR-FIX-1: B's overdue wheelchair is a «قرض قائم» unit from the same donor - 3 received + 1 opening = 4.
  check('A8 donor «أجهزة معارة»: 4 units (3 received + 1 opening loan), 2 on loan (A and B), households served 2', val('وحدات مُتبرَّع بها') === '4' && val('معارة الآن') === '2' && val('مستفيدون خدمتهم') === '2', kpi);
  // INV3-W: the old report link lands on the item page's «العُهدة» → «سجل الإعارات».
  await visit(page, `/reports?m=inventory&r=product-lending-history&f.productId=${ids.wheelchair}`);
  await page.getByTestId('item-lending').waitFor({ timeout: 15000 });
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/lending/history')),
    page.getByTestId('item-lending-subs').getByRole('radio', { name: 'سجل الإعارات', exact: true }).click(),
  ]);
  await page.waitForTimeout(500);
  await page.getByTestId('item-lending-list').getByText(lendingA ? q(`select "Number" from inv."Lendings" where "Id"='${lendingA}'`) : 'LND_').first().waitFor({ timeout: 15000 });
  check('A9.2 «سجل إعارات الصنف» lists every loan of the product', (await page.locator('[data-testid="item-lending-list"] tbody tr').count()) === Number(q(`select count(*) from inv."LendingItems" i join inv."LendableUnits" u on u."Id"=i."UnitId" where u."ItemId"='${ids.wheelchair}' and i."HandedOverAtUtc" is not null`)));
  await visit(page, `/beneficiaries/${ids.famA}/lendings`);
  await page.getByTestId('family-lending-open').waitFor({ timeout: 15000 });
  const famA = await text(page.getByTestId('family-lendings'));
  check('A10.1 «العهد المعارة»: the wheelchair under «لديه الآن», the returned crutches under «السجل»',
    famA.includes(wheelchairs[0].unitNumber) && crutches.every((c) => famA.includes(c.unitNumber)));
  check('A10.2 header chip', (await page.getByTestId('profile-lending-chip').count()) === 1);
  const [stmt] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.getByTestId('family-lending-statement').click()]);
  check('A10.3 «طباعة كشف العهد» prints', stmt.suggestedFilename().endsWith('.pdf'));
  await visit(page, `/beneficiaries/${ids.famA}/history`);
  await page.getByTestId('history-lending').click();
  const kinds = await page.getByTestId('history-event').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
  check('A10.4 «السجل»: handover, extension and return events', ['LendingHandedOver', 'LendingPeriodChanged', 'LendingItemsReturned'].every((k) => kinds.includes(k)), kinds.join(','));
  await page.screenshot({ path: OUT + 'lrz-admin-history.png' });
  check('A no 403 / 5xx for Admin', !admin.net.some((x) => x.status === 403 || x.status >= 500), admin.net.filter((x) => x.status === 403 || x.status >= 500).map((x) => `${x.status} ${x.path}`).join(','));
  await admin.context.close();

  // ─── Beneficiaries-only viewer: item 12 ───
  const bv = await login(browser, 'BenViewer');
  page = bv.page;
  check('A12.1 no inventory module in the sidebar', (await page.locator('[data-mod-id="inv"]').count()) === 0);
  await visit(page, `/beneficiaries/${ids.famA}/lendings`);
  await page.getByTestId('family-lendings').waitFor({ timeout: 15000 });
  const ro = await text(page.getByTestId('family-lendings'));
  check('A12.2 read-only: no «إعارة جديدة», no return / period link, no value',
    (await page.getByTestId('family-lending-new').count()) === 0 && !ro.includes('استلام مرتجع') && ro.includes(wheelchairs[0].unitNumber) && !/ج\.م|جنيه/.test(ro));
  check('A12.3 no CSV without Export', (await page.getByTestId('family-lending-csv').count()) === 0);
  await visit(page, `/beneficiaries/${ids.famA}/needs`);
  check('A12.4 no «إعارة» on need lines', (await page.locator('[data-testid^="need-line-lend-"]').count()) === 0);
  check('A12.5 no GUID, Arabic only', (await visibleGuids(page)).length === 0 && (await latinWords(page)).length === 0);
  check('A12.6 no 5xx for the viewer', !bv.net.some((x) => x.status >= 500));
  await page.screenshot({ path: OUT + 'lrz-benviewer.png' });
  await bv.context.close();
} finally {
  await browser.close();
}
log(`${failures === 0 ? 'ALL PASS' : `${failures} FAILED`} (${WEB_URL})`);
process.exit(failures === 0 ? 0 : 1);
