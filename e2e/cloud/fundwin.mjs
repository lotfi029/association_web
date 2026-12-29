// «الصناديق» and one fund's window and page (ticket 152): live web proof, through the real /login, on desktop and phone at once.
//   Needs the API's half of the ticket (`waitingIn` / `waitingOut` / `waitingCount`, GET /api/finance/funds/{id}/documents, and
//   a fund that stops at zero whatever its accounts are).
//   Data: KPROOF- through the API (UTF-8 from node; nothing deleted), for each width its own two funds. «أ»: 500 in, 200 moved
//   from its cash box to its bank, 120 spent, 80 sent to «ب», and a draft payment of 75: 300 now, 200 in the bank, 100 in cash.
//   1  the list: each fund's balance, parts and what waits are the API's; a fund below zero, and no other, says so; the total
//      line adds them; a row opens the window
//   2  the window: the figures first (on a phone all on the first screen), then every document with its effect in words and
//      sign, the account, and the other fund of the transfer; the draft waits and has no effect; the other fund says plus.
//      The search; the dates (desktop); a row opens the document's window over the fund, and closing it comes back
//   3  «فتح كصفحة»: the same figures and documents, a document's window over the page, and Back to the list
//   4  the old links open the fund here
//   5  «الإعدادات»: closing with a typed name asks first (✕, Escape, and on the fund's page the way back to the list), and
//      «فتح كصفحة» is not offered meanwhile; the name and the notes are saved, and closing right after does not ask; two people
//      are added to the list of who may use it, then removed one straight after the other while the list is read slowly: the
//      buttons wait for it, and neither comes back
//   6  stopping: refused with money, the reason said before any call; a draft made meanwhile makes it ask first, and «إلغاء»
//      stops nothing; done at zero; started again. The general fund has no such button (what waits, and its move: movewin.mjs)
//   7  who lacks a permission sees no tab and no button for it, and no call is refused: FundKeeper (no documents, no list of who
//      may use it), FundGate (no edit, no stop), Accountant (neither); «يسمح بالسالب» is for none of them
//   8  «الإعدادات»: the module the fund serves, refused when another fund serves it; «يسمح بالسالب»; both in the changes, with who
//   Every session: no failed call (≥ 400) but the one refusal asked for, no GUID, no Latin outside dir="ltr", no foreign date,
//   nothing scrolls sideways, no serious axe finding.
//   Not proved: a fund below zero, which can't be made through the API (a payment never takes more than its account has); its
//   mark is unit-tested in features/finance/funds/fund-view.spec.ts. A list that has one is checked in step 1.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular AMS_KPROOF_CONFIRM=ams_modular [AMS_CHROMIUM_PATH=…] node e2e/cloud/fundwin.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { client, must, tokenFor } from './api.mjs';
import { finlib, lib } from './chain.mjs';
import { failedCalls, fillDate, latinWords, launch, log, login, plainText, Proof, readUntil, settled, tokenClaims, visit } from './login.mjs';
import { newTag, today } from './r2lib.mjs';

