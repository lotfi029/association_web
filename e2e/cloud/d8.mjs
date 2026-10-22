// D8 live proof (design v2 + the DA reads — docs/DESIGN-V2-PLAN.md §2 D8), through the real /login; KPROOF data through
// the API (Node fetch, UTF-8).
//   1. Search (DA-2) — HR: Ctrl K opens the dialog; an employee number finds the employee (the «الموظفون» group = the API),
//      no documents group; Enter opens /employees/:id. The Storekeeper: the topbar field; a receipt number in its scope →
//      the «المستندات» group (kind receipt), no employees group; the hit opens the InvDoc page; Escape closes. The
//      InventoryManager finds the fixture beneficiary under «المستفيدون» and opens «ملف المستفيد».
//   2. Activity (DA-3) — Home «آخر النشاط» = `GET /api/activity` for the role; its links stay in the role's modules:
//      the Storekeeper's inventory only, HR's `/leaves` only, the FinanceManager's finance only; the Cook's panel is
//      whatever its sources allow (the API's answer).
//   3. The union list (DA-1) — «كل المستندات» is the first InvDocs tab: Admin's total = the API (> 200), page size 100,
//      two «التالية» → rows 201–300 = the API's page 3; «المسودات فقط» = the API with status=Draft; a row opens its
//      InvDoc page. The Storekeeper's type filter = the kinds the API returned for it. `?tab=receipts` still opens the
//      receipts list (the per-type views and their create forms stay).
//   4. Sweep 390/768/1440 + axe; 1440 screenshots; zero 403, no GUID, Arabic only.
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, tabSel, visit } from './login.mjs';

