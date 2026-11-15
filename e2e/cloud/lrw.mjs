// Linux cloud container only. LR W1/W2 (lending & retirement, docs/LENDING-RETIREMENT-PLAN.md §11): the web screens
// against the API branch of LR_BASELINE. Data comes from the API repo's LR proof helper (`tools/proofs/lending/lrlib.mjs`,
// a fresh KPROOF-LR tag per run); the browser then drives the real screens:
//   1. «الأجهزة»: the received units listed by number, no GUID, Arabic only;
//   2. «إعارة جديدة» (M6): household → unit → period (default from the setting) → signed pledge → «حفظ وتسليم»;
//      the lending page shows «لدى المستفيد», psql shows the unit OnLoan and the stock down by one;
//   3. «استلام مرتجع» (M1): the lending is «مُعاد», the unit Available, the stock back;
//   4. «طلبات التكهين»: request as Admin («طلبته أنت — يعتمده شخص آخر»), approve as InventoryManager;
//   5. the product drawer's «جعله قابلًا للإعارة»;
//   6. responsive sweep 390 / 768 / 1100 / 1440 of the three lists (no horizontal scroll).
// Run: source the API env (AMS_KPROOF_DB, AMS_TEST_PASSWORD), then `node e2e/cloud/lrw.mjs`.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WEB_URL, launch, latinWords, log, login, plainText, responsiveSweep, visibleGuids, visit } from './login.mjs';

const API_DIR = process.env.AMS_API_DIR ?? join(process.cwd(), '..', 'association_api');
const lr = await import(pathToFileURL(join(API_DIR, 'tools/proofs/lending/lrlib.mjs')).href);

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const w = await lr.world();
await w.lendable(w.ids.wheelchair);
await w.lendable(w.ids.crutch);
await w.receipt(w.ids.w1, w.ids.d1, [
  [w.ids.wheelchair, 2, 1500, [`SN-W-${w.tag}-1`, `SN-W-${w.tag}-2`]],
  [w.ids.crutch, 2, 200],
]);
const units = await w.units(w.ids.wheelchair, w.ids.w1);
const unit = units[0];
const stockBefore = w.stock(w.ids.wheelchair, w.ids.w1);
log(`world ${w.tag}: ${units.length} wheelchairs, stock ${stockBefore}`);