const proof = new Proof('fundwin');
const TAG = newTag('FN');
const WIDTHS = [
  { name: 'desktop', options: {} },
  { name: 'phone', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const F = '/api/finance/funds';
const T = '/api/finance/transactions';
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
/** As it is read: no bidi marks, one space between words. */
const flat = (text) => plainText(text).replace(/\u200e/g, '').replace(/\s+/g, ' ').trim();
const egp = (n) => `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ج.م.`;
const effectText = (n) => `${n < 0 ? '−' : '+'}${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n))}`;
const waits = (f) => [f.waitingIn > 0 && `داخل ${egp(f.waitingIn)}`, f.waitingOut > 0 && `خارج ${egp(f.waitingOut)}`].filter(Boolean).join(' / ');
const windows = (page) => tid(page, 'drawer-window').count();
const press = (scope, id) => tid(scope, id).locator('button').click();
const fund = (id) => must('Admin', 'GET', `${F}/${id}`);
const documentsOf = (id) => must('Admin', 'GET', `${F}/${id}/documents?page=0&size=20`);

/** `refused`: the failed calls this session was made to get. */
async function clean(s, label, refused = []) {
  const failed = failedCalls(s.net).filter((c) => !refused.includes(c));
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  proof.check(`${label}: nothing scrolls sideways`, wide.sw <= wide.iw, `${wide.sw}/${wide.iw}`);
  await proof.step(s, label);
}

async function openFund(page, id, address = `/finance/funds?open=${id}`) {
  await visit(page, address);
  await tid(page, 'fund-figures').waitFor({ timeout: 15000 });
  await settled(page);
}

const openSettings = async (page) => {
  await page.getByRole('tab', { name: 'الإعدادات', exact: true }).last().click();
  await tid(page, 'fund-settings').waitFor({ timeout: 10000 });
  await settled(page);
};

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A person with no role and these grants only. */
async function ensureGrantedUser({ email, userName, nationalId, lastNameAr, grants }) {
  const admin = await tokenFor('Admin');
  let emp = await client.findEmployee(admin, { email, nationalId });
  if (!emp) {
    const department = (await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-FN', lastNameAr, nationalId, departmentId: department.id, hireDate: '2026-01-01', notes: `KPROOF fundwin: ${grants.join(', ')}; no role`, email }, [201]);
    emp = await client.findEmployee(admin, { email, nationalId });
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? userName, { grant: !emp.hasSystemAccess });
  for (const permission of grants) {
    const granted = lib.sql1(`select count(*) from hr.user_permission_overrides where "UserId" = '${emp.id}' and "Permission" = '${permission}' and "IsGranted" and "IsActive"`);
    if (granted === '0') await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, { permission, reason: 'KPROOF fundwin', expiresAt: null }, [200, 204]);
  }
  return emp;
}

/** The two funds of one width. */
async function makeFunds(fin, width) {
  const admin = await tokenFor('Admin');
  const mark = width === 'phone' ? 'P' : 'D';
  const names = { a: `KPROOF صندوق ${TAG} ${mark}أ`, b: `KPROOF صندوق ${TAG} ${mark}ب`, payee: `KPROOF مورد ${TAG}`, donor: `KPROOF متبرع ${TAG}` };
  const makeFund = async (letter) => (await must('Admin', 'POST', F, { code: `${TAG}${mark}${letter}`, nameAr: names[letter], notes: null }, [201])).id;
  const a = await makeFund('a');
  const b = await makeFund('b');
  const cash = await fin.createAccount(admin, { nameAr: `KPROOF خزينة ${TAG} ${mark}`, fundId: a });
  const bank = await fin.createAccount(admin, { nameAr: `KPROOF بنك ${TAG} ${mark}`, type: 'Bank', fundId: a, accountNumber: `${TAG}${mark}` });
  const other = cash; // one box holds both funds' money
  const transfer = async (toAccountId, amount) => (await must('Admin', 'POST', '/api/finance/transfers', {
    date: today(), amount, fundId: a, fromAccountId: cash, toAccountId, paymentMethod: null, reference: null, notes: `KPROOF تحويل ${TAG}` }, [201])).id;
  const between = (amount) => fin.fundTransfer(admin, { fundId: a, toFundId: b, accountId: cash, amount, notes: `KPROOF تحويل ${TAG}` });
  const pay = (accountId, amount, fundId = a) => fin.expense(admin, { accountId, fundId, amount, payeeText: names.payee, notes: `KPROOF صرف ${TAG}` });
  const ids = { income: await fin.income(admin, { accountId: cash, fundId: a, amount: 500, sourceText: names.donor, notes: `KPROOF قبض ${TAG}` }) };
  await fin.submit(admin, ids.income);
  for (const [key, make] of [['inside', () => transfer(bank, 200)], ['expense', () => pay(cash, 120)], ['across', () => between(80)]]) {
    ids[key] = await make();
    await fin.submit(admin, ids[key]);
  }
  ids.waiting = await pay(cash, 75);
  const now = await fund(a);
  const figures = [now.balance, now.bankBalance, now.cashBalance, now.waitingIn, now.waitingOut, now.waitingCount];
  proof.check(`data ${width}: 300 in the fund, 200 in the bank and 100 in cash, 75 waits to go out`, figures.join() === '300,200,100,0,75,1', figures.join());
  return { a, b, names, ids, other, pay };
}

// ─── the steps ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** 1: the list against the very answer it was drawn from (the other width changes the figures meanwhile). */
async function list(s, name, d) {
  const { page } = s;
  const label = `${name} list`;
  const answer = page.waitForResponse((r) => r.url().includes(`${F}?includeInactive=true`) && r.request().method() === 'GET');
  await visit(page, '/finance/funds');
  const funds = await (await answer).json();
  await page.locator('[data-row-id]').first().waitFor({ timeout: 15000 });
  await settled(page);
  const rows = new Map((await page.locator('[data-row-id]').evaluateAll((els) => els.map((e) => [e.getAttribute('data-row-id'), e.innerText]))).map(([id, text]) => [id, flat(text)]));
  // The pockets of the programs are not listed until asked for; their fund shows them in its own figures (pockets.mjs).
  const listed = funds.filter((f) => !f.parentFundId);
  const wrong = listed.filter((f) => {
    const text = rows.get(f.id) ?? '';
    if (f.pockets) return !text.includes(flat(f.nameAr));
    return ![f.nameAr, egp(f.balance), egp(f.bankBalance), egp(f.cashBalance), waits(f)].every((part) => text.includes(flat(part)));
  });
  proof.check(`${label}: every fund with its balance, its parts and what waits`, rows.size === listed.length && listed.length > 0 && wrong.length === 0, `${rows.size}/${listed.length}; ${wrong.map((f) => `${f.nameAr}: ${rows.get(f.id)}`).join(' | ')}`);
  const mine = rows.get(d.a) ?? '';
  proof.check(`${label}: the fund of this run`, [egp(300), egp(200), egp(100), `خارج ${egp(75)}`].every((part) => mine.includes(part)) && !mine.includes('داخل'), mine);
  const marked = funds.filter((f) => (rows.get(f.id) ?? '').includes('تحت الصفر') !== f.balance < 0);
  proof.check(`${label}: «تحت الصفر» is on a fund below zero and on no other`, marked.length === 0, `${funds.filter((f) => f.balance < 0).length} below zero; wrong: ${marked.map((f) => f.nameAr).join(', ')}`);
  const total = flat(await page.locator('.ams-table-foot, .ams-table-card--footer').first().innerText());
  const sum = (key) => egp(Math.round(funds.reduce((n, f) => n + f[key], 0) * 100) / 100);
  proof.check(`${label}: the total line adds them`, ['الإجمالي', sum('balance'), sum('bankBalance'), sum('cashBalance')].every((part) => total.includes(part)), total);
  await page.screenshot({ path: join(OUT, `fundwin-list-${name}.png`) });
  await proof.axe(s, label);
  await clean(s, label);
  await page.locator(`[data-row-id="${d.a}"]`).click();
  await tid(page, 'fund-figures').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: a row opens the fund's window`, new URL(page.url()).searchParams.get('open') === d.a && (await windows(page)) === 1, page.url());
}

/** The figures and the documents on screen, against the API. */
async function content(page, label, d) {
  const [f, documents] = await Promise.all([fund(d.a), documentsOf(d.a)]);
  const kpi = async (key) => flat(await page.locator(`[data-kpi="${key}"] .ams-kpi__value`).innerText());
  const shown = [await kpi('balance'), await kpi('bank'), await kpi('cash')];
  proof.check(`${label}: the figures are the API's`, shown.join('|') === [f.balance, f.bankBalance, f.cashBalance].map(egp).join('|'), shown.join(' | '));
  const waiting = flat(await tid(page, 'fund-waiting').innerText());
  proof.check(`${label}: what waits`, waiting === `ينتظر الترحيل: ${waits(f)}`, waiting);
  const rows = page.locator('.fund-doc');
  await readUntil(() => rows.count(), (n) => n === documents.length);
  const read = new Map(await rows.evaluateAll((els) => els.map((e) => [e.dataset.doc, { all: e.innerText, effect: e.querySelector('[data-testid="fund-doc-effect"]').innerText }])));
  const wrong = [];
  for (const doc of documents) {
    const row = read.get(doc.number);
    const effect = flat(row?.effect ?? '');
    const words = doc.effect === null ? 'ينتظر الترحيل' : doc.effect === 0 ? 'لا يغيّر الرصيد' : `${effectText(doc.effect)} ${doc.effect < 0 ? 'خرج من الصندوق' : 'دخل الصندوق'}`;
    const [y, m, day] = doc.date.split('-');
    const parts = [doc.accountNameAr, doc.toAccountNameAr, doc.counterpartyAr, `${day}/${m}/${y}`].filter(Boolean);
    if (effect !== words || !parts.every((part) => flat(row?.all ?? '').includes(flat(part)))) wrong.push(`${doc.number}: ${flat(row?.all ?? 'none')}`);
  }
  proof.check(`${label}: every document with its effect, its account, who and when`, documents.length === 5 && read.size === 5 && wrong.length === 0, `${read.size}/${documents.length}; ${wrong.join(' | ')}`);
  return new Map(documents.map((doc) => [doc.id, doc]));
}

/** 2: the window. */
async function fundWindow(s, name, d) {
  const { page } = s;
  const label = `${name} window`;
  const documents = await content(page, label, d);
  const number = (key) => documents.get(d.ids[key])?.number;
  const row = (key) => page.locator(`.fund-doc[data-doc="${number(key)}"]`);
  const across = flat(await row('across').innerText());
  proof.check(`${label}: the transfer to the other fund took 80 and names it`, documents.get(d.ids.across)?.effect === -80 && across.includes(`إلى ${flat(d.names.b)}`), across);
  const effect = flat(await tid(row('waiting'), 'fund-doc-effect').innerText());
  proof.check(`${label}: the draft waits and has no effect`, documents.get(d.ids.waiting)?.effect === null && effect === 'ينتظر الترحيل', effect);

  const m = await tid(page, 'drawer-window').first().evaluate((w) => {
    const box = (sel) => w.querySelector(sel).getBoundingClientRect();
    return { bodyTop: box('.ams-drawer__body').top, bodyEnd: box('.ams-drawer__body').bottom, top: box('[data-testid="fund-figures"]').top, end: box('[data-testid="fund-figures"]').bottom, documents: box('[data-testid="fund-documents"]').top };
  });
  const at = Object.entries(m).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ');
  proof.check(`${label}: the figures are first, all on the first screen`, m.top >= m.bodyTop - 1 && m.end <= m.bodyEnd + 1 && m.documents >= m.end, at);
  if (name === 'phone') {
    const card = await row('expense').evaluate((e) => ({ display: getComputedStyle(e).display, head: getComputedStyle(e.closest('table').tHead).display, right: e.getBoundingClientRect().right, left: e.getBoundingClientRect().left }));
    proof.check(`${label}: a document is a card, inside the screen`, card.display === 'grid' && card.head === 'none' && card.left >= 0 && card.right <= 390, JSON.stringify(card));
  }
  await page.screenshot({ path: join(OUT, `fundwin-window-${name}.png`) });
  await proof.axe(s, label);
  await clean(s, label);

  const search = page.locator('[data-testid="fund-documents"] .frd-tools__search input');
  const count = (n) => async () => (await page.locator('.fund-doc').count()) === n;
  await search.fill(number('expense'));
  await proof.until(`${label}: the search finds one document by its number`, async () => (await count(1)()) && (await row('expense').count()) === 1);
  await search.fill('');
  await proof.until(`${label}: and all of them again without it`, count(5));
  if (name === 'desktop') {
    const from = page.locator('[data-testid="fund-documents"] ams-date-range input[data-date]').first();
    await fillDate(from, lib.dayOffset(1));
    await proof.until(`${label}: from tomorrow on there is none, and it says so`, async () => (await count(0)()) && flat(await tid(page, 'fund-documents').innerText()).includes('لا مستندات بهذا البحث'));
    await fillDate(from, '');
    await proof.until(`${label}: the whole time again`, count(5));
  }
  await settled(page);

  await tid(row('across'), 'fund-doc-open').click();
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: a document opens in its own window over the fund`, (await windows(page)) === 2 && flat(await tid(page, 'tx-path').innerText()).includes(flat(d.names.b)), String(await windows(page)));
  await proof.axe(s, `${label} document`);
  await clean(s, `${label} document`);
  await page.keyboard.press('Escape');
  await proof.until(`${label}: closing it comes back to the fund`, async () => (await windows(page)) === 1 && (await count(5)()) && new URL(page.url()).searchParams.get('open') === d.a);
}

/** 3: the page. */
async function fundPage(s, name, d) {
  const { page } = s;
  const label = `${name} page`;
  await tid(page, 'drawer-page-link').click();
  await page.waitForURL(`**/finance/funds/${d.a}`, { timeout: 15000 });
  await tid(page, 'fund-figures').waitFor({ timeout: 15000 });
  await settled(page);
  await content(page, label, d);
  const tabs = (await page.locator('.ams-frame [role="tab"]').allInnerTexts()).map(flat);
  proof.check(`${label}: the two tabs`, tabs.join('|') === 'المستندات|الإعدادات', tabs.join('|'));
  await page.screenshot({ path: join(OUT, `fundwin-page-${name}.png`) });
  await proof.axe(s, label);
  await clean(s, label);
  await tid(page, 'fund-doc-open').first().click();
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: a document's window opens over the page`, (await windows(page)) === 1 && new URL(page.url()).pathname === `/finance/funds/${d.a}`, page.url());
  await tid(page, 'drawer-close').click();
  await proof.until(`${label}: closing it leaves the page as it was`, async () => (await windows(page)) === 0 && (await page.locator('.fund-doc').count()) === 5);
  await page.goBack();
  await page.locator('app-funds-list-page').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: Back is the list, with no window`, new URL(page.url()).pathname === '/finance/funds' && (await windows(page)) === 0, page.url());
}

/** 4: the old links; the second fund, where the same transfer is plus. */
async function oldLinks(s, name, d) {
  const { page } = s;
  for (const address of [`/settings?s=funds&open=${d.b}`, `/finance/settings?tab=funds&open=${d.b}`, `/finance/settings?open=${d.b}`]) {
    await openFund(page, d.b, address);
    const url = new URL(page.url());
    const title = flat(await tid(page, 'drawer-head').innerText());
    proof.check(`${name}: ${address.replace(d.b, '<id>')} opens the fund here`, url.pathname === '/finance/funds' && url.searchParams.get('open') === d.b && title.includes(flat(d.names.b)), `${url.pathname}, ${title}`);
  }
  const text = flat(await page.locator('.fund-doc').innerText());
  proof.check(`${name}: on the other fund the same transfer is plus, and names the first`, text.includes('+80.00 دخل الصندوق') && text.includes(`من ${flat(d.names.a)}`), text);
  await clean(s, `${name} old links`);
}

const question = (page) => tid(page, 'drawer-window').filter({ hasText: 'تغييرات لم تُحفظ' });
const answer = (page, text) => question(page).getByRole('button', { name: text, exact: true }).click();

/** 5: a typed name is never lost without a question: in the window, then on the page. Nothing is saved here. */
async function typed(s, name, d) {
  const { page } = s;
  const label = `${name} typed`;
  const input = tid(page, 'fund-form').locator('input');
  const text = `${d.names.a} لم يُحفظ`;
  const isOpen = () => new URL(page.url()).searchParams.get('open') === d.a;
  await openFund(page, d.a);
  await openSettings(page);
  proof.check(`${label}: with nothing typed the page is offered`, (await tid(page, 'drawer-page-link').count()) === 1);
  await input.fill(text);
  await proof.until(`${label}: and not while a name is typed`, async () => (await tid(page, 'drawer-page-link').count()) === 0);
  for (const [way, leave] of [['✕', () => tid(page, 'drawer-close').first().click()], ['Escape', () => page.keyboard.press('Escape')]]) {
    await leave();
    await question(page).waitFor({ timeout: 10000 });
    await settled(page);
    if (way === '✕') {
      await page.screenshot({ path: join(OUT, `fundwin-leave-${name}.png`) });
      await proof.axe(s, `${label} question`);
      await clean(s, `${label} question`);
    }
    await answer(page, 'متابعة التعديل');
    await proof.until(`${label}: ${way} asks, and staying keeps the window and the name`, async () => (await question(page).count()) === 0 && isOpen() && (await input.inputValue()) === text);
  }
  await tid(page, 'drawer-close').first().click();
  await answer(page, 'تجاهل التغييرات');
  await proof.until(`${label}: leaving closes the window`, async () => (await windows(page)) === 0 && !isOpen());

  await openFund(page, d.a, `/finance/funds/${d.a}`);
  await openSettings(page);
  await input.fill(text);
  const back = page.locator('app-detail-page .crumbs a');
  await back.click();
  await answer(page, 'متابعة التعديل');
  await proof.until(`${label}: the page asks too, and staying keeps the name`, async () => (await question(page).count()) === 0 && new URL(page.url()).pathname === `/finance/funds/${d.a}` && (await input.inputValue()) === text);
  await back.click();
  await answer(page, 'تجاهل التغييرات');
  await page.locator('app-funds-list-page').waitFor({ timeout: 15000 });
  proof.check(`${label}: leaving goes where it was going, and nothing was saved`, new URL(page.url()).pathname === '/finance/funds' && (await fund(d.a)).nameAr === d.names.a, page.url());
}

/** 5: the name, the notes and who may use the fund. */
async function settings(s, name, d, people) {
  const { page } = s;
  const label = `${name} settings`;
  await openFund(page, d.a);
  await openSettings(page);
  await proof.axe(s, label);
  await clean(s, label);
  const form = tid(page, 'fund-form');
  const renamed = `${d.names.a} جديد`;
  await form.locator('input').fill(renamed);
  await form.locator('textarea').fill(`KPROOF ملاحظة ${TAG}`);
  await press(page, 'fund-save');
  await settled(page);
  const saved = await fund(d.a);
  proof.check(`${label}: the name and the notes are saved`, saved.nameAr === renamed && saved.notes === `KPROOF ملاحظة ${TAG}`, `${saved.nameAr} / ${saved.notes}`);
  await proof.until(`${label}: the list behind has the new name`, async () => flat(await page.locator(`[data-row-id="${d.a}"]`).first().innerText()).includes(flat(renamed)));
  await tid(page, 'drawer-close').first().click();
  await proof.until(`${label}: closing after a save does not ask`, async () => (await windows(page)) === 0);
  await openFund(page, d.a);
  await openSettings(page);

  const picker = page.locator('app-finance-employee-picker');
  const row = (person) => tid(page, 'fund-access').locator('[data-row-id]', { hasText: person.employeeNumber });
  const removal = (person) => row(person).getByRole('button', { name: 'إزالة' });
  const access = async () => (await must('Admin', 'GET', `${F}/${d.a}/access`)).map((a) => a.employeeId);
  for (const person of people) {
    await picker.locator('.ams-entity-picker__input').fill(person.employeeNumber);
    await picker.locator('[role="option"]', { hasText: person.employeeNumber }).first().click();
    await tid(page, 'fund-settings').getByRole('button', { name: 'إضافة', exact: true }).click();
    await row(person).waitFor({ timeout: 10000 });
    await settled(page);
  }
  const added = await access();
  proof.check(`${label}: two people are added to who may use it`, people.every((p) => added.includes(p.id)), `${added.length} on the list`);
  await clean(s, `${label} access`);

  // The list is read slowly, so the second removal is pressed while the first one's list is still on its way.
  const [first, second] = people;
  const reads = (url) => url.pathname === `${F}/${d.a}/access`;
  await page.route(reads, async (route) => {
    if (route.request().method() === 'GET') await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await removal(first).click();
  await proof.until(`${label}: after a removal the other button waits for the list`, async () => (await row(first).count()) === 0 && (await removal(second).isDisabled()));
  await removal(second).click();
  await proof.until(`${label}: the second removal goes through`, async () => (await row(second).count()) === 0);
  await settled(page);
  await page.unroute(reads);
  const left = await access();
  proof.check(`${label}: both are gone, and the first did not come back`, people.every((p) => !left.includes(p.id)), `${left.length} on the list`);
}

/** 6: stopping. Returns the one refusal asked for. */
async function stopping(s, name, d, general) {
  const { page } = s;
  const label = `${name} stop`;
  const refused = [`409 ${F}/${d.b}/status`];
  const stop = tid(page, 'fund-stop').locator('button');
  await openFund(page, d.b);
  await openSettings(page);
  const why = flat(await tid(page, 'fund-stop-blocked').innerText());
  proof.check(`${label}: with money the button is off and says why`, (await stop.isDisabled()) && why.includes('يتوقف الصندوق حين يصبح رصيده صفرًا') && why.includes(egp(80)), why);

  const admin = await tokenFor('Admin');
  const fin = await finlib();
  await fin.submit(admin, await d.pay(d.other, 80, d.b));
  await openFund(page, d.b);
  await openSettings(page);
  proof.check(`${label}: at zero the button is on`, (await stop.isEnabled()) && (await tid(page, 'fund-stop-blocked').count()) === 0, '');
  // Something arrives while the window is open: the API says so, and the window asks.
  const late = await fin.income(admin, { accountId: d.other, fundId: d.b, amount: 5, notes: `KPROOF قبض ${TAG}` });
  await stop.click();
  await tid(page, 'fund-stop-waiting').waitFor({ timeout: 10000 });
  const said = flat(await tid(page, 'fund-stop-waiting').innerText());
  proof.check(`${label}: a document waits, so it asks first`, said.includes('وعددها 1') && (await fund(d.b)).isActive, said);
  await tid(page, 'fund-stop-ask').getByRole('button', { name: 'إلغاء', exact: true }).click();
  await must('Admin', 'POST', `${T}/${late}/cancel`, { reason: `KPROOF ${TAG}` });
  await openFund(page, d.b);
  await openSettings(page);
  await stop.click();
  await tid(page, 'fund-start').waitFor({ timeout: 10000 });
  await settled(page);
  proof.check(`${label}: at zero it stops, and the window says so`, !(await fund(d.b)).isActive && flat(await tid(page, 'fund-status').innerText()).includes('موقوف'), flat(await tid(page, 'fund-status').innerText()));
  await proof.until(`${label}: the list marks it`, async () => flat(await page.locator(`[data-row-id="${d.b}"]`).first().innerText()).includes('موقوف'));
  await press(page, 'fund-start');
  await tid(page, 'fund-stop').waitFor({ timeout: 10000 });
  await settled(page);
  proof.check(`${label}: started again`, (await fund(d.b)).isActive, '');

  await openFund(page, general);
  await openSettings(page);
  proof.check(`${label}: the general fund has no such button`, (await tid(page, 'fund-stop').count()) === 0 && (await tid(page, 'fund-never-stops').count()) === 1, flat(await tid(page, 'fund-status').innerText()));
  await clean(s, label, refused);
}

/** 8: the module the fund serves and «يسمح بالسالب», each in the changes list. The two widths run at once, so each has its module. */
async function serving(s, name, d) {
  const { page } = s;
  const label = `${name} module`;
  const [module, words] = name === 'phone' ? ['Needs', 'احتياجات الأسر'] : ['Inventory', 'المخزن'];
  // A database other runs used may have a fund that serves it already.
  for (const f of await must('Admin', 'GET', F)) if (f.servesModule === module) await must('Admin', 'PUT', `${F}/${f.id}/module`, { module: null });
  await openFund(page, d.a);
  await openSettings(page);
  const select = tid(page, 'fund-module').locator('select');
  await select.selectOption(module);
  await proof.until(`${label}: saved at once`, async () => (await fund(d.a)).servesModule === module);
  await proof.until(`${label}: the changes say so`, async () => flat(await tid(page, 'fund-changes').innerText()).includes(`إلى «${words}»`));
  await settled(page);
  await select.selectOption('Kitchen');
  await tid(page, 'fund-error').waitFor({ timeout: 10000 });
  proof.check(`${label}: the kitchen has its fund: refused, and the pick goes back`, (await select.inputValue()) === module && (await fund(d.a)).servesModule === module, flat(await tid(page, 'fund-error').innerText()));
  await press(page, 'fund-negative-set');
  await proof.until(`${label}: allowed below zero`, async () => (await fund(d.a)).allowNegative && flat(await tid(page, 'fund-negative').innerText()).startsWith('مسموح'));
  await proof.until(`${label}: the changes name who`, async () => flat(await tid(page, 'fund-changes').innerText()).startsWith('سُمح برصيد تحت الصفر'));
  await settled(page);
  await tid(page, 'fund-negative').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, `fundwin-module-${name}.png`) });
  await proof.axe(s, label);
  await press(page, 'fund-negative-set');
  await proof.until(`${label}: not allowed again`, async () => !(await fund(d.a)).allowNegative);
  await select.selectOption('');
  await proof.until(`${label}: serves none again`, async () => (await fund(d.a)).servesModule === null);
  await settled(page);
  await clean(s, label, [`409 ${F}/${d.b}/status`, `409 ${F}/${d.a}/module`]);
}

/** 7: one user without a permission. `has`: what is on screen for them. */
async function reader(browser, role, id, has) {
  const s = await login(browser, role);
  const { page } = s;
  try {
    const { permissions } = await tokenClaims(page);
    const holds = { documents: 'Finance.Transactions.View', edit: 'Finance.Funds.Manage', access: 'Finance.Funds.AssignAccess', negative: 'Finance.Funds.AllowNegative' };
    const premise = Object.entries(holds).filter(([key, p]) => permissions.includes(p) !== (has[key] ?? false));
    proof.check(`${role}: holds exactly what this step is about`, premise.length === 0, premise.map(([, p]) => p).join(', '));
    await openFund(page, id);
    proof.check(`${role}: the documents ${has.documents ? 'are' : 'are not'} shown`, (await tid(page, 'fund-documents').count()) === (has.documents ? 1 : 0), '');
    if (has.documents) await openSettings(page);
    const seen = {
      edit: (await tid(page, 'fund-save').count()) + (await tid(page, 'fund-stop').count()) === 2,
      noEdit: (await tid(page, 'fund-save').count()) + (await tid(page, 'fund-stop').count()) === 0,
      access: (await tid(page, 'fund-access').count()) === 1,
      negative: (await tid(page, 'fund-negative-set').count()) === 1,
    };
    proof.check(`${role}: the buttons of the settings are only their own`, (has.edit ? seen.edit : seen.noEdit) && seen.access === has.access && seen.negative === (has.negative ?? false), JSON.stringify(seen));
    const asked = (end) => s.net.some((c) => c.path.split('?')[0] === `${F}/${id}${end}`);
    proof.check(`${role}: only what they may read was asked for`, asked('/documents') === has.documents && asked('/access') === has.access, s.net.filter((c) => c.path.includes(id)).map((c) => c.path).join(', '));
    await clean(s, role);
  } catch (e) {
    proof.fail(`${role} threw: ${e.stack ?? e}`);
  } finally {
    await s.context.close();
  }
}

async function walk(s, name, d, people, general) {
  try {
    await list(s, name, d);
    await fundWindow(s, name, d);
    await fundPage(s, name, d);
    await oldLinks(s, name, d);
    await typed(s, name, d);
    await settings(s, name, d, people);
    await stopping(s, name, d, general);
    await serving(s, name, d);
  } catch (e) {
    proof.fail(`${name} threw: ${e.stack ?? e}`);
  } finally {
    await s.context.close();
  }
}

const browser = await launch();
try {
  // One sign-in at a time: two of one user at the same moment make one answer 409.
  await tokenFor('Admin');
  const fin = await finlib();
  const base = ['Finance.Funds.View', 'Finance.Funds.AllFunds'];
  const keeper = await ensureGrantedUser({ email: 'kproof.fundkeeper@local', userName: 'kproof.fundkeeper', nationalId: '29001010199951', lastNameAr: 'أمين الصناديق', grants: [...base, 'Finance.Funds.Manage'] });
  const gate = await ensureGrantedUser({
    email: 'kproof.fundgate@local', userName: 'kproof.fundgate', nationalId: '29001010199952', lastNameAr: 'مسؤول الوصول', grants: [...base, 'Finance.Funds.AssignAccess', 'Finance.Transactions.View'],
  });
  for (const role of ['FundKeeper', 'FundGate', 'Accountant']) await tokenFor(role);
  const people = [];
  for (const { id } of [gate, keeper]) people.push(await must('Admin', 'GET', `/api/employees/${id}`));
  const data = {};
  for (const { name } of WIDTHS) data[name] = await makeFunds(fin, name);
  log(`data ${TAG}: two funds for each width`);
  log('NOT PROVEN: a fund below zero can\'t be made through the API; its mark is in fund-view.spec.ts');

  const sessions = [];
  for (const { name, options } of WIDTHS) sessions.push([await login(browser, 'Admin', options), name]);
  await Promise.all(sessions.map(([s, name]) => walk(s, name, data[name], people, fin.FUND.general())));

  await reader(browser, 'FundKeeper', data.desktop.a, { documents: false, edit: true, access: false });
  await reader(browser, 'FundGate', data.desktop.a, { documents: true, edit: false, access: true });
  await reader(browser, 'Accountant', data.desktop.a, { documents: true, edit: false, access: false });
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
