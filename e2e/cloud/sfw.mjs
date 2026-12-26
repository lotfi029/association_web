// SFW (side floating window, option A) live web proof, through the real /login, on the API of association_api.
//   Data: KPROOF-SFW {tag} through the API as Admin (UTF-8 from node; nothing deleted): a cash account, a draft income,
//   a bill entry, a cash count, a loan (setup, product, borrower), an inventory PO and a kitchen PO (on a KPROOF-SFW
//   warehouse registered as a kitchen warehouse).
//   Admin at 1440, 820 and 390 px, for each of the 13 windows (the PO window from both of its lists):
//     open it from its list and check its side; drag to each snap and check the width (phone: the two heights, a tap on
//     the grip and the segmented control); reload and check the size is remembered; «فتح كصفحة» → the record's page, Back
//     → the list with no window, Forward → the page again; a window with no page has no button and stops at its largest
//     size.
//   The kitchen-store reader (SfwStoreReader = kproof.sfwstore, no role, only Kitchen.Store.View): no «فتح كصفحة» on the
//   kitchen PO window, and its page URL lands on /not-authorized with no 403.
//   Every step: no failed call (>= 400), no GUID, no Latin outside dir="ltr", no foreign date; nothing scrolls sideways.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular AMS_KPROOF_CONFIRM=ams_modular [AMS_CHROMIUM_PATH=…] node e2e/cloud/sfw.mjs
//   [--only=<key,…>] [--widths=1440,820,390] [--shots=<dir>] (screenshots for the docs, scale 2)
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { client, must, tokenFor } from './api.mjs';
import { lib, finlib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit, WEB_URL } from './login.mjs';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const ONLY = arg('only')?.split(',') ?? null;
const WIDTHS = (arg('widths') ?? '1440,820,390').split(',').map(Number);
const SHOTS = arg('shots') ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const proof = new Proof('sfw');
const TAG = Date.now().toString(36).toUpperCase();
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const fin = await finlib();
const loanlib = await import(new URL(`file://${join(process.env.AMS_API_DIR ?? join(import.meta.dirname, '..', '..', '..', 'association_api'), 'scripts', 'kproof', 'proofs', 'loanlib.mjs')}`).href);

const WIN = { min: 360, s: 420, m: 640, l: 880, gap: 12, gapNarrow: 8, overshoot: 60 };
const VIEWPORTS = { 1440: { width: 1440, height: 900 }, 820: { width: 820, height: 1000 }, 390: { width: 390, height: 844 } };
const near = (a, b, tol = 3) => Math.abs(a - b) <= tol;

