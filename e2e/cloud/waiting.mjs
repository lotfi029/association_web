// The waiting work's live proof (association_docs#72, #82): the menu, the bell and the cards of «الرئيسية» count the same
// work, as Admin and as the storekeeper, through the real /login.
//   1. The bell's total = the sum of the menu's pages = the sum of its modules = the count on «الرئيسية» = the sum on its
//      cards. A card shows two kinds of work at most, one where the window has no room for two: the kinds behind «الكل (n)»
//      are the bell's lines no card has in sight, and there must be exactly n of them.
//   2. A count the role may not read is never requested (and nothing answers 403).
//   3. Each line of the bell opens the page and tab it names.
//   4. The bell's list and the collapsed menu's list close on Escape and on a click outside; focus goes back to the button.
//   5. Collapsed, a module with waiting work says how much in its name.
//   6. With nothing waiting (the counts answered as zero in the browser) the bell says so and no count or mark is left;
//      «الرئيسية» says so too, and so does every card. The cards themselves: home-cards.mjs.
//   7. HR, who may read none of the counts: the three are empty together, with nothing answered in the browser's place.
//   8. A phone at 360px: the bottom bar says the menu's module names, whole, at 12px or more, with no sideways scroll; the
//      bell's lines and the scope's «إعادة المحاولة» are at least 44px.
//   9. A count that fails (answered 500 in the browser): neither the bell nor «الرئيسية» says that nothing waits, and the bell's
//      «إعادة المحاولة» brings the count back.
// Data: something must wait for the two roles. A role with no draft document gets one KPROOF- internal stock issue, left as a
// draft (BR-007); otherwise nothing is written.
//   node e2e/cloud/waiting.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { IA_GROUPS, IA_PAGES, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { draftIssue, must } from './api.mjs';
import { latinWords, launch, log, login, Proof, readUntil, settled, tokenClaims, visit, todaysBell } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('waiting');
const EMPTY = 'لا شيء مطلوب منك الآن.';

/** Counts read from an address nothing else on «الرئيسية» reads, with the permission each needs. */
const GUARDED = [
  ['/api/finance/transactions', 'Finance.Transactions.View'],
  ['/api/finance/loans/dashboard', 'Finance.Loans.View'],
  ['/api/inventory/purchase-orders', 'Inventory.PurchaseOrders.View'],
  ['/api/kitchen/transfers', 'Kitchen.Deliveries.View'],
  ['/api/kitchen/production-lines', 'Kitchen.Production.View'],
];

const totals = (page) =>
  page.evaluate(() => {
    const sum = (selector) => [...document.querySelectorAll(selector)].reduce((n, e) => n + Number(e.textContent.trim()), 0);
    return { bell: sum('.tb__pop-count'), pages: sum('.sb__sub .sb__badge'), modules: sum('[data-mod-id] .sb__badge'), home: sum('[data-nav-id="home"] .sb__badge') };
  });
/** The sum on the cards: their rows in sight (the frame hides those the window has no room for, `ams-page-frame`), and the kinds
 * of work behind «الكل», which only the bell counts one by one. */
const cardsTotal = (page) =>
  page.evaluate(() => {
    const number = (e) => Number(e.textContent.replace(/,/g, '').trim());
    const rows = [...document.querySelectorAll('[data-home-card] [data-work]')].filter((a) => a.checkVisibility()).map((a) => [a.getAttribute('data-work'), number(a.querySelector('.num'))]);
    const bell = [...document.querySelectorAll('[data-bell-key]')].map((a) => [a.getAttribute('data-bell-key'), number(a.querySelector('.tb__pop-count'))]);
    const behind = bell.filter(([key]) => !rows.some(([shown]) => shown === key));
    const more = [...document.querySelectorAll('[data-testid="home-card-all"]')].reduce((n, e) => n + Number(e.textContent.match(/\((\d+)\)/)[1]), 0);
    const sum = (list) => list.reduce((n, [, count]) => n + count, 0);
    return { cards: sum(rows) + sum(behind), rows: rows.length, behind: behind.length, more };
  });
const bellState = (page) =>
  page.evaluate(() => ({ open: !document.querySelector('.tb__pop').hidden, focused: document.activeElement === document.querySelector('[data-testid="bell"] button') }));
/** Opens the bell and waits for its list: the list is in the page while it is closed, and reads as empty. */
const openBell = async (page) => {
  await page.click('[data-testid="bell"] button');
  return readUntil(async () => (await bellState(page)).open);
};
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
  const { cards, rows, behind, more } = await cardsTotal(page);
  const t = { ...(await totals(page)), cards };
  proof.check(`${role}: the bell, the pages, the modules, «الرئيسية» and its cards add up to the same number`, t.bell > 0 && new Set(Object.values(t)).size === 1, JSON.stringify(t));
  proof.check(`${role}: «الكل» counts exactly the kinds of work no card shows`, rows > 0 && behind === more, `${rows} rows in sight, ${behind} not shown, «الكل» says ${more}`);
  const name = await page.locator('[data-testid="bell"] button').getAttribute('aria-label');
  proof.check(`${role}: the bell says its total`, t.bell ? name.includes(String(t.bell)) : name === 'التنبيهات', name);
  const held = new Set((await tokenClaims(page)).permissions);
  const asked = GUARDED.filter(([path, permission]) => !held.has(permission) && net.some((c) => c.path.split('?')[0] === path)).map(([path]) => path);
  proof.check(`${role}: no count is asked for without its permission`, asked.length === 0, asked.join(', ') || 'none');
}

