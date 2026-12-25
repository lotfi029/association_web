// «أكمل ما بدأته» live proof (Home), all nine kinds of draft. For each person Home lists exactly the drafts the API says are
// their own, newest first, three and then the rest in place, each named as its kind is; a draft opens where it is finished; a
// phone has full-width rows of at least 44px.
//   Admin, Storekeeper   their own, whatever they have
//   DraftsFirst / DraftsSecond   (no role; the nine kinds' View and create) one draft of every kind each, a real production
//                        line among them. Each may read the other's in the lists, and never has them on Home
//   DraftsBuyer          (no role; Kitchen.Purchases.Manage and the stock view it needs, without Inventory.PurchaseOrders.View) one purchase order, which
//                        opens on the kitchen's page; asks for no other kind
//   HR                   may open none of the nine: no section, and none of them asked for
// The lists are read without `createdByMe` and the creator is compared here, so the API's filter is checked too.
// Data: KPROOF- records, only what a person is missing, left as drafts (BR-007): stock issues up to four drafts for Admin and
// the storekeeper, one of each kind for the three people of this proof. The first run also makes the three people, what a loan
// needs (a centre, a village, a project, a product), an account for each reconciliation, and a meal with a draft line of Admin's.
// Needs an active family, a kitchen warehouse, and the variables of api.mjs.
//   node e2e/cloud/home-drafts.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { client, draftIssue, must, tokenFor } from './api.mjs';
import { kitchenLine } from './klib.mjs';
import { failedCalls, latinWords, launch, log, login, plainText, Proof, ROLES, visit } from './login.mjs';
import { loanWorld, newTag, registerLoan } from './r2lib.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('home-drafts');
const tag = newTag('OP120');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const id = (t) => `[data-testid="${t}"]`;
const cairoDay = (instant) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(instant));
const today = cairoDay(Date.now());
/** Text as it reads on screen: no bidi marks, single spaces. */
const read = (text) => plainText(text).replace(/\s+/g, ' ').trim();
const itemsOf = (data) => (Array.isArray(data) ? data : data.items);

const claimsOf = (token) => {
  const c = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  return { sub: c.sub, held: [c.permissions ?? []].flat() };
};
const claims = async (role) => claimsOf(await tokenFor(role));

const created = (r, by) => ({ by, day: cairoDay(r.createdAtUtc), at: Date.parse(r.createdAtUtc) });
const dated = (by, day) => ({ by, day, at: 0 });
const PO_VIEW = 'Inventory.PurchaseOrders.View';
/** A purchase order is finished on the inventory's page, but for who may only look at it there and work on it in the kitchen. */
function orderPage(order, held, row) {
  const inKitchen = (row.toKitchen && held.includes('Kitchen.Purchases.Manage')) || (row.source !== 'Manual' && row.lineCount > 0 && held.includes('Kitchen.MaterialRequests.Submit'));
  const inventory = held.includes(PO_VIEW) && (held.includes('Inventory.PurchaseOrders.Manage') || !inKitchen);
  return `${inventory ? '/inventory' : '/kitchen/supply'}/purchase-orders/${order}`;
}
const WINDOW = id('drawer-window');

/**
 * The nine kinds: the permissions its list accepts, how it is asked for drafts and paged (`first: null` = not paged), who made a row and
 * when, the words its entry must have, where it opens, and `inside`: the record there, when the list stands behind it.
 */