// ─── data ───────────────────────────────────────────────────────────────────────────────────────────────────────────
async function data() {
  const admin = await tokenFor('Admin');
  const f = { tag: TAG };
  const general = fin.FUND.general();
  const today = lib.today();
  const account = await fin.createAccount(admin, { nameAr: `KPROOF-SFW خزينة ${TAG}`, fundId: general, opening: 0 });
  const tx = (await must('Admin', 'POST', '/api/finance/incomes', {
    date: today, amount: 125, accountId: account, categoryId: fin.categoryId('DONATIONS'), paymentMethod: null, sourceSupplierId: null,
    sourceText: `KPROOF-SFW متبرع ${TAG}`, reference: null, notes: 'KPROOF-SFW', kitchenId: null, seasonId: null,
  }, [201])).id;
  const entry = (await must('Admin', 'POST', '/api/finance/entries', {
    template: 'Bill', date: today, amount: 75, fundId: general, fromPlace: null, toPlace: null, fromCategoryId: null,
    toCategoryId: fin.categoryId('GENERAL-EXP'), partySupplierId: null, partyText: `KPROOF-SFW مورد ${TAG}`, relatedTransactionId: null,
    sourceEntryId: null, description: 'KPROOF-SFW فاتورة', reason: null, reference: null,
  }, [201])).id;
  const recon = (await must('Admin', 'POST', '/api/finance/reconciliations', { accountId: account, kind: 'CashCount', asOfDate: today, notes: `KPROOF-SFW ${TAG}` }, [201])).id;
  const places = await loanlib.setup(f, admin, 'SFW');
  const product = await loanlib.product(f, admin, { name: 'SFW نوع', amount: 1000, rate: 0, months: 10 });
  const borrower = (await loanlib.borrower(f, admin, { center: places.center, village: places.village, name: 'SFW مستفيد' })).id;
  const loan = await loanlib.registerLoan(admin, { borrowerId: borrower, productId: product, projectId: places.project });
  const vendor = lib.sql1(`select "Id" from sup."Suppliers" where "NameAr" = 'KPROOF-VEN-B'`);
  // The seeded main store (the warehouses list opens on «المخزون الرئيسي»).
  const invWarehouse = lib.sql1(`select "Id" from inv."Warehouses" where "IsActive" and "NameAr" = 'KPROOF-مخزن رئيسي' limit 1`);
  const po = (await must('Admin', 'POST', '/api/inventory/purchase-orders', { warehouseId: invWarehouse, supplierId: vendor, notes: `KPROOF-SFW ${TAG}` }, [201])).id;
  const kitchenWarehouse = (await must('Admin', 'POST', '/api/inventory/warehouses', {
    code: null, nameAr: `KPROOF-SFW مخزن المطبخ ${TAG}`, warehouseType: 'Main', address: null, notes: null,
    categoryId: lib.sql1(`select "Id" from inv."WarehouseCategories" where "IsActive" order by "SortOrder" limit 1`),
  }, [201])).id;
  await must('Admin', 'POST', '/api/kitchen/warehouses', { warehouseId: kitchenWarehouse, makeDefault: false }, [200, 201, 204]);
  const kpo = (await must('Admin', 'POST', '/api/inventory/purchase-orders', { warehouseId: kitchenWarehouse, supplierId: vendor, notes: `KPROOF-SFW ${TAG}` }, [201])).id;
  const supplier = vendor;
  const warehouse = invWarehouse;
  const fund = general;
  const category = fin.categoryId('DONATIONS');
  log(`data: tag ${TAG}`);
  return { account, tx, entry, recon, loan, po, kpo, supplier, warehouse, fund, category };
}

// ─── the kitchen-store reader (no role, one grant; never a shared role user) ──────────────────────────────────────────
async function ensureStoreReader() {
  const admin = await tokenFor('Admin');
  const user = { email: 'kproof.sfwstore@local', nationalId: '29001010199922' };
  let emp = await client.findEmployee(admin, user);
  if (!emp) {
    const departments = await must('Admin', 'GET', '/api/departments');
    const department = departments.find((d) => d.isActive) ?? proof.fail('no active department');
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-SFW', lastNameAr: 'قارئ مخزن المطبخ', nationalId: user.nationalId, departmentId: department.id,
      hireDate: '2026-01-01', notes: 'KPROOF sfw: Kitchen.Store.View only, no role', email: user.email,
    }, [201]);
    emp = await client.findEmployee(admin, user);
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? 'kproof.sfwstore', { grant: !emp.hasSystemAccess });
  const granted = lib.sql1(`select count(*) from hr.user_permission_overrides where "UserId" = '${emp.id}' and "Permission" = 'Kitchen.Store.View' and "IsGranted" and "IsActive"`);
  if (granted === '0') {
    await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, {
      permission: 'Kitchen.Store.View', reason: 'KPROOF sfw: the kitchen-store reader', expiresAt: null }, [200, 204]);
  }
  const roles = await must('Admin', 'GET', `/api/employees/${emp.id}/roles`);
  proof.check('the store reader has no role', roles.length === 0, roles.map((r) => r.name).join(', '));
}

// ─── the windows ────────────────────────────────────────────────────────────────────────────────────────────────────
/** `list` opens the list; `row` the record's row to click (else `button` / `testid`, a form; else the list's own
 * `?open=` deep link); `page` the record's page; `sizeKey` the remembered size it shares. */
