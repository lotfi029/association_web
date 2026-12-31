// Linux cloud container only. Live-proof helpers for the web chain (docs/WEB-CHAIN-PLAN.md, W0 → W13).
//
// - Logs in through the real `/login` screen as `kproof.<role>@local` with AMS_TEST_PASSWORD.
// - The password lives only in this process's memory: it is typed into the page and never printed,
//   written to a file, or saved as storage state (no `storageState()` call anywhere, a fresh
//   in-memory context per role).
// - `/api/auth/*` allows 10 requests/min per IP. A 429 on the login waits for `Retry-After`
//   (61 s when the header is missing) and submits again.
// - Every `/api/` response of a session is recorded ({ method, path, status }) so a proof can
//   assert "no 403"; `visibleGuids(page)` is the no-GUID check of the page's visible text.

import AxeBuilder from '@axe-core/playwright';
// D1 (design v2): the app's own IA table and old-URL map, read through Node's type stripping — one source for the app
// and the proofs.
import { CREATE_TYPES, USUAL_CREATE_IDS } from '../../src/app/core/nav/create-types.ts';
import { canOpen, IA_GROUPS, IA_HOME, pageAllowed, pageInMenu } from '../../src/app/core/nav/ia.ts';
import { legacyTarget, legacyUrl } from '../../src/app/core/router/legacy-map.ts';
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEB_URL = process.env.AMS_WEB_URL ?? 'http://localhost:4200';
const HERE = dirname(fileURLToPath(import.meta.url));

/** The 8 roles of the chain (+ the Kitchen-only accountant) → login e-mail. */
export const ROLES = {
  Admin: 'kproof.admin@local',
  HR: 'kproof.hr@local',
  InventoryManager: 'kproof.inventorymanager@local',
  Storekeeper: 'kproof.storekeeper@local',
  KitchenManager: 'kproof.kitchenmanager@local',
  Cook: 'kproof.cook@local',
  Accountant: 'kproof.accountant@local',
  KitchenAccountant: 'kproof.kitchenaccountant@local',
  FinanceManager: 'kproof.financemanager@local',
  BeneficiaryOfficer: 'kproof.beneficiaryofficer@local',
  // R2W0 (Finance rev. 2): the API's `scripts/kproof/users.json` LoansOfficer (Loans.View/Manage/Collect).
  LoansOfficer: 'kproof.loansofficer@local',
  // PTY P6: the dedicated sponsorship-only reader (no role, one grant Beneficiaries.Sponsorships.View) - created by
  // e2e/cloud/frd.mjs, never a shared role user.
  PtyReader: 'kproof.ptyreader@local',
  // SFW: the kitchen-store reader (no role, one grant Kitchen.Store.View) - created by e2e/cloud/sfw.mjs.
  SfwStoreReader: 'kproof.sfwstore@local',
  // FRD: the Finance clerk with no loans (no role; Dashboard.View, Transactions.View/Create/Submit, Funds.View/AllFunds) -
  // created by e2e/cloud/frd.mjs, because the kitchen accountant's Accountant role holds Finance.Loans.View.
  FrdClerk: 'kproof.frdclerk@local',
  // NWF N5: the beneficiaries-only user (no role; Inventory.Beneficiaries.View + Update) - created by e2e/cloud/nwf.mjs.
  NwfBen: 'kproof.nwfben@local',
  // The Finance clerk whose money presses wait as Drafts (no role; money needs, Transactions.View + Create, no Submit) - by e2e/cloud/nwf.mjs.
  NwfClerk: 'kproof.nwfclerk@local',
  // The loans reader (no role, one grant Finance.Loans.View, on the loan fund's access list) - created by e2e/cloud/borrower-edit.mjs.
  LoansReader: 'kproof.loansreader@local',
  // Home drafts: two people who may make every kind of draft, and the kitchen's buyer without Inventory.PurchaseOrders.View
  // (no role, grants only) - created by e2e/cloud/home-drafts.mjs.
  DraftsFirst: 'kproof.draftsfirst@local',
  DraftsSecond: 'kproof.draftssecond@local',
  DraftsBuyer: 'kproof.draftsbuyer@local',
  // The funds (no role, grants only) - created by e2e/cloud/fundwin.mjs: who edits and stops a fund but reads no document and no
  // access list, and who gives access and reads the documents but edits nothing.
  FundKeeper: 'kproof.fundkeeper@local',
  FundGate: 'kproof.fundgate@local',
  // The payments of one fund alone (no role; Transactions.View/Create/Submit, Funds.View, Accounts.View) - created by e2e/cloud/fundshort.mjs.
  FundOne: 'kproof.fundone@local',
  // The accounts reader (no role; Accounts, Reconciliation, Reports and Funds .View, on every fund): sees the accounts and
  // their checks and changes nothing - created by e2e/cloud/accwin.mjs.
  AccountsReader: 'kproof.accountsreader@local',
  // The finance home (no role, grants only) - created by e2e/cloud/finhome.mjs: two who use one fund each and no loans, and one
  // who sees the loans and no documents.
  FinHomeDesk: 'kproof.finhomedesk@local',
  FinHomePhone: 'kproof.finhomephone@local',
  FinHomeLoans: 'kproof.finhomeloans@local',
  // The finance settings (no role, grants only) - created by e2e/cloud/finset.mjs: who may open the categories and no other section
  // of them, and who may open none.
  FinsetCategories: 'kproof.finsetcategories@local',
  FinsetNone: 'kproof.finsetnone@local',
  // Nobody the notification center has anything for (no role, one grant HR.Departments.View) - created by e2e/cloud/ntf.mjs.
  NtfNone: 'kproof.ntfnone@local',
};

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (msg) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);