const KINDS = {
  document: {
    path: '/api/inventory/documents', views: ['Inventory.StockEntries.View', 'Inventory.StockCounts.View', 'Inventory.OpeningBalances.View'],
    first: 0, size: 'pageSize', row: (r) => created(r, r.createdByEmployeeId), href: (d) => `/inventory/documents/${d}`,
  },
  transaction: {
    path: '/api/finance/transactions', views: ['Finance.Transactions.View'], first: 1, size: 'size',
    row: (r) => created(r, r.isSystemGenerated ? null : r.createdBy), href: (d) => `/finance/transactions?tab=register&open=${d}`, inside: WINDOW,
  },
  entry: {
    path: '/api/finance/entries', views: ['Finance.Entries.View'], first: 0, size: 'pageSize',
    row: (r) => dated(r.isSystemGenerated ? null : r.createdBy, r.date), title: () => 'تسوية مالية', href: (d) => `/finance/transactions?tab=entries&open=${d}`, inside: WINDOW,
  },
  line: {
    path: '/api/kitchen/production-lines', views: ['Kitchen.Production.View'], first: 0, size: 'pageSize',
    row: (r) => dated(r.createdByEmployeeId, r.plannedDate), title: () => 'بند إنتاج', href: (d) => `/kitchen/lines/${d}`,
  },
  order: {
    path: '/api/inventory/purchase-orders', views: [PO_VIEW, 'Kitchen.Purchases.Receive', 'Kitchen.Purchases.Manage', 'Kitchen.MaterialRequests.Submit'],
    first: 0, size: 'pageSize', row: (r) => created(r, r.createdByEmployeeId), title: (r) => `أمر شراء: ${r.supplierNameAr ?? r.warehouseNameAr ?? ''}`,
    href: orderPage,
  },
  loan: {
    path: '/api/finance/loans', views: ['Finance.Loans.View'], draft: 'lifecycle=Draft', first: 0, size: 'pageSize',
    row: (r) => created(r, r.createdBy), title: (r) => `قرض حسن: ${r.borrowerName}`, href: (d) => `/finance/loans/${d}`,
  },
  reconciliation: {
    path: '/api/finance/reconciliations', views: ['Finance.Reconciliation.View'], first: 1, size: 'size', row: (r) => created(r, r.createdBy),
    title: (r) => `${r.kind === 'CashCount' ? 'جرد نقدية' : 'كشف حساب بنكي'}: ${r.accountNameAr}`, href: (d) => `/finance/accounts?tab=reconciliations&open=${d}`, inside: WINDOW,
  },
  distribution: {
    path: '/api/kitchen/meal-distributions', views: ['Kitchen.MealDistributions.View'], first: null, row: (r) => created(r, r.createdByEmployeeId),
    title: (r) => (r.mode === 'Bulk' ? `صرف وجبات: ${r.recipientNote ?? '—'}` : 'صرف وجبات'), href: (d) => `/kitchen/meal-distributions/${d}`,
  },
  lending: {
    path: '/api/inventory/lendings', views: ['Inventory.Lending.View'], first: 0, size: 'pageSize', row: (r) => created(r, r.createdByEmployeeId),
    title: (r) => (r.receiverName ? `إعارة: ${r.receiverName}` : 'إعارة'), href: (d) => `/inventory/lending?tab=lendings&open=${d}`, inside: id('lnd-lending-page'),
  },
};
const ALL = Object.keys(KINDS);
const kindsOf = (held) => ALL.filter((kind) => KINDS[kind].views.some((v) => held.includes(v)));

/** Every draft of the kinds the person may open, whoever made it; `filter` is added to each list's query. */
async function drafts(role, filter = '') {
  const out = [];
  for (const kind of kindsOf((await claims(role)).held)) {
    const k = KINDS[kind];
    for (let page = k.first; ; page++) {
      const paging = k.first === null ? '' : `&page=${page}&${k.size}=200`;
      const rows = itemsOf(await must(role, 'GET', `${k.path}?${k.draft ?? 'status=Draft'}${paging}${filter}`));
      out.push(...rows.map((r) => ({ kind, id: r.id, number: r.number, title: k.title?.(r) ?? null, purpose: r.purpose ?? null, source: r, ...k.row(r) })));
      if (k.first === null || rows.length < 200) break;
    }
  }
  return out;
}

/** The person's own drafts as the API has them, newest first. */
async function ownDrafts(role) {
  const { sub } = await claims(role);
  // A date still to come, on a row with no created time, counts as today's.
  const day = (d) => (d.at === 0 && d.day > today ? today : d.day);
  return (await drafts(role)).filter((d) => d.by === sub).sort((a, b) => day(b).localeCompare(day(a)) || b.at - a.at || b.number.localeCompare(a.number));
}

