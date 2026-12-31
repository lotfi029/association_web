// The waiting work's live proof (association_docs#72, #82, #304): the menu and the cards of «الرئيسية» count the work that waits by the API's own
// lists (waitlib.mjs), as Admin and as the storekeeper, through the real /login. The bell counts notifications: ntf.mjs, ntf-walk.mjs.
//   1. The API's total = the sum of the menu's pages = the sum of its modules = the count on «الرئيسية» = the number in its greeting = the sum
//      on its cards. A card shows two kinds of work at most, one where the window has no room for two: there must be exactly as many kinds
//      behind «الكل (n)» as no card has in sight. Each page of the menu has the count of its own work.
//   2. A count the role may not read is never requested (and nothing answers 403).
//   3. Each kind of work has its page and tab, and the tab says how much.
//   4. The collapsed menu's list closes on Escape and on a click outside; focus goes back to its module.
//   5. Collapsed, a module with waiting work says how much in its name.
//   6. With nothing waiting (the counts answered as zero in the browser) no count or mark is left in the menu, and «الرئيسية» and every
//      card say that nothing waits. The cards themselves: home-cards.mjs.
//   7. HR, who may read none of the counts: the two are empty together, with nothing answered in the browser's place.
//   8. A phone at 360px: the bottom bar says the menu's module names, whole, at 12px or more, with no sideways scroll; the
//      scope's «إعادة المحاولة» is at least 44px.
//   9. A count that fails (answered 500 in the browser): «الرئيسية» does not say that nothing waits, the module's card says that it failed, and
//      its «إعادة المحاولة» (at least 44px on a phone) brings the count back.
// Data: something must wait for the two roles. A role with no draft document gets one KPROOF- internal stock issue, left as a
// draft (BR-007); otherwise nothing is written.
//   node e2e/cloud/waiting.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { IA_GROUPS, IA_PAGES, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { draftIssue, must } from './api.mjs';
import { launch, log, login, Proof, settled, tokenClaims, visit } from './login.mjs';
import { greeting, greets, menuTotals, sumOf, waitingRows } from './waitlib.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('waiting');

/** Counts read from an address nothing else on «الرئيسية» reads, with the permission each needs. */
const GUARDED = [
  ['/api/finance/transactions', 'Finance.Transactions.View'],
  ['/api/finance/loans/dashboard', 'Finance.Loans.View'],
  ['/api/inventory/purchase-orders', 'Inventory.PurchaseOrders.View'],
  ['/api/kitchen/transfers', 'Kitchen.Deliveries.View'],
  ['/api/kitchen/production-lines', 'Kitchen.Production.View'],
];