function windows(d) {
  return [
    // A loan row opens the loan page (G5-B); the loan window is the list's `?open=` deep link.
    { key: 'loan', firstHeight: 75, list: `/finance/loans?tab=loans&open=${d.loan}`, page: `/finance/loans/${d.loan}` },
    { key: 'po', list: '/inventory/purchase-orders', row: d.po, page: `/inventory/purchase-orders/${d.po}` },
    { key: 'po-kitchen', sizeKey: 'po', firstHeight: 75, list: '/kitchen/supply?tab=purchase-orders', row: d.kpo, page: `/kitchen/supply/purchase-orders/${d.kpo}` },
    { key: 'supplier', list: '/suppliers', row: d.supplier, page: `/suppliers/${d.supplier}` },
    { key: 'warehouse', list: '/inventory/setup?tab=warehouses', row: d.warehouse, page: `/inventory/warehouses/${d.warehouse}` },
    { key: 'tx', list: '/finance/transactions?tab=register', row: d.tx, page: `/finance/transactions/${d.tx}` },
    { key: 'entry', list: '/finance/transactions?tab=entries', row: d.entry, page: `/finance/entries/${d.entry}` },
    { key: 'account', firstHeight: 75, list: '/finance/accounts?tab=accounts', row: d.account, page: `/finance/accounts/${d.account}` },
    { key: 'fund', list: '/settings?s=funds', row: d.fund, page: `/finance/funds/${d.fund}` },
    { key: 'recon', firstHeight: 75, list: '/finance/accounts?tab=reconciliations', row: d.recon, page: `/finance/reconciliations/${d.recon}` },
    { key: 'fin-category', list: '/settings?s=categories', row: d.category, page: null },
    { key: 'entry-form', list: '/finance/transactions?tab=entries', button: 'تسوية جديدة', page: null },
    { key: 'loan-create', firstHeight: 75, list: '/finance/loans?tab=loans&new=1', page: null },
    // The product drawer is its edit form («تعديل»); a new product is the quick-create window (not a record window).
    { key: 'loan-product', list: '/finance/settings?tab=loan-types', button: 'تعديل', page: null },
  ].filter((w) => !ONLY || ONLY.includes(w.key));
}

const win = (page) => page.locator('[data-testid="drawer-window"]');
const grip = (page) => page.locator('[data-testid="drawer-grip"]');

async function settle(page, ms = 350) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(ms);
}

async function openWindow(s, w) {
  const { page } = s;
  await visit(page, w.list);
  if (w.row) {
    const row = page.locator(`[data-row-id="${w.row}"]`).first();
    await row.waitFor({ timeout: 15000 });
    await row.click();
  } else if (w.button) {
    await page.getByRole('button', { name: w.button, exact: true }).first().click();
  } else if (w.testid) {
    await page.locator(`[data-testid="${w.testid}"]`).first().click();
  }
  await win(page).waitFor({ timeout: 15000 });
  await settle(page);
}

async function box(page) {
  return (await win(page).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
}

/** The sidebar's real width (desktop), for «حتى القائمة». */
async function sidebarWidth(page) {
  return page.evaluate(() => Math.round(document.querySelector('app-sidebar')?.getBoundingClientRect().width ?? 0));
}

/** Drags the grip so the window's inner edge lands at `size` (px from the outer edge; phone: dvh), holding at the end
 * so the chip can be read. Returns the chip text seen while dragging. */
async function dragTo(page, mode, size, { shot } = {}) {
  const g = await grip(page).boundingBox();
  const b = await box(page);
  const vp = page.viewportSize();
  const start = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
  const end = mode === 'phone'
    ? { x: start.x, y: b.y + b.height - (size / 100) * vp.height }
    : { x: b.x + size, y: start.y };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 4 });
  await page.mouse.move(end.x, end.y, { steps: 6 });
  const chip = await page.locator('[data-testid="drawer-size-chip"]').textContent().catch(() => null);
  if (shot) await page.screenshot({ path: shot });
  await page.mouse.up();
  await settle(page, 300);
  return (chip ?? '').replace(/\s+/g, ' ').trim();
}