// ─── the three people of this proof (no role, only these permissions; never a shared role user) ──────────────────────
const EVERY_KIND = [
  'Inventory.StockEntries.View', 'Inventory.StockEntries.Create', 'Finance.Transactions.View', 'Finance.Transactions.Create',
  'Finance.Entries.View', 'Finance.Entries.Create', 'Kitchen.Production.View', 'Kitchen.Production.Create', PO_VIEW, 'Inventory.PurchaseOrders.Manage',
  'Finance.Loans.View', 'Finance.Loans.Manage', 'Finance.Reconciliation.View', 'Finance.Reconciliation.Prepare',
  'Kitchen.MealDistributions.View', 'Kitchen.MealDistributions.Create', 'Inventory.Lending.View', 'Inventory.Lending.Manage',
  'Finance.Funds.View', 'Finance.Funds.AllFunds',
];

async function ensurePerson(role, lastNameAr, nationalId, permissions) {
  const admin = await tokenFor('Admin');
  const email = ROLES[role];
  const user = { email, nationalId };
  let emp = await client.findEmployee(admin, user);
  if (!emp) {
    const department = (await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-OP120', lastNameAr, nationalId, departmentId: department.id, hireDate: '2026-01-01', notes: 'KPROOF home-drafts: no role', email,
    }, [201]);
    emp = await client.findEmployee(admin, user);
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? email.split('@')[0], { grant: !emp.hasSystemAccess });
  // What they hold is read from a sign-in of its own: `tokenFor` keeps the first token it gets, so it is asked after the grants.
  const signedIn = await client.login(email, client.requireEnv('AMS_TEST_PASSWORD'));
  if (signedIn.status !== 200) throw new Error(`${role}: login -> ${signedIn.status}`);
  const { held } = claimsOf(signedIn.data.accessToken);
  for (const permission of permissions.filter((p) => !held.includes(p))) {
    await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, { permission, reason: 'KPROOF home-drafts', expiresAt: null }, [200, 204]);
  }
  const roles = await must('Admin', 'GET', `/api/employees/${emp.id}/roles`);
  proof.check(`${role}: no role`, roles.length === 0, roles.map((r) => r.name).join(', '));
  const now = (await claims(role)).held;
  proof.check(`${role}: holds what the proof needs`, permissions.every((p) => now.includes(p)), permissions.filter((p) => !now.includes(p)).join(', '));
}

// ─── data ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Made once a run, and only when a draft needs it. */
const once = (make) => {
  let made;
  return () => (made ??= make());
};
const fund = once(async () => (await must('Admin', 'GET', '/api/finance/funds')).find((f) => f.kind === 'General' && f.isActive).id);
const category = async (code) => (await must('Admin', 'GET', '/api/finance/categories?includeInactive=true')).find((c) => c.code === code).id;
const meal = once(async () => (await kitchenLine('Draft')).mealId);
const loans = once(() => loanWorld(tag));
let accounts = 0;
const account = async () =>
  (await must('Admin', 'POST', '/api/finance/accounts', {
    nameAr: `KPROOF-خزينة ${tag}-${++accounts}`, type: 'Cash', fundId: await fund(), bankName: null, bankBranch: null, accountNumber: null, iban: null,
    custodianEmployeeId: null, openingBalance: 0, openingDate: today, notes: 'KPROOF',
  })).id;
const family = once(async () => {
  const [row] = itemsOf(await must('Admin', 'GET', '/api/families?status=Active&page=0&pageSize=1'));
  if (!row) throw new Error('no active family: add one to «الأسر» first');
  return row.id;
});
const warehouse = once(async () => {
  const { warehouses } = await must('Admin', 'GET', '/api/inventory/warehouses/mine');
  const store = warehouses.find((w) => w.isActive && !w.isKitchenStore);
  if (!store) throw new Error('no active warehouse outside the kitchen');
  return store.id;
});
const kitchenWarehouse = once(async () => {
  const store = (await must('Admin', 'GET', '/api/kitchen/warehouses')).find((w) => w.warehouseIsActive);
  if (!store) throw new Error('no active kitchen warehouse: add one to «مخازن المطبخ» first');
  return store.warehouseId;
});

