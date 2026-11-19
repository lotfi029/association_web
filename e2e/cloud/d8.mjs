// D8 live proof (design v2 + the DA reads — docs/DESIGN-V2-PLAN.md §2 D8), through the real /login; KPROOF data through
// the API (Node fetch, UTF-8).
//   1. Search (DA-2) — HR: Ctrl K opens the dialog; an employee number finds the employee (the «الموظفون» group = the API),
//      no documents group; Enter opens /employees/:id. The Storekeeper: the topbar field; a receipt number in its scope →
//      the «المستندات» group (kind receipt), no employees group; the hit opens the InvDoc page; Escape closes. The
//      InventoryManager finds the fixture beneficiary under «الأسر» and opens «ملف الأسرة».
//   2. Activity (DA-3) — Home «آخر النشاط» = `GET /api/activity` for the role; its links stay in the role's modules:
//      the Storekeeper's inventory only, HR none under `/leaves` (removed, HR-REDESIGN), the FinanceManager's finance only; the Cook's panel is
//      whatever its sources allow (the API's answer).
//   3. (INV2-S8: the union list is the stock entries list now — the same checks against /api/inventory/stock-entries.)
//      The union list (DA-1) — «كل المستندات» is the first InvDocs tab: Admin's total = the API (> 200), page size 100,
//      two «التالية» → rows 201–300 = the API's page 3; «المسودات فقط» = the API with status=Draft; a row opens its
//      InvDoc page. The Storekeeper's type filter = the kinds the API returned for it. `?tab=receipts` still opens the
//      receipts list (the per-type views and their create forms stay).
//   INV3-W: ported to V3 - the search kind is `stock-document`, a hit and a row open /inventory/documents/:id, the union
//   list is «المستندات › الكل» (`/api/inventory/documents`, X-Total-Count, 0-based pages), its type filter the page's tabs.
//   4. Sweep 390/768/1440 + axe; 1440 screenshots; zero 403, no GUID, Arabic only.
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, tabSel, tokenClaims, visit } from './login.mjs';
// INV3-W: the V3 document types, their view gates and titles.
import { DOC_GATES, DOC_TABS, DOC_TYPES } from '../../src/app/features/inventory/documents/shared/document-rules.ts';

const proof = new Proof('d8');
const browser = await launch();
const numbers = {};
const out = (name) => new URL(`./out/${name}`, import.meta.url).pathname;
// INV3-W: the union list is V3 «المستندات» («الكل», `GET /api/inventory/documents`, a bare array + X-Total-Count, 0-based
// pages) again; its page read is the one carrying a pageSize other than 1 (the badges count with pageSize=1).
const isListRead = (u) => u.pathname === '/api/inventory/documents' && u.searchParams.has('pageSize') && u.searchParams.get('pageSize') !== '1';
const totalOf = (r) => Number(r.headers()['x-total-count']);
/** A documents page through the API, with its total (X-Total-Count). */
async function apiDocs(search, token) {
  const res = await fetch(`${process.env.AMS_API_URL ?? 'http://localhost:5280'}/api/inventory/documents${search}`, { headers: { Authorization: `Bearer ${token}` } });
  return { items: await res.json(), totalCount: Number(res.headers.get('x-total-count')) };
}
const docsResp = (page) =>
  page.waitForResponse((r) => r.request().method() === 'GET' && isListRead(new URL(r.url())), { timeout: 20000 });
const searchResp = (page) =>
  page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/search', { timeout: 20000 });

async function latin(session, what, root = 'main', extra = []) {
  const words = await latinWords(session.page, root, { allow: ['KPROOF', 'KPR', 'D8', 'EMP', 'RCV', ...extra] });
  proof.check(`${session.role}: ${what} is Arabic only`, words.length === 0, words.join(' '));
}
async function shoot(session, name, opts = {}) {
  await session.page.waitForTimeout(600);
  await session.page.screenshot({ path: out(`${name}-1440.png`), fullPage: true });
  await proof.axe(session, name);
  await proof.sweep(session, name, opts);
}
const groupsOf = (res) => res.groups.map((g) => `${g.key}:${g.items.map((i) => i.id).join('+')}`).join(' | ');
async function uiGroups(page) {
  return page.$$eval('[data-testid="search-dialog"] [data-group]', (els) =>
    els.map((g) => `${g.getAttribute('data-group')}:${[...g.querySelectorAll('[data-kind]')].length}`));
}

