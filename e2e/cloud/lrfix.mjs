// Linux cloud container only. LR-FIX-1 (the two implementation reviews) - the web side:
//   1. (INV3-W) «تسجيل أجهزة»: no batch field (V3 has none); the dialog offers lending items only and the date;
//   2. a lost device: the retirement page says so, offers no «رفض» / «إلغاء الطلب»; once approved, «عُثر عليه» brings it back
//      (status «متاحة», stock +1);
//   3. «قرض قائم» (M1, InventoryManager): saved and handed over, the lending page says «قرض قائم عند بدء النظام»;
//   5. (LR-FIX-2) the «كل الحالات» filter can be chosen again; «عُثر عليه» disappears once found; the opening-loan dialog
//      offers a donor and «تغيير» clears the household's person;
//   4. the household page as the Beneficiaries-only viewer: «السجل» filters, the card's person and «طباعة الإقرار» (a PDF
//      through the household route), the members tab's «عهدة» badge opens the person's items.
// Run: source the API env (AMS_KPROOF_DB, AMS_TEST_PASSWORD), then `node e2e/cloud/lrfix.mjs`.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROLES, launch, latinWords, log, login, plainText, visibleGuids, visit } from './login.mjs';

ROLES.BenViewer = 'kproof.benviewer@local';
const API_DIR = process.env.AMS_API_DIR ?? join(process.cwd(), '..', 'association_api');
const lr = await import(pathToFileURL(join(API_DIR, 'tools/proofs/lending/lrlib.mjs')).href);
const { uploadPledge } = await import(pathToFileURL(join(API_DIR, 'tools/proofs/lending/upload.mjs')).href);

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
await w.lendable(ids.crutch);
await w.receipt(ids.w1, ids.d1, [[ids.crutch, 2, 300], [ids.blanket, 4, 50]]);
await w.receipt(ids.w1, ids.d2, [[ids.blanket, 3, 60]]);

// a lent crutch reported lost by household B, its request approved by the InventoryManager after the UI checks
const crutches = (await w.units(ids.crutch, ids.w1)).filter((u) => u.status === 'Available');
const lend = async (familyId, unitIds, body = {}) => {
  const d = await lr.api('POST', '/api/inventory/lendings', t.sk, {
    familyId, beneficiaryId: null, warehouseId: ids.w1, purpose: 'KPROOF-LR-FIX', periodType: 'Fixed', lentOn: null,
    expectedReturnDate: lr.dayOffset(30), receiverName: 'KPROOF مستلم', receiverNationalId: null, receiverPhone: null, isHistorical: false,
    notes: null, unitIds, ...body,
  }, [201]);
  await uploadPledge(t.sk, d.id);
  await lr.api('PUT', `/api/inventory/lendings/${d.id}/handover`, t.sk, {}, [204]);
  return { ...d, items: (await lr.api('GET', `/api/inventory/lendings/${d.id}`, t.sk)).items };
};
const lost = await lend(ids.famB, [crutches[0].id]);
const ret = await lr.api('POST', `/api/inventory/lendings/${lost.id}/returns`, t.sk, {
  returnedOn: lr.today(), returnedByName: 'KPROOF', warehouseId: ids.w1, notes: null,
  lines: [{ lendingItemId: lost.items[0].id, conditionIn: 'Damaged', outcome: 'Lost', note: 'KPROOF فُقد' }],
}, [201]);
// household A: a lending to the son (for the person filter and the card)
const toMember = await lend(ids.famA, [crutches[1].id], { beneficiaryId: ids.memberA });