/** Stored seed text (the API's cloud-kproof-data notes «CLOUD-0A test vendor / donor / data»), not UI text. */
const STORED_LATIN = ['test', 'vendor', 'donor', 'data'];

async function clean(s, label, from) {
  const failed = s.net.slice(from).filter((r) => r.status >= 400);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.map((f) => `${f.method} ${f.path} ${f.status}`).join(', '));
  const latin = await latinWords(s.page, 'body', { allow: STORED_LATIN });
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const { scrollWidth, innerWidth } = await s.page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
  proof.check(`${label}: no sideways scroll`, scrollWidth <= innerWidth, `${scrollWidth}/${innerWidth}`);
  await proof.step(s, label);
}

function shotPath(name) {
  return SHOTS ? join(SHOTS, `${name}.png`) : undefined;
}

/** The size each kind of window was left at, per width (a window of the same kind opens at it). */
const remembered = new Map();

// ─── one window at one width ────────────────────────────────────────────────────────────────────────────────────────
async function desktopOrNarrow(s, w, width) {
  const { page } = s;
  const label = `${w.key} @${width}`;
  const from = s.net.length;
  const mode = width > 900 ? 'desktop' : 'narrow';
  await openWindow(s, w);
  const vp = page.viewportSize();
  const sb = mode === 'desktop' ? await sidebarWidth(page) : 0;
  const gap = mode === 'desktop' ? WIN.gap : WIN.gapNarrow;
  const max = vp.width - sb - 2 * gap;
  let b = await box(page);

  // side: at the inline end (the left), the gap on three sides, left of the sidebar.
  proof.check(`${label}: on the left with the gap`, near(b.x, gap, 1) && near(b.y, gap, 1) && near(b.y + b.height, vp.height - gap, 1), JSON.stringify(b));
  if (mode === 'desktop') proof.check(`${label}: left of the sidebar`, b.x + b.width <= vp.width - sb, `right ${b.x + b.width}, sidebar from ${vp.width - sb}`);
  const first = remembered.get(`${w.sizeKey ?? w.key}@${width}`) ?? (mode === 'desktop' ? (w.initial ?? WIN.m) : Math.round(vp.width * 0.6));
  proof.check(`${label}: first size`, near(b.width, Math.min(first, max)), `${b.width} vs ${first}`);
  proof.check(`${label}: «فتح كصفحة» ${w.page ? 'shown' : 'hidden'}`, (await page.locator('[data-testid="drawer-page-link"]').count()) === (w.page ? 1 : 0));
  await clean(s, `${label}: opened`, from);

  // the snaps (desktop: 420, 640, 880, «حتى القائمة»; narrow: 50 %, 75 %, full).
  const snaps = mode === 'desktop'
    ? [WIN.s, WIN.m, WIN.l, max].filter((v, i, a) => v <= max && a.indexOf(v) === i)
    : [Math.round(vp.width * 0.5), Math.round(vp.width * 0.75), max];
  for (const target of snaps) {
    const shot = SHOTS && w.key === 'account' ? shotPath(`sfw-${width}-drag-${target}`) : undefined;
    const chip = await dragTo(page, mode, target + 10, { shot });
    b = await box(page);
    proof.check(`${label}: snaps to ${target}`, near(b.width, target), `${b.width} (chip «${chip}»)`);
    if (SHOTS && w.key === 'account') await page.screenshot({ path: shotPath(`sfw-${width}-${target}`) });
  }
  // the keyboard: ArrowLeft narrows by 40, Home → the smallest snap, End → the largest.
  await grip(page).focus();
  await page.keyboard.press('Home');
  await settle(page, 250);
  const home = (await box(page)).width;
  proof.check(`${label}: Home → the smallest snap`, near(home, snaps[0]), `${home}`);
  await page.keyboard.press('ArrowRight');
  await settle(page, 250);
  proof.check(`${label}: ArrowRight widens by 40`, near((await box(page)).width, snaps[0] + 40), `${(await box(page)).width}`);
  await page.keyboard.press('End');
  await settle(page, 250);
  proof.check(`${label}: End → the largest`, near((await box(page)).width, max), `${(await box(page)).width}`);
  // double-click → 640 (desktop).
  if (mode === 'desktop') {
    await grip(page).dblclick();
    await settle(page, 250);
    proof.check(`${label}: double-click → 640`, near((await box(page)).width, Math.min(WIN.m, max)), `${(await box(page)).width}`);
    await dragTo(page, mode, WIN.l + 5);
  }
  const kept = (await box(page)).width;
  remembered.set(`${w.sizeKey ?? w.key}@${width}`, kept);

  // remembered: reload (a record window comes back through ?open=, a form is opened again).
  await page.reload();
  await settle(page, 500);
  if (!(await win(page).count())) await openWindow(s, w);
  else await win(page).waitFor();
  proof.check(`${label}: size remembered after reload`, near((await box(page)).width, kept), `${(await box(page)).width} vs ${kept}`);

  if (w.page) {
    // past «حتى القائمة» the chip offers the page; releasing there opens it.
    const listUrl = new URL(page.url());
    const chip = await dragTo(page, mode, max + WIN.overshoot + 40, {
      shot: SHOTS && w.key === 'account' ? shotPath(`sfw-${width}-overshoot`) : undefined,
    });
    proof.check(`${label}: chip offers the page past the largest size`, chip.includes('اترك لفتح الصفحة الكاملة'), chip);
    await page.waitForURL((u) => u.pathname === w.page, { timeout: 10000 }).catch(() => {});
    proof.check(`${label}: overshoot opens the page`, new URL(page.url()).pathname === w.page, page.url());
    await page.goBack();
    await settle(page, 500);
    proof.check(`${label}: Back → the list without the window`, new URL(page.url()).pathname === listUrl.pathname && !new URL(page.url()).searchParams.has('open') && (await win(page).count()) === 0, page.url());

    // «فتح كصفحة» (the button).
    await openWindow(s, w);
    await page.locator('[data-testid="drawer-page-link"]').click();
    await page.waitForURL((u) => u.pathname === w.page, { timeout: 10000 }).catch(() => {});
    await page.locator('[data-testid="detail-page"]').waitFor({ timeout: 15000 }).catch(() => {});
    await settle(page, 600);
    proof.check(`${label}: «فتح كصفحة» → the page`, new URL(page.url()).pathname === w.page, page.url());
    const number = ((await page.locator('[data-testid="detail-number"]').textContent().catch(() => '')) ?? '').trim();
    proof.check(`${label}: the page names the record`, number !== '' && number !== '—', number);
    proof.check(`${label}: the page has no window and no grip`, (await win(page).count()) === 0 && (await grip(page).count()) === 0);
    if (SHOTS && width === 1440 && w.key === 'tx') await page.screenshot({ path: shotPath('sfw-1440-page-transaction') });
    await clean(s, `${label}: page`, from);
    await page.goBack();
    await settle(page, 500);
    proof.check(`${label}: Back → the list without the window (button)`, !new URL(page.url()).searchParams.has('open') && (await win(page).count()) === 0, page.url());
    await page.goForward();
    await settle(page, 500);
    proof.check(`${label}: Forward → the page again`, new URL(page.url()).pathname === w.page, page.url());
  } else {
    // no page: the width stops at the largest size and nothing navigates.
    const before = page.url();
    await dragTo(page, mode, max + WIN.overshoot + 60);
    proof.check(`${label}: no page → stops at the largest size`, near((await box(page)).width, max) && page.url() === before, `${(await box(page)).width} vs ${max}`);
    await page.keyboard.press('Escape');
    await settle(page, 300);
    proof.check(`${label}: Escape closes`, (await win(page).count()) === 0);
  }
}

