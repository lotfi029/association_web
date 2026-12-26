// «قبض», «صرف» and «تحويل» in one step, with the file (ticket 150): live web proof, through the real /login, on desktop and
// phone at once.
//   Data: KPROOF-DD {tag} through the API (UTF-8 from node; nothing deleted): for each width its own accounts and one open bill.
//   Shared: a sponsor, a supplier and a family.
//   1  the starting values: no account in «قبض» and «صرف», no fund in «صرف», the general fund in «قبض» with its accounts first
//   2  each window posts in one press with its file: one document, one posting, the balance moved once. The document then
//      stands in the same place (no frame without a window), the file downloads from it, and closing gives the focus back
//   3  «حفظ كمسودة»: one draft with its file, and the window closes
//   4  the upload fails once: nothing typed is lost, nothing is posted, the draft is named; the next press ends with one
//      document and one posting. The same when only the submit's answer is lost
//   5  a double click on a slow press: every control is off, one document, one posting
//   6  more than the account has: the draft stays, the window says why, and closing it then asks nothing
//   7  closing asks when something was typed; what is missing is named before anything is sent
//   8  the document is found by its sponsor and by its family, on their pages and by the register's party filter
//   9  settles mode, from «المستحقات المفتوحة» and from its address
//  10  every place with a create button opens the windows: «الرئيسية», the finance home, the register, a simple entry's «نعم»
//  11  on a phone the main button is on the screen and nothing covers it, at the top of the form, at its end, and on a screen
//      as short as a keyboard leaves it
//  12  the clerk without «ترحيل»: «حفظ كمسودة» is the one main button (desktop)
//   Every session: no failed call (≥ 400) but the refusals asked for, no GUID, no Latin outside dir="ltr", no foreign date,
//   nothing scrolls sideways, no serious axe finding.
//   Not proved: a payment is not found from its supplier's page. No page and no filter reads an expense by its supplier today.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular AMS_KPROOF_CONFIRM=ams_modular [AMS_CHROMIUM_PATH=…] node e2e/cloud/dailywin.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { client, must, tokenFor } from './api.mjs';
import { chain, finlib, lib } from './chain.mjs';
import { failedCalls, latinWords, launch, log, login, plainText, Proof, readUntil, settled, visit } from './login.mjs';
import { newTag, today } from './r2lib.mjs';

