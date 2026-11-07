// D2 live proof (design v2: Home, Reports hub, Settings hub — docs/DESIGN-V2-PLAN.md §2 D2, D-9/D-10/D-11, N2), through
// the real /login, KPROOF data made through the API (UTF-8 — Node fetch).
//   1. Home (N2) — every role: greeting, quick actions = the create actions it holds (else its own pages), every block and
//      attention row only with its permission, «آخر النشاط» (D8; hidden before DA), zero 403, no GUID, Arabic only.
//   2. D-10 — HR approves one pending leave and rejects another (with a reason) inline; the API reads Approved / Rejected.
//      FinanceManager approves the Accountant's pending expense inline (Approved); its own pending expense never has an
//      inline «اعتماد» (SelfApproval). A role without the permission never sees the rows.
//   3. Reports — each role sees exactly the modules it holds, each module = its registry (+ R1 / plan / R2 links where
//      held); every report opens; CSV exports per module; the list search filters; R1 opens its list.
//   4. Settings (D-11) — each role sees exactly its sections, grouped by module; each opens with zero 403; a password-
//      policy value saved in the hub equals the API (then restored the same way).
//   5. Responsive 390/768/1440 without horizontal scroll + axe on /home, /reports, /settings; 1440 screenshots.
import { readFileSync } from 'node:fs';
import { chain, finlib, lib } from './chain.mjs';
import { hubTabs, latinWords, launch, log, login, Proof, ROLES, tabSel, tokenClaims, visit } from './login.mjs';
import { IA_PAGES, pageAllowed, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { QUICK_ACTIONS } from '../../src/app/core/nav/quick-actions.ts';

const proof = new Proof('d2');
const browser = await launch();
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const numbers = {};
const table = [];
const out = (name) => new URL(`./out/${name}`, import.meta.url).pathname;

// The three registries, read from their source (the hub reads them unchanged): [{ key, label, permission }]. R2W9: an
// entry may carry its own `permission` (listed only with it) and `noCsv` between `path` and `label`.
const registry = (rel) =>
  [
    ...readFileSync(new URL(`../../src/app/features/${rel}`, import.meta.url), 'utf8').matchAll(
      // INV2-S8: a comment line may sit between `key` and `label` (the adjustments report's note).
      /^ {4}key: '([^']+)',\n(?: {4}\/\/[^\n]*\n)*(?: {4}path: '[^']+',\n)?(?: {4}permission: '([^']+)',\n)?(?: {4}noCsv: true,\n)? {4}label: '([^']+)'/gm,
    ),
  ].map((m) => ({ key: m[1], permission: m[2] ?? null, label: m[3] }));
const REPORTS = {
  inventory: registry('inventory/reports/report-registry.ts'),
  kitchen: registry('kitchen/reports/report-registry.ts'),
  finance: registry('finance/reports/finance-report-registry.ts'),
};
const LINKS = { kitchen: [['r1-production', 'Kitchen.Production.View'], ['r1-plan', 'Kitchen.Plans.View'], ['r2-season', 'Kitchen.Seasons.View']] };
const REPORTS_PAGE = IA_PAGES.find((p) => p.id === 'reports');
const SETTINGS_PAGE = IA_PAGES.find((p) => p.id === 'settings');

async function latin(session, what) {
  const words = await latinWords(session.page, 'main', { allow: ['KPROOF', 'CSV', 'D2'] });
  proof.check(`${session.role}: ${what} is Arabic only`, words.length === 0, words.join(' '));
}

async function sideState(page) {
  await page.locator('.hub--side[data-side-ready]').waitFor({ timeout: 10000 });
  return page.evaluate(() => ({
    groups: [...document.querySelectorAll('.hside__group > span:first-child')].map((e) => e.textContent.trim()),
    items: [...document.querySelectorAll('.hside__item')].map((e) => ({ tab: e.getAttribute('data-tab-id'), report: e.getAttribute('data-report'), section: e.getAttribute('data-section'), link: e.tagName === 'A' })),
    tab: document.querySelector('.hub')?.getAttribute('data-tab-id'),
  }));
}