function password() {
  const v = process.env.AMS_TEST_PASSWORD;
  if (!v) throw new Error('AMS_TEST_PASSWORD is not set. Add it as an environment variable in the cloud environment settings.');
  return v;
}

export async function launch() {
  // BS-W3: without a UTF-8 locale (this container sets no LANG) Chromium saves a download with an Arabic name as
  // «download» and never fires `change` for a non-ASCII upload path.
  const lang = process.env.LANG || 'C.UTF-8';
  // FC W1: a container whose pre-installed Chromium is not the one this package's Playwright pins sets AMS_CHROMIUM_PATH
  // (e.g. /opt/pw-browsers/chromium) instead of downloading another browser.
  const executablePath = process.env.AMS_CHROMIUM_PATH || undefined;
  return chromium.launch({ headless: true, executablePath, env: { ...process.env, LANG: lang, LC_ALL: process.env.LC_ALL || lang } });
}

/**
 * Opens a fresh context for `role`, logs in through `/login` and waits for the landing route.
 * `touch`: a touch screen with no mouse (`hover: none`).
 * Returns { context, page, net, role, landing } — `net` is the live list of recorded /api/ calls.
 */
export async function login(browser, role, options) {
  if (!ROLES[role]) throw new Error(`unknown role ${role}`);
  const s = await openLogin(browser, role, options);
  await signInOnPage(s.page, role);
  await s.page.waitForLoadState('networkidle');
  return { ...s, landing: new URL(s.page.url()).pathname };
}

let bellOfCounts = false;
/**
 * association_docs#293: from here on every person of this proof has the bell of the live counts, as with an API that has not opened
 * «الإشعارات» for them. For the proofs that read a count off the bell, and for as long as that bell exists.
 */
export function todaysBell() {
  bellOfCounts = true;
}

/** A fresh context at `/login` with nobody signed in, its /api/ calls recorded: `{ context, page, net, role }`, as `login` gives it. */
export async function openLogin(browser, role, { viewport = { width: 1440, height: 900 }, deviceScaleFactor = 1, touch = false } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor, locale: 'ar-EG', isMobile: touch, hasTouch: touch });
  await trackAccessToken(context);
  if (bellOfCounts) {
    await context.route('**/api/employees/me/preferences', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      return route.fulfill({ response, json: { ...(await response.json()), notificationsBell: false } });
    });
  }
  const page = await context.newPage();
  watchCalls(page);
  const net = [];
  page.on('response', (res) => {
    const url = new URL(res.url());
    if (!url.pathname.startsWith('/api/')) return;
    net.push({ method: res.request().method(), path: url.pathname + url.search, status: res.status() });
  });

  await page.goto(`${WEB_URL}/login`);
  return { context, page, net, role };
}