async function phone(s, w) {
  const { page } = s;
  const label = `${w.key} @390`;
  const from = s.net.length;
  await openWindow(s, w);
  const vp = page.viewportSize();
  const heightOf = async () => Math.round(((await box(page)).height / vp.height) * 100);
  let b = await box(page);
  proof.check(`${label}: a bottom sheet`, near(b.x, 0, 1) && near(b.width, vp.width, 1) && near(b.y + b.height, vp.height, 1), JSON.stringify(b));
  const firstHeight = remembered.get(`${w.sizeKey ?? w.key}@390`) ?? w.firstHeight ?? 50;
  proof.check(`${label}: first height`, near(await heightOf(), firstHeight, 2), `${await heightOf()} vs ${firstHeight}`);
  await page.locator('.ams-drawer__heights [data-segment="50"]').click();
  await settle(page, 300);
  proof.check(`${label}: the grip is horizontal`, (await grip(page).getAttribute('aria-orientation')) === 'horizontal');
  if (SHOTS && w.key === 'account') await page.screenshot({ path: shotPath('sfw-390-half') });
  // the segmented control and a tap on the grip.
  await page.locator('.ams-drawer__heights [data-segment="75"]').click();
  await settle(page, 300);
  proof.check(`${label}: «ثلاثة أرباع»`, near(await heightOf(), 75, 2), `${await heightOf()}`);
  if (SHOTS && w.key === 'account') await page.screenshot({ path: shotPath('sfw-390-three-quarters') });
  await grip(page).click();
  await settle(page, 300);
  proof.check(`${label}: a tap toggles back to half`, near(await heightOf(), 50, 2), `${await heightOf()}`);
  await dragTo(page, 'phone', 72);
  proof.check(`${label}: a drag snaps to the nearer height`, near(await heightOf(), 75, 2), `${await heightOf()}`);
  await clean(s, `${label}: opened`, from);
  await page.reload();
  await settle(page, 500);
  if (!(await win(page).count())) await openWindow(s, w);
  proof.check(`${label}: height remembered after reload`, near(await heightOf(), 75, 2), `${await heightOf()}`);
  remembered.set(`${w.sizeKey ?? w.key}@390`, 75);
  // drag to the top: the page (or, with no page, back to a window).
  const before = page.url();
  await dragTo(page, 'phone', 97);
  if (w.page) {
    await page.waitForURL((u) => u.pathname === w.page, { timeout: 10000 }).catch(() => {});
    proof.check(`${label}: drag to the top opens the page`, new URL(page.url()).pathname === w.page, page.url());
    await settle(page, 500);
    await clean(s, `${label}: page`, from);
    await page.goBack();
    await settle(page, 500);
    proof.check(`${label}: Back → the list without the window`, !new URL(page.url()).searchParams.has('open') && (await win(page).count()) === 0, page.url());
  } else {
    proof.check(`${label}: no page → still a window`, page.url() === before && (await win(page).count()) === 1 && (await heightOf()) <= 92, `${await heightOf()}`);
  }
}