/** The work on the cards: their rows in sight (the frame hides those the window has no room for, `ams-page-frame`), and how many kinds «الكل» says. */
const onCards = (page) =>
  page.evaluate(() => ({
    rows: [...document.querySelectorAll('[data-home-card] [data-work]')].filter((a) => a.checkVisibility()).map((a) => ({ key: a.getAttribute('data-work'), count: Number(a.querySelector('.num').textContent.replace(/,/g, '').trim()) })),
    more: [...document.querySelectorAll('[data-testid="home-card-all"]')].reduce((n, e) => n + Number(e.textContent.match(/\((\d+)\)/)[1]), 0),
  }));
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/waiting-${s.role}-${name}.png` }) : null);

/** Something waits for the role: a draft document of its own when there is none it can see. */
async function seed(role) {
  const drafts = await must(role, 'GET', '/api/inventory/documents?status=Draft&page=0&pageSize=1');
  if (drafts.length) return log(`${role}: a draft document waits already, nothing added`);
  await draftIssue(role, 'عمل ينتظر', new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()));
  log(`${role}: one KPROOF- draft added`);
}

async function checkCounts(s) {
  const { page, role, net } = s;
  await visit(page, '/home');
  const { permissions } = await tokenClaims(page);
  const work = await waitingRows(role, permissions);
  const { rows, more } = await onCards(page);
  const behind = work.filter((w) => !rows.some((r) => r.key === w.key));
  const total = sumOf(work);
  const t = { ...(await menuTotals(page)), cards: sumOf(rows) + sumOf(behind) };
  proof.check(`${role}: the pages, the modules, «الرئيسية» and its cards add up to the work that waits`, total > 0 && Object.values(t).every((n) => n === total), `${JSON.stringify(t)}, by the API ${total}`);
  proof.check(`${role}: and the greeting says it`, greets(await greeting(page), total), await greeting(page));
  proof.check(`${role}: «الكل» counts exactly the kinds of work no card shows`, rows.length > 0 && behind.length === more, `${rows.length} rows in sight, ${behind.length} not shown, «الكل» says ${more}`);
  const shown = await page.$$eval('.sb__sub [data-nav-id]', (els) => els.map((e) => [e.getAttribute('data-nav-id'), Number(e.querySelector('.sb__badge')?.textContent ?? 0)]));
  const wrong = shown.filter(([id, n]) => n !== sumOf(work.filter((w) => w.page === id)));
  proof.check(`${role}: each page of the menu has the count of its own work`, shown.length > 0 && wrong.length === 0, wrong.map(([id, n]) => `${id} ${n}`).join(', '));
  await shot(s, 'home');
  const held = new Set(permissions);
  const asked = GUARDED.filter(([path, permission]) => !held.has(permission) && net.some((c) => c.path.split('?')[0] === path)).map(([path]) => path);
  proof.check(`${role}: no count is asked for without its permission`, asked.length === 0, asked.join(', ') || 'none');
  return work;
}

/** Each kind of work on its page and tab. A page with no tabs has the count in the menu alone. */
async function checkPlaces(s, work) {
  const { page, role } = s;
  for (const w of work) {
    await visit(page, w.href);
    await page.locator('[data-page-id]').first().waitFor({ timeout: 15000 }).catch(() => undefined);
    await settled(page);
    const url = new URL(page.url());
    const hub = page.locator(`.hub[data-page-id="${w.page}"][data-tab-id="${w.tab}"]`);
    proof.check(`${role}: «${w.key}» has its page and tab`, url.pathname === w.href.split('?')[0] && (await hub.count()) === 1, url.pathname + url.search);
    if (w.strip) {
      const says = Number((await page.locator(`.hub [role="tab"][data-tab-id="${w.tab}"] .ams-tabs__count`).allInnerTexts())[0] ?? 0);
      const right = sumOf(work.filter((x) => x.page === w.page && x.tab === w.tab));
      proof.check(`${role}: and the tab says how much`, says === right, `${says} of ${right}`);
    }
    await proof.step(s, `the work «${w.key}»`);
  }
}

async function checkCollapsed(s) {
  const { page, role } = s;
  await visit(page, '/home');
  const open = await page.$$eval('[data-mod-id]', (els) => els.map((e) => [e.getAttribute('data-mod-id'), Number(e.querySelector('.sb__badge')?.textContent ?? 0)]));
  await page.click('[data-testid="sb-collapse"] button');
  await page.waitForTimeout(300);
  for (const [id, count] of open) {
    const mod = page.locator(`[data-mod-id="${id}"]`);
    const name = (await mod.textContent()).trim();
    const marked = await mod.locator('.sb__dot').count();
    proof.check(`${role}: collapsed: «${id}» says its count in its name`, count ? name.includes(`${count} بحاجة إلى إجراء`) && marked === 1 : !/\d/.test(name) && marked === 0, name);
  }
  const mod = page.locator('[data-mod-id]').first();
  for (const [way, close] of [['Escape', () => page.keyboard.press('Escape')], ['a click outside', () => page.locator('#home-greeting').click()]]) {
    await mod.focus();
    await page.keyboard.press('Enter');
    await page.locator('[data-testid="sb-flyout"] [role="menuitem"]:focus').waitFor({ timeout: 5000 });
    if (way === 'Escape') {
      await shot(s, 'collapsed');
      await proof.axe(s, 'the menu collapsed, a list open');
    }
    await close();
    const focused = () => mod.evaluate((e) => e === document.activeElement);
    await proof.until(`${role}: collapsed: ${way} closes the list, focus back on its module`, async () => (await focused()) && (await page.getByTestId('sb-flyout').count()) === 0, async () => `focused ${await focused()}`);
    await page.getByTestId('search-open').focus(); // away from the menu before the next round
  }
  await proof.step(s, 'the collapsed menu', { expectUrl: '/home' });
}

/** Answers every count as zero, in this browser only. */
async function nothingWaits(page) {
  const lists = /^\/api\/(inventory\/(documents|stock-transfers|stock-adjustments|purchase-orders)|kitchen\/(production-lines|transfers|meal-distributions|meal-batches))$/;
  await page.route(
    (url) => lists.test(url.pathname),
    (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'X-Total-Count': '0' }, body: '[]' }),
  );
  const patched = [
    ['/api/finance/transactions', (b) => ({ ...b, totalCount: 0 })],
    ['/api/finance/loans/dashboard', (b) => ({ ...b, month: { ...b.month, lateBorrowers: 0 } })],
    ['/api/needs/facets', (b) => ({ ...b, byTurn: { ...b.byTurn, Now: 0 } })],
  ];
  for (const [path, zero] of patched) {
    await page.route(
      (url) => url.pathname === path,
      async (route) => {
        const response = await route.fetch();
        return response.ok() ? route.fulfill({ response, json: zero(await response.json()) }) : route.fulfill({ response });
      },
    );
  }
}

async function checkNothing(s) {
  const { page, role } = s;
  await nothingWaits(page);
  await visit(page, '/home');
  const marks = await page.locator('.sb__badge, .sb__dot, [data-work]').count();
  proof.check(`${role}: nothing waits: no number or mark anywhere`, marks === 0, `${marks} marks`);
  const home = await page.locator('[data-testid="home-waiting"]').innerText();
  const busy = await page.$$eval('[data-home-card]', (els) => els.filter((e) => !e.innerText.includes('لا شيء مطلوب الآن')).map((e) => e.getAttribute('data-home-card')));
  proof.check(`${role}: nothing waits: «الرئيسية» and every card say so`, home === 'لا شيء مطلوب منك الآن' && busy.length === 0, `${home}; ${busy.join(' ')}`);
  await shot(s, 'nothing');
  await proof.step(s, 'nothing waits', { expectUrl: '/home' });
}

/** One count that cannot be read, in this browser only: «الرئيسية» and the module's card say so, and the card's retry brings it back. */
async function checkFailed(browser, role) {
  const s = await login(browser, role, { viewport: { width: 390, height: 844 }, touch: true });
  const { page } = s;
  const drafts = (url) => url.pathname === '/api/inventory/documents' && url.searchParams.get('status') === 'Draft';
  await page.route(drafts, (route) => route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }));
  await visit(page, '/home');
  const card = page.locator('[data-home-card="inv"]');
  const said = await card.innerText();
  proof.check(`${role}: a count that failed: its card says so, and nobody says that nothing waits`, said.includes('تعذّر تحميل بعض أرقام هذه الوحدة.') && !said.includes('لا شيء مطلوب') && (await greeting(page)) === '', said.replace(/\s+/g, ' '));
  const retry = card.locator('[data-testid="load-retry"] button');
  const { height } = await retry.boundingBox();
  proof.check(`${role}: phone: «إعادة المحاولة» is at least 44px`, height >= 44, `${height}px`);
  await shot(s, 'failed');
  await proof.axe(s, '«الرئيسية», a count failed');
  await page.unroute(drafts);
  await retry.click();
  const total = sumOf(await waitingRows(role, (await tokenClaims(page)).permissions));
  await proof.until(`${role}: «إعادة المحاولة» brings the count back`, async () => greets(await greeting(page), total) && !(await card.innerText()).includes('تعذّر'), async () => `${total}: ${await greeting(page)}`);
  await s.context.close();
}

/** The scope that cannot be read, on a phone: its «إعادة المحاولة» is a full target. */
async function checkScopeRetry(browser, role) {
  const s = await login(browser, role, { viewport: { width: 390, height: 844 }, touch: true });
  const { page } = s;
  await page.route((url) => url.pathname === '/api/inventory/warehouses/mine', (route) => route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }));
  await visit(page, '/inventory/stock');
  const retry = page.locator('.tb__retry');
  await retry.waitFor({ timeout: 15000 });
  const box = await retry.boundingBox();
  proof.check(`${role}: phone: the scope's «إعادة المحاولة» is at least 44px`, box.height >= 44, `${box.height}px`);
  await s.context.close();
}