const browser = await launch();
try {
  const admin = await login(browser, 'Admin');
  const page = admin.page;

  // 1. units list
  await visit(page, '/inventory/lending?tab=units');
  await page.getByLabel('بحث', { exact: true }).fill(w.tag);
  await page.waitForTimeout(800);
  await page.getByText(unit.unitNumber).first().waitFor({ timeout: 15000 });
  check('1.1 units list shows the received unit by number', true, unit.unitNumber);
  check('1.2 no GUID on the units page', (await visibleGuids(page)).length === 0);
  check('1.3 Arabic only', (await latinWords(page)).length === 0, (await latinWords(page)).join(','));
  await page.getByText(unit.unitNumber).first().click();
  await page.getByTestId('lnd-unit-history').waitFor({ timeout: 15000 });
  check('1.4 unit page + history «سجل الجهاز»', (await page.getByTestId('lnd-unit-history').locator('li').count()) >= 1);

  // 2. the wizard
  await visit(page, '/inventory/lending?tab=lendings&new=1');
  const wiz = page.getByTestId('lnd-wizard');
  await wiz.waitFor({ timeout: 15000 });
  await wiz.getByLabel('ابحث عن المستفيد').fill(`أسرة أ ${w.tag}`);
  await wiz.getByTestId('lnd-family-results').locator('label').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  const firstHit = plainText(await wiz.getByTestId('lnd-family-results').locator('label').first().innerText());
  check('2.0 household search by text finds that household (searchText, LR-FIX-1)', firstHit.includes(w.tag) && firstHit.includes('أسرة أ'), firstHit);
  await wiz.getByTestId('lnd-family-results').locator('label').first().click();
  await wiz.getByTestId('lnd-commitment-strip').waitFor({ timeout: 15000 });
  check('2.1 «سجل الالتزام» strip shown for the household', true);
  await page.getByTestId('wizard-next').click();
  await wiz.getByLabel('المخزن').selectOption({ label: `KPROOF-LR مخزن 1 ${w.tag}` });
  await wiz.getByTestId('lnd-unit-results').getByText(unit.unitNumber).click();
  await page.waitForTimeout(600);
  await page.getByTestId('wizard-next').click();
  await wiz.getByLabel('الغرض').fill('KPROOF-LR تنقل بعد عملية');
  const expected = await wiz.locator('ams-field', { hasText: 'تاريخ الإرجاع المتوقع' }).locator('input').first().inputValue();
  check('2.2 expected return date defaulted from the period setting', /\d{2}\/\d{2}\/\d{4}/.test(expected), expected);
  await page.getByTestId('wizard-next').click();
  await wiz.locator('input[type=file]').setInputFiles({ name: 'pledge.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% KPROOF pledge\n%%EOF\n') });
  await page.waitForTimeout(300);
  await page.getByTestId('wizard-next').click();
  await page.getByTestId('wizard-save').click();
  await page.getByTestId('lnd-lending-page').waitFor({ timeout: 20000 });
  const pageText = plainText(await page.getByTestId('lnd-lending-page').innerText());
  check('2.3 lending page shows «لدى المستفيد» after «حفظ وتسليم»', pageText.includes('لدى المستفيد'));
  const lendingId = new URL(page.url()).searchParams.get('open');
  check('2.4 psql: unit OnLoan, lending Active, stock −1',
    lr.sql1(`select "Status" from inv."LendableUnits" where "Id"='${unit.id}'`) === '2'
      && lr.sql1(`select "Status" from inv."Lendings" where "Id"='${lendingId}'`) === '2'
      && w.stock(w.ids.wheelchair, w.ids.w1) === stockBefore - 1);
  check('2.5 no GUID on the lending page', (await visibleGuids(page)).length === 0);

  // 3. return
  await page.getByTestId('lnd-return').click();
  await page.getByTestId('lnd-return-rows').waitFor();
  await page.getByRole('button', { name: 'حفظ' }).last().click();
  await page.waitForTimeout(1500);
  check('3.1 return: lending «مُعاد», unit Available, stock back',
    lr.sql1(`select "Status" from inv."Lendings" where "Id"='${lendingId}'`) === '4'
      && lr.sql1(`select "Status" from inv."LendableUnits" where "Id"='${unit.id}'`) === '1'
      && w.stock(w.ids.wheelchair, w.ids.w1) === stockBefore);
  check('3.2 lending page shows the return receipt', plainText(await page.getByTestId('lnd-lending-page').innerText()).includes('المرتجعات'));

  // 4. retirement: request as Admin, approve as InventoryManager
  const crutch = (await w.units(w.ids.crutch, w.ids.w1))[0];
  await visit(page, '/inventory/lending?tab=retirement');
  await page.getByTestId('rtr-new').click();
  await page.getByRole('dialog').getByLabel('المخزن').selectOption({ label: `KPROOF-LR مخزن 1 ${w.tag}` });
  await page.waitForTimeout(1200);
  await page.getByTestId('rtr-units').getByText(crutch.unitNumber).click();
  await page.getByTestId('quick-more').locator('button').click(); // FW: the request's details are under «المزيد من التفاصيل»
  await page.getByRole('dialog').getByLabel('التفاصيل').fill('KPROOF-LR مكسور');
  await page.getByRole('button', { name: 'إرسال للاعتماد' }).click();
  await page.getByTestId('rtr-page').waitFor({ timeout: 15000 });
  check('4.1 own request: «طلبته أنت — يعتمده شخص آخر», no approve button',
    plainText(await page.getByTestId('rtr-page').innerText()).includes('طلبته أنت') && (await page.getByTestId('rtr-approve').count()) === 0);
  const rtrUrl = new URL(page.url());
  const im = await login(browser, 'InventoryManager');
  await visit(im.page, rtrUrl.pathname + rtrUrl.search);
  await im.page.getByTestId('rtr-approve').click();
  await im.page.getByRole('button', { name: 'حفظ' }).last().click();
  await im.page.waitForTimeout(1500);
  check('4.2 approved by another: unit Retired, stock −1',
    lr.sql1(`select "Status" from inv."LendableUnits" where "Id"='${crutch.id}'`) === '5' && w.stock(w.ids.crutch, w.ids.w1) === 1);
  check('4.3 no 403 for InventoryManager', !im.net.some((r) => r.status === 403), im.net.filter((r) => r.status === 403).map((r) => r.path).join(','));
  await im.context.close();

  // 5. INV3-W: the item page's lending toggle (the bed has no stock, so the flag is not locked)
  await visit(page, `/inventory/items/${w.ids.bed}`);
  await page.getByTestId('item-lendable').check();
  await page.getByLabel('مدة الإعارة الافتراضية (أيام)').fill('30');
  await page.getByRole('button', { name: 'حفظ' }).last().click();
  await page.waitForTimeout(1200);
  check('5.1 «صنف عهدة» sets IsLendable', lr.sql1(`select "IsLendable" from inv."Items" where "Id"='${w.ids.bed}'`) === 't');

  // 6. responsive
  for (const tab of ['dash', 'lendings', 'units', 'retirement']) {
    await visit(page, `/inventory/lending?tab=${tab}`);
    const res = await responsiveSweep(page, `lrw-${tab}`, { table: tab === 'dash' ? undefined : true });
    check(`6 ${tab}: no horizontal scroll at 390/768/1100/1440`, res.every((r) => r.scrollWidth <= r.innerWidth), JSON.stringify(res.map((r) => [r.width, r.scrollWidth])));
  }
  check('no 403 for Admin', !admin.net.some((r) => r.status === 403), admin.net.filter((r) => r.status === 403).map((r) => r.path).join(','));
  check('no 5xx', !admin.net.some((r) => r.status >= 500), admin.net.filter((r) => r.status >= 500).map((r) => r.path).join(','));
} finally {
  await browser.close();
}
log(`${failures === 0 ? 'ALL PASS' : `${failures} FAILED`} (${WEB_URL})`);
process.exit(failures === 0 ? 0 : 1);