/**
 * SEC-3: the access token lives only in the app's memory and the refresh token in an HttpOnly cookie, so a script can't
 * read either from storage. This keeps the latest access token the context's own /api/auth/login and /refresh answers
 * carried (node side, never written anywhere) and exposes it to page code as `await window.__amsAccessToken()`.
 * The browser can drop an answer's body before it is read, so then the token the app itself sends is used. With neither, the
 * call fails and says why: a null token would only show as an empty 401 later.
 */
export async function trackAccessToken(context) {
  let latest = null;
  let sent = null;
  let lost = 'no sign-in was answered yet';
  context.on('request', (req) => {
    if (new URL(req.url()).pathname.startsWith('/api/')) sent = /^Bearer (.+)$/.exec(req.headers().authorization ?? '')?.[1] ?? sent;
  });
  let pending = Promise.resolve();
  context.on('response', (res) => {
    const path = new URL(res.url()).pathname;
    if (res.status() !== 200 || (path !== '/api/auth/login' && path !== '/api/auth/refresh')) return;
    pending = res
      .json()
      .then((body) => {
        if (body?.accessToken) latest = body.accessToken;
      })
      .catch((e) => {
        latest = sent = null; // the next request carries the new one
        lost = `the answer of ${path} could not be read: ${e.message}`;
      });
  });
  await context.exposeFunction('__amsAccessToken', async () => {
    await pending;
    const token = latest ?? sent;
    if (!token) throw new Error(`no access token: ${lost}`);
    return token;
  });
}

/**
 * Fills the real `/login` form already on screen as `role` and waits until the app leaves `/login`; a 429 waits for
 * `Retry-After` (61 s without it) and submits again. Used by `login()` and for an in-tab re-login (sign-out proofs).
 */
export async function signInOnPage(page, role) {
  const email = ROLES[role];
  if (!email) throw new Error(`unknown role ${role}`);
  await submitSignIn(page, email, password(), role);
  if (page.url().includes('/change-password')) throw new Error(`${role}: must change password (run the API's cloud-seed-users.sh)`);
}

/** The same for anybody: `secret` is only typed, and `who` names them in the log. A temporary password lands on `/change-password`. */
export async function submitSignIn(page, email, secret, who) {
  await page.getByLabel('اسم المستخدم أو البريد الإلكتروني').fill(email);
  // Exact: the eye button's «إظهار كلمة المرور» holds the same words.
  await page.getByLabel('كلمة المرور', { exact: true }).fill(secret);
  for (let attempt = 1; ; attempt++) {
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/login') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'دخول' }).click(),
    ]);
    if (res.status() === 429 && attempt <= 5) {
      const waitS = retryAfterS(res);
      log(`${who}: login rate limited; waiting ${waitS}s (Retry-After)`);
      await sleep(waitS * 1000);
      continue;
    }
    if (res.status() !== 200) throw new Error(`${who}: login -> ${res.status()}`);
    break;
  }
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
}

/** BS-W0 (W-R7): the text without bidi isolate marks (U+2066–U+2069) — use it in every exact text compare. */
export function plainText(text) {
  return String(text ?? '').replace(/[\u2066-\u2069]/g, '');
}

/**
 * BS-W0: date shapes on screen other than the app's dd/mm/yyyy (and dd/mm/yyyy HH:mm): an ISO date or instant, yyyy/mm/dd,
 * a two-digit year, an unpadded day or month, Arabic-Indic digits. Input values are not text nodes, so a field being
 * typed into never counts. Returns the distinct matches.
 */
export const FOREIGN_DATE = /\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?\b|\b\d{4}\/\d{1,2}\/\d{1,2}\b|\b\d{1,2}\/\d{1,2}\/\d{2}\b(?!\/)|\b\d\/\d{1,2}\/\d{4}\b|\b\d{1,2}\/\d\/\d{4}\b|[\u0660-\u0669\u06f0-\u06f9]+/g;
export async function foreignDates(page) {
  // A text node of named KPROOF test data is stored content (an API proof may name a meal «… ٢ …»), not the app's own
  // formatting — skipped like `latinWords` skips it. The letterhead preview is skipped too: its «المشهرة برقم … لسنة …» is
  // in Arabic-Indic digits by design (util/letterhead.ts), a registration number and year, not a date.
  const text = plainText(
    await page.evaluate(() => {
      const out = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest('script, style, [hidden], [data-testid="letterhead-preview"]') || n.textContent.includes('KPROOF')) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        out.push(n.textContent);
      }
      return out.join('\n');
    }),
  );
  return [...new Set(text.match(FOREIGN_DATE) ?? [])];
}

