// Every sponsorship program has its own pocket inside «صندوق الكفالات» (association_docs#158, #221, #222, #223): live web proof, through
// the real /login, on desktop and phone at once.
//   Data: KPROOF- through the API (UTF-8 from node; nothing deleted). For each width: one box, one bank account, a program with 400 on the
//   box and 250 on the bank and two sponsors, an empty program, one with a waiting draft, one family with an order of 800 due.
//   1  «الصناديق»: one row and one total for «صندوق الكفالات»; «عرض الجيوب» lists the pockets under it, and hides them again
//   2  its window opens on «الجيوب»; a pocket opens over it with its documents, without settings or «يسمح بالسالب»
//   3  a receipt into the pocket asks for the sponsor before it posts
//   4  the order: the pocket is short; «ليس الآن» leaves it unpaid, and taking the rest from the general fund pays it at once
//   5  the sponsor's page: what they paid in, and the program's whole spending, marked as shared; its link finds their documents
//   6  the report by fund: the pockets only when asked for
//   7  closing with money on two accounts: the fund, the reason, and everything moves; the pocket is «مغلق»
//   8  closing an empty program from «الكفالات» has no field; one with a waiting draft can't be closed
//   9  the pages whose figures stopped are off the menu
//   Every session: no failed call but the question itself, Arabic only, nothing scrolls sideways, no serious axe finding.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=… AMS_KPROOF_CONFIRM=… [AMS_CHROMIUM_PATH=…] node e2e/cloud/pockets.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { must, tokenFor } from './api.mjs';
import { finlib, lib } from './chain.mjs';
import { failedCalls, latinWords, launch, log, login, plainText, Proof, settled, visit } from './login.mjs';
import { newTag } from './r2lib.mjs';