// ─── the kitchen-store reader ───────────────────────────────────────────────────────────────────────────────────────
async function storeReader(browser, d) {
  const s = await login(browser, 'SfwStoreReader');
  const from = s.net.length;
  await visit(s.page, '/kitchen/supply?tab=purchase-orders');
  const row = s.page.locator(`[data-row-id="${d.kpo}"]`).first();
  if (await row.count()) {
    await row.click();
    await win(s.page).waitFor({ timeout: 15000 }).catch(() => {});
    proof.check('store reader: no «فتح كصفحة» on the kitchen PO window', (await s.page.locator('[data-testid="drawer-page-link"]').count()) === 0);
    await s.page.keyboard.press('Escape');
  } else {
    log('store reader: the kitchen PO is not in its list (the API lists none for Store.View alone), so there is no window to open - the button rule is unit-tested in po-page.spec.ts; the URL check runs');
  }
  await s.page.goto(`${WEB_URL}/kitchen/supply/purchase-orders/${d.kpo}`);
  await s.page.waitForURL((u) => u.pathname === '/not-authorized', { timeout: 10000 }).catch(() => {});
  await settle(s.page, 500);
  proof.check('store reader: the kitchen PO page → /not-authorized', new URL(s.page.url()).pathname === '/not-authorized', s.page.url());
  const forbidden = s.net.slice(from).filter((r) => r.status === 403 || r.path.includes(`/purchase-orders/${d.kpo}`));
  proof.check('store reader: no 403 and no PO read', forbidden.length === 0, forbidden.map((f) => `${f.method} ${f.path} ${f.status}`).join(', '));
  await s.context.close();
}

