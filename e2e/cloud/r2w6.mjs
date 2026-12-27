// RETIRED (association_docs#224, #225): this proof drove the simple entries and the open amounts, which were removed with their routes. 
// Kept as history; it exits without running.
console.log('r2w6.mjs is retired (association_docs#159) - the pages it drove were removed.');
process.exit(0);
// R2W6 live proof (Finance rev. 2: simple entries G6-A, open amounts, the settlement drawers), through the real /login.
// KPROOF-R2W6 data through the API in node (UTF-8). Nothing is deleted (BR-007).
//   1. Accountant: «تسوية جديدة» asks «هل دخلت أو خرجت فلوس…؟» — «نعم» shows the «تسجيل حركة» links (expense → the
//      expense drawer); E6 «تسوية حرة» is not offered (no Entries.Free).
//   2. Accountant: E1 3,250 (party text, «مصروفات عامة», صندوق الخير العام): every field has its ⓘ line; the sentence =
//      `POST /entries/preview` for the same body; «إرسال للاعتماد» → Pending.
//   3. FinanceManager approves it in the «تنتظر الاعتماد» strip.
//   4. Accountant: «المستحقات المفتوحة» shows 3,250 → «سداد الآن» opens the expense drawer in settles mode (no category
//      field, party and amount prefilled) → 2,000 → created; submitted + approved (node) → the open amount reads 1,250.
//   5. «سداد الآن» 1,500 → the OverSettled message.
//   6. E4 (opening balances, `Finance.Entries.OpeningBalancesUntil` = (none)) → the OpeningClosed message.
//   7. Reversing the E1 that has a settlement → the HasSettlements message.
//   axe + 390/768/1440 on the entries tab, the form and open amounts; screenshot out/r2w-entries-1440.png.
import { copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { fundOf, fundedAccount, money, newTag, today } from './r2lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const proof = new Proof('r2w6');
const browser = await launch();
const TAG = newTag('R2W6');
const formSel = '[data-testid="entry-form"]';
const fieldGroup = (page, label) => page.locator(`${formSel} .ams-fgroup:has(label:text-is("${label}"))`).first();
const fill = async (page, label, value) => {
  const g = fieldGroup(page, label);
  await g.waitFor({ timeout: 10000 });
  if (await g.locator('select').count()) await g.locator('select').selectOption({ label: String(value) });
  else await g.locator('input, textarea').first().fill(String(value));
};
const pickAccount = async (scope, name) => {
  const picker = scope.locator('app-account-picker').first();
  await picker.locator('.ams-entity-picker__input').fill(name);
  const option = picker.locator('[role="option"]', { hasText: name }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
};
const openNewEntry = async (page) => {
  await visit(page, '/finance/transactions?tab=entries');
  await page.locator('[data-testid="entry-new"]').click();
  await page.locator('[data-testid="moved-no"]').click();
};

try {
  // ─── data: a General-fund cash account with 10,000 approved ─────────────────────────────────────────────
  const general = await fundOf('General');
  const accountName = `KPROOF-خزينة ${TAG}`;
  await fundedAccount(TAG, { fundKind: 'General', label: 'خزينة', amount: 10000, categoryCode: 'DONATIONS' });
  const expenseCat = (await must('FinanceManager', 'GET', '/api/finance/categories?includeInactive=true')).find((c) => c.code === 'GENERAL-EXP');
  const party = `KPROOF-شركة الكهرباء ${TAG}`;
  log(`data ${TAG}: account «${accountName}»`);

  // ─── 1. the question; «نعم» → «تسجيل حركة»; no E6 ──────────────────────────────────────────────────────────
  const ac = await login(browser, 'Accountant');
  await visit(ac.page, '/finance/transactions?tab=entries');
  await ac.page.locator('[data-testid="entry-new"]').click();
  const q = ac.page.locator('[data-testid="entry-money-question"]');
  proof.check('the form opens with «هل دخلت أو خرجت فلوس من خزينة أو بنك؟»', (await q.innerText()).includes('هل دخلت أو خرجت فلوس من خزينة أو بنك؟'), '');
  await ac.page.locator('[data-testid="moved-yes"]').click();
  const yes = ac.page.locator('[data-testid="moved-yes-panel"]');
  proof.check('«نعم» → «لا تستخدم تسوية» + the three «تسجيل حركة» links', (await yes.innerText()).includes('لا تستخدم تسوية') && (await yes.locator('a').count()) === 3, '');
  await proof.step(ac, 'entries › new › «نعم»');
  await yes.locator('[data-testid="moved-expense"]').click();
  await ac.page.waitForLoadState('networkidle');
  await ac.page.waitForTimeout(600);
  proof.check('«صرف» opens the expense window on the register', (await ac.page.locator('[data-testid="drawer-window"]').last().locator('h2').first().innerText()).trim() === 'صرف جديد', ac.page.url());
  await proof.step(ac, 'register › new expense (from «نعم»)');
  await openNewEntry(ac.page);
  const cards = await ac.page.locator('[data-testid="entry-templates"] [data-template]').evaluateAll((els) => els.map((e) => e.getAttribute('data-template')));
  proof.check('Accountant: E1–E4 offered, E6 «تسوية حرة» not (no Entries.Free)', cards.join(',') === 'Bill,OwedToUs,Retype,Opening', cards.join(','));

  // ─── 2. E1 3,250 ───────────────────────────────────────────────────────────────────────────────────────
  await ac.page.locator('[data-template="Bill"]').click();
  const fundGroup = fieldGroup(ac.page, 'الصندوق');
  await fundGroup.waitFor({ timeout: 10000 });
  if (await fundGroup.locator('select').count()) await fundGroup.locator('select').selectOption({ label: general.nameAr });
  await fill(ac.page, 'أو جهة غير مسجلة', party);
  await fill(ac.page, 'في ماذا؟ (نوع الصرف)', expenseCat.nameAr);
  await fill(ac.page, 'المبلغ (جنيه)', 3250);
  await fill(ac.page, 'الوصف', `KPROOF فاتورة كهرباء ${TAG}`);
  const hints = await ac.page.locator(`${formSel} [data-testid="entry-fields"] .ams-fgroup`).evaluateAll((els) =>
    els.map((g) => ({
      label: g.querySelector('label')?.textContent?.trim(),
      // a picker shows its ⓘ line beside it (`.picker-wrap`): the entity picker keeps its own hint for the dropdown
      hint: `${g.querySelector('.ams-fgroup__hint')?.textContent ?? ''} ${g.closest('.picker-wrap')?.querySelector(':scope > .ams-fgroup__hint')?.textContent ?? ''}`,
    })),
  );
  const noHint = hints.filter((h) => !h.hint.includes('ⓘ'));
  proof.check(`every field has its ⓘ line (${hints.length} fields)`, hints.length >= 7 && noHint.length === 0, noHint.map((h) => h.label).join(', '));
  const sentenceLoc = ac.page.locator('[data-testid="entry-sentence"]');
  await sentenceLoc.waitFor({ timeout: 10000 });
  const body = {
    template: 'Bill', date: today(), amount: 3250, fundId: general.id, fromPlace: null, toPlace: null, fromCategoryId: null, toCategoryId: expenseCat.id,
    partySupplierId: null, partyText: party, relatedTransactionId: null, sourceEntryId: null, description: `KPROOF فاتورة كهرباء ${TAG}`, reason: null, reference: null,
  };
  const apiSentence = (await must('Accountant', 'POST', '/api/finance/entries/preview', body)).sentence;
  proof.check('the sentence = POST /entries/preview', (await sentenceLoc.innerText()).trim() === apiSentence.trim(), apiSentence);
  await proof.axe(ac, 'entry form E1');
  await proof.sweep(ac, 'r2w6-entry-form', { drawer: formSel });
  await proof.step(ac, 'entries › new › E1 filled');
  await ac.page.locator('[data-testid="entry-send"]').click();
  await ac.page.waitForTimeout(1500);
  const e1 = (await must('Accountant', 'GET', `/api/finance/entries?fundId=${general.id}&template=Bill&page=0&pageSize=50`)).find((e) => e.description.includes(TAG));
  proof.check('E1 saved and submitted → Pending', e1?.status === 'Pending' && e1.amount === 3250, `${e1?.number} ${e1?.status}`);
  await proof.step(ac, 'entries › E1 sent');

  // ─── 3. FinanceManager approves in the strip ───────────────────────────────────────────────────────────
  const fm = await login(browser, 'FinanceManager');
  await visit(fm.page, '/finance/transactions?tab=entries');
  const stripRow = fm.page.locator(`[data-testid="entries-pending"] li[data-entry="${e1.number}"]`);
  await stripRow.waitFor({ timeout: 10000 });
  await proof.axe(fm, 'entries tab + strip');
  await proof.sweep(fm, 'r2w6-entries', { table: '[data-testid="entries-table"]' });
  copyFileSync(join(HERE, 'out', 'r2w6-entries-1440.png'), join(HERE, 'out', 'r2w-entries-1440.png'));
  await stripRow.locator('[data-testid="strip-approve"]').click();
  await fm.page.waitForTimeout(1200);
  const e1a = await must('FinanceManager', 'GET', `/api/finance/entries/${e1.id}`);
  proof.check('FinanceManager approved E1 in the strip → Approved, open 3,250', e1a.status === 'Approved' && e1a.openAmount === 3250, `${e1a.status} ${e1a.openAmount}`);
  await proof.step(fm, 'entries › strip approve');

  // ─── 4. open amounts → «سداد الآن» → settles mode → 2,000 ──────────────────────────────────────────────
  await visit(ac.page, '/finance/transactions?tab=open');
  const openRow = ac.page.locator(`[data-testid="open-weowe"] li[data-entry="${e1.number}"]`);
  await openRow.waitFor({ timeout: 10000 });
  proof.check('open amounts: E1 shows 3,250', (await openRow.locator('[data-testid="open-amount"]').innerText()).includes('3,250'), await openRow.innerText());
  await proof.axe(ac, 'open amounts');
  await proof.sweep(ac, 'r2w6-open-amounts');
  await proof.step(ac, 'open amounts');
  await openRow.locator('[data-testid="open-pay"]').click();
  const settleDrawer = ac.page.locator('.ams-drawer').last();
  const banner = settleDrawer.locator('[data-testid="settles-banner"]');
  await banner.waitFor({ timeout: 10000 });
  const bannerText = await banner.innerText();
  proof.check('settles mode: «يسدد: <number> (المتبقي 3,250…)» + the party', bannerText.includes(`يسدد: ${e1.number}`) && bannerText.includes('3,250') && bannerText.includes(party), bannerText);
  proof.check('settles mode: no category field, no payee fields', (await settleDrawer.locator('label:text-is("البند")').count()) === 0 && (await settleDrawer.locator('ams-supplier-lookup-picker').count()) === 0, '');
  const amountInput = settleDrawer.locator('.ams-fgroup:has(label:text-is("المبلغ")) input');
  proof.check('settles mode: the amount is prefilled with the open 3,250', Number(await amountInput.inputValue()) === 3250, await amountInput.inputValue());
  await pickAccount(settleDrawer, accountName);
  await amountInput.fill('2000');
  await proof.step(ac, 'register › settle drawer (2,000)');
  await settleDrawer.locator('button:has-text("حفظ كمسودة")').click();
  await ac.page.waitForTimeout(1500);
  const settle = (await must('Accountant', 'GET', `/api/finance/transactions?fundId=${general.id}&type=Expense&status=Draft&size=20`)).items.find((t) => t.amount === 2000 && t.categoryNameAr === 'سداد مستحقات');
  proof.check('the settlement Draft was created (category forced to «سداد مستحقات»)', !!settle, settle?.number);
  await must('Accountant', 'POST', `/api/finance/transactions/${settle.id}/submit`, {});
  await must('FinanceManager', 'POST', `/api/finance/transactions/${settle.id}/approve`, {});
  await visit(ac.page, '/finance/transactions?tab=open');
  await openRow.waitFor({ timeout: 10000 });
  proof.check('after the 2,000 is approved the open amount reads 1,250', (await openRow.locator('[data-testid="open-amount"]').innerText()).includes('1,250'), await openRow.innerText());
  await proof.step(ac, 'open amounts (1,250)');

  // ─── 5. «سداد الآن» 1,500 → OverSettled ──────────────────────────────────────────────────────────────────
  await openRow.locator('[data-testid="open-pay"]').click();
  await settleDrawer.locator('[data-testid="settles-banner"]').waitFor({ timeout: 10000 });
  await pickAccount(settleDrawer, accountName);
  await settleDrawer.locator('.ams-fgroup:has(label:text-is("المبلغ")) input').fill('1500');
  await settleDrawer.locator('button:has-text("حفظ كمسودة")').click();
  const over = settleDrawer.locator('[data-testid="transaction-create-error"]');
  await over.waitFor({ timeout: 10000 });
  proof.check('1,500 > 1,250 → the OverSettled message', (await over.innerText()).includes('المبلغ أكبر من المتبقي على المستحق'), await over.innerText());
  await proof.step(ac, 'register › settle 1,500 (OverSettled)');

  // ─── 6. E4 → OpeningClosed ─────────────────────────────────────────────────────────────────────────────
  await openNewEntry(ac.page);
  await ac.page.locator('[data-template="Opening"]').click();
  await fill(ac.page, 'أو جهة غير مسجلة', `KPROOF-مورد الأثاث ${TAG}`);
  await fill(ac.page, 'المبلغ (جنيه)', 8000);
  await fundGroup.waitFor({ timeout: 10000 });
  if (await fundGroup.locator('select').count()) await fundGroup.locator('select').selectOption({ label: general.nameAr });
  await fill(ac.page, 'الوصف', `KPROOF رصيد بداية ${TAG}`);
  const opening = ac.page.locator('[data-testid="entry-preview-error"]');
  await opening.waitFor({ timeout: 10000 });
  proof.check('E4 → the OpeningClosed message (preview)', (await opening.innerText()).includes('أرصدة البداية مقفلة — اطلب من المدير المالي'), await opening.innerText());
  await ac.page.locator('[data-testid="entry-draft"]').click();
  const openingErr = ac.page.locator('[data-testid="entry-error"]');
  await openingErr.waitFor({ timeout: 10000 });
  proof.check('E4 «حفظ كمسودة» → the same OpeningClosed message', (await openingErr.innerText()).includes('أرصدة البداية مقفلة'), await openingErr.innerText());
  await proof.step(ac, 'entries › E4 (OpeningClosed)');

  // ─── 7. reverse E1 with a settlement → HasSettlements ─────────────────────────────────────────────────
  await visit(ac.page, `/finance/transactions?tab=entries&open=${e1.id}`);
  const ed = ac.page.locator('[data-testid="entry-drawer"]');
  await ed.waitFor({ timeout: 10000 });
  proof.check('the entry drawer: the API sentence and the open amount 1,250', (await ed.locator('[data-testid="entry-drawer-sentence"]').innerText()).trim() === e1a.sentence.trim() && (await ed.locator('[data-testid="entry-open-amount"]').innerText()).includes('1,250'), '');
  await ed.locator('[data-testid="entry-reverse"]').click();
  await ed.locator('.panel textarea').fill(`KPROOF عكس ${TAG}`);
  await ed.locator('[data-testid="entry-reverse-save"]').click();
  const has = ed.locator('[data-testid="entry-action-error"]');
  await has.waitFor({ timeout: 10000 });
  proof.check('reversing E1 with a settlement → «سُدد جزء منها — اعكس السداد أولًا»', (await has.innerText()).includes('سُدد جزء منها — اعكس السداد أولًا'), await has.innerText());
  await proof.axe(ac, 'entry drawer');
  await proof.sweep(ac, 'r2w6-entry-drawer', { drawer: '[data-testid="entry-drawer"]' });
  await proof.step(ac, 'entries › drawer › reverse (HasSettlements)');
  for (const s of [ac, fm]) await s.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