const proof = new Proof('pockets');
const TAG = newTag('PK');
const WIDTHS = [
  { name: 'desktop', mark: 'D', options: {} },
  { name: 'phone', mark: 'P', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const SPS = '/api/spn/sponsorships';

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\u200e/g, '').replace(/\s+/g, ' ').trim();
const post = (path, body, expected) => must('Admin', 'POST', path, body, expected);
const total = (fund) => Number(lib.sql1(`select coalesce(sum("Amount"), 0) from fin."MoneyLedger" where "FundId" = '${fund}'`));
const orderState = (id) => lib.sql1(`select "Status" from spn."Orders" where "Id" = '${id}'`);
const shot = (page, name) => page.screenshot({ path: join(OUT, `pockets-${name}.png`) });

async function clean(s, label, questions = 0) {
  const failed = failedCalls(s.net.splice(0));
  const asked = failed.filter((c) => /\/execute\b/.test(c) && /409/.test(c));
  proof.check(`${label}: no failed call but the question`, failed.length === asked.length && asked.length === questions, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  proof.check(`${label}: nothing scrolls sideways`, wide[0] <= wide[1], wide.join('/'));
  await proof.axe(s, label);
}
const press = async (page, id) => {
  await tid(page, id).last().locator('button').click();
  await settled(page);
};

async function world(admin, mark) {
  const tag = `${TAG}${mark}`;
  const today = lib.today();
  const account = async (label, type) => {
    const name = `KPROOF ${label} ${tag}`;
    const id = await fin.createAccount(admin, { nameAr: name, fundId: fin.FUND.general(), opening: 3000, ...(type ? { type } : {}) });
    return { id, name };
  };
  const [box, bank] = [await account('خزينة'), await account('بنك')];
  const supplier = async (label) => {
    const nameAr = `KPROOF كافل ${label} ${tag}`;
    return { nameAr, id: (await post('/api/suppliers', { nameAr, supplierType: 'DonorIndividual', phone: `0107${Math.floor(Math.random() * 9e6) + 1e6}`, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF' }, [201])).id };
  };
  const member = (supplierId, share) => ({ supplierId, share, paysIn: 'Cash', durationTypeId: null, amount: null, startDate: today, endDate: null, notes: null });
  const program = async (label, sponsors) => {
    const nameAr = `KPROOF برنامج ${label} ${tag}`;
    const sponsorship = { nameAr, targetFamilies: sponsors.length > 1 ? 2 : null, startDate: today, endDate: null, notes: null };
    const id = (await post(SPS, sponsors.length > 1 ? { type: 'Batch', sponsorship, sponsor: null } : { type: 'Direct', sponsorship, sponsor: member(sponsors[0].id, 'Full') }, [201])).id;
    if (sponsors.length > 1) for (const x of sponsors) await post(`${SPS}/${id}/members`, member(x.id, 'Responsible'), [201]);
    await post(`${SPS}/${id}/activate`, undefined, [204]);
    const detail = await must('Admin', 'GET', `${SPS}/${id}`);
    return { id, nameAr, members: detail.members.map((m) => m.id), pocket: await fin.pocketOf(id) };
  };
  const pay = async (p, memberId, amount, accountId) => {
    const id = (await post(`${SPS}/${p.id}/payments`, { memberId, amount, paidOn: today, reference: 'KPROOF', notes: null }, [201])).id;
    await post(`/api/spn/payments/${id}/confirm`, { accountId }, [204]);
  };
  const sponsors = [await supplier('أول'), await supplier('ثان')];
  const main = await program('أ', sponsors);
  await pay(main, main.members[0], 400, box.id);
  await pay(main, main.members[1], 250, bank.id);
  const closing = await program('للإغلاق', sponsors);
  await pay(closing, closing.members[0], 300, box.id);
  await pay(closing, closing.members[1], 150, bank.id);
  const empty = await program('فارغ', [sponsors[0]]);
  const waiting = await program('منتظر', [sponsors[1]]);
  await post('/api/finance/incomes', { date: today, accountId: box.id, amount: 5, categoryId: fin.categoryId('DONATIONS'), paymentMethod: null, reference: null, notes: `KPROOF ${tag}`, fundId: waiting.pocket, sourceSupplierId: sponsors[1].id, sourceText: null }, [201]);

  const social = lib.sql1('select "Id" from ben."SocialStatuses" where "IsActive" order by "CreatedAtUtc" limit 1');
  const caseType = lib.sql1('select "Id" from ben."CaseTypes" where "IsActive" order by "CreatedAtUtc" limit 1');
  const fullNameAr = `KPROOF أسرة ${tag}`;
  const family = (await post('/api/families', lib.familyBody({ fullNameAr, head: lib.familyHead(fullNameAr), socialStatusId: social, caseTypeIds: [caseType] }), [201])).id;
  const monthly = lib.sql1('select "Id" from spn."DurationTypes" where "Unit" = 3 and "Every" = 1 and "IsActive" limit 1');
  const need = (await post(`/api/spn/families/${family}/needs`, {
    need: { beneficiaryId: null, titleAr: `مصروف ${tag}`, kind: 'Repeating', nature: 'Cash', durationTypeId: monthly, dueDate: today, endDate: null, itemId: null, warehouseId: null, priceSource: 'Manual', notes: null },
    cost: { quantity: null, unitPrice: null, amount: 800 }, cashAlternative: null,
  }, [201])).id;
  await post(`/api/spn/needs/${need}/submit`, undefined, [200]);
  await post(`${SPS}/${main.id}/assignments`, { needId: need, memberId: null, fromDate: today }, [201]);
  const due = (await must('Admin', 'GET', `/api/spn/due?sponsorshipId=${main.id}`)).rows.filter((r) => r.needId === need);
  return { tag, box, bank, sponsors, main, closing, empty, waiting, due: due[0] };
}

async function walk(s, size, w) {
  const { page } = s;

  // 1
  let label = `${size} list`;
  await visit(page, '/finance/funds');
  await tid(page, 'fund-pockets-toggle').waitFor({ timeout: 15000 });
  await settled(page);
  const list = async () => flat(await page.locator('app-funds-list, main').first().innerText());
  let words = await list();
  proof.check(`${label}: the pockets are not shown`, words.includes('صندوق الكفالات') && !words.includes(flat(w.main.nameAr)), '');
  const toggle = tid(page, 'fund-pockets-toggle');
  proof.check(`${label}: the button counts them`, /عرض الجيوب \(\d+\)/.test(flat(await toggle.innerText())), await toggle.innerText());
  await shot(page, `closed-${size}`);
  await toggle.click();
  await settled(page);
  words = await list();
  proof.check(`${label}: opened, each program under it`, [w.main, w.closing, w.empty].every((p) => words.includes(flat(p.nameAr))) && words.includes('650.00') && words.includes('إخفاء الجيوب'), '');
  await shot(page, `opened-${size}`);
  await clean(s, label);
  await toggle.click();
  await settled(page);
  proof.check(`${label}: hidden again`, !(await list()).includes(flat(w.main.nameAr)), '');

  // 2
  label = `${size} pocket`;
  await page.getByText('صندوق الكفالات', { exact: true }).first().click();
  await tid(page, 'fund-pockets').waitFor({ timeout: 15000 });
  await settled(page);
  await shot(page, `parent-${size}`);
  await clean(s, `${size} the fund of the programs`);
  await tid(page, 'fund-pocket-open').filter({ hasText: w.main.nameAr }).click();
  const pocket = tid(page, 'drawer-window').last();
  await pocket.getByText('جيب برنامج داخل صندوق الكفالات').first().waitFor({ timeout: 15000 });
  await settled(page);
  words = flat(await pocket.innerText());
  proof.check(`${label}: its money and its documents`, words.includes('650.00') && words.includes('400.00') && words.includes('250.00'), words.slice(0, 400));
  proof.check(`${label}: no settings`, !words.includes('الإعدادات') && !words.includes('يسمح بالسالب'), '');
  proof.check(`${label}: «إغلاق البرنامج»`, (await tid(pocket, 'fund-close-program').count()) === 1, '');
  await shot(page, `pocket-${size}`);
  await clean(s, label);

  // 3
  label = `${size} receipt`;
  await visit(page, '/finance/transactions?tab=register&new=1&kind=Income');
  const form = tid(page, 'transaction-form');
  await form.waitFor({ timeout: 15000 });
  await settled(page);
  const field = (name) => form.locator('ams-field', { has: page.locator('label', { hasText: new RegExp(`^\\s*${name}\\s*$`) }) }).first();
  await field('المبلغ').locator('input').first().fill('25');
  const funds = field('الصندوق').locator('select');
  const names = (await funds.locator('option').allInnerTexts()).map(flat);
  proof.check(`${label}: the fund list has the fund, not its pockets`, names.some((n) => n.includes('صندوق الكفالات')) && !names.some((n) => n.includes('KPROOF برنامج')), names.join(', '));
  await funds.selectOption({ label: (await funds.locator('option').allInnerTexts()).find((n) => n.includes('صندوق الكفالات')) });
  await settled(page);
  await tid(form, 'fund-program').locator('select').selectOption(w.main.pocket);
  await settled(page);
  words = flat(await form.innerText());
  proof.check(`${label}: the sponsor is asked for`, words.includes('الكفيل'), words.slice(0, 500));
  await shot(page, `receipt-${size}`);
  await clean(s, label);

  // 4
  label = `${size} order`;
  // The order is larger than the pocket: its row says «معلّق» and is prepared all the same.
  await visit(page, '/sponsorships?tab=due');
  const lookup = page.locator('app-spn-due-tab ams-entity-picker').first();
  await lookup.locator('input').first().fill(w.main.nameAr);
  await lookup.locator('[role="option"]', { hasText: w.main.nameAr }).first().click();
  const pick = page.getByRole('checkbox', { name: `اختيار ${w.due.needNumber}`, exact: true });
  await pick.waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: the pocket does not cover the row`, w.due.funding === 'Held' && (await pick.isEnabled()), w.due.funding);
  await pick.check();
  await press(page, 'spn-due-order');
  await tid(page, 'spn-order-create').locator('[data-testid="dialog-save"] button').click();
  await page.waitForURL(/tab=orders.*open=|open=.*tab=orders/, { timeout: 15000 });
  w.order = new URL(page.url()).searchParams.get('open');
  await clean(s, `${label} prepared`);
  const before = { pocket: total(w.main.pocket), general: total(fin.FUND.general()) };
  await visit(page, `/sponsorships?tab=orders&open=${w.order}`);
  await tid(page, 'spn-order-execute').waitFor({ timeout: 15000 });
  await settled(page);
  const execute = async () => {
    await press(page, 'spn-order-execute');
    await tid(page, 'execute-account').waitFor({ timeout: 15000 });
    await tid(page, 'execute-account').locator('select').selectOption(w.box.id);
    await tid(page, 'spn-execute-window').locator('[data-testid="dialog-save"] button').click();
    await tid(page, 'fund-offer').waitFor({ timeout: 15000 });
    await settled(page);
  };
  await execute();
  words = flat(await tid(page, 'fund-offer').innerText());
  proof.check(`${label}: the pocket is short, and the general fund is offered`, ['650.00', '800.00', '150.00', 'صندوق الخير العام'].every((x) => words.includes(x)), words);
  await shot(page, `offer-${size}`);
  await press(page, 'fund-offer-decline');
  proof.check(`${label}: «ليس الآن»: nothing moved, not paid`, total(w.main.pocket) === before.pocket && orderState(w.order) === '1', orderState(w.order));
  await clean(s, `${label} declined`, 1);
  await visit(page, `/sponsorships?tab=orders&open=${w.order}`);
  await tid(page, 'spn-order-execute').waitFor({ timeout: 15000 });
  await settled(page);
  await execute();
  await press(page, 'fund-offer-take');
  await tid(page, 'fund-offer').waitFor({ state: 'detached', timeout: 15000 });
  await settled(page);
  const paid = await must('Admin', 'GET', `/api/spn/orders/${w.order}`);
  proof.check(`${label}: paid at once, 150 of it from the general fund`, paid.order.financeState === 'Posted' && total(w.main.pocket) === 0, `${paid.order.financeState} ${total(w.main.pocket)}`);
  await shot(page, `paid-${size}`);
  await clean(s, `${label} paid`, 1);

  // 5
  label = `${size} sponsor`;
  await visit(page, `/sponsors/${w.sponsors[0].id}`);
  await tid(page, 'sponsor-balance-card').waitFor({ timeout: 15000 });
  await tid(page, 'sponsor-paid-in').waitFor({ timeout: 15000 });
  await settled(page);
  words = flat(await tid(page, 'sponsor-balance-card').innerText());
  const mine = flat(await tid(page, 'sponsor-fund').filter({ hasText: w.main.nameAr }).innerText());
  proof.check(`${label}: 700 paid in, 400 of it here, and 800 spent by the program, shared`, words.includes('700.00') && mine.includes('400.00') && mine.includes('800.00') && mine.includes('مشترك بين كفلائه'), `${words}`);
  await tid(page, 'sponsor-balance-card').scrollIntoViewIfNeeded();
  await shot(page, `sponsor-${size}`);
  await clean(s, label);
  await tid(page, 'sponsor-documents-link').click();
  await page.waitForURL(/partyType=Sponsor/);
  await settled(page);
  words = flat(await page.locator('main').innerText());
  proof.check(`${label}: the link lists their documents`, words.includes(flat(w.sponsors[0].nameAr)) && !words.includes(flat(w.sponsors[1].nameAr)), '');
  await clean(s, `${label}: the documents`);

  // 6
  label = `${size} report`;
  await visit(page, '/reports?m=finance&r=summary');
  await tid(page, 'report-pockets').waitFor({ timeout: 15000 });
  await settled(page);
  const report = async () => flat(await page.locator('main').innerText());
  proof.check(`${label}: no pocket until asked for`, !(await report()).includes('جيب:'), '');
  await press(page, 'report-pockets');
  words = await report();
  proof.check(`${label}: then a line for each`, words.includes(`جيب: ${flat(w.main.nameAr)}`) && words.includes('إخفاء الجيوب'), '');
  await shot(page, `report-${size}`);
  await clean(s, label);

  // 7
  label = `${size} close`;
  await visit(page, `/finance/funds?open=${w.closing.pocket}`);
  await tid(page, 'fund-close-program').waitFor({ timeout: 15000 });
  await settled(page);
  await press(page, 'fund-close-program');
  await tid(page, 'spn-close-left').waitFor({ timeout: 15000 });
  await settled(page);
  words = flat(await tid(page, 'spn-close-window').innerText());
  proof.check(`${label}: what is left, and where`, ['450.00', '300.00', '150.00', 'السبب', 'صندوق الخير العام'].every((x) => words.includes(x)), words);
  await clean(s, `${label}: the question`);
  const window = tid(page, 'spn-close-window');
  await window.locator('[data-testid="dialog-save"] button').click();
  await tid(page, 'spn-close-error').waitFor({ timeout: 5000 });
  proof.check(`${label}: not without the reason`, total(w.closing.pocket) === 450, '');
  await tid(page, 'spn-close-reason').locator('textarea').fill('انتهى البرنامج');
  await shot(page, `close-${size}`);
  await window.locator('[data-testid="dialog-save"] button').click();
  await tid(page, 'fund-pocket-closed').waitFor({ timeout: 15000 });
  await settled(page);
  const moved = lib.sql1(`select count(*) from fin."FinancialTransactions" where "FundId" = '${w.closing.pocket}' and "Type" = 6 and "Status" = 3`);
  proof.check(`${label}: the pocket is empty after one transfer for each account`, total(w.closing.pocket) === 0 && moved === '2', `${total(w.closing.pocket)} ${moved}`);
  await shot(page, `pocket-closed-${size}`);
  await clean(s, label);

  // 8
  label = `${size} empty`;
  await visit(page, `/sponsorships?tab=sponsorships&open=${w.empty.id}`);
  await tid(page, 'spn-sp-close').waitFor({ timeout: 15000 });
  await settled(page);
  await press(page, 'spn-sp-close');
  await tid(page, 'spn-close-window').locator('[data-testid="dialog-save"] button').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: no field`, (await tid(page, 'spn-close-window').locator('input, textarea, select').count()) === 0, '');
  await shot(page, `empty-${size}`);
  await tid(page, 'spn-close-window').locator('[data-testid="dialog-save"] button').click();
  await tid(page, 'spn-close-window').waitFor({ state: 'detached', timeout: 15000 });
  await settled(page);
  proof.check(`${label}: closed`, lib.sql1(`select "Status" from spn."Sponsorships" where "Id" = '${w.empty.id}'`) === '4', '');
  await clean(s, label);
  label = `${size} waiting`;
  await visit(page, `/finance/funds?open=${w.waiting.pocket}`);
  await tid(page, 'fund-close-program').waitFor({ timeout: 15000 });
  await settled(page);
  await press(page, 'fund-close-program');
  await tid(page, 'spn-close-blocked').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: it says what waits, and has nothing to press`, (await tid(page, 'spn-close-window').locator('[data-testid="dialog-save"]').count()) === 0, flat(await tid(page, 'spn-close-blocked').innerText()));
  await shot(page, `waiting-${size}`);
  await clean(s, label);

  // 9
  label = `${size} menu`;
  await visit(page, '/finance/transactions');
  await settled(page);
  proof.check(`${label}: «حسابات الكفلاء والمستفيدين» is not among the tabs`, !(await page.locator('[role="tab"]').allInnerTexts()).some((t) => t.includes('حسابات الكفلاء')), '');
  await visit(page, '/reports?m=finance');
  await settled(page);
  words = flat(await page.locator('main').innerText());
  proof.check(`${label}: nor «أرصدة الكفلاء» and «أموال الجمعية» among the reports`, !words.includes('أرصدة الكفلاء') && !words.includes('أموال الجمعية'), '');
  await clean(s, label);
}

const fin = await finlib();
const admin = await tokenFor('Admin');
const worlds = {};
for (const { name, mark } of WIDTHS) worlds[name] = await world(admin, mark);
const browser = await launch();
try {
  await Promise.all(
    WIDTHS.map(async ({ name, options }) => {
      const s = await login(browser, 'Admin', options);
      s.net.splice(0);
      try {
        await walk(s, name, worlds[name]);
      } catch (e) {
        proof.fail(`${name}: ${String(e.message ?? e).split('\n').slice(0, 3).join(' ')}`);
        await shot(s.page, `stopped-${name}`);
      } finally {
        await s.context.close();
      }
    }),
  );
} finally {
  await browser.close();
  proof.finish();
  log(`tag ${TAG}`);
}