/** UIA-R: the Reports catalog — section names and cards (a card with «يُفتح من سجله» is a link to another page). */
async function catalogState(page) {
  await page.locator('.hub--catalog[data-catalog-ready]').waitFor({ timeout: 10000 });
  return page.evaluate(() => ({
    groups: [...document.querySelectorAll('.rcat__head')].map((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim()),
    items: [...document.querySelectorAll('.rcat__card')].map((e) => ({ tab: e.getAttribute('data-tab-id'), report: e.getAttribute('data-report'), link: !!e.querySelector('.rcat__badge--link') })),
    tab: document.querySelector('.hub')?.getAttribute('data-tab-id'),
  }));
}

/** A leave for the Cook on a free future day (Admin, for-employee); returns its id. */
async function leaveFor(admin, employeeId, reason) {
  for (let i = 0; i < 12; i++) {
    const day = lib.dayOffset(40 + Math.floor(Math.random() * 280));
    const r = await lib.request('POST', '/api/leaves/requests/for-employee', {
      token: admin,
      body: { employeeId, kind: 'UnpaidVacation', startDate: day, endDate: day, startTime: null, endTime: null, reason },
    });
    if (r.status === 200 || r.status === 201) return r.body?.id ?? r.json?.id ?? r.data?.id;
  }
  throw new Error('no free day for a KPROOF leave');
}

async function leaveStatus(admin, employeeId, id) {
  const page = await lib.api('GET', `/api/leaves/requests?employeeId=${employeeId}&page=0&pageSize=200`, admin);
  return page.items.find((l) => l.id === id)?.status ?? null;
}

try {
  // ─── data ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const f = await chain();
  const fin = await finlib();
  const ff = await fin.financeFixture(f, { scoped: true });
  const admin = f.tokens.admin;
  const cook = f.users.cook.id;
  const leave1 = await leaveFor(admin, cook, `KPROOF-D2 اعتماد من الرئيسية ${f.tag}`);
  const leave2 = await leaveFor(admin, cook, `KPROOF-D2 رفض من الرئيسية ${f.tag}`);
  const acc = ff.tokens.accountant;
  const fm = ff.tokens.financemanager;
  const cash = await fin.createAccount(fm, { nameAr: `KPROOF-D2 خزينة ${f.tag}`, fundId: fin.FUND.general(), opening: 500 });
  const accExp = await fin.expense(acc, { accountId: cash, amount: 12.5 });
  await fin.submit(acc, accExp);
  const fmOwn = await fin.expense(fm, { accountId: cash, amount: 7.25 });
  await fin.submit(fm, fmOwn);
  numbers.accExp = (await fin.txn(fm, accExp)).number;
  numbers.fmOwn = (await fin.txn(fm, fmOwn)).number;
  log(`data ${f.tag}: leaves ${leave1} ${leave2}; pending ${numbers.accExp} (Accountant), ${numbers.fmOwn} (FinanceManager's own)`);

  // ─── 1 + 3 + 4: every role — Home, Reports, Settings ─────────────────────────────────────────────────────────────
  for (const role of Object.keys(ROLES)) {
    const s = await login(browser, role);
    const claims = await tokenClaims(s.page);
    const has = (p) => claims.permissions.includes(p);
    const row = { role, quick: 0, attention: 0, today: '', reports: '-', settings: '-' };

    // Home
    proof.check(`${role}: lands on /home (N2)`, s.landing === '/home', s.landing);
    await s.page.locator('#home-greeting').waitFor({ timeout: 10000 });
    await s.page.waitForLoadState('networkidle');
    await s.page.waitForTimeout(600);
    const greeting = await s.page.locator('#home-greeting').innerText();
    proof.check(`${role}: Home greets «مرحبًا، {name}»`, greeting.startsWith('مرحبًا،') && greeting.length > 8, greeting);
    const quick = await s.page.$$eval('[data-quick-id]', (els) => els.map((e) => e.getAttribute('data-quick-id')));
    const wantQuick = QUICK_ACTIONS.filter((q) => has(q.permission)).map((q) => q.id);
    const ownPages = IA_PAGES.filter((p) => p.id !== 'home' && pageAllowed(p, has)).map((p) => p.id);
    proof.check(`${role}: quick actions = the create actions it holds, else its own pages`, eq(quick, wantQuick.length ? wantQuick : ownPages), quick.join(' '));
    row.quick = quick.length;
    const today = await s.page.$$eval('[data-today-id]', (els) => els.map((e) => e.getAttribute('data-today-id')));
    const todayGate = {
      leave: has('HR.Leaves.View'),
      // INV2-S8: the old per-document drafts are stock-entry drafts and stock-count drafts (two rows).
      drafts: has('Inventory.StockEntries.View') || has('Kitchen.Store.View'),
      draftCounts: has('Inventory.StockCounts.View') || has('Kitchen.Store.View'),
      portions: has('Kitchen.Stock.View'),
      fin: has('Finance.Transactions.Approve'),
    };
    proof.check(`${role}: «اليوم في الجمعية» rows only with their permission`, today.every((id) => todayGate[id]), today.join(',') || 'none');
    if (todayGate.leave || todayGate.portions || todayGate.fin) proof.check(`${role}: its permitted «اليوم» rows are shown`, ['leave', 'portions', 'fin'].every((id) => !todayGate[id] || today.includes(id)), today.join(','));
    row.today = today.join(',') || '—';
    const attention = await s.page.$$eval('[data-attention-id]', (els) => els.map((e) => e.getAttribute('data-attention-id')));
    const allowedKeys = new Set(IA_PAGES.flatMap((p) => p.tabs.filter((t) => tabAllowed(t, has)).flatMap((t) => t.badgeKeys ?? [])));
    const badRows = attention.filter((id) => {
      const [kind, rest] = id.split(':');
      if (kind === 'leave') return !has('HR.Leaves.View');
      if (kind === 'tx') return !has('Finance.Transactions.Approve');
      return !allowedKeys.has(rest);
    });
    proof.check(`${role}: every attention row is one it may see (${attention.length})`, badRows.length === 0, badRows.join(','));
    row.attention = attention.length;
    proof.check(`${role}: «آخر النشاط» (D8, DA-3) on Home`, await s.page.locator('[data-testid="home-activity"]').waitFor({ timeout: 10000 }).then(() => true, () => false));
    await proof.step(s, 'home');
    await latin(s, 'Home');
    const repAllowed = pageAllowed(REPORTS_PAGE, has);
    const setAllowed = pageAllowed(SETTINGS_PAGE, has);
    const navReports = await s.page.locator('[data-nav-id="reports"]').count();
    const navSettings = await s.page.locator('[data-nav-id="settings"]').count();
    proof.check(`${role}: «التقارير» in the nav iff it holds a report module`, (navReports > 0) === repAllowed, `${navReports}`);
    proof.check(`${role}: «الإعدادات» in the nav iff it holds a section (D-11)`, (navSettings > 0) === setAllowed, `${navSettings}`);

    // Reports
    if (repAllowed) {
      await visit(s.page, '/reports');
      const st = await catalogState(s.page);
      const mods = REPORTS_PAGE.tabs.filter((t) => tabAllowed(t, has));
      proof.check(`${role}: Reports groups = its modules`, eq(st.groups, mods.map((t) => t.label)), st.groups.join(' | '));
      for (const t of mods) {
        const want = [...REPORTS[t.id].filter((r) => !r.permission || has(r.permission)).map((r) => r.key), ...(LINKS[t.id] ?? []).filter(([, p]) => has(p) && has('Kitchen.Reports.View')).map(([id]) => id)];
        const got = st.items.filter((i) => i.tab === t.id || (i.link && t.id === 'kitchen' && i.report?.startsWith('r'))).map((i) => i.report);
        proof.check(`${role}: Reports › ${t.label} = its registry (${REPORTS[t.id].length})${t.id === 'kitchen' ? ' + R1/R2 links' : ''}`, eq(got, want), `${got.join(',')} want ${want.join(',')}`);
      }
      proof.check(`${role}: no report of a module it lacks`, st.items.every((i) => i.link || mods.some((t) => t.id === i.tab)));
      await proof.step(s, 'reports');
      row.reports = mods.map((t) => t.id).join(',');
    } else {
      await visit(s.page, '/reports');
      proof.check(`${role}: /reports refused like the old report routes`, s.page.url().includes('/not-authorized') || s.page.url().endsWith('/home'), s.page.url());
    }

    // Settings (D-11)
    if (setAllowed) {
      await visit(s.page, '/settings');
      const st = await sideState(s.page);
      const secs = SETTINGS_PAGE.tabs.filter((t) => tabAllowed(t, has));
      proof.check(`${role}: Settings sections = exactly the ones it holds`, eq(st.items.map((i) => i.section), secs.map((t) => t.id)), st.items.map((i) => i.section).join(','));
      proof.check(`${role}: Settings grouped by module`, eq(st.groups, [...new Set(secs.map((t) => t.group))]), st.groups.join(' | '));
      for (const t of secs) {
        if ((await s.page.locator('.hub').getAttribute('data-tab-id')) !== t.id) {
          await s.page.locator(tabSel(t.id)).first().click();
          await s.page.waitForLoadState('networkidle');
          await s.page.waitForTimeout(300);
        }
        const panel = await s.page.locator('.hub__panel--side > *').count();
        proof.check(`${role}: Settings › ${t.label} opens`, panel > 0 && (await s.page.locator('.hub').getAttribute('data-tab-id')) === t.id);
        await proof.step(s, `settings › ${t.id}`);
      }
      row.settings = secs.map((t) => t.id).join(',');
    }
    table.push(row);
    await s.context.close();
  }

  // ─── 2. D-10 inline actions ──────────────────────────────────────────────────────────────────────────────────────
  const hr = await login(browser, 'HR');
  const hrClaims = await tokenClaims(hr.page);
  await hr.page.locator('#home-greeting').waitFor();
  await hr.page.waitForLoadState('networkidle');
  const r1 = hr.page.locator(`[data-attention-id="leave:${leave1}"]`);
  const r2 = hr.page.locator(`[data-attention-id="leave:${leave2}"]`);
  proof.check('HR: both pending leaves are on Home', (await r1.count()) === 1 && (await r2.count()) === 1);
  if (hrClaims.permissions.includes('HR.Leaves.Approve')) {
    const [res] = await Promise.all([
      hr.page.waitForResponse((r) => r.url().includes(`/api/leaves/requests/${leave1}/approve`)),
      r1.getByRole('button', { name: 'اعتماد', exact: true }).click(),
    ]);
    proof.check('HR: inline «اعتماد» → 204', res.status() === 204, `${res.status()}`);
    await hr.page.waitForTimeout(500);
    proof.check('HR: the approved leave leaves the list', (await r1.count()) === 0);
    proof.check('HR: the API reads the leave Approved', (await leaveStatus(admin, cook, leave1)) === 'Approved', await leaveStatus(admin, cook, leave1));
  } else proof.fail('HR lacks HR.Leaves.Approve — the inline approve could not be proved');
  if (hrClaims.permissions.includes('HR.Leaves.Reject')) {
    await r2.getByRole('button', { name: 'رفض', exact: true }).click();
    const dialog = hr.page.getByRole('dialog');
    await dialog.locator('textarea').fill(`KPROOF-D2 سبب الرفض ${f.tag}`);
    const [res] = await Promise.all([
      hr.page.waitForResponse((r) => r.url().includes(`/api/leaves/requests/${leave2}/reject`)),
      dialog.getByRole('button', { name: 'رفض', exact: true }).click(),
    ]);
    proof.check('HR: inline «رفض» with a reason → 204', res.status() === 204, `${res.status()}`);
    await hr.page.waitForTimeout(500);
    proof.check('HR: the API reads the leave Rejected', (await leaveStatus(admin, cook, leave2)) === 'Rejected', await leaveStatus(admin, cook, leave2));
  }
  await proof.step(hr, 'home inline leave decisions');
  await hr.context.close();

  const sk = await login(browser, 'Storekeeper');
  await sk.page.locator('#home-greeting').waitFor();
  await sk.page.waitForLoadState('networkidle');
  proof.check('Storekeeper: no leave and no finance row on Home', (await sk.page.locator('[data-attention-id^="leave:"], [data-attention-id^="tx:"]').count()) === 0);
  await sk.context.close();

  const fmS = await login(browser, 'FinanceManager');
  await fmS.page.locator('#home-greeting').waitFor();
  await fmS.page.waitForLoadState('networkidle');
  await fmS.page.waitForTimeout(500);
  const own = fmS.page.locator(`[data-attention-id="tx:${fmOwn}"]`);
  const other = fmS.page.locator(`[data-attention-id="tx:${accExp}"]`);
  if (await own.count()) {
    proof.check(`FinanceManager: its own ${numbers.fmOwn} has no inline «اعتماد» (SelfApproval)`, (await own.locator('button').count()) === 0 && (await own.getByRole('link', { name: 'فتح' }).count()) === 1);
    numbers.ownRow = 'shown, no inline approve';
  } else {
    numbers.ownRow = 'excluded by the API (RequireDifferentApprover)';
    proof.check(`FinanceManager: its own ${numbers.fmOwn} is not offered inline`, true, numbers.ownRow);
  }
  proof.check(`FinanceManager: the Accountant's ${numbers.accExp} is on Home with «اعتماد»`, (await other.getByRole('button', { name: 'اعتماد', exact: true }).count()) === 1);
  const [txRes] = await Promise.all([
    fmS.page.waitForResponse((r) => r.url().includes(`/api/finance/transactions/${accExp}/approve`)),
    other.getByRole('button', { name: 'اعتماد', exact: true }).click(),
  ]);
  proof.check('FinanceManager: inline «اعتماد» succeeds', txRes.status() < 300, `${txRes.status()}`);
  await fmS.page.waitForTimeout(500);
  proof.check(`FinanceManager: ${numbers.accExp} reads Approved`, (await fin.txn(fm, accExp)).status === 'Approved');
  await proof.step(fmS, 'home inline finance approve');
  await fmS.context.close();

  // ─── 3. reports: every report opens (Admin); CSV per module; search; R1 link ──────────────────────────────────────
  const adm = await login(browser, 'Admin');
  for (const [m, list] of Object.entries(REPORTS)) {
    for (const r of list) {
      await visit(adm.page, `/reports?m=${m}&r=${r.key}`);
      // UIA-R: the report opens full width in the report shell (its h2 + breadcrumb), even when a required filter is
      // still to be chosen (the filters show, the view after).
      const ok = await adm.page.locator('.hub--report [data-testid="report-filters"]').waitFor({ timeout: 10000 }).then(
        async () => (await adm.page.locator('.hub--report h2').innerText()).includes(r.label),
        () => false,
      );
      const current = (await adm.page.locator('.rshell__crumbs [aria-current="page"]').innerText().catch(() => '')).trim();
      proof.check(`Reports › ${m} › «${r.label}» opens and is the breadcrumb's current item`, ok && current === r.label, `${current}`);
      await proof.step(adm, `report ${m}/${r.key}`);
    }
  }
  for (const [m, key, sel] of [
    ['inventory', 'current-stock', 'button:has-text("تصدير CSV")'],
    ['kitchen', 'stock', 'button:has-text("تصدير CSV")'],
    ['finance', 'fund', '[data-testid="report-csv"]'],
  ]) {
    await visit(adm.page, `/reports?m=${m}&r=${key}`);
    await adm.page.waitForTimeout(800);
    const dl = await Promise.all([adm.page.waitForEvent('download', { timeout: 30000 }), adm.page.locator(sel).first().click()]).then(([d]) => d, () => null);
    const name = dl?.suggestedFilename() ?? '';
    let arabic = false;
    if (dl) {
      const path = await dl.path();
      arabic = /[؀-ۿ]/.test(readFileSync(path, 'utf8'));
    }
    proof.check(`Reports › ${m} › ${key}: CSV exports as before (UTF-8 Arabic)`, !!dl && arabic, name);
  }
  await visit(adm.page, '/reports');
  await adm.page.locator('.hub--catalog[data-catalog-ready]').waitFor();
  await adm.page.locator('[data-testid="report-search"]').fill('حركة');
  await adm.page.waitForTimeout(200);
  // UIA-R: the catalog searches the name and the description.
  const hits = await adm.page.$$eval('.rcat__card', (els) => els.map((e) => e.textContent.trim()));
  proof.check('Reports: the catalog search filters («حركة»)', hits.length > 0 && hits.every((h) => h.includes('حركة')), hits.join(' | '));
  await adm.page.screenshot({ path: out('d2-reports-search-1440.png') });

  // R1 from the hub (KitchenManager)
  const km = await login(browser, 'KitchenManager');
  await visit(km.page, '/reports?m=kitchen');
  await km.page.locator('.hub--catalog[data-catalog-ready]').waitFor();
  const kmLinks = await km.page.$$eval('.rcat__card:has(.rcat__badge--link)', (els) => els.map((e) => e.getAttribute('data-report')));
  proof.check('KitchenManager: R1 / plan / R2 listed under «المطبخ» (D-4)', eq(kmLinks, ['r1-production', 'r1-plan', 'r2-season']), kmLinks.join(','));
  await km.page.locator('a[data-report="r1-production"]').click();
  await km.page.waitForURL(/\/kitchen\/production\?tab=orders/);
  proof.check('KitchenManager: R1 opens «أوامر الإنتاج»', true, new URL(km.page.url()).pathname + new URL(km.page.url()).search);
  await proof.step(km, 'R1 link');
  await km.context.close();

  // ─── 4. a setting saved in the hub = the API (password policy history count, restored) ───────────────────────────
  const policy = await lib.api('GET', '/api/policy/password', admin);
  const h0 = policy.historyCount;
  const h1 = h0 < 24 ? h0 + 1 : h0 - 1;
  for (const value of [h1, h0]) {
    await visit(adm.page, '/settings?s=password');
    const field = adm.page.getByLabel('عدد كلمات المرور المحفوظة في السجل (0-24)');
    await field.waitFor();
    await field.fill(String(value));
    const [put] = await Promise.all([
      adm.page.waitForResponse((r) => r.url().endsWith('/api/policy/password') && r.request().method() === 'PUT'),
      adm.page.locator('.hub__panel--side').getByRole('button', { name: 'حفظ', exact: true }).click(),
    ]);
    const now = await lib.api('GET', '/api/policy/password', admin);
    proof.check(`Settings › كلمة المرور: history ${value} saved in the hub = the API`, put.status() === 204 && now.historyCount === value, `${put.status()} → ${now.historyCount}`);
  }
  numbers.policy = `historyCount ${h0} → ${h1} → ${h0}`;
  await proof.step(adm, 'settings save');

  // ─── 5. responsive + axe + screenshots ───────────────────────────────────────────────────────────────────────────
  for (const [path, name, opts] of [
    ['/home', 'd2-home', {}],
    ['/reports?m=inventory&r=current-stock', 'd2-reports', { table: true }],
    ['/settings?s=warehouses', 'd2-settings', {}],
  ]) {
    await visit(adm.page, path);
    await adm.page.waitForTimeout(800);
    await adm.page.screenshot({ path: out(`${name}-1440.png`), fullPage: true });
    await proof.axe(adm, name);
    await proof.sweep(adm, name, opts);
  }
  await adm.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  console.table(table);
  log(`numbers ${JSON.stringify(numbers)}`);
  proof.rows.push({ table, numbers });
  proof.finish();
}