const proof = new Proof('dailywin');
const TAG = newTag('DD');
const WIDTHS = [
  { name: 'desktop', options: {} },
  { name: 'phone', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const T = '/api/finance/transactions';
const REGISTER = '/finance/transactions?tab=register';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const fin = await finlib();

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\s+/g, ' ').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TITLES = { Income: 'قبض جديد', Expense: 'صرف جديد', Transfer: 'تحويل جديد' };
const LABELS = { Income: 'قبض', Expense: 'صرف', Transfer: 'تحويل' };

// ─── the window ────────────────────────────────────────────────────────────────────────────────────────────────────
const win = (page) => tid(page, 'drawer-window').first();
const form = (page) => tid(page, 'transaction-form');
const title = async (page) => flat(await win(page).locator('h2').first().innerText());
const group = (page, label) => form(page).locator(`.ams-fgroup:has(label:text-is("${label}"))`).first();
const main = (page) => tid(page, 'quick-second').locator('button');
const refused = (page) => tid(page, 'transaction-create-error');

async function opened(page, type) {
  await form(page).waitFor({ timeout: 15000 });
  await settled(page);
  return (await title(page)) === TITLES[type];
}
const openAt = async (page, type) => {
  await visit(page, `${REGISTER}&new=1&kind=${type}`);
  await opened(page, type);
};
async function pick(scope, text) {
  await scope.locator('.ams-entity-picker__input').fill(text);
  const option = scope.locator('[role="option"]', { hasText: text }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
}
const account = (page, name, nth = 0) => pick(form(page).locator('app-account-picker').nth(nth), name);
const type = (page, label, value) => group(page, label).locator('input, textarea').first().fill(String(value));
const category = (page, code) => group(page, 'البند').locator('select').selectOption(fin.categoryId(code));
const attach = (page, name) => tid(page, 'tx-new-file').locator('input[type="file"]').setInputFiles({ name, mimeType: 'image/png', buffer: PNG });
async function party(page, kind, name) {
  await tid(page, 'tx-party').locator(`[data-segment="${kind}"]`).click();
  await page.waitForTimeout(150); // the box of the new choice replaces the last one at the next frame
  await pick(tid(page, 'tx-party'), name);
}
async function expense(page, d, { from = d.cash, amount = 40, notes }) {
  await type(page, 'المبلغ', amount);
  await account(page, from.name);
  await category(page, 'GENERAL-EXP');
  await type(page, 'البيان', notes);
}
const shut = async (page) => {
  await tid(page, 'drawer-close').first().click();
  await settled(page);
};

/** Every document with this statement, as the API has it. */
const documents = async (notes) => (await must('Admin', 'GET', `${T}?search=${encodeURIComponent(notes)}&page=1&size=50`)).items;
/** One document and one posting, however many presses it took. */
async function once(label, notes, { rows = 1 } = {}) {
  const found = await documents(notes);
  const posted = found.length === 1 ? fin.ledgerRows(found[0].id) : 0;
  proof.check(`${label}: exactly one document and one posting`, found.length === 1 && found[0].status === 'Approved' && posted === rows, `${found.map((t) => `${t.number} ${t.status}`).join(', ')}; ${posted} ledger row(s)`);
  return found[0];
}

/** `allowed`: the failed calls this session was made to get. */
async function clean(s, label, allowed = []) {
  const failed = failedCalls(s.net).filter((c) => !allowed.includes(c));
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  proof.check(`${label}: nothing scrolls sideways`, wide.sw <= wide.iw, `${wide.sw}/${wide.iw}`);
  await proof.step(s, label);
}

/** Counts the frames in which no window is on screen, until `stop()`. */
async function watchGaps(page) {
  await page.evaluate(() => {
    const seen = { on: true, frames: 0, gaps: 0 };
    window.__gaps = seen;
    const tick = () => {
      if (!seen.on) return;
      seen.frames += 1;
      if (!document.querySelector('[data-testid="drawer-window"]')) seen.gaps += 1;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return () => page.evaluate(() => ((window.__gaps.on = false), window.__gaps));
}

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
async function makeData() {
  const admin = await tokenFor('Admin');
  const f = await chain();
  const parties = {
    sponsor: { id: f.ids.donor, name: `KPROOF-متبرع ${f.tag}` },
    supplier: { id: f.ids.vendor, name: `KPROOF-مورد ${f.tag}` },
    family: { id: f.ids.beneficiary, name: `KPROOF-مستفيد ${f.tag}` },
  };
  const [general, kitchen] = [fin.FUND.general(), fin.FUND.kitchen()];
  const funds = await must('Admin', 'GET', '/api/finance/funds');
  const fundName = (id) => funds.find((x) => x.id === id).nameAr;
  const widths = {};
  for (const { name } of WIDTHS) {
    const at = async (word, fundId, opening) => {
      const nameAr = `KPROOF ${word} ${name === 'phone' ? 'هاتف' : 'مكتب'} ${TAG}`;
      return { name: nameAr, id: await fin.createAccount(admin, { nameAr, fundId, opening }) };
    };
    const bill = (await must('Admin', 'POST', '/api/finance/entries', {
      template: 'Bill', date: today(), amount: 400, fundId: general, fromPlace: null, toPlace: null, fromCategoryId: null, toCategoryId: fin.categoryId('GENERAL-EXP'),
      partySupplierId: null, partyText: `KPROOF مورد ${TAG}`, relatedTransactionId: null, sourceEntryId: null, description: `KPROOF فاتورة ${name} ${TAG}`, reason: null, reference: null,
    })).id;
    await must('Admin', 'POST', `/api/finance/entries/${bill}/submit`, undefined);
    widths[name] = { cash: await at('خزينة', general, 9000), poor: await at('خزينة شبه فارغة', general, 10), kitchen: await at('خزينة مطبخ', kitchen, 0), bill };
  }
  return { parties, widths, funds: { general: fundName(general), kitchen: fundName(kitchen) } };
}

/** The clerk who may write documents but not post them (the same user as nwf.mjs makes). */
async function ensureClerk() {
  const admin = await tokenFor('Admin');
  const user = { email: 'kproof.nwfclerk@local', nationalId: '29001010199931' };
  const grants = ['Beneficiaries.Needs.ViewMoney', 'Finance.Transactions.View', 'Finance.Transactions.Create', 'Finance.Funds.AllFunds'];
  let emp = await client.findEmployee(admin, user);
  if (!emp) {
    const department = (await must('Admin', 'GET', '/api/departments')).find((x) => x.isActive);
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-NWF', lastNameAr: 'كاتب الحسابات', nationalId: user.nationalId, departmentId: department.id, hireDate: '2026-01-01',
      notes: `KPROOF nwf: ${grants.join(', ')}, no role`, email: user.email,
    });
    emp = await client.findEmployee(admin, user);
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? 'kproof.nwfclerk', { grant: !emp.hasSystemAccess });
  for (const permission of grants) {
    const held = lib.sql1(`select count(*) from hr.user_permission_overrides where "UserId" = '${emp.id}' and "Permission" = '${permission}' and "IsGranted" and "IsActive"`);
    if (held === '0') await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, { permission, reason: 'KPROOF nwf', expiresAt: null });
  }
}

// ─── the steps ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** 1 and 11. */
async function startingValues(s, name, d) {
  const { page } = s;
  for (const kind of ['Income', 'Expense']) {
    const label = `${name} «${LABELS[kind]}» opens`;
    await openAt(page, kind);
    const picker = form(page).locator('app-account-picker');
    const empty = (await picker.locator('.ams-entity-picker__chosen').count()) === 0;
    const fund = flat(await tid(page, 'tx-fund-name').innerText());
    proof.check(`${label}: no account; ${kind === 'Income' ? 'the general fund' : 'no fund'}`, empty && fund === (kind === 'Income' ? d.funds.general : 'يظهر بعد اختيار الحساب'), fund);
    if (kind === 'Income') {
      await picker.locator('.ams-entity-picker__input').focus();
      const first = flat(await picker.locator('[role="option"]').first().innerText());
      proof.check(`${label}: the general fund's accounts come first`, first.includes(d.funds.general), first);
      await pick(picker, d.kitchen.name);
      await proof.until(`${label}: another fund's account is found too, and the fund follows it`, async () => flat(await tid(page, 'tx-fund-name').innerText()) === d.funds.kitchen);
    }
    if (name === 'phone') await mainOnScreen(page, label);
    await proof.axe(s, label);
    await clean(s, label);
  }
}

async function mainOnScreen(page, label) {
  const seen = async (where) => {
    await page.waitForTimeout(350);
    const m = await main(page).evaluate((b) => {
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { top: r.top, bottom: r.bottom, screen: window.innerHeight, free: b === hit || b.contains(hit) };
    });
    proof.check(`${label}: «ترحيل» is on the screen and free, ${where}`, m.top >= 0 && m.bottom <= m.screen && m.free, JSON.stringify(m));
  };
  await seen('at the top of the form');
  await win(page).locator('.ams-drawer__body').evaluate((b) => b.scrollTo(0, b.scrollHeight));
  await seen('at its end');
  const size = page.viewportSize();
  await page.setViewportSize({ width: size.width, height: 480 });
  await seen('on a short screen');
  await page.setViewportSize(size);
}

/** 2 and 8: each window from another place, in one press. */
async function onePress(s, name, d) {
  const { page } = s;
  const { sponsor, family } = d.parties;
  const cases = [
    {
      kind: 'Income', amount: 700, rows: 1, moved: 700, opener: page.locator('[data-quick="Income"] button'), at: '/finance',
      fill: async () => {
        await account(page, d.cash.name);
        await category(page, 'DONATIONS');
        await party(page, 'supplier', sponsor.name);
      },
      found: `partyType=Sponsor&partyId=${sponsor.id}`,
    },
    {
      kind: 'Expense', amount: 120, rows: 1, moved: -120, opener: tid(page, 'register-actions').getByRole('button', { name: 'صرف', exact: true }), at: REGISTER,
      fill: async () => {
        await account(page, d.cash.name);
        await category(page, 'GENERAL-EXP');
        await party(page, 'family', family.name);
      },
      found: `partyType=Family&partyId=${family.id}`,
    },
    {
      kind: 'Transfer', amount: 60, rows: 2, moved: -60, opener: tid(page, 'register-actions').getByRole('button', { name: 'تحويل', exact: true }), at: REGISTER,
      fill: async () => {
        await account(page, d.cash.name, 0);
        await account(page, d.kitchen.name, 1);
        const note = flat(await tid(page, 'tx-transfer-note').innerText());
        proof.check(`${name} «تحويل»: both funds are named, and that the money changes fund`, note.includes('بين صندوقين') && note.includes(d.funds.general) && note.includes(d.funds.kitchen), note);
      },
    },
  ];
  for (const c of cases) {
    const label = `${name} «${LABELS[c.kind]}» in one press`;
    const notes = `KPROOF ${LABELS[c.kind]} ${name} ${TAG}`;
    const file = `KPROOF-${c.kind}-${name}-${TAG}.png`;
    await visit(page, c.at);
    await settled(page);
    await c.opener.click();
    await opened(page, c.kind);
    await type(page, 'المبلغ', c.amount);
    await c.fill();
    await type(page, 'البيان', notes);
    await attach(page, file);
    await settled(page);
    const before = fin.balanceOf(d.cash.id);
    if (c.kind === 'Expense') await proof.axe(s, `${label}: filled`);
    const stop = await watchGaps(page);
    const mark = s.net.length;
    await main(page).click();
    await tid(page, 'tx-path').waitFor({ timeout: 15000 });
    await settled(page);
    const frames = await stop();
    const writes = s.net.slice(mark).filter((x) => x.method !== 'GET').map((x) => `${x.method} ${x.path}`);
    proof.check(`${label}: three calls, in order`, writes.length === 3 && writes[1].endsWith('/attachment') && writes[2].endsWith('/submit'), writes.join(', '));
    proof.check(`${label}: no frame without a window`, frames.frames > 0 && frames.gaps === 0, `${frames.gaps} of ${frames.frames}`);
    const doc = await once(label, notes, { rows: c.rows });
    proof.check(`${label}: the balance moved once`, fin.balanceOf(d.cash.id) === before + c.moved, `${before} → ${fin.balanceOf(d.cash.id)}`);
    proof.check(`${label}: one window, on the posted document`, (await tid(page, 'drawer-window').count()) === 1 && (await form(page).count()) === 0 && flat(await win(page).innerText()).includes(doc.number), doc.number);
    const inside = await readUntil(() => win(page).evaluate((w) => w.contains(document.activeElement)));
    proof.check(`${label}: the focus is in it`, inside, '');
    const [download] = await Promise.all([page.waitForEvent('download'), tid(page, 'tx-file-download').locator('button').click()]);
    proof.check(`${label}: its file downloads from it`, download.suggestedFilename() === file, download.suggestedFilename());
    await proof.axe(s, `${label}: the document`);
    await clean(s, label);
    if (c.kind === 'Income') await page.screenshot({ path: join(OUT, `dailywin-${name}-posted.png`) });
    await shut(page);
    const back = await readUntil(() => c.opener.evaluate((b) => b === document.activeElement));
    proof.check(`${label}: closed, and the focus is back on the button that opened it`, back && (await tid(page, 'drawer-window').count()) === 0, '');
    if (c.found) {
      const { items } = await must('Admin', 'GET', `${T}?${c.found}&search=${encodeURIComponent(notes)}&page=1&size=5`);
      await visit(page, `${REGISTER}&${c.found}`);
      await settled(page);
      proof.check(`${label}: the register finds it by its party`, items.length === 1 && (await page.locator('main').innerText()).includes(notes), `${items.length}`);
    }
  }
  // Their own pages: the card is made from the party's account, which the posting opened.
  for (const [who, path, card, link] of [
    ['the sponsor', `/sponsors/${sponsor.id}`, 'sponsor-balance-card', 'sponsor-statement-link'],
    ['the family', `/beneficiaries/${family.id}/money`, 'family-finance-card', 'family-statement-link'],
  ]) {
    await visit(page, path);
    await tid(page, card).waitFor({ timeout: 15000 });
    await settled(page);
    await tid(page, link).click();
    await tid(page, 'party-statement-window').waitFor({ timeout: 15000 });
    await settled(page);
    const doc = (await documents(`KPROOF ${who === 'the sponsor' ? 'قبض' : 'صرف'} ${name} ${TAG}`))[0];
    const text = flat(await tid(page, 'party-statement-window').innerText());
    proof.check(`${name}: the document is on ${who}'s statement, from their page`, text.includes(doc.number), doc.number);
    await clean(s, `${name} ${who}'s page`);
  }
}

/** 3. */
async function draft(s, name, d) {
  const { page } = s;
  const label = `${name} «حفظ كمسودة»`;
  const notes = `KPROOF مسودة ${name} ${TAG}`;
  await openAt(page, 'Expense');
  await expense(page, d, { notes });
  await party(page, 'supplier', d.parties.supplier.name);
  await attach(page, `KPROOF-draft-${TAG}.png`);
  await tid(page, 'dialog-save').locator('button').click();
  await settled(page);
  const found = await documents(notes);
  const doc = found.length === 1 ? await must('Admin', 'GET', `${T}/${found[0].id}`) : null;
  proof.check(`${label}: one draft, with its file and its supplier, and nothing posted`, doc?.status === 'Draft' && doc.hasAttachment && doc.payeeSupplierId === d.parties.supplier.id && fin.ledgerRows(doc.id) === 0, `${found.length} ${doc?.status}`);
  proof.check(`${label}: the window closed`, (await tid(page, 'drawer-window').count()) === 0, '');
  await clean(s, label);
}

/** 4. */
async function brokenOnTheWay(s, name, d) {
  const { page } = s;
  let label = `${name} failed upload`;
  let notes = `KPROOF رفع ${name} ${TAG}`;
  const file = `KPROOF-retry-${TAG}.png`;
  await openAt(page, 'Expense');
  await expense(page, d, { notes, amount: 35 });
  await attach(page, file);
  await page.route('**/attachment', (route) => route.abort(), { times: 1 });
  await main(page).click();
  await refused(page).waitFor({ timeout: 15000 });
  await settled(page);
  const [doc] = await documents(notes);
  const said = flat(await refused(page).innerText());
  proof.check(`${label}: the window says so and names the saved draft`, said.includes('لم يُرفع الملف') && said.includes(`المسودة ${doc?.number} محفوظة`), said);
  proof.check(`${label}: nothing is posted`, doc?.status === 'Draft' && fin.ledgerRows(doc.id) === 0, doc?.status);
  const kept = [await group(page, 'المبلغ').locator('input').inputValue(), await group(page, 'البيان').locator('input').inputValue(), flat(await tid(page, 'tx-new-file').innerText())];
  proof.check(`${label}: everything typed and the file are still there`, kept[0] === '35' && kept[1] === notes && kept[2].includes(file), kept.join(' | '));
  await proof.axe(s, label);
  await page.screenshot({ path: join(OUT, `dailywin-${name}-upload.png`) });
  await tid(page, 'dialog-cancel').locator('button').click();
  const asks = flat(await tid(page, 'dialog-discard').innerText());
  proof.check(`${label}: closing asks, and says the draft stays`, asks.includes(doc.number) && asks.includes('تبقى'), asks);
  await tid(page, 'dialog-discard').getByRole('button', { name: 'متابعة التعديل' }).click();
  await main(page).click();
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  await once(`${label}, second press`, notes);
  proof.check(`${label}, second press: with its file`, (await must('Admin', 'GET', `${T}/${doc.id}`)).hasAttachment, '');
  await clean(s, label);

  label = `${name} lost answer`;
  notes = `KPROOF انقطاع ${name} ${TAG}`;
  await openAt(page, 'Expense');
  await expense(page, d, { notes, amount: 36 });
  await page.route('**/submit', async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await main(page).click();
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  await once(label, notes);
  await clean(s, label);
}

/** 5. */
async function doubleClick(s, name, d) {
  const { page } = s;
  const label = `${name} double click`;
  const notes = `KPROOF ضغطتان ${name} ${TAG}`;
  await openAt(page, 'Expense');
  await expense(page, d, { notes, amount: 37 });
  await attach(page, `KPROOF-twice-${TAG}.png`);
  await page.route('**/attachment', async (route) => {
    await sleep(1200);
    await route.continue();
  }, { times: 1 });
  await main(page).dblclick();
  const off = await readUntil(() => win(page).evaluate((w) => w.querySelector('fieldset').disabled && [...w.querySelectorAll('.qc-side__foot button')].every((b) => b.disabled)), Boolean, 1000);
  proof.check(`${label}: every control is off while it runs`, off, '');
  await page.keyboard.press('Enter');
  await main(page).click({ force: true, timeout: 500 }).catch(() => {});
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  await once(label, notes);
  await clean(s, label);
}

/** 6. */
async function refusedPosting(s, name, d, allowed) {
  const { page } = s;
  const label = `${name} refused posting`;
  const notes = `KPROOF رصيد ${name} ${TAG}`;
  await openAt(page, 'Expense');
  await expense(page, d, { notes, from: d.poor, amount: 999 });
  await main(page).click();
  await refused(page).waitFor({ timeout: 15000 });
  await settled(page);
  const [doc] = await documents(notes);
  allowed.push(`409 ${T}/${doc?.id}/submit`);
  const said = flat(await refused(page).innerText());
  proof.check(`${label}: says why, and that the draft is saved`, said.includes('رصيد الحساب لا يكفي') && said.includes('10.00') && said.includes(`المسودة ${doc?.number} محفوظة`), said);
  proof.check(`${label}: the message has the focus`, await refused(page).evaluate((e) => e === document.activeElement), '');
  await proof.axe(s, label);
  await page.screenshot({ path: join(OUT, `dailywin-${name}-refused.png`) });
  await tid(page, 'dialog-cancel').locator('button').click();
  await settled(page);
  const after = await documents(notes);
  proof.check(`${label}: closed without a question, and the one draft stays`, (await tid(page, 'drawer-window').count()) === 0 && after.length === 1 && after[0].status === 'Draft', `${after.length} ${after[0]?.status}`);
  await clean(s, label, allowed);
}

/** 7. */
async function askFirst(s, name, allowed) {
  const { page } = s;
  const label = `${name} closing`;
  await openAt(page, 'Income');
  const mark = s.net.length;
  await main(page).click();
  const said = flat(await refused(page).innerText());
  proof.check(`${label}: what is missing is named, and nothing is sent`, ['الحساب', 'البند', 'المبلغ'].every((x) => said.includes(x)) && !s.net.slice(mark).some((c) => c.method !== 'GET'), said);
  await type(page, 'المبلغ', 5);
  await page.waitForTimeout(150); // the window hears of the typing at its next frame, sooner than a hand gets to Escape
  await page.keyboard.press('Escape');
  const asks = tid(page, 'dialog-discard');
  await asks.waitFor({ timeout: 5000 });
  await asks.getByRole('button', { name: 'متابعة التعديل' }).click();
  proof.check(`${label}: asks, and going on keeps what was typed`, (await group(page, 'المبلغ').locator('input').inputValue()) === '5', '');
  await tid(page, 'dialog-cancel').locator('button').click();
  await asks.getByRole('button', { name: 'تجاهل', exact: true }).click();
  await proof.until(`${label}: then it closes`, async () => (await tid(page, 'drawer-window').count()) === 0);
  await openAt(page, 'Transfer');
  await page.keyboard.press('Escape');
  await proof.until(`${label}: an untouched window closes at once`, async () => (await tid(page, 'drawer-window').count()) === 0);
  await clean(s, label, allowed);
}

/** 9. */
async function settling(s, name, d, allowed) {
  const { page } = s;
  const label = `${name} settles mode`;
  const entry = await must('Admin', 'GET', `/api/finance/entries/${d.bill}`);
  await visit(page, `${REGISTER}&new=1&kind=Expense&settles=${d.bill}`);
  await tid(page, 'settles-banner').waitFor({ timeout: 15000 });
  await settled(page);
  await tid(page, 'dialog-cancel').locator('button').click();
  await proof.until(`${label}: opens from its address, and closes with no question`, async () => (await tid(page, 'drawer-window').count()) === 0);

  await visit(page, '/finance/transactions?tab=open');
  await settled(page);
  await tid(page, 'open-weowe').locator(`[data-entry="${entry.number}"]`).locator('[data-testid="open-pay"]').click();
  const banner = tid(page, 'settles-banner');
  await banner.waitFor({ timeout: 15000 });
  await settled(page);
  const shown = [flat(await banner.innerText()), await group(page, 'المبلغ').locator('input').inputValue(), await group(page, 'البند').count(), await tid(page, 'tx-party').count()];
  proof.check(`${label}: the entry, its open amount, and neither a category nor a party to choose`, shown[0].includes(entry.number) && Number(shown[1]) === 400 && shown[2] === 0 && shown[3] === 0, shown.join(' | '));
  const notes = `KPROOF سداد ${name} ${TAG}`;
  await account(page, d.cash.name);
  await type(page, 'المبلغ', 150);
  await type(page, 'البيان', notes);
  await main(page).click();
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  const doc = await once(label, notes);
  const [paid, left] = [await must('Admin', 'GET', `${T}/${doc.id}`), await must('Admin', 'GET', `/api/finance/entries/${d.bill}`)];
  proof.check(`${label}: it settles the entry, with its party, and 250 is left`, paid.settlesEntryId === d.bill && paid.payeeText === entry.partyName && left.openAmount === 250, `${paid.payeeText} ${left.openAmount}`);
  await clean(s, label, allowed);
}

/** 10. */
async function everyDoor(s, name, allowed) {
  const { page } = s;
  const created = { Income: 'income', Expense: 'expense', Transfer: 'money-transfer' };
  const doors = {
    '«الرئيسية»': async (kind) => {
      await visit(page, '/home');
      await tid(page, 'home-create-all').click();
      await tid(page, 'home-create-search').filter({ visible: true }).last().fill(LABELS[kind]);
      await page.locator(`[data-create-id="${created[kind]}"]`).filter({ visible: true }).last().click();
    },
    'the finance home': async (kind) => {
      await visit(page, '/finance');
      await page.locator(`[data-quick="${kind}"] button`).click();
    },
    'the register': async (kind) => {
      await visit(page, REGISTER);
      await tid(page, 'register-actions').getByRole('button', { name: LABELS[kind], exact: true }).click();
    },
    'a simple entry, «نعم»': async (kind) => {
      await visit(page, '/finance/transactions?tab=entries&new=1');
      await tid(page, 'moved-yes').click();
      await tid(page, `moved-${kind.toLowerCase()}`).click();
    },
  };
  for (const [door, open] of Object.entries(doors)) {
    for (const kind of Object.keys(TITLES)) {
      await open(kind);
      await form(page).waitFor({ timeout: 15000 });
      proof.check(`${name}: ${door} opens «${LABELS[kind]}»`, await readUntil(async () => (await title(page)) === TITLES[kind]), await title(page));
    }
  }
  await settled(page);
  await clean(s, `${name} doors`, allowed);
}

/** 12. */
async function clerk(browser, d) {
  const s = await login(browser, 'NwfClerk');
  const { page } = s;
  const notes = `KPROOF كاتب ${TAG}`;
  await openAt(page, 'Expense');
  const buttons = (await win(page).locator('.ams-drawer__foot .ams-btn--primary').allInnerTexts()).map(flat);
  proof.check('no «ترحيل» permission: «حفظ كمسودة» is the one main button', buttons.join('|') === 'حفظ كمسودة' && (await main(page).count()) === 0, buttons.join('|'));
  await expense(page, d.widths.desktop, { notes });
  await tid(page, 'dialog-save').locator('button').click();
  await settled(page);
  const found = await documents(notes);
  proof.check('no «ترحيل» permission: one draft', found.length === 1 && found[0].status === 'Draft', `${found.length} ${found[0]?.status}`);
  await clean(s, 'the clerk');
  await s.context.close();
}

async function walk(s, name, all) {
  const d = { ...all.widths[name], parties: all.parties, funds: all.funds };
  const allowed = [];
  try {
    await startingValues(s, name, d);
    await onePress(s, name, d);
    await draft(s, name, d);
    await brokenOnTheWay(s, name, d);
    await doubleClick(s, name, d);
    await refusedPosting(s, name, d, allowed);
    await askFirst(s, name, allowed);
    await settling(s, name, d, allowed);
    await everyDoor(s, name, allowed);
  } catch (e) {
    proof.fail(`${name} threw: ${e.stack ?? e}`);
    await s.page.screenshot({ path: join(OUT, `dailywin-${name}-error.png`) }).catch(() => {});
  } finally {
    await s.context.close();
  }
}

const browser = await launch();
try {
  // One sign-in at a time: two of one user at the same moment make one answer 409.
  for (const role of ['admin@local', 'Admin']) await tokenFor(role);
  await ensureClerk();
  await tokenFor('NwfClerk');
  const d = await makeData();
  log(`data ${TAG}`);
  log('NOT PROVEN: a payment found from its supplier’s page (no page and no filter reads an expense by its supplier)');
  const sessions = [];
  for (const { name, options } of WIDTHS) sessions.push([await login(browser, 'Admin', options), name]);
  await Promise.all(sessions.map(([s, name]) => walk(s, name, d)));
  await clerk(browser, d);
  fin.assertBalanced('dailywin');
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