async function checkBell(s) {
  const { page, role } = s;
  const button = page.locator('[data-testid="bell"] button');
  const ways = [
    ['Escape', () => page.keyboard.press('Escape')],
    ['a click outside', () => page.locator('#home-greeting').click()],
  ];
  for (const [way, close] of ways) {
    proof.check(`${role}: the bell opens its list`, await openBell(page));
    if (way === 'Escape') {
      await shot(s, 'bell');
      await proof.axe(s, 'the bell open');
      const latin = await latinWords(page, '.tb__pop');
      proof.check(`${role}: the bell is Arabic only`, latin.length === 0, latin.join(', '));
    }
    const first = page.locator('[data-bell-key]').first();
    if (await first.count()) await first.focus();
    await close();
    const after = await readUntil(() => bellState(page), (b) => !b.open && b.focused);
    proof.check(`${role}: ${way} closes the bell's list, focus back on the bell`, !after.open && after.focused, JSON.stringify(after));
  }
  const hrefs = await page.$$eval('[data-bell-key]', (els) => els.map((e) => e.getAttribute('href')));
  for (const href of hrefs) {
    await visit(page, '/home');
    await button.click();
    await page.locator(`[data-bell-key][href="${href}"]`).click();
    await page.waitForURL((u) => u.pathname !== '/home', { timeout: 15000 }).catch(() => undefined);
    await page.locator('[data-page-id]').first().waitFor({ timeout: 15000 }).catch(() => undefined);
    await settled(page);
    const url = new URL(page.url());
    const want = new URL(href, url);
    const tab = want.searchParams.get('tab');
    const opened = url.pathname === want.pathname && (!tab || url.searchParams.get('tab') === tab) && (await page.locator('[data-page-id]').count()) > 0;
    proof.check(`${role}: the bell's line opens ${href}`, opened, url.pathname + url.search);
    await proof.step(s, `bell → ${href}`);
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
    await page.locator('[data-testid="bell"] button').focus(); // away from the menu before the next round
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
  const marks = await page.locator('.tb__dot, .sb__badge, .sb__dot, [data-work]').count();
  await openBell(page);
  const text = await page.locator('.tb__pop').innerText();
  const name = await page.locator('[data-testid="bell"] button').getAttribute('aria-label');
  proof.check(`${role}: nothing waits: the bell says so, with no number or mark anywhere`, text.includes(EMPTY) && name === 'التنبيهات' && marks === 0, `${name}: ${text.replace(/\s+/g, ' ')}; ${marks} marks`);
  const home = await page.locator('[data-testid="home-waiting"]').innerText();
  const busy = await page.$$eval('[data-home-card]', (els) => els.filter((e) => !e.innerText.includes('لا شيء مطلوب الآن')).map((e) => e.getAttribute('data-home-card')));
  proof.check(`${role}: nothing waits: «الرئيسية» and every card say so`, home === 'لا شيء مطلوب منك الآن' && busy.length === 0, `${home}; ${busy.join(' ')}`);
  await shot(s, 'nothing');
  await proof.step(s, 'nothing waits', { expectUrl: '/home' });
}

/** One count that cannot be read, in this browser only: the bell and «الرئيسية» say so, and the retry brings it back. */
async function checkFailed(browser, role) {
  const s = await login(browser, role, { viewport: { width: 390, height: 844 }, touch: true });
  const { page } = s;
  const drafts = (url) => url.pathname === '/api/inventory/documents' && url.searchParams.get('status') === 'Draft';
  await page.route(drafts, (route) => route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }));
  await visit(page, '/home');
  await openBell(page);
  const bell = page.locator('.tb__pop');
  const said = await bell.innerText();
  const home = await page.locator('[data-testid="home-waiting"]').count();
  proof.check(`${role}: a count that failed: the bell says so, and nobody says that nothing waits`, said.includes('تعذّر تحميل بعض الأرقام.') && !said.includes(EMPTY) && home === 0, said.replace(/\s+/g, ' '));
  const small = await page.$$eval('.tb__pop a, .tb__pop button', (els) => els.filter((e) => e.getBoundingClientRect().height < 44).length);
  proof.check(`${role}: phone: every target of the bell is at least 44px`, small === 0, `${small} lower`);
  await shot(s, 'bell-failed');
  await proof.axe(s, 'the bell, a count failed');
  await page.unroute(drafts);
  await bell.locator('[data-testid="load-retry"] button').click();
  await page.locator('[data-bell-key="dDoc"]').waitFor({ timeout: 15000 });
  await proof.until(`${role}: «إعادة المحاولة» brings the count back, the list still open`, async () => (await bellState(page)).open && !(await bell.innerText()).includes('تعذّر'));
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
  const marks = await page.locator('.tb__dot, .sb__badge, .sb__dot, [data-bell-key], [data-work]').count();
  await openBell(page);
  const bell = await page.locator('.tb__pop').innerText();
  const home = await page.locator('[data-testid="home-waiting"]').innerText();
  proof.check(`${role}: nothing waits: the bell, the menu and «الرئيسية» are empty together`, bell.includes(EMPTY) && marks === 0 && home === 'لا شيء مطلوب منك الآن', `${marks} marks; ${home}`);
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

todaysBell(); // the counts read below are on that bell (association_docs#293)
const browser = await launch();
try {
  for (const role of ['Admin', 'Storekeeper']) {
    await seed(role);
    const s = await login(browser, role);
    await checkCounts(s);
    await checkBell(s);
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