/** One draft of a kind, made by the person. */
const MAKE = {
  document: (role) => draftIssue(role, `مسودة ${tag}`, today),
  transaction: async (role) =>
    must(role, 'POST', '/api/finance/incomes', {
      date: today, amount: 10, accountId: await account(), categoryId: await category('DONATIONS'), paymentMethod: null, sourceSupplierId: null,
      sourceText: 'KPROOF متبرع', reference: null, notes: `KPROOF-إيراد ${tag}`,
    }),
  entry: async (role) =>
    must(role, 'POST', '/api/finance/entries', {
      template: 'Bill', date: today, amount: 70, fundId: await fund(), fromPlace: null, toPlace: null, fromCategoryId: null, toCategoryId: await category('GENERAL-EXP'),
      partySupplierId: null, partyText: 'KPROOF مورد', relatedTransactionId: null, sourceEntryId: null, description: `KPROOF-فاتورة ${tag}`, reason: null, reference: null,
    }),
  line: async (role) =>
    must(role, 'POST', '/api/kitchen/production-lines', {
      mealId: await meal(), servings: 5, plannedDate: today, recipeVersionId: null, sponsorSupplierId: null, fundId: null, warehouseId: null,
      nameAr: `KPROOF-بند ${tag}`, notes: null,
    }),
  order: async (role, store = warehouse) => must(role, 'POST', '/api/inventory/purchase-orders', { warehouseId: await store(), supplierId: null, notes: 'KPROOF' }),
  loan: async (role) => registerLoan(role, await loans(), { name: `KPROOF-مقترض ${tag}` }),
  reconciliation: async (role) => must(role, 'POST', '/api/finance/reconciliations', { accountId: await account(), kind: 'CashCount', asOfDate: today, notes: 'KPROOF' }),
  distribution: async (role) =>
    must(role, 'POST', '/api/kitchen/meal-distributions', {
      mode: 'Bulk', recipientNote: `KPROOF-مستلمون ${tag}`, plannedDate: today,
      lines: [{ mealId: await meal(), familyId: null, quantity: 3, overrideBatchId: null, supplierId: null, lineId: null }],
    }),
  lending: async (role) =>
    must(role, 'POST', '/api/inventory/lendings', {
      familyId: await family(), beneficiaryId: null, warehouseId: await warehouse(), purpose: `KPROOF-غرض لا يظهر ${tag}`, periodType: 'Open', lentOn: null,
      expectedReturnDate: null, receiverName: `KPROOF-مستلم ${tag}`, receiverNationalId: null, receiverPhone: null, isHistorical: false, notes: null, unitIds: null,
    }),
};

/** A draft of each of `kinds` the person has none of. */
async function seedKinds(role, kinds, ...where) {
  const has = new Set((await ownDrafts(role)).map((d) => d.kind));
  const missing = kinds.filter((kind) => !has.has(kind));
  for (const kind of missing) await MAKE[kind](role, ...where);
  if (missing.length) log(`${role}: KPROOF- drafts added: ${missing.join(', ')}`);
}

/** Four drafts at least, so that there is a rest to open. */
async function seedFour(role) {
  const missing = 4 - (await ownDrafts(role)).length;
  if (missing <= 0) return;
  for (let i = 1; i <= missing; i++) await draftIssue(role, `مسودة ${i}`, today);
  log(`${role}: ${missing} KPROOF- drafts added`);
}

// ─── the checks ──────────────────────────────────────────────────────────────────────────────────────────────────────
const ids = (page, root = id('home-drafts')) => page.$$eval(`${root} [data-draft-id]`, (els) => els.map((e) => e.getAttribute('data-draft-id')));
/** The kinds the page asked for the person's own drafts of. */
const askedFor = (net) => ALL.filter((kind) => net.some((c) => c.path.startsWith(`${KINDS[kind].path}?`) && c.path.includes('createdByMe=true')));

/** `createdByMe=true` answers with the person's own drafts and nobody else's. */
async function filterHolds(role) {
  const want = (await ownDrafts(role)).map((d) => d.id).sort();
  const got = await drafts(role, '&createdByMe=true');
  const { sub } = await claims(role);
  // A system-made row may be stored under the person; the page leaves it out, as `row` does here.
  const strangers = got.filter((d) => d.by !== null && d.by !== sub);
  proof.check(`${role}: the lists' own filter keeps the person's drafts only`, strangers.length === 0 && eq(got.filter((d) => d.by === sub).map((d) => d.id).sort(), want), `${want.length} drafts, ${strangers.length} of others`);
}