/**
 * BS-W0: types an ISO date into the app's date field (`ams-field kind="date"`) as dd/mm/yyyy. `locator`: the field's own input, or
 * anything around it (then its first date input). A field just put on the page has its input a moment later, so that is waited for.
 */
export async function fillDate(locator, iso, { timeout = 30000 } = {}) {
  const inner = locator.locator('input[data-date]').first();
  const itself = locator.and(locator.page().locator('input[data-date]'));
  await inner.or(itself).first().waitFor({ state: 'attached', timeout }).catch((e) => {
    throw new Error(`fillDate: no date input (input[data-date]) at or inside ${locator}: ${e.message.split('\n')[0]}`, { cause: e });
  });
  const field = (await inner.count()) ? inner : locator;
  await field.fill(iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
  await field.blur();
}

/** The distinct GUIDs in the page's visible text (open drawers and dialogs included). */
export async function visibleGuids(page) {
  const text = await page.evaluate(() => document.body.innerText);
  return [...new Set(text.match(GUID) ?? [])];
}

/**
 * KS-W1 W1 Latin sweep: Latin words in the page's visible text, outside `dir="ltr"` elements, inputs and e-mails. A word
 * with no lowercase letter (a code or tag: KPR-S-…, EMP_0005, KPROOF, a run tag) or with a digit is allowed — the
 * plan's exemptions for codes, SKUs and batch numbers; KPROOF test data carries such tags in its Arabic names.
 * A text node containing `KPROOF` is named test data and is skipped whole (CLAUDE.md: Latin is allowed in named stored data).
 * `allow` names data words a caller knows are stored content, not UI text (e.g. a seeded employee's English note).
 */
export async function latinWords(page, root = 'body', { allow = [] } = {}) {
  const text = await page.evaluate((sel) => {
    const out = [];
    const rootEl = document.querySelector(sel);
    if (!rootEl) return '';
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      // BS-W2: a text node of named KPROOF test data is stored content (an API proof's English role note), skipped whole.
      if (!el || el.closest('[dir="ltr"], script, style, code.dev, [hidden]') || n.textContent.includes('KPROOF')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      out.push(n.textContent);
    }
    return out.join(' ');
  }, root);
  const words = (text.replace(/\S+@\S+/g, ' ').match(/[A-Za-z][A-Za-z0-9_.-]*/g) ?? []).filter((w) => /[a-z]/.test(w) && !/\d/.test(w) && w.length >= 2);
  return [...new Set(words)].filter((w) => !allow.includes(w));
}

/** Each signed-in page → its /api/ calls still on their way, and when one last began or ended. */
const calls = new WeakMap();
export function watchCalls(page) {
  const state = { open: new Set(), at: Date.now() };
  calls.set(page, state);
  // The page asked for next. The old one still sends calls until it arrives, and nothing ever says that those ended
  // (association_docs#167): what is on its way is dropped when the page is left and again when the new one is there.
  let next = null;
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) {
      next = r;
      state.open.clear();
    }
    if (!new URL(r.url()).pathname.startsWith('/api/')) return;
    state.open.add(r);
    state.at = Date.now();
  });
  // Also told of a change of the address inside one page, which drops nothing.
  page.on('framenavigated', (frame) => {
    if (!next || frame !== page.mainFrame()) return;
    next = null;
    state.open.clear();
  });
  for (const over of ['requestfinished', 'requestfailed']) page.on(over, (r) => state.open.delete(r) && (state.at = Date.now()));
  page.on('requestfailed', (r) => r === next && (next = null));
}

/**
 * Waits, after a click or typing, until no /api/ call is on its way and none has begun for `quiet` ms (longer than the 300 ms a
 * search box waits). `waitForLoadState('networkidle')` does not: it is reached once per navigation, so in the same page it
 * answers at once, before the click's own calls.
 */
export async function settled(page, { quiet = 400, timeout = 20000 } = {}) {
  const state = calls.get(page);
  if (!state) throw new Error('settled: this page was not opened by login()');
  const from = Date.now();
  while (state.open.size || Date.now() - Math.max(state.at, from) < quiet) {
    if (Date.now() - from > timeout) throw new Error(`still loading after ${timeout / 1000} s: ${[...state.open].map((r) => `${r.method()} ${new URL(r.url()).pathname}`).join(', ')}`);
    await sleep(50);
  }
}