const browser = await launch();
try {
  // ─── InventoryManager: 1, 2, 3 ───
  const im = await login(browser, 'InventoryManager');
  let page = im.page;

  // 1. register dialog (INV3-W: no batch; lending items only)
  await visit(page, '/inventory/lending?tab=units');
  await page.getByTestId('lnd-register').click();
  const reg = page.getByRole('dialog');
  await page.waitForTimeout(800);
  const itemOptions = await reg.getByLabel('الصنف').locator('option').allInnerTexts();
  check('1.1 no batch field; the item list holds the crutch, never the ordinary blanket',
    (await reg.getByLabel('الدفعة').count()) === 0 && itemOptions.some((o) => o.includes(`عكاز ${w.tag}`)) && !itemOptions.some((o) => o.includes(`بطانية ${w.tag}`)),
    `${itemOptions.length} options`);
  await reg.getByTestId('quick-more').locator('button').click(); // FW: the optional date is under «المزيد من التفاصيل»
  await reg.getByLabel('تاريخ الاستلام (اختياري)').waitFor({ timeout: 5000 }).catch(() => {});
  check('1.2 «تاريخ الاستلام» is offered', (await reg.getByLabel('تاريخ الاستلام (اختياري)').count()) === 1);
  await reg.getByRole('button', { name: 'إلغاء' }).click();

  // 2. the lost device's request
  await visit(page, `/inventory/lending?tab=retirement&open=${ret.retirementRequestId}`);
  await page.getByTestId('rtr-page').waitFor({ timeout: 15000 });
  check('2.1 the lost request says it can only be approved; no «رفض»',
    (await page.getByTestId('rtr-lost-note').count()) === 1 && (await page.getByTestId('rtr-reject').count()) === 0 && (await page.getByTestId('rtr-approve').count()) === 1);
  check('2.2 the line is marked «مفقود»', (await text(page.getByTestId('rtr-page'))).includes('مفقود'));
  check('2.3 no «إلغاء الطلب» for a request raised by a return', (await page.getByTestId('rtr-cancel').count()) === 0);
  await page.getByTestId('rtr-approve').click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'تكهين', exact: true }).click();
  await page.waitForTimeout(1500);
  check('2.4 approved → the unit is Retired', q(`select "Status" from inv."LendableUnits" where "Id"='${crutches[0].id}'`) === '5');
  const s0 = w.stock(ids.crutch, ids.w1);
  await visit(page, `/inventory/lending?tab=units&open=${crutches[0].id}`);
  await page.getByTestId('lnd-unit-found').waitFor({ timeout: 15000 });
  await page.getByTestId('lnd-unit-found').click();
  const fd = page.getByRole('dialog').last();
  await fd.getByLabel('المخزن').selectOption({ label: `KPROOF-LR مخزن 1 ${w.tag}` });
  await fd.getByLabel('ملاحظة').fill('KPROOF وُجد عند الجيران');
  await fd.getByRole('button', { name: 'عُثر عليه', exact: true }).click();
  await page.waitForTimeout(1500);
  check('2.5 «عُثر عليه» → Available in w1, stock +1',
    q(`select "Status" from inv."LendableUnits" where "Id"='${crutches[0].id}'`) === '1' && w.stock(ids.crutch, ids.w1) === s0 + 1, `${s0} → ${w.stock(ids.crutch, ids.w1)}`);
  await page.getByRole('dialog').getByRole('tab', { name: 'السجل' }).click();
  await page.getByTestId('lnd-unit-history').waitFor({ timeout: 15000 });
  check('2.6 the unit history shows «عُثر عليه»', (await text(page.getByTestId('lnd-unit-history'))).includes('عُثر عليه'));

  // 5. (LR-FIX-2) a filter goes back to «الكل»; a found unit no longer offers «عُثر عليه»
  await visit(page, '/inventory/lending?tab=units');
  await page.getByTestId('filters-open').click();
  const statusFilter = page.getByRole('dialog').getByLabel('الحالة', { exact: true });
  await statusFilter.selectOption({ label: 'متاح' });
  await page.waitForTimeout(800);
  let back = true;
  try {
    await statusFilter.selectOption({ label: 'كل الحالات' }, { timeout: 3000 });
  } catch {
    back = false;
  }
  check('5.1 «كل الحالات» can be chosen again after a status', back && (await statusFilter.inputValue()) === '');
  await visit(page, `/inventory/lending?tab=units&open=${crutches[0].id}&at=log`);
  await page.getByTestId('lnd-unit-history').waitFor({ timeout: 15000 });
  check('5.2 a found unit offers no «عُثر عليه»', (await page.getByTestId('lnd-unit-found').count()) === 0);

  // 3. «قرض قائم»
  await w.lendable(ids.bed);
  await visit(page, '/inventory/lending?tab=lendings');
  await page.getByTestId('lnd-opening-new').click();
  const od = page.getByTestId('lnd-opening');
  await od.getByLabel('ابحث عن المستفيد').fill(`أسرة ج ${w.tag}`);
  await od.getByTestId('lnd-opening-families').locator('label').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await od.getByTestId('lnd-opening-families').locator('label').first().click();
  check('5.3 the opening loan offers a donor', (await od.getByLabel('المتبرع (اختياري)').count()) === 1);
  await od.getByRole('button', { name: 'تغيير' }).click();
  await page.waitForTimeout(500);
  const personFields = await od.getByLabel('الفرد المستفيد (اختياري)').count();
  const searchBox = od.getByLabel('ابحث عن المستفيد');
  check('5.4 «تغيير» clears the person and the search', personFields === 0 && (await searchBox.count()) === 1 && (await searchBox.inputValue()) === '',
    `person fields ${personFields}, search boxes ${await searchBox.count()}`);
  await od.getByLabel('ابحث عن المستفيد').fill(`أسرة ج ${w.tag}`);
  await od.getByTestId('lnd-opening-families').locator('label').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await od.getByTestId('lnd-opening-families').locator('label').first().click();
  await od.getByLabel('المخزن (يعود إليه عند الإرجاع)').selectOption({ label: `KPROOF-LR مخزن 1 ${w.tag}` });
  await od.getByLabel('الصنف').selectOption({ label: `KPROOF-LR سرير طبي ${w.tag}` });
  await od.getByLabel('الغرض').fill('KPROOF-LR سرير منذ ما قبل النظام');
  await page.getByRole('button', { name: 'حفظ وتسليم' }).click();
  await page.getByTestId('lnd-lending-page').waitFor({ timeout: 20000 });
  const lp = await text(page.getByTestId('lnd-lending-page'));
  check('3.1 the opening loan is handed over and labelled «قرض قائم عند بدء النظام»', lp.includes('قرض قائم عند بدء النظام') && lp.includes('لدى الأسرة'), lp.slice(0, 120));
  check('3.2 no balance for the bed', q(`select count(*) from inv."StockBalances" where "ItemId"='${ids.bed}' and "ActualQty" <> 0`) === '0');
  check('3.3 D7: 0 rows', lr.invariantD7() === '');
  check('3.4 no 403 / 5xx for the InventoryManager', !im.net.some((x) => x.status === 403 || x.status >= 500), im.net.filter((x) => x.status === 403 || x.status >= 500).map((x) => `${x.status} ${x.path}`).join(','));
  await im.context.close();

  // ─── Beneficiaries-only viewer: 4 ───
  const bv = await login(browser, 'BenViewer');
  page = bv.page;
  await visit(page, `/beneficiaries/${ids.famA}/lendings`);
  await page.getByTestId('family-lending-filters').waitFor({ timeout: 15000 });
  const card = page.getByTestId('family-lending-open').locator('article').first();
  check('4.1 the card names the person', (await text(card)).includes('ابن أ'));
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), card.getByTestId('family-lending-card-pledge').click()]);
  const pdf = await download.createReadStream().then((s) => new Promise((res) => { const c = []; s.on('data', (d) => c.push(d)); s.on('end', () => res(Buffer.concat(c))); }));
  check('4.2 «طباعة الإقرار» downloads the signed PDF through the household route', pdf.subarray(0, 4).toString() === '%PDF');
  await page.getByTestId('family-lending-filters').getByLabel('الحالة').selectOption('closed');
  await page.waitForTimeout(1200);
  const table = page.locator('ams-paged-table');
  check('4.3 «السجل» filtered to «أُعيدت أو أُغلقت» → the open item is not in the table',
    (await table.count()) === 0 || !(await text(table)).includes(toMember.items[0].unitNumber));
  check('4.4 Arabic only, no GUID', (await latinWords(page)).length === 0 && (await visibleGuids(page)).length === 0, (await latinWords(page)).join(','));
  await visit(page, `/beneficiaries/${ids.famA}/members`);
  const memberNumber = q(`select "BeneficiaryNumber" from ben."Beneficiaries" where "Id"='${ids.memberA}'`);
  await page.getByTestId(`member-lending-link-${memberNumber}`).click();
  await page.getByTestId('family-lending-filters').waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  check('4.5 the «عهدة» badge opens the household tab filtered to that person', new URL(page.url()).searchParams.get('member') === ids.memberA
    && (await text(page.locator('ams-paged-table'))).includes(toMember.items[0].unitNumber));
  check('4.6 no 403 / 5xx for the viewer', !bv.net.some((x) => x.status === 403 || x.status >= 500), bv.net.filter((x) => x.status === 403 || x.status >= 500).map((x) => `${x.status} ${x.path}`).join(','));
  await bv.context.close();
} finally {
  await browser.close();
}
log(`LR-FIX web: ${failures === 0 ? 'all passed' : `${failures} failed`}`);
process.exit(failures ? 1 : 0);