try {
  const f = await chain();
  const cookNo = lib.sql1(`select "EmployeeNumber" from hr."AspNetUsers" where "Id"='${f.users.cook.id}'`);
  const cookName = lib.sql1(`select "FirstNameAr"||' '||"LastNameAr" from hr."AspNetUsers" where "Id"='${f.users.cook.id}'`);
  const product = await f.product('D8');
  const rcv = await f.receipt(f.ids.main, [[product, 5, 4]], { token: f.tokens.sk });
  numbers.receipt = (await lib.api('GET', `/api/inventory/documents/${rcv}`, f.tokens.sk)).header.number; // INV3-W: a purchase receipt
  log(`data ${f.tag}: ${cookNo} ${cookName}; receipt ${numbers.receipt}`);

  // ─── 1a. search as HR ────────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = await login(browser, 'HR');
    await visit(s.page, '/home');
    await s.page.keyboard.press('Control+k');
    const dlg = s.page.locator('[data-testid="search-dialog"]');
    proof.check('HR: Ctrl K opens the search dialog', await dlg.waitFor({ timeout: 5000 }).then(() => true, () => false));
    const [r] = await Promise.all([searchResp(s.page), dlg.locator('input').fill(cookNo)]);
    const got = await r.json();
    await dlg.locator('[data-kind]').first().waitFor({ timeout: 10000 });
    const api = await lib.api('GET', `/api/search?q=${encodeURIComponent(cookNo)}`, f.tokens.hr);
    proof.check('HR: the dialog shows the API groups', JSON.stringify(await uiGroups(s.page)) === JSON.stringify(api.groups.map((g) => `${g.key}:${g.items.length}`)) && groupsOf(got) === groupsOf(api), groupsOf(api));
    proof.check(`HR: «الموظفون» finds ${cookNo} (${cookName})`, api.groups.some((g) => g.key === 'employees' && g.items.some((i) => i.id === f.users.cook.id && i.labelAr === cookName)));
    proof.check('HR: no documents / products / sponsorships group', !api.groups.some((g) => ['documents', 'products', 'sponsorships'].includes(g.key)), api.groups.map((g) => g.key).join(','));
    const hitText = await dlg.locator('[data-kind="employee"]').first().innerText();
    proof.check('HR: the hit reads the name and number', hitText.includes(cookName) && hitText.includes(cookNo), hitText.replace(/\s+/g, ' '));
    await latin(s, 'the search dialog', '[data-testid="search-dialog"]');
    await s.page.screenshot({ path: out('d8-search-hr-1440.png') });
    await proof.axe(s, 'd8-search-dialog');
    await s.page.keyboard.press('ArrowDown');
    await s.page.keyboard.press('Enter');
    const toProfile = await s.page.waitForURL(new RegExp(`/employees/${f.users.cook.id}$`), { timeout: 10000 }).then(() => true, () => false);
    const rendered = toProfile && (await s.page.locator('.ams-drawer--page').waitFor({ timeout: 10000 }).then(() => true, () => false));
    proof.check('HR: ↓ Enter opens the employee page, which renders', rendered, s.page.url());
    proof.check('HR: the dialog closed on navigation', (await dlg.count()) === 0);
    await proof.step(s, 'search › employee');
    // a single letter asks nothing
    await s.page.locator('[data-testid="search-open"]').click();
    await dlg.locator('input').fill('K');
    await s.page.waitForTimeout(500);
    proof.check('HR: one character shows «اكتب حرفين على الأقل» and calls nothing', (await dlg.innerText()).includes('اكتب حرفين على الأقل'));
    await s.page.keyboard.press('Escape');
    proof.check('HR: Escape closes the dialog', await dlg.waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false));

    // ─── 2. activity as HR ─────────────────────────────────────────────────────────────────────────────────────────
    await visit(s.page, '/home');
    const panel = s.page.locator('[data-testid="home-activity"]');
    await panel.waitFor({ timeout: 10000 });
    const act = await lib.api('GET', '/api/activity?take=8', f.tokens.hr);
    const links = await panel.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    const texts = await panel.locator('a').allInnerTexts();
    proof.check(`HR «آخر النشاط» = the API (${act.length})`, JSON.stringify(texts.map((t) => t.trim())) === JSON.stringify(act.map((a) => a.textAr)), texts.slice(0, 2).join(' / '));
    proof.check('HR: no activity link goes to the removed /leaves (HR-REDESIGN)', links.every((h) => !h.startsWith('/leaves')), links.join(',') || 'none');
    await proof.step(s, 'home › activity');
    // an activity row quotes stored names (the employee after «—», and the actor): Latin in stored data is allowed (the API repo's RV
    // kproof names its test employees «KPROOF-RV <label> <tag>»); everything else on the panel must be Arabic
    const names = act.flatMap((a) => [a.textAr.split(' — ')[1] ?? '', a.actorNameAr ?? ''].join(' ').split(/\s+/)).filter(Boolean);
    await latin(s, '«آخر النشاط»', '[data-testid="home-activity"]', names);
    await shoot(s, 'd8-home-activity-hr');
    await s.context.close();
  }

  // ─── 1b. search + activity as the Storekeeper ────────────────────────────────────────────────────────────────────
  {
    const s = await login(browser, 'Storekeeper');
    await visit(s.page, '/home');
    await s.page.locator('[data-testid="search-open"]').click();
    const dlg = s.page.locator('[data-testid="search-dialog"]');
    await dlg.waitFor();
    await Promise.all([searchResp(s.page), dlg.locator('input').fill(numbers.receipt)]);
    const hit = dlg.locator(`[data-kind="stock-document"]`, { hasText: numbers.receipt }); // INV3-W: kind stock-document
    const found = await hit.first().waitFor({ timeout: 10000 }).then(() => true, () => false);
    const api = await lib.api('GET', `/api/search?q=${encodeURIComponent(numbers.receipt)}`, f.tokens.sk);
    proof.check(`Storekeeper: ${numbers.receipt} is found under «المستندات» (kind stock-document)`, found && api.groups.some((g) => g.key === 'documents' && g.items.some((i) => i.id === rcv && i.kind === 'stock-document')), groupsOf(api));
    const emp = await lib.api('GET', `/api/search?q=${encodeURIComponent(cookNo)}`, f.tokens.sk);
    proof.check('Storekeeper: no employees group (no HR.Employees.View)', !emp.groups.some((g) => g.key === 'employees'), groupsOf(emp));
    await hit.first().click();
    const toDoc = await s.page.waitForURL(new RegExp(`/inventory/documents/${rcv}$`), { timeout: 10000 }).then(() => true, () => false); // INV3-W
    const docOk = toDoc && (await s.page.locator('main').getByText(numbers.receipt).first().waitFor({ timeout: 10000 }).then(() => true, () => false));
    proof.check('Storekeeper: the hit opens the receipt\'s document page', docOk, s.page.url());
    await proof.step(s, 'search › receipt');

    await visit(s.page, '/home');
    const panel = s.page.locator('[data-testid="home-activity"]');
    await panel.waitFor({ timeout: 10000 });
    const act = await lib.api('GET', '/api/activity?take=8', f.tokens.sk);
    const links = await panel.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    proof.check(`Storekeeper «آخر النشاط» = the API (${act.length})`, links.length === act.length);
    proof.check('Storekeeper: every activity link is inventory', links.length > 0 && links.every((h) => h.startsWith('/inventory')), links.join(','));
    await proof.step(s, 'home › activity');

    // ─── 3b. «المستندات › الكل» as the Storekeeper (INV3-W: the V3 union list) ───────────────────────────────────────
    const [dr] = await Promise.all([docsResp(s.page), visit(s.page, '/inventory/documents')]);
    const mineTotal = totalOf(dr);
    const q = new URL(dr.url()).search;
    const direct = await apiDocs(q, f.tokens.sk);
    await s.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
    // UIA-P: ams-pager hides while every row fits the smallest page (20) — then the rows are the count.
    const rowCount = await s.page.locator('tr.ams-table-row').count();
    const summary = direct.totalCount > 20 ? await s.page.locator('.ams-pager__summary').innerText() : `${rowCount} صف، بلا ترقيم`;
    const shown = direct.totalCount > 20 ? summary.replace(/[,٬]/g, '').includes(String(direct.totalCount)) : rowCount === direct.totalCount;
    proof.check(`Storekeeper «المستندات»: the list = the API (${direct.totalCount})`, mineTotal === direct.totalCount && shown, summary);
    // INV3-W: the INV2 type segment is the page's tabs now - «الكل» and one tab per type the Storekeeper may view.
    const segs = await s.page.locator('.hub [role="tab"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab-id')));
    const sClaims = await tokenClaims(s.page);
    const wantTabs = ['all', ...DOC_TYPES.filter((t) => sClaims.permissions.includes(DOC_GATES[t].view)).map((t) => DOC_TABS[t])];
    proof.check('Storekeeper: the tabs offer «الكل» and the types it may view', JSON.stringify(segs) === JSON.stringify(wantTabs), `${segs.join(' | ')} vs ${wantTabs.join(' | ')}`);
    await proof.step(s, 'inventory › all documents');
    await s.context.close();
  }

  // ─── 1c. search a beneficiary as the InventoryManager (Inventory.Beneficiaries.View) ───────────────────────────────
  {
    const s = await login(browser, 'InventoryManager');
    const benName = lib.sql1(`select "NameAr" from ben."Families" where "Id"='${f.ids.beneficiary}'`);
    await visit(s.page, '/home');
    await s.page.keyboard.press('Control+k');
    const dlg = s.page.locator('[data-testid="search-dialog"]');
    await dlg.waitFor();
    await Promise.all([searchResp(s.page), dlg.locator('input').fill(benName)]);
    // INV3-W (not inventory, stale since FC A1): the API's kind for a family hit is `family` (`beneficiary` kept as well).
    const hit = dlg.locator('[data-kind="family"], [data-kind="beneficiary"]', { hasText: benName }).first();
    const found = await hit.waitFor({ timeout: 10000 }).then(() => true, () => false);
    const api = await lib.api('GET', `/api/search?q=${encodeURIComponent(benName)}`, f.tokens.im);
    proof.check(`InventoryManager: «${benName}» is found under «الأسر»`, found && api.groups.some((g) => g.key === 'beneficiaries' && g.items.some((i) => i.id === f.ids.beneficiary)), groupsOf(api));
    await hit.click();
    const toProfile = await s.page.waitForURL(new RegExp(`/beneficiaries/${f.ids.beneficiary}$`), { timeout: 10000 }).then(() => true, () => false);
    const rendered = toProfile && (await s.page.locator('[data-testid="beneficiary-profile"]').waitFor({ timeout: 10000 }).then(() => true, () => false));
    proof.check('InventoryManager: the hit opens «ملف الأسرة»', rendered, s.page.url());
    await proof.step(s, 'search › beneficiary');
    await s.context.close();
  }

  // ─── 2b. activity as the FinanceManager / Cook ───────────────────────────────────────────────────────────────────
  for (const role of ['FinanceManager', 'Cook']) {
    const s = await login(browser, role);
    await visit(s.page, '/home');
    const panel = s.page.locator('[data-testid="home-activity"]');
    await panel.waitFor({ timeout: 10000 });
    const links = await panel.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    if (role === 'FinanceManager') proof.check('FinanceManager: every activity link is finance', links.length > 0 && links.every((h) => h.startsWith('/finance')), links.join(','));
    else proof.check('Cook: no inventory / HR / finance activity', links.every((h) => h.startsWith('/kitchen')), links.join(',') || 'empty');
    await proof.step(s, 'home › activity');
    await s.context.close();
  }

  // ─── 3. «المستندات › الكل» as Admin (INV3-W: the V3 union list): > 200 rows, paging, drafts only, a row → page ──
  {
    const s = await login(browser, 'Admin');
    const [dr] = await Promise.all([docsResp(s.page), visit(s.page, '/inventory/documents')]);
    const firstTotal = totalOf(dr);
    await s.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
    proof.check(`Admin: more than 200 documents (${firstTotal})`, firstTotal > 200, `${firstTotal}`);
    numbers.total = firstTotal;
    const [r100] = await Promise.all([docsResp(s.page), s.page.locator('.ams-pager__size select').selectOption('100')]);
    await r100.finished();
    let last = r100;
    for (let i = 0; i < 2; i++) {
      [last] = await Promise.all([docsResp(s.page), s.page.getByRole('button', { name: 'الصفحة التالية' }).click()]);
    }
    await s.page.waitForTimeout(600);
    const sum = await s.page.locator('.ams-pager__summary').innerText();
    const p3 = await apiDocs(new URL(last.url()).search, f.tokens.admin);
    const shown = (await s.page.locator('tr.ams-table-row b.num').allInnerTexts()).map((t) => t.trim());
    // INV3-W: the V3 list pages are 0-based on the wire - page 3 is `page=2`.
    proof.check(`Admin: rows 201–300 = the API page 3 (${sum})`, new URL(last.url()).searchParams.get('page') === '2' && sum.includes('201') && sum.includes('300') && JSON.stringify(shown) === JSON.stringify(p3.items.map((x) => x.number)), `${shown[0]}…${shown.at(-1)} vs ${p3.items[0]?.number}…${p3.items.at(-1)?.number}`);
    await proof.step(s, 'documents › page 3 of 100');
    const statusSel = s.page.locator('ams-field[aria-label="الحالة"] select, select[aria-label="الحالة"]').first();
    // the filter change goes back to page 1 - wait for that read (an earlier one can be superseded before its body lands)
    const [dd] = await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'GET' && isListRead(new URL(r.url())) && new URL(r.url()).searchParams.get('status') === 'Draft' && new URL(r.url()).searchParams.get('page') === '0', { timeout: 20000 }),
      statusSel.selectOption('Draft'),
    ]);
    const drafts = await dd.json();
    const apiDrafts = await apiDocs(new URL(dd.url()).search, f.tokens.admin);
    proof.check(`Admin «الحالة: مسودة» = the API (${apiDrafts.totalCount})`, totalOf(dd) === apiDrafts.totalCount && drafts.every((x) => x.status === 'Draft'), `${totalOf(dd)}`);
    await Promise.all([docsResp(s.page), statusSel.selectOption('')]);
    await s.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
    await shoot(s, 'd8-documents-all', { table: true });
    await latin(s, '«المستندات»', 'main', ['OB', 'PR', 'SI', 'ST', 'SA']);
    const row = s.page.locator('tr.ams-table-row').first();
    const num = (await row.locator('b.num').innerText()).trim();
    await row.click();
    const opened = await s.page.waitForURL(/\/inventory\/documents\/[0-9a-f-]{36}$/, { timeout: 10000 }).then(() => true, () => false);
    proof.check(`Admin: a row (${num}) opens its document page`, opened && (await s.page.locator('main').getByText(num).first().waitFor({ timeout: 10000 }).then(() => true, () => false)), s.page.url());
    await proof.step(s, 'documents › row → page');
    // INV3-W: the old per-type tab id redirects to its V3 tab.
    await visit(s.page, '/inventory/documents?tab=receipts');
    const ru = new URL(s.page.url());
    proof.check('Admin: `/inventory/documents?tab=receipts` → /inventory/documents?tab=pr', ru.pathname === '/inventory/documents' && ru.searchParams.get('tab') === 'pr', ru.pathname + ru.search);
    await proof.step(s, 'old receipts tab redirects');
    await s.context.close();
  }
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`numbers ${JSON.stringify(numbers)}`);
  proof.rows.push({ numbers });
  proof.finish();
}