/**
 * Reads until `ok(value)` holds, for `timeout` ms at most, and returns the last value. The page redraws a moment after a
 * press, so a single read straight after one can still see what stood before it.
 */
export async function readUntil(read, ok = Boolean, timeout = 5000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await read();
    if (ok(value) || Date.now() > end) return value;
    await sleep(50);
  }
}

/**
 * The calls of a session that failed since it signed in. Before that every session gets one 401: the app asks
 * `/api/auth/refresh` whether somebody is already signed in. A refresh over the limit is not counted: `visit` repeats it.
 */
export function failedCalls(net) {
  const signedIn = net.findIndex((c) => c.path === '/api/auth/login' && c.status === 200);
  return net.slice(signedIn + 1).filter((c) => c.status >= 400 && !(c.status === 429 && c.path === '/api/auth/refresh')).map((c) => `${c.status} ${c.path}`);
}

/** How long a 429 asks to wait: its `Retry-After`, or a whole window of the limit (61 s) when it has none. */
export function retryAfterS(res) {
  const s = Number.parseInt(res.headers()['retry-after'] ?? '', 10);
  return Number.isFinite(s) && s > 0 ? s : 61;
}

/**
 * Opens an address and waits for the network to settle. Every opening refreshes the session, 60 times a minute at most
 * for one IP; one more and the app shows `/login` instead of the page. So a refused refresh is waited out and tried again:
 * a proof must never look at the sign-in page in the place of the page it asked for.
 */
export async function visit(page, path) {
  for (let attempt = 1; ; attempt++) {
    let refused = null;
    const watch = (res) => {
      if (res.status() === 429 && new URL(res.url()).pathname === '/api/auth/refresh') refused = res;
    };
    page.on('response', watch);
    await page.goto(`${WEB_URL}${path}`);
    await page.waitForLoadState('networkidle');
    page.off('response', watch);
    if (!refused) break;
    if (attempt === 3) throw new Error(`${path}: the session's refresh is still refused (429)`);
    log(`${path}: session refresh rate limited; waiting ${retryAfterS(refused)}s`);
    await sleep(retryAfterS(refused) * 1000);
  }
  await page.waitForTimeout(300);
  return new URL(page.url()).pathname + new URL(page.url()).search;
}

/** association_docs#162: opens the first employee of «الموظفون» at the side and returns their «الصلاحيات الخاصة». */
export async function openOverrides(page) {
  await visit(page, '/employees');
  await page.locator('[data-testid="employees-table"] a[data-testid^="employee-open-"]').first().click();
  await page.getByRole('tab', { name: 'الصلاحيات الخاصة' }).click();
  const card = page.locator('.overrides-card');
  await card.locator('[data-testid="exception"], [data-testid="exceptions-none"]').first().waitFor({ timeout: 15000 });
  await page.waitForLoadState('networkidle');
  return card;
}

/**
 * D1 (design v2): the sidebar's nav as rendered — { modules: [data-mod-id…], items: { home: ['home'], <group>: [nav ids],
 * root: [reports, settings] } }. Every group's links stay in the DOM (a collapsed group's are `hidden`), so nothing needs
 * clicking; `hrefs` maps each nav id to its link.
 */
export async function collectNav(page) {
  return page.evaluate(() => {
    const modules = [...document.querySelectorAll('[data-mod-id]')].map((e) => e.getAttribute('data-mod-id'));
    const items = {};
    const hrefs = {};
    for (const a of document.querySelectorAll('[data-nav-id]')) {
      const id = a.getAttribute('data-nav-id');
      const group = a.closest('[data-group-id]')?.getAttribute('data-group-id') ?? (id === 'home' ? 'home' : 'root');
      (items[group] ??= []).push(id);
      hrefs[id] = a.getAttribute('href');
    }
    return { modules, items, hrefs };
  });
}

/**
 * The signed-in user's permissions and roles, decoded in memory from the page's own token (never written anywhere). The browser
 * may drop the sign-in's answer as the page moves on, before it is read; the page is then opened again, which asks for a new
 * token. It never answers "no permission" for a token it does not have.
 */