/** A real person with nothing waiting: the same check as above, with the server's own answers. */
async function checkNobodyWaits(browser, role) {
  const s = await login(browser, role);
  const { page } = s;
  const held = new Set((await tokenClaims(page)).permissions);
  const counted = IA_PAGES.flatMap((p) => p.tabs).filter((t) => t.badgeKeys?.length && tabAllowed(t, (p) => held.has(p)));
  proof.check(`${role}: may read none of the counts`, counted.length === 0, counted.map((t) => t.id).join(' '));
  await visit(page, '/home');
  const marks = await page.locator('.sb__badge, .sb__dot, [data-work]').count();
  const home = await greeting(page);
  proof.check(`${role}: nothing waits: the menu and «الرئيسية» are empty together`, marks === 0 && greets(home, 0), `${marks} marks; ${home}`);
  await proof.step(s, 'nothing waits', { expectUrl: '/home' });
  await s.context.close();
}

async function checkPhoneBar(browser, role) {
  const s = await login(browser, role, { viewport: { width: 360, height: 740 }, touch: true });
  const { page } = s;
  await visit(page, '/home');
  const tabs = await page.$$eval('[data-mod-tab]', (els) =>
    els.map((a) => {
      const text = a.querySelector('span');
      const range = document.createRange();
      range.selectNodeContents(text);
      const [t, box] = [range.getBoundingClientRect(), a.getBoundingClientRect()];
      const inside = t.left >= box.left && t.right <= box.right && t.top >= box.top && t.bottom <= box.bottom;
      return { id: a.getAttribute('data-mod-tab'), name: text.textContent.trim(), px: parseFloat(getComputedStyle(text).fontSize), inside, height: box.height };
    }),
  );
  const other = tabs.filter((t) => t.name !== IA_GROUPS.find((g) => g.id === t.id).label);
  proof.check(`${role}: phone: the bar says the menu's module names`, tabs.length > 0 && other.length === 0, tabs.map((t) => t.name).join(' | '));
  proof.check(`${role}: phone: each name fits its tab, at 12px or more, in a target of at least 44px`, tabs.every((t) => t.inside && t.px >= 12 && t.height >= 44), JSON.stringify(tabs));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${role}: phone: no sideways scroll at 360px`, wide <= 0, `${wide}px`);
  await shot(s, 'phone-bar');
  await proof.step(s, 'the phone bar', { expectUrl: '/home' });
  await s.context.close();
}

const browser = await launch();
try {
  for (const role of ['Admin', 'Storekeeper']) {
    await seed(role);
    const s = await login(browser, role);
    await checkPlaces(s, await checkCounts(s));
    await checkCollapsed(s);
    await checkNothing(s);
    await s.context.close();
    await checkPhoneBar(browser, role);
  }
  await checkFailed(browser, 'Storekeeper');
  await checkScopeRetry(browser, 'Admin');
  await checkNobodyWaits(browser, 'HR');
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}