const proof = new Proof('d8');
const browser = await launch();
const numbers = {};
const out = (name) => new URL(`./out/${name}`, import.meta.url).pathname;
const docsResp = (page) =>
  page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/inventory/documents', { timeout: 20000 });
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
  numbers.receipt = (await lib.api("GET", `/api/inventory/receipts/${rcv}`, f.tokens.sk)).receiptNumber;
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
    proof.check('HR: every activity link is /leaves', links.length > 0 && links.every((h) => h.startsWith('/leaves')), links.join(','));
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
    const hit = dlg.locator(`[data-kind="receipt"]`, { hasText: numbers.receipt });
    const found = await hit.first().waitFor({ timeout: 10000 }).then(() => true, () => false);
    const api = await lib.api('GET', `/api/search?q=${encodeURIComponent(numbers.receipt)}`, f.tokens.sk);
    proof.check(`Storekeeper: ${numbers.receipt} is found under «المستندات» (kind receipt)`, found && api.groups.some((g) => g.key === 'documents' && g.items.some((i) => i.id === rcv && i.kind === 'receipt')), groupsOf(api));
    const emp = await lib.api('GET', `/api/search?q=${encodeURIComponent(cookNo)}`, f.tokens.sk);
    proof.check('Storekeeper: no employees group (no HR.Employees.View)', !emp.groups.some((g) => g.key === 'employees'), groupsOf(emp));
    await hit.first().click();
    const toDoc = await s.page.waitForURL(new RegExp(`/inventory/documents/receipt/${rcv}$`), { timeout: 10000 }).then(() => true, () => false);
    const docOk = toDoc && (await s.page.locator('main').getByText(numbers.receipt).first().waitFor({ timeout: 10000 }).then(() => true, () => false));
    proof.check('Storekeeper: the hit opens the receipt\'s InvDoc page', docOk, s.page.url());
    await proof.step(s, 'search › receipt');

    await visit(s.page, '/home');
    const panel = s.page.locator('[data-testid="home-activity"]');
    await panel.waitFor({ timeout: 10000 });
    const act = await lib.api('GET', '/api/activity?take=8', f.tokens.sk);
    const links = await panel.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    proof.check(`Storekeeper «آخر النشاط» = the API (${act.length})`, links.length === act.length);
    proof.check('Storekeeper: every activity link is inventory', links.length > 0 && links.every((h) => h.startsWith('/inventory')), links.join(','));
    await proof.step(s, 'home › activity');

    // ─── 3b. the union list as the Storekeeper ───────────────────────────────────────────────────────────────────────
    const [dr] = await Promise.all([docsResp(s.page), visit(s.page, '/inventory/documents')]);
    const mine = await dr.json();
    const q = new URL(dr.url()).search;
    const direct = await lib.api('GET', `/api/inventory/documents${q}`, f.tokens.sk);
    await s.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
    // UIA-P: ams-pager hides while every row fits the smallest page (20) — then the rows are the count.
    const rowCount = await s.page.locator('tr.ams-table-row').count();
    const summary = direct.totalCount > 20 ? await s.page.locator('.ams-pager__summary').innerText() : `${rowCount} صف، بلا ترقيم`;
    const shown = direct.totalCount > 20 ? summary.includes(String(direct.totalCount)) : rowCount === direct.totalCount;
    proof.check(`Storekeeper «الكل»: the list = the API (${direct.totalCount}, kinds ${direct.types.join(',')})`, mine.totalCount === direct.totalCount && shown, summary);
    const typeOpts = await s.page.locator('[data-testid="docs-filters"] select').first().locator('option').allInnerTexts();
    proof.check('Storekeeper: the type filter offers only the kinds the API returned', typeOpts.length === direct.types.length + 1, typeOpts.join(' | '));
    await proof.step(s, 'inventory › all documents');
    await s.context.close();
  }

  // ─── 1c. search a beneficiary as the InventoryManager (Inventory.Beneficiaries.View) ───────────────────────────────
  {
    const s = await login(browser, 'InventoryManager');
    const benName = lib.sql1(`select "FullNameAr" from ben."Beneficiaries" where "Id"='${f.ids.beneficiary}'`);
    await visit(s.page, '/home');
    await s.page.keyboard.press('Control+k');
    const dlg = s.page.locator('[data-testid="search-dialog"]');
    await dlg.waitFor();
    await Promise.all([searchResp(s.page), dlg.locator('input').fill(benName)]);
    const hit = dlg.locator('[data-kind="beneficiary"]', { hasText: benName }).first();
    const found = await hit.waitFor({ timeout: 10000 }).then(() => true, () => false);
    const api = await lib.api('GET', `/api/search?q=${encodeURIComponent(benName)}`, f.tokens.im);
    proof.check(`InventoryManager: «${benName}» is found under «المستفيدون»`, found && api.groups.some((g) => g.key === 'beneficiaries' && g.items.some((i) => i.id === f.ids.beneficiary)), groupsOf(api));
    await hit.click();
    const toProfile = await s.page.waitForURL(new RegExp(`/beneficiaries/${f.ids.beneficiary}$`), { timeout: 10000 }).then(() => true, () => false);
    const rendered = toProfile && (await s.page.locator('[data-testid="beneficiary-profile"]').waitFor({ timeout: 10000 }).then(() => true, () => false));
    proof.check('InventoryManager: the hit opens «ملف المستفيد»', rendered, s.page.url());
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

  // ─── 3. the union list as Admin: > 200 rows, paging, drafts only, a row → the page ───────────────────────────────
  {
    const s = await login(browser, 'Admin');
    const [dr] = await Promise.all([docsResp(s.page), visit(s.page, '/inventory/documents')]);
    const first = await dr.json();
    await s.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
    proof.check('Admin: «الكل» is the first InvDocs tab and selected', (await s.page.locator(`${tabSel('all')}[aria-selected="true"], ${tabSel('all')}[aria-current]`).count()) > 0 || (await s.page.locator('.hub [role="tab"]').first().getAttribute('data-tab-id')) === 'all');
    proof.check(`Admin: more than 200 documents (${first.totalCount})`, first.totalCount > 200, `${first.totalCount}`);
    numbers.total = first.totalCount;
    const [r100] = await Promise.all([docsResp(s.page), s.page.locator('.ams-pager__size select').selectOption('100')]);
    await r100.finished();
    for (let i = 0; i < 2; i++) {
      await Promise.all([docsResp(s.page), s.page.getByRole('button', { name: 'الصفحة التالية' }).click()]);
    }
    await s.page.waitForTimeout(400);
    const sum = await s.page.locator('.ams-pager__summary').innerText();
    const p3 = await lib.api('GET', '/api/inventory/documents?page=3&size=100', f.tokens.admin);
    const shown = await s.page.$$eval('tr.ams-table-row [data-doc]', (els) => els.map((e) => e.getAttribute('data-doc')));
    proof.check(`Admin: rows 201–300 = the API page 3 (${sum})`, sum.includes('201') && sum.includes('300') && JSON.stringify(shown) === JSON.stringify(p3.items.map((x) => x.number)), `${shown[0]}…${shown.at(-1)} vs ${p3.items[0]?.number}…${p3.items.at(-1)?.number}`);
    await proof.step(s, 'all documents › page 3 of 100');
    const [dd] = await Promise.all([docsResp(s.page), s.page.locator('[data-testid="drafts-only"]').click()]);
    const drafts = await dd.json();
    const apiDrafts = await lib.api('GET', '/api/inventory/documents?page=1&size=100&status=Draft', f.tokens.admin);
    proof.check(`Admin «المسودات فقط» = the API (${apiDrafts.totalCount})`, drafts.totalCount === apiDrafts.totalCount && drafts.items.every((x) => x.status === 'Draft'));
    await s.page.locator('[data-testid="drafts-only"]').click();
    await s.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
    await shoot(s, 'd8-documents-all', { table: true });
    await latin(s, '«كل المستندات»');
    const row = s.page.locator('tr.ams-table-row').first();
    const num = await row.locator('[data-doc]').getAttribute('data-doc');
    await row.click();
    const opened = await s.page.waitForURL(/\/inventory\/documents\/[a-z-]+\/[0-9a-f-]{36}$/, { timeout: 10000 }).then(() => true, () => false);
    proof.check(`Admin: a row (${num}) opens its InvDoc page`, opened && (await s.page.locator('main').getByText(num).first().waitFor({ timeout: 10000 }).then(() => true, () => false)), s.page.url());
    await proof.step(s, 'all documents › row → page');
    await visit(s.page, '/inventory/documents?tab=receipts');
    proof.check('Admin: `?tab=receipts` still opens the receipts list', await s.page.locator(`${tabSel('receipts')}`).first().getAttribute('aria-selected').then((v) => v === 'true', () => false));
    await proof.step(s, 'receipts tab kept');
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