// ─── SFW-FIX: an open window across a breakpoint (fix 1), a click on the grip (fix 3) ────────────────────────────────────────────────
async function review(browser, d) {
  const w = windows(d).find((x) => x.key === 'account');
  const s = await login(browser, 'Admin', { viewport: VIEWPORTS[1440] });
  const { page } = s;
  const from = s.net.length;
  try {
    await openWindow(s, w);
    const desktop = Math.round((await box(page)).width);
    // SFW-FIX-1: the window stays open while the screen becomes a phone: the sheet takes the phone's height (the
    // remembered one, else half), never the desktop px read as dvh.
    await page.setViewportSize({ width: 390, height: 844 });
    await settle(page, 400);
    const b = await box(page);
    const height = Math.round((b.height / 844) * 100);
    // A fresh login context: nothing is remembered yet, so the phone's first height.
    const expected = w.firstHeight ?? 50;
    proof.check('fix 1: desktop → phone with the window open: a bottom sheet', near(b.x, 0, 1) && near(b.width, 390, 1), JSON.stringify(b));
    proof.check(`fix 1: the sheet is ${expected} dvh`, near(height, expected, 2), `${height}`);
    proof.check('fix 1: the grip turned horizontal', (await grip(page).getAttribute('aria-orientation')) === 'horizontal');
    await page.setViewportSize(VIEWPORTS[1440]);
    await settle(page, 400);
    proof.check('fix 1: back to desktop: the desktop width again', near((await box(page)).width, desktop), `${(await box(page)).width} vs ${desktop}`);
    await clean(s, 'fix 1: breakpoints', from);

    // SFW-FIX-3: a click on the grip keeps a custom width (680 is within 48 px of 640: the old release snapped it).
    await grip(page).focus();
    await page.keyboard.press('ArrowRight');
    await settle(page, 300);
    const custom = Math.round((await box(page)).width);
    const stored = await page.evaluate(() => localStorage.getItem('ams.win.account'));
    const g = await grip(page).boundingBox();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await settle(page, 300);
    proof.check('fix 3: a click on the grip keeps the custom width', near((await box(page)).width, custom, 1) && near(custom, WIN.m + 40, 1), `${(await box(page)).width} vs ${custom}`);
    proof.check('fix 3: a click saves nothing', (await page.evaluate(() => localStorage.getItem('ams.win.account'))) === stored, String(stored));
    await clean(s, 'fix 3: grip click', from);
  } finally {
    await s.context.close();
  }
}

// ─── run ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const browser = await launch();
try {
  await ensureStoreReader();
  const d = await data();
  for (const width of WIDTHS) {
    const s = await login(browser, 'Admin', { viewport: VIEWPORTS[width], deviceScaleFactor: SHOTS ? 2 : 1 });
    for (const w of windows(d)) {
      try {
        if (width <= 560) await phone(s, w);
        else await desktopOrNarrow(s, w, width);
      } catch (err) {
        proof.fail(`${w.key} @${width}: ${err.message.split('\n')[0]}`);
        await s.page.screenshot({ path: join(OUT, `sfw-${w.key}-${width}.png`) }).catch(() => {});
      }
    }
    await s.context.close();
  }
  if (!ONLY || ONLY.includes('po-kitchen')) await storeReader(browser, d);
  if (!ONLY || ONLY.includes('account')) await review(browser, d);
} catch (err) {
  proof.fail(err.message);
} finally {
  await browser.close();
}
proof.finish();