export async function tokenClaims(page) {
  let access = await page.evaluate(() => window.__amsAccessToken());
  for (let again = 0; !access && again < 3; again++) {
    await page.reload({ waitUntil: 'networkidle' });
    access = await page.evaluate(() => window.__amsAccessToken());
  }
  if (!access) throw new Error('tokenClaims: the page has no access token');
  const payload = JSON.parse(Buffer.from(access.split('.')[1], 'base64url').toString('utf8'));
  const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  return { permissions: arr(payload.permissions), roles: arr(payload.roles ?? payload.role) };
}

/** Prototype v3.5's `MODS` (design/association-prototype.html), evaluated as the plain object literal it is (pre-v2 nav). */
export function prototypeMods() {
  const html = readFileSync(join(HERE, '..', '..', 'design', 'association-prototype.html'), 'utf8');
  const start = html.indexOf('var MODS=[') + 'var MODS='.length;
  const end = html.indexOf('];', start) + 1;
  return new Function(`return ${html.slice(start, end)};`)();
}

/**
 * D1: the v2 nav a permission set must see, from the app's own IA (`core/nav/ia.ts`) — the shape `collectNav` returns:
 * { home: ['home'], <group>: [page ids whose any tab is allowed, an `unlisted` page aside], root: [reports / settings when allowed] }.
 */
export function expectedNav(permissions) {
  const held = new Set(permissions);
  const has = (p) => held.has(p);
  const out = { home: [IA_HOME.id] };
  for (const g of IA_GROUPS) {
    const ids = g.pages.filter((p) => pageInMenu(p, has)).map((p) => p.id);
    if (ids.length) out[g.id ?? 'root'] = ids;
  }
  return out;
}

/**
 * What «ماذا تريد أن تضيف؟» on Home must offer a permission set, from the app's own catalogue: { types: [every type it may
 * create], usual: [the ids of its large buttons: the person's saved `createPins`, else the usual ones], pages: [its own pages, listed only when `types` is empty] }.
 */
export function expectedCreate(permissions, createPins = []) {
  const held = new Set(permissions);
  const has = (p) => held.has(p);
  const types = CREATE_TYPES.filter((t) => [t.permission].flat().some(has) && (t.also ?? []).every(has) && canOpen(t.path, has, t.query.tab));
  const own = (ids) => ids.filter((id) => types.some((t) => t.id === id)).slice(0, 6);
  const pinned = own(createPins);
  const usual = pinned.length ? pinned : own(USUAL_CREATE_IDS);
  const pages = types.length ? [] : IA_GROUPS.flatMap((g) => g.pages).filter((p) => pageAllowed(p, has)).map((p) => p.id);
  return { types, usual, pages };
}

/**
 * D1: does `url` (path + query) stand where the old URL `expected` now lives? True when it starts with `expected`
 * itself, or sits on `expected`'s legacy target: same path, and the tab/module/section the redirect adds.
 */
export function atLegacyUrl(url, expected) {
  if (url.startsWith(expected)) return true;
  const [path, search = ''] = expected.split('?');
  const target = legacyTarget(path, Object.fromEntries(new URLSearchParams(search)));
  if (!target) return false;
  const u = new URL(url, 'http://x');
  if (u.pathname !== target.path) return false;
  return Object.entries(target.query).every(([k, v]) => !['tab', 's', 'm', 'r'].includes(k) || u.searchParams.get(k) === v);
}

/** D1: a `waitForURL` predicate for an old path (`/kitchen/meal-batches`, optionally requiring query keys such as
 * `open`): matches the page it now lives on. */
export function atLegacy(oldPath, { requireParams = [] } = {}) {
  return (u) => atLegacyUrl(u.pathname + u.search, oldPath) && requireParams.every((k) => u.searchParams.has(k));
}

export { legacyUrl };

/** D1: the badge key each pre-v2 nav item carried (nav.config.ts `badgeKey`). */
const OLD_NAV_BADGE = {
  rcv: 'dRcv', dsts: 'dDst', trfs: 'dTrf', adjs: 'dAdj', kreqs: 'openReq', krr: 'pendKrr', ipos: 'openPo',
  kpos: 'openPo', kdl: 'pendDel', kpo: 'readyPo', kmb: 'expMeals', kmd: 'draftKmd', ftx: 'fRev', fappr: 'fAppr', fspn: 'fOver',
};

/**
 * D1 (design v2): the count a pre-v2 nav item's badge showed — the per-item sidebar badges became tab chips and the
 * topbar bell (D-3), which lists every non-zero badge the user can see; read from the bell by the old item's key.
 * `null` = no badge (zero, or not the user's to see), as before.
 */