/** `role` may read a draft of every kind that `other` made, and has none of them on Home. */
async function othersStayOut(browser, role, other) {
  const { sub } = await claims(other);
  const theirs = (await drafts(role)).filter((d) => d.by === sub);
  const kinds = ALL.filter((kind) => theirs.some((d) => d.kind === kind));
  proof.check(`${role}: may read ${other}'s drafts of all nine kinds`, eq(kinds, ALL), kinds.join(' '));
  const s = await login(browser, role);
  await visit(s.page, '/home');
  await s.page.locator(id('home-drafts')).waitFor({ timeout: 15000 });
  await s.page.click(id('home-drafts-more'));
  const shown = await ids(s.page);
  const found = theirs.filter((d) => shown.includes(d.id));
  proof.check(`${role}: none of ${other}'s drafts on Home`, shown.length > 0 && found.length === 0, found.map((d) => d.number).join(' ') || `${shown.length} shown, ${theirs.length} left out`);
  await s.context.close();
}

async function walk(browser, role, viewport, name) {
  const who = `${role} (${name})`;
  const { held } = await claims(role);
  const want = await ownDrafts(role);
  const s = await login(browser, role, { viewport });
  const { page } = s;
  await visit(page, '/home');
  await page.locator(id('home-drafts')).waitFor({ timeout: 15000 });
  proof.check(`${who}: asks for the person's own drafts, of the kinds they may open and no other`, eq(askedFor(s.net), kindsOf(held)), askedFor(s.net).join(' '));
  proof.check(`${who}: the newest three of the person's own drafts`, eq(await ids(page), want.slice(0, 3).map((d) => d.id)), want.slice(0, 3).map((d) => d.number).join(' '));
  const entries = await page.$$eval(`${id('home-drafts')} [data-draft-id]`, (els) => els.map((e) => e.innerText));
  proof.check(`${who}: each entry has its number, and no two are alike`, entries.every((t, i) => t.includes(want[i].number)) && new Set(entries).size === entries.length, entries.join(' | '));

  /** The rest stand behind «عرض الباقي», which is there only when there is a rest. */
  const openRest = async () => {
    if (want.length > 3) await page.click(id('home-drafts-more'));
  };
  if (want.length <= 3) proof.check(`${who}: no rest to open`, (await page.locator(id('home-drafts-more')).count()) === 0);
  await openRest();
  await proof.until(`${who}: the rest open in place`, async () => eq(await ids(page), want.map((d) => d.id)), () => `${want.length} drafts`);

  const all = await page.$$eval(`${id('home-drafts')} [data-draft-id]`, (els) => els.map((e) => ({ text: e.innerText, href: e.getAttribute('href') })));
  const unnamed = want.filter((d, i) => d.title && !read(all[i]?.text).includes(read(d.title)));
  proof.check(`${who}: each is called by its kind and what tells it apart`, unnamed.length === 0, unnamed.map((d) => `${d.number}: ${d.title}`).join(' | '));
  const astray = want.filter((d, i) => all[i]?.href !== KINDS[d.kind].href(d.id, held, d.source));
  proof.check(`${who}: each leads to where it is finished`, astray.length === 0, astray.map((d) => `${d.kind} ${d.number}`).join(', '));
  const told = want.filter((d, i) => d.purpose && read(all[i]?.text).replace(read(d.title), '').includes(read(d.purpose)));
  proof.check(`${who}: no lending tells its purpose`, told.length === 0, told.map((d) => d.number).join(' '));

  const small = await page.$$eval(`${id('home-drafts')} a, ${id('home-drafts')} button`, (els) => els.filter((e) => e.getBoundingClientRect().height < 44).length);
  proof.check(`${who}: every target is at least 44px`, small === 0, `${small} lower`);
  if (name === 'phone') {
    const narrow = await page.$$eval(`${id('home-drafts')} [data-draft-id]`, (els) => {
      const full = els[0].closest('section').getBoundingClientRect().width;
      return els.filter((e) => Math.abs(e.getBoundingClientRect().width - full) > 1).length;
    });
    proof.check(`${who}: the entries are full-width rows`, narrow === 0, `${narrow} narrower`);
  }
  proof.check(`${who}: no sideways scroll`, (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  const latin = await latinWords(page, id('home-drafts'));
  proof.check(`${who}: Arabic only`, latin.length === 0, latin.join(' '));
  if (shots) await page.screenshot({ path: `${shots}/${role}-${name}.png`, fullPage: true });
  await proof.axe(s, `Home, ${name}`);
  await proof.step(s, `Home, ${name}`);

  // The first draft of each kind: it opens in its own place.
  for (const kind of ALL) {
    const d = want.find((x) => x.kind === kind);
    if (!d) continue;
    await visit(page, '/home');
    const link = page.locator(`[data-draft-id="${d.id}"]`);
    await page.locator(id('home-drafts')).waitFor({ timeout: 15000 });
    if (!(await link.count())) await openRest();
    await link.click();
    await page.waitForURL((u) => u.pathname !== '/home', { timeout: 15000 });
    const number = page.locator(KINDS[kind].inside ?? 'body').getByText(d.number);
    await number.first().waitFor({ timeout: 15000 }).catch(() => undefined);
    const at = new URL(page.url());
    proof.check(`${who}: ${kind} ${d.number} opens`, (await number.count()) > 0 && at.pathname === KINDS[kind].href(d.id, held, d.source).split('?')[0] && at.href.includes(d.id), at.pathname);
    await proof.step(s, `open ${d.number}`);
  }
  proof.check(`${who}: no failed call`, failedCalls(s.net).length === 0, failedCalls(s.net).join(', '));
  await s.context.close();
}

async function none(browser, role) {
  const s = await login(browser, role);
  await visit(s.page, '/home');
  proof.check(`${role}: no section`, (await s.page.locator(id('home-drafts')).count()) === 0);
  proof.check(`${role}: asks for no drafts`, askedFor(s.net).length === 0, askedFor(s.net).join(', '));
  await proof.step(s, 'Home');
  await s.context.close();
}

async function bothWidths(browser, role) {
  await filterHolds(role);
  await walk(browser, role, { width: 1440, height: 900 }, 'desktop');
  await walk(browser, role, { width: 390, height: 844 }, 'phone');
}

const browser = await launch();
try {
  await ensurePerson('DraftsFirst', 'صاحب المسودات الأول', '29001010199941', EVERY_KIND);
  await ensurePerson('DraftsSecond', 'صاحب المسودات الثاني', '29001010199942', EVERY_KIND);
  await ensurePerson('DraftsBuyer', 'مشتري المطبخ', '29001010199943', ['Kitchen.Stock.View', 'Kitchen.Purchases.Manage']);

  await seedKinds('DraftsFirst', ALL);
  await seedKinds('DraftsSecond', ALL);
  await seedKinds('DraftsBuyer', ['order'], kitchenWarehouse);

  for (const role of ['DraftsFirst', 'DraftsSecond']) {
    const own = await ownDrafts(role);
    const kinds = ALL.filter((kind) => own.some((d) => d.kind === kind));
    proof.check(`${role}: the API names them as the creator of a draft of every kind`, eq(kinds, ALL), kinds.join(' '));
  }
  await bothWidths(browser, 'DraftsFirst');
  await othersStayOut(browser, 'DraftsFirst', 'DraftsSecond');
  await othersStayOut(browser, 'DraftsSecond', 'DraftsFirst');

  const { held } = await claims('DraftsBuyer');
  proof.check('DraftsBuyer: may open purchase orders from the kitchen only', !held.includes(PO_VIEW) && eq(kindsOf(held), ['order']), kindsOf(held).join(' '));
  await bothWidths(browser, 'DraftsBuyer');

  for (const role of ['Admin', 'Storekeeper']) {
    await seedFour(role);
    await bothWidths(browser, role);
  }
  await none(browser, 'HR');
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
