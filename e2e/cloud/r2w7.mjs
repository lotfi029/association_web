// RETIRED (RAP 2026-12): fixed assets were removed: the page, its routes and Finance.Assets.* are gone
// Kept as history; it exits without running. The removal is proved by rap.mjs.
console.log('r2w7.mjs is retired (RAP) - fixed assets were removed.');
process.exit(0);
// R2W7 live proof (Finance rev. 2: fixed assets G7-B, categories in Settings, «سجّل الأصل», the depreciation run), through
// the real /login. KPROOF-R2W7 data through the API in node (UTF-8). Nothing is deleted (BR-007): «حذف» is proved only by
// its refusal (`Asset.HasDepreciation`), «إلغاء آخر تشغيل» only by its confirm, then «رجوع» (N5 — the run is global, not
// only the proof's assets).
//   0. FinanceManager: Settings › «فئات الأصول» adds «KPROOF-أجهزة <tag>» (3 years); Admin: «إعدادات الحسابات» shows the
//      rev. 2 keys in Arabic («آخر تاريخ لأرصدة البداية» … «مقفلة»).
//   1. Accountant: a KPROOF «شراء أصل» expense (approved by FinanceManager in node) → its drawer «سجّل الأصل» → the wizard
//      with the purchase's candidate row preselected (number, 7,500) → step 2 (name, category → life 3; monthly 208.33, 36 months) → saved.
//   2. Accountant: «تبرع عيني» 4,000 → the BelowMinValue message.
//   3. The cards: the category tabs, one card per asset with its value bar, book / cost.
//   4. FinanceManager: «نقل عهدة» → the custodian on the drawer and «تعديل — العهدة» in «السجل».
//   5. FinanceManager: «نقص القيمة الشهري» — the current month is disabled; run the last completed month → its lines (the
//      proof's opening asset among them); «إلغاء آخر تشغيل» → the confirm → «رجوع».
//   6. FinanceManager: «استبعاد» «بيع» of the purchase asset with a KPROOF sale income → book value, sale, gain / loss.
//   7. FinanceManager: «حذف» on the opening asset (which now has depreciation) → refused with the HasDepreciation message.
import { must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { categoryByCode, fundOf, fundedAccount, newTag, today } from './r2lib.mjs';

const proof = new Proof('r2w7');
const browser = await launch();
const TAG = newTag('R2W7');
const FM = 'FinanceManager';
const group = (scope, label) => scope.locator(`.ams-fgroup:has(label:text-is("${label}"))`).first();
const fill = async (scope, label, value) => {
  const g = group(scope, label);
  await g.waitFor({ timeout: 10000 });
  if (await g.locator('select').count()) await g.locator('select').selectOption({ label: String(value) });
  else await g.locator('input, textarea').first().fill(String(value));
};
const pick = async (scope, label, search, text) => {
  const g = group(scope, label);
  await g.locator('.ams-entity-picker__input').fill(search);
  const option = g.locator('[role="option"]', { hasText: text }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
};
const prevMonth = () => {
  const [y, m] = today().split('-').map(Number);
  return m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 };
};

try {
  // ─── data ──────────────────────────────────────────────────────────────────────────────────────────────
  const general = await fundOf('General');
  const account = await fundedAccount(TAG, { fundKind: 'General', label: 'خزينة', amount: 20000, categoryCode: 'DONATIONS' });
  const assetCat = await categoryByCode('ASSET-PURCH');
  const purchase = (await must('Accountant', 'POST', '/api/finance/expenses', {
    date: today(), amount: 7500, accountId: account, categoryId: assetCat.id, paymentMethod: 'Cash', payeeSupplierId: null, payeeFamilyId: null,
    payeeText: `KPROOF-مورد طابعات ${TAG}`, reference: null, notes: `KPROOF طابعة ليزر ${TAG}`, kitchenId: null, seasonId: null, productionOrderId: null,
  })).id;
  await must('Accountant', 'POST', `/api/finance/transactions/${purchase}/submit`, {});
  await must(FM, 'POST', `/api/finance/transactions/${purchase}/approve`, {});
  const purchaseNo = (await must(FM, 'GET', `/api/finance/transactions/${purchase}`)).number;
  const saleCat = await categoryByCode('ASSET-SALE');
  const sale = (await must(FM, 'POST', '/api/finance/incomes', {
    date: today(), amount: 8000, accountId: account, categoryId: saleCat.id, paymentMethod: 'Cash', sourceSupplierId: null, sourceText: `KPROOF-مشتري ${TAG}`,
    reference: null, notes: 'KPROOF', kitchenId: null, seasonId: null,
  })).id;
  await must(FM, 'POST', `/api/finance/transactions/${sale}/submit`, {});
  await must(FM, 'POST', `/api/finance/transactions/${sale}/approve`, {});
  const saleNo = (await must(FM, 'GET', `/api/finance/transactions/${sale}`)).number;
  log(`data ${TAG}: purchase ${purchaseNo}, sale ${saleNo}`);

  // ─── 0. Settings: a KPROOF category; the rev. 2 setting labels ──────────────────────────────────────────
  const fm = await login(browser, FM);
  const catName = `KPROOF-أجهزة ${TAG}`;
  await visit(fm.page, '/settings?s=asset-categories');
  const add = fm.page.locator('[data-testid="asset-category-add"]');
  await add.waitFor({ timeout: 10000 });
  await fill(add, 'اسم الفئة', catName);
  await fill(add, 'العمر المعتاد (سنوات)', 3);
  await add.locator('button:has-text("إضافة")').click();
  await fm.page.locator(`[data-testid="asset-categories"] li[data-category="${catName}"]`).waitFor({ timeout: 10000 });
  proof.check('Settings › «فئات الأصول»: the KPROOF category added (3 years)', (await fm.page.locator(`li[data-category="${catName}"]`).innerText()).includes('3 سنوات'), '');
  await proof.axe(fm, 'settings › asset categories');
  await proof.step(fm, 'settings › asset categories');
  const category = (await must(FM, 'GET', '/api/finance/assets/categories?includeInactive=true')).find((c) => c.nameAr === catName);
  const ad = await login(browser, 'Admin');
  await visit(ad.page, '/settings?s=finance');
  const openingRow = ad.page.locator('[data-setting="Finance.Entries.OpeningBalancesUntil"]');
  await openingRow.waitFor({ timeout: 10000 });
  const settingsText = await ad.page.locator('body').innerText();
  proof.check('«إعدادات الحسابات»: the rev. 2 keys in Arabic, none reads «إعداد آخر»', ['آخر تاريخ لأرصدة البداية', 'الحد الأدنى لقيمة الأصل الثابت'].every((l) => settingsText.includes(l)) && !settingsText.includes('إعداد آخر'), '');
  proof.check('… the loan days are not set here: the list says where they are', (await ad.page.locator('[data-setting^="Finance.Loans."]').count()) === 0 && (await ad.page.locator('[data-testid="loan-days-link"]').count()) === 1, '');
  proof.check('… the opening-balances date reads «مقفلة» while it is (none)', (await openingRow.locator('[data-testid="date-setting-state"]').innerText()).includes('مقفلة'), '');
  await proof.axe(ad, 'settings › finance');
  await proof.step(ad, 'settings › finance (rev. 2 keys)');
  await ad.context.close();

  // ─── 1. «سجّل الأصل» → the wizard prefilled → saved ────────────────────────────────────────────────────
  const ac = await login(browser, 'Accountant');
  await visit(ac.page, `/finance/transactions?tab=register&open=${purchase}`);
  const reg = ac.page.locator('[data-testid="register-asset"]');
  await reg.waitFor({ timeout: 10000 });
  await proof.step(ac, 'register › purchase drawer («سجّل الأصل»)');
  await reg.click();
  const wiz = ac.page.locator('[data-testid="asset-wizard"]');
  // R2W-FU5 (A-4): `?purchase=` preselects the expense's row in the candidate picker.
  const p = wiz.locator('[data-testid="asset-candidates"] .candidate--on');
  await p.waitFor({ timeout: 10000 });
  const pText = await p.innerText();
  proof.check(
    'the wizard opens from the purchase, its candidate row preselected (number, 7,500, the fund)',
    pText.includes(purchaseNo) && pText.includes('7,500') && pText.includes(general.nameAr),
    pText.replace(/\s+/g, ' '),
  );
  await wiz.locator('[data-testid="asset-next"]').click();
  const assetName = `KPROOF-طابعة ليزر ${TAG}`;
  await fill(wiz, 'اسم الأصل', assetName);
  await fill(wiz, 'الفئة', `${catName} (3 سنوات)`);
  await ac.page.waitForTimeout(300);
  proof.check('step 2: the life follows the category (3) and the monthly is live (208.33, 36 months)', (await group(wiz, 'العمر (سنوات)').locator('input').inputValue()) === '3' && (await wiz.locator('[data-testid="asset-monthly"]').innerText()).includes('208.33') && (await wiz.locator('[data-testid="asset-months"]').innerText()).includes('36'), '');
  const hints = await wiz.locator('.ams-fgroup').evaluateAll((els) => els.map((g) => `${g.querySelector('.ams-fgroup__hint')?.textContent ?? ''} ${g.closest('.picker-wrap')?.querySelector(':scope > .ams-fgroup__hint')?.textContent ?? ''}`));
  proof.check(`step 2: every field has its ⓘ line (${hints.length})`, hints.length >= 4 && hints.every((h) => h.includes('ⓘ')), '');
  await proof.axe(ac, 'asset wizard');
  await proof.sweep(ac, 'r2w7-asset-wizard', { drawer: '[data-testid="asset-wizard"]' });
  await wiz.locator('[data-testid="asset-save"]').click();
  await ac.page.locator('[data-testid="asset-drawer"]').waitFor({ timeout: 10000 });
  const purchaseAsset = (await must(FM, 'GET', `/api/finance/assets?search=${encodeURIComponent(assetName)}&page=0&pageSize=5`)).items[0];
  proof.check('saved: a Purchase asset of 7,500 linked to the purchase', purchaseAsset?.source === 'Purchase' && purchaseAsset.cost === 7500 && purchaseAsset.purchaseNumber === purchaseNo, `${purchaseAsset?.number}`);
  await proof.step(ac, 'assets › saved from the purchase');

  // ─── 2. in-kind 4,000 → BelowMinValue ──────────────────────────────────────────────────────────────────
  // R2W-FU7 (W-6): the tab's own «+ أصل» is gone; the hub action «أصل» (`?new=1`) opens the wizard.
  await visit(ac.page, '/finance/assets?tab=assets&new=1');
  await wiz.waitFor({ timeout: 10000 });
  await wiz.locator('[data-source="InKind"]').click();
  await fill(wiz, 'التكلفة / القيمة', 4000);
  const fundSel = group(wiz, 'الصندوق');
  if (await fundSel.locator('select').count()) await fundSel.locator('select').selectOption({ label: general.nameAr });
  await wiz.locator('[data-testid="asset-next"]').click();
  await fill(wiz, 'اسم الأصل', `KPROOF-كرسي ${TAG}`);
  await fill(wiz, 'الفئة', `${catName} (3 سنوات)`);
  await wiz.locator('[data-testid="asset-save"]').click();
  const below = wiz.locator('[data-testid="asset-error"]');
  await below.waitFor({ timeout: 10000 });
  proof.check('in-kind 4,000 → the BelowMinValue message', (await below.innerText()).includes('أقل من الحد الأدنى للأصل الثابت'), await below.innerText());
  await proof.step(ac, 'assets › in-kind 4,000 (BelowMinValue)');
  await wiz.locator('button:has-text("إغلاق")').click();

  // ─── 3. the cards ──────────────────────────────────────────────────────────────────────────────────────
  const tabs = await ac.page.locator('[data-testid="asset-category-tabs"] button').allInnerTexts();
  proof.check('the category tabs («الكل» + the active categories)', tabs[0] === 'الكل' && tabs.includes(catName), tabs.join(' | '));
  await ac.page.locator('[data-testid="asset-category-tabs"] button', { hasText: catName }).click();
  await ac.page.waitForTimeout(600);
  const card = ac.page.locator(`[data-testid="asset-cards"] [data-asset="${purchaseAsset.number}"]`);
  await card.waitFor({ timeout: 10000 });
  proof.check('a card per asset with its value bar and book / cost', (await card.locator('.value-bar').count()) === 1 && (await card.innerText()).includes('7,500'), (await card.innerText()).replace(/\s+/g, ' '));
  await proof.axe(ac, 'asset cards');
  await proof.sweep(ac, 'r2w7-assets', { table: '[data-testid="asset-cards"]' });
  await proof.step(ac, 'assets › cards');
  await visit(ac.page, '/finance/assets?tab=register');
  await ac.page.locator('[data-testid="assets-table"]').waitFor({ timeout: 10000 });
  await proof.sweep(ac, 'r2w7-register', { table: '[data-testid="assets-table"]' });
  await proof.step(ac, 'assets › register');

  // ─── 4. custody transfer (FinanceManager, C12) ─────────────────────────────────────────────────────────
  const emp = (await must(FM, 'GET', '/api/finance/lookups/employees?search=KPROOF&take=5'))[1];
  await visit(fm.page, `/finance/assets?tab=assets&open=${purchaseAsset.id}`);
  const dr = fm.page.locator('[data-testid="asset-drawer"]');
  await dr.waitFor({ timeout: 10000 });
  await dr.locator('[data-testid="asset-custody"]').click();
  const cp = dr.locator('[data-testid="custody-panel"]');
  await pick(cp, 'المسؤول الجديد عن العهدة', emp.employeeNumber, emp.fullNameAr);
  await fill(cp, 'المكان', 'المقر — الاستقبال');
  await cp.locator('[data-testid="custody-save"]').click();
  await fm.page.waitForTimeout(1200);
  proof.check('«نقل عهدة» → the drawer shows the new custodian', (await dr.locator('[data-testid="asset-custodian"]').innerText()).includes(emp.fullNameAr), '');
  await fm.page.locator('.ams-drawer [role="tab"]', { hasText: 'السجل' }).click();
  const hist = dr.locator('[data-testid="asset-history"]');
  await hist.locator('li', { hasText: 'العهدة' }).first().waitFor({ timeout: 10000 });
  proof.check('… and «السجل» lists «تعديل» with «العهدة» (Arabic columns only)', (await hist.innerText()).includes('تعديل') && (await hist.innerText()).includes('العهدة'), (await hist.innerText()).replace(/\s+/g, ' ').slice(0, 200));
  await proof.axe(fm, 'asset drawer');
  await proof.sweep(fm, 'r2w7-asset-drawer', { drawer: '[data-testid="asset-drawer"]' });
  await proof.step(fm, 'assets › drawer › custody + history');

  // ─── 5. the depreciation run ───────────────────────────────────────────────────────────────────────────
  const opening = (await must(FM, 'POST', '/api/finance/assets', {
    source: 'Opening', nameAr: `KPROOF-أثاث افتتاحي ${TAG}`, categoryId: category.id, fundId: general.id, acquiredOn: '2025-06-15', cost: 12000,
    openingDepreciation: 0, lifeYears: 3, purchaseTransactionId: null, donorSupplierId: null, location: null, custodianEmployeeId: null, notes: 'KPROOF',
  })).id;
  const pm = prevMonth();
  await visit(fm.page, '/finance/assets?tab=depreciation');
  const sel = fm.page.locator('[data-testid="dep-month"]');
  await sel.waitFor({ timeout: 10000 });
  const firstOpt = sel.locator('option').first();
  proof.check('the current month is listed but disabled («الشهر الحالي لم يكتمل»)', (await firstOpt.isDisabled()) && (await firstOpt.innerText()).includes('الشهر الحالي لم يكتمل'), await firstOpt.innerText());
  await sel.selectOption(`${pm.year}-${pm.month}`);
  await fm.page.locator('[data-testid="dep-run"]').click();
  const res = fm.page.locator('[data-testid="dep-result"]');
  await res.waitFor({ timeout: 15000 });
  const openingNo = (await must(FM, 'GET', `/api/finance/assets/${opening}`)).asset.number;
  proof.check(`run ${pm.month}/${pm.year} → the lines, the proof's opening asset among them`, (await res.innerText()).includes(openingNo), (await res.innerText()).slice(0, 120));
  await fm.page.waitForTimeout(800);
  proof.check('«آخر شهر محسوب» = the month just run', (await fm.page.locator('[data-testid="dep-last"]').innerText()).includes(String(pm.year)), await fm.page.locator('[data-testid="dep-last"]').innerText());
  await fm.page.locator('[data-testid="dep-undo"]').click();
  const confirm = fm.page.locator('[data-testid="dep-undo-confirm"]');
  await confirm.waitFor({ timeout: 5000 });
  proof.check('N5: «إلغاء آخر تشغيل» asks first (the run spans every asset, not only the proof\'s) → «رجوع», nothing undone', (await confirm.innerText()).includes('هل تريد المتابعة'), '');
  await confirm.locator('[data-testid="dep-undo-no"]').click();
  proof.check('… the month is still run after «رجوع»', ((await must(FM, 'GET', `/api/finance/assets/${opening}`)).depreciation.length) > 0, '');
  await proof.axe(fm, 'depreciation tab');
  await proof.sweep(fm, 'r2w7-depreciation');
  await proof.step(fm, 'assets › depreciation run');

  // ─── 6. dispose «بيع» ──────────────────────────────────────────────────────────────────────────────────
  await visit(fm.page, `/finance/assets?tab=assets&open=${purchaseAsset.id}`);
  await dr.waitFor({ timeout: 10000 });
  await dr.locator('[data-testid="asset-dispose"]').click();
  const dp = dr.locator('[data-testid="dispose-panel"]');
  await fill(dp, 'نوع الاستبعاد', 'بيع');
  await pick(dp, 'إيراد البيع', saleNo, saleNo);
  await fill(dp, 'السبب', `KPROOF بيع ${TAG}`);
  await dp.locator('[data-testid="dispose-save"]').click();
  const dres = dp.locator('[data-testid="dispose-result"]');
  await dres.waitFor({ timeout: 10000 });
  const dText = await dres.innerText();
  proof.check('«بيع» → book value 7,500, sale 8,000, gain 500', dText.includes('7,500') && dText.includes('8,000') && dText.includes('ربح البيع') && dText.includes('500'), dText.replace(/\s+/g, ' '));
  await proof.step(fm, 'assets › dispose (sold)');

  // ─── 7. «حذف» with depreciation → refused ──────────────────────────────────────────────────────────────
  await visit(fm.page, `/finance/assets?tab=assets&open=${opening}`);
  await dr.waitFor({ timeout: 10000 });
  await dr.locator('[data-testid="asset-remove"]').click();
  await dr.locator('[data-testid="remove-confirm"]').click();
  const refused = dr.locator('[data-testid="asset-action-error"]');
  await refused.waitFor({ timeout: 10000 });
  const still = await must(FM, 'GET', `/api/finance/assets/${opening}`);
  proof.check('«حذف» on an asset with depreciation → the HasDepreciation message, the asset kept', (await refused.innerText()).includes('للأصل نقص قيمة محسوب') && still.asset.isActive, await refused.innerText());
  await proof.step(fm, 'assets › remove (HasDepreciation)');
  for (const s of [ac, fm]) await s.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