export async function navBadge(page, oldNavId) {
  const key = OLD_NAV_BADGE[oldNavId];
  if (!key) throw new Error(`no badge for nav item ${oldNavId}`);
  // The bell's list stays in the DOM while closed (hidden) — read it without a click (a drawer's scrim may be up).
  const el = page.locator(`[data-bell-key="${key}"] .tb__pop-count`);
  return (await el.count()) ? Number(((await el.textContent()) ?? '').trim()) : null;
}

/**
 * N5 responsive sweep of the current page at 390 / 768 / 1440: no horizontal page scroll (`scrollWidth <= innerWidth`),
 * and the named `table` / `drawer` selectors visible. Screenshots go to e2e/cloud/out/<name>-<width>.png (git-ignored).
 */
export async function responsiveSweep(page, name, { table, drawer } = {}) {
  const out = join(HERE, 'out');
  mkdirSync(out, { recursive: true });
  const results = [];
  const original = page.viewportSize();
  for (const width of [390, 768, 1100, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.waitForTimeout(350);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    const anyVisible = (sel) =>
      page.locator(sel).evaluateAll((els) =>
        els.some((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
        }),
      );
    // `table: true` = the app's list (a <table> on wide screens, `ams-table`'s card list below 900px).
    const tableSel = table === true ? 'table, .ams-table-cards' : table;
    const tableVisible = tableSel ? await anyVisible(tableSel).catch(() => false) : null;
    const drawerVisible = drawer ? await anyVisible(drawer).catch(() => false) : null;
    await page.screenshot({ path: join(out, `${name}-${width}.png`), fullPage: false });
    const ok = scrollWidth <= innerWidth && tableVisible !== false && drawerVisible !== false;
    results.push({ width, scrollWidth, innerWidth, tableVisible, drawerVisible, ok });
  }
  if (original) await page.setViewportSize(original);
  return results;
}

/**
 * D0 (design v2) accessibility gate: axe-core over the current page (WCAG 2.0/2.1 A + AA rules), returning the
 * violations whose impact is `serious` or `critical` as { id, impact, help, nodes: [target…] }. The gate is 0.
 */
export async function axeCheck(page, { exclude = [] } = {}) {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  for (const sel of exclude) builder = builder.exclude(sel);
  const { violations } = await builder.analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
}

/**
 * One proof run: `step()` records role, action, URL, the /api/ statuses since the previous step and the
 * visible-GUID check; `finish()` prints the table and writes results/<name>.json (git-ignored, no secrets).
 */
/** D2: a hub's tabs — the tab strip, or a side-list hub's items (Reports / Settings), deduped, once the list is in. */
export const tabSel = (id) => `.hub [role="tab"][data-tab-id="${id}"], .hub [data-side-tab][data-tab-id="${id}"]`;
/** association_docs#232: where a side list has no room for all of its sections (a phone) it is behind one button, and not there while closed. This opens it, and
 * does nothing where it stands beside the content. True when it opened one: `closeSideList` puts the page back. */
export async function openSideList(page) {
  const fold = page.locator('[data-testid="side-fold"]');
  if (!(await fold.count()) || (await fold.getAttribute('aria-expanded')) === 'true') return false;
  await fold.click();
  await page.locator('app-hub-side nav').waitFor({ timeout: 5000 });
  return true;
}
export async function closeSideList(page) {
  await page.locator('[data-testid="side-fold"][aria-expanded="true"]').click();
  await page.locator('app-hub-side nav').waitFor({ state: 'detached', timeout: 5000 });
}

export async function hubTabs(page) {
  if (await page.locator('.hub--side').count()) await page.locator('.hub--side[data-side-ready]').waitFor({ timeout: 10000 });
  // UIA-R: the Reports catalog (its module buttons are the tabs).
  if (await page.locator('.hub--catalog').count()) await page.locator('.hub--catalog[data-catalog-ready]').waitFor({ timeout: 10000 });
  const opened = await openSideList(page);
  const ids = await page.$$eval('.hub [role="tab"][data-tab-id], .hub [data-side-tab][data-tab-id]', (els) => els.map((e) => e.getAttribute('data-tab-id')));
  if (opened) await closeSideList(page);
  return [...new Set(ids)];
}

export class Proof {
  constructor(name) {
    this.name = name;
    this.rows = [];
    this.failures = [];
    this.marks = new Map();
  }

  async step(session, action, { expectUrl, allow403 = false, extra } = {}) {
    const { page, net, role } = session;
    const from = this.marks.get(session) ?? 0;
    const calls = net.slice(from);
    this.marks.set(session, net.length);
    const url = new URL(page.url()).pathname + new URL(page.url()).search;
    const guids = await visibleGuids(page);
    const dates = await foreignDates(page);
    const forbidden = calls.filter((c) => c.status === 403);
    const statuses = {};
    for (const c of calls) statuses[c.status] = (statuses[c.status] ?? 0) + 1;
    const row = { role, action, url, statuses, forbidden: forbidden.map((c) => `${c.method} ${c.path}`), guids, dates, ...(extra ? { extra } : {}) };
    this.rows.push(row);
    const problems = [];
    if (!allow403 && forbidden.length) problems.push(`403 on ${row.forbidden.join(', ')}`);
    if (guids.length) problems.push(`visible GUIDs ${guids.join(', ')}`);
    if (dates.length) problems.push(`foreign date formats ${dates.join(', ')}`);
    if (expectUrl && !atLegacyUrl(url, expectUrl)) problems.push(`url ${url}, expected ${expectUrl} (→ ${legacyUrl(expectUrl)})`);
    const server5xx = calls.filter((c) => c.status >= 500);
    if (server5xx.length) problems.push(`5xx on ${server5xx.map((c) => `${c.method} ${c.path}`).join(', ')}`);
    if (problems.length) this.failures.push(`${role} / ${action}: ${problems.join('; ')}`);
    log(`${problems.length ? 'FAIL' : 'ok  '} ${role.padEnd(17)} ${action} → ${url} ${JSON.stringify(statuses)}${guids.length ? ' GUIDS!' : ''}`);
    return row;
  }

  fail(message) {
    this.failures.push(message);
    log(`FAIL ${message}`);
  }

  /** Records a check that isn't tied to a page step (a count, an API assertion). */
  check(label, ok, detail = '') {
    this.rows.push({ check: label, ok, detail });
    if (!ok) this.fail(`${label}: ${detail}`);
    else log(`ok   ${label}${detail ? ` — ${detail}` : ''}`);
  }

  /** `check` for what the page shows after a press: `read` is asked again until it holds, for 5 s at most. */
  async until(label, read, detail = () => '') {
    const ok = await readUntil(read);
    this.check(label, !!ok, await detail());
  }

  /** Runs `axeCheck` on the session's current page and records a failure per serious/critical rule (D0 gate: 0). */
  async axe(session, name, opts) {
    const issues = await axeCheck(session.page, opts);
    this.check(`axe ${name} (${session.role ?? '-'})`, issues.length === 0, issues.length ? issues.map((i) => `${i.id} [${i.nodes.join(' | ')}]`).join('; ') : '0 serious');
    return issues;
  }

  /** Runs `responsiveSweep` and records every width that fails (N5). */
  async sweep(session, name, opts) {
    const results = await responsiveSweep(session.page, name, opts);
    for (const r of results) {
      this.check(`sweep ${name} @${r.width}`, r.ok, `scrollWidth ${r.scrollWidth}/${r.innerWidth}${r.tableVisible === null ? '' : `, table ${r.tableVisible}`}${r.drawerVisible === null ? '' : `, drawer ${r.drawerVisible}`}`);
    }
    return results;
  }

  finish() {
    const dir = join(HERE, 'results');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${this.name}.json`), JSON.stringify({ rows: this.rows, failures: this.failures }, null, 2));
    log(`${this.name}: ${this.rows.length} steps, ${this.failures.length} failures`);
    for (const f of this.failures) log(`  - ${f}`);
    if (this.failures.length) process.exitCode = 1;
  }
}

// `node e2e/cloud/login.mjs <Role> [<Role> …]` — a smoke check: logs each role in and prints its landing route.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const roles = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(ROLES);
  const browser = await launch();
  const proof = new Proof('login');
  try {
    for (const role of roles) {
      const s = await login(browser, role);
      await proof.step(s, 'login', {});
      log(`${role}: landing ${s.landing}`);
      await s.context.close();
    }
  } finally {
    await browser.close();
    proof.finish();
  }
}
