// SE-4 web proof (in-kind supply, insights, sponsor statement, family timeline), through the real /login. Needs the API with SE-4.
//   0. API set-up (Admin): a KPROOF program (cash + goods) in a fund the FinanceManager sees, one existing item and warehouse,
//      an earmarked sponsor with a phone, one enrolled family sharing the sponsor 100 %.
//   1. FinanceManager «التمويل» → «توريد عيني»: records 2 of the item → the goods table shows it «بانتظار الاستلام».
//   2. «اللوحة»: the dashboard, forecast and reminders render; the sponsor has a WhatsApp link (he owes this month).
//   3. «الكفلاء» → «كشف حساب»: the statement shows the family by name; «إخفاء الأسماء» shows «أسرة 1» instead.
//   4. The family page «الكفالات» (Admin): the program timeline lists «سُجّل في البرنامج». No GUID, no Latin, on every step.
import { latinWords, launch, log, login, Proof, visibleGuids, visit } from './login.mjs';
import { must } from './api.mjs';

const proof = new Proof('prgw4');
const browser = await launch();
const tag = `KPROOF-PRG4W-${Date.now().toString(36)}`;
const clean = async (s, label) => {
  const words = await latinWords(s.page);
  proof.check(`Arabic-only: ${label}`, words.length === 0, words.join(', ') || 'none');
  const guids = await visibleGuids(s.page);
  proof.check(`no GUID: ${label}`, guids.length === 0, guids.join(', ') || 'none');
};
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const openProgram = async (s, id) => {
  await visit(s.page, `/finance/sponsorships?tab=programs&open=${id}`);
  const drawer = s.page.locator('app-program-drawer [role="dialog"]');
  await drawer.getByText(tag).first().waitFor({ timeout: 15000 });
  await s.page.waitForLoadState('networkidle');
  return drawer;
};
const rows = (x) => x.items ?? x;
try {
  const today = cairoToday();
  const month = `${today.slice(0, 7)}-01`;
  const fund = rows(await must('FinanceManager', 'GET', '/api/finance/funds')).find((f) => f.isActive !== false && (f.kind === 'General' || f.kind === 1));
  const item = rows(await must('Admin', 'GET', '/api/inventory/items?kind=Stock&isActive=true&page=0&pageSize=5')).find((i) => !i.isLendable);
  const wh = rows(await must('Admin', 'GET', '/api/inventory/warehouses')).find((w) => w.isActive && !w.kitchenId);
  const sponsorId = (await must('Admin', 'POST', '/api/suppliers', { nameAr: `${tag} كافل`, supplierType: 'DonorIndividual',
    phone: `0100${String(Date.now()).slice(-7)}`, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF prgw4' })).id;
  const P = (await must('Admin', 'POST', '/api/finance/programs', { nameAr: tag, description: null, fundId: fund.id, startDate: month,
    endDate: null, supportsCash: true, supportsGoods: true, allowsCashSubstitution: false, leadTimeDays: null, targetFamilies: null, monthlyBudget: null,
    eligibleCaseTypeIds: [], eligiblePriorityIds: [], maxMonthlyIncome: null, notes: 'KPROOF prgw4' })).id;
  const base = `/api/finance/programs/${P}`;
  await must('Admin', 'POST', `${base}/items`, { itemId: item.id, price: 15, warehouseId: wh.id });
  const commitment = (await must('Admin', 'POST', `${base}/sponsors`, { sponsorSupplierId: sponsorId, kind: 'Fixed', monthlyAmount: 300, startMonth: month,
    endMonth: null, isEarmarked: true, notes: null })).id;
  await must('Admin', 'POST', `${base}/plan`, {});
  await must('Admin', 'POST', `${base}/activate`, {});
  const familyRow = rows(await must('Admin', 'GET', '/api/families?status=Active&page=0&pageSize=1'))[0];
  await must('Admin', 'POST', `${base}/enrollments`, { familyId: familyRow.id, beneficiaryId: null, needLineId: null, waiting: false, notes: null,
    shares: [{ programSponsorId: commitment, percent: 100 }] });

  // 1. in-kind supply
  const fm = await login(browser, 'FinanceManager');
  let drawer = await openProgram(fm, P);
  await drawer.getByRole('tab', { name: 'التمويل' }).click();
  await drawer.locator('[data-testid="program-funding"]').waitFor({ timeout: 15000 });
  await fm.page.waitForLoadState('networkidle');
  await drawer.locator('[data-testid="program-funding-sponsors"]').getByRole('button', { name: 'توريد عيني' }).first().click();
  const gform = drawer.locator('[data-testid="goods-form"]');
  await gform.waitFor({ timeout: 15000 });
  const itemSelect = gform.getByLabel('الصنف');
  const itemValue = await itemSelect.locator('option:not([value=""])').first().getAttribute('value');
  if (itemValue) await itemSelect.selectOption(itemValue);
  await gform.getByLabel('الكمية').fill('2');
  await proof.step(fm, 'goods form');
  await clean(fm, 'goods form');
  await drawer.getByRole('button', { name: 'حفظ', exact: true }).click();
  await gform.waitFor({ state: 'detached', timeout: 15000 }).catch(async () => log(`goods error: ${await drawer.locator('.inline-error').allInnerTexts()}`));
  await fm.page.waitForLoadState('networkidle');
  const goods = drawer.locator('[data-testid="program-goods"]');
  await goods.getByText(`${tag} كافل`).first().waitFor({ timeout: 15000 }).catch(async () => log(`goods: ${await drawer.locator('.inline-error').allInnerTexts()}`));
  const goodsText = await goods.innerText();
  proof.check('goods row recorded, waiting for the receipt (30 = 2 × 15)', goodsText.includes('30') && /بانتظار الاستلام|محتسب/.test(goodsText), goodsText.slice(0, 200));
  await proof.step(fm, 'goods recorded');
  await clean(fm, 'goods table');

  // 2. insights
  await drawer.getByRole('tab', { name: 'اللوحة' }).click();
  await drawer.locator('[data-testid="program-dashboard"]').waitFor({ timeout: 15000 });
  await drawer.locator('[data-testid="program-forecast"]').waitFor({ timeout: 15000 });
  await fm.page.waitForLoadState('networkidle');
  const forecastRows = await drawer.locator('[data-testid="program-forecast"] tbody tr').count();
  proof.check('forecast shows 3 months', forecastRows === 3, String(forecastRows));
  const reminders = drawer.locator('[data-testid="program-reminders"]');
  const remText = await reminders.innerText().catch(() => '');
  const wa = await drawer.locator('[data-testid="reminder-wa"]').first().getAttribute('href').catch(() => null);
  proof.check('the sponsor is on the reminder list with a WhatsApp link', remText.includes(tag) && (wa ?? '').startsWith('https://wa.me/'), `${wa}`);
  await proof.step(fm, 'insights');
  await clean(fm, 'insights tab');

  // 3. statement
  await drawer.getByRole('tab', { name: 'الكفلاء' }).click();
  await drawer.locator('[data-testid="open-statement"]').first().click();
  const st = drawer.locator('[data-testid="sponsor-statement"]');
  await st.locator('[data-testid="statement-families"]').waitFor({ timeout: 15000 });
  await fm.page.waitForLoadState('networkidle');
  const famText = await st.locator('[data-testid="statement-families"]').innerText();
  proof.check('statement names the family', famText.includes(familyRow.nameAr ?? familyRow.familyNumber ?? '@@'), famText.slice(0, 160));
  await proof.step(fm, 'statement');
  await clean(fm, 'statement');
  await st.locator('[data-testid="statement-hide-names"]').check();
  await fm.page.waitForLoadState('networkidle');
  await st.getByText('أسرة 1').first().waitFor({ timeout: 15000 }).catch(() => {});
  const hidden = await st.locator('[data-testid="statement-families"]').innerText();
  proof.check('hidden names read «أسرة 1»', hidden.includes('أسرة 1') && !hidden.includes(familyRow.nameAr ?? '@@'), hidden.slice(0, 160));
  await proof.step(fm, 'statement hidden names');
  await clean(fm, 'statement hidden');

  // 4. family timeline (the Admin: the FinanceManager can't open family pages)
  await fm.context.close();
  const ad = await login(browser, 'Admin');
  await visit(ad.page, `/families/${familyRow.id}`);
  const tl = ad.page.locator('[data-testid="family-program-timeline"]');
  await ad.page.getByRole('tab', { name: 'الكفالات' }).click();
  await tl.waitFor({ timeout: 15000 });
  await ad.page.waitForLoadState('networkidle');
  const tlText = await tl.innerText();
  proof.check('timeline lists the enrollment in the program', tlText.includes(tag) && tlText.includes('سُجّل'), tlText.slice(0, 200));
  await proof.step(ad, 'family timeline');
  await clean(ad, 'family timeline');
  await ad.context.close();
} catch (e) {
  proof.fail(`exception: ${e.message}`);
} finally {
  await browser.close();
  proof.finish();
  log(tag);
}
