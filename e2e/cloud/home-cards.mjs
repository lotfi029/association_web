// The module cards and «آخر النشاط» of «الرئيسية», live (association_docs#79), as Admin and as the storekeeper, through the real
// /login. Read-only: one failure is answered in the browser, nothing is written.
//   1. A card for each module the role may open, in the approved order, all of one height.
//   2. The rows are the bell's: a module's two largest, «الكل (n)» for the kinds not in sight (a small window shows one), and the greeting says the
//      bell's total. Each row opens its page, «الكل» the module's home.
//   3. The figures are the API's; without the permission «—», and the call is not made.
//   4. «آخر النشاط» is the API's last three, or the plain line.
//   5. One card failing: «إعادة المحاولة» in that card only; pressing it brings the card back.
//   6. On a phone: only the modules with work waiting, no figures, no sideways scroll, targets of at least 44px.
// With nothing waiting anywhere: waiting.mjs.
//   node e2e/cloud/home-cards.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { IA_GROUPS, pageAllowed } from '../../src/app/core/nav/ia.ts';
import { must } from './api.mjs';
import { latinWords, launch, log, login, Proof, tokenClaims, visit, todaysBell } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('home-cards');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ORDER = ['kit', 'bensup', 'fin', 'inv', 'hr'];
const NOTHING = 'لا شيء مطلوب منك الآن';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/home-cards-${s.role}-${name}.png`, fullPage: true }) : null);

/** Each figure that a call of its own reads: the permissions that allow it, the path nothing else on Home reads (or null),
 * and its value from the API. The two of the inventory are the menu's own counts. */
const FIGURES = {
  kit: [
    [['Kitchen.Dashboard.View', 'Kitchen.Production.View'], '/api/kitchen/home', async (role) => (await must(role, 'GET', `/api/kitchen/home?from=${today}&to=${today}&groupBy=day`)).readyMeals.servingsOnHand],
    [['Kitchen.Production.View'], null, async (role) => (await must(role, 'GET', `/api/kitchen/production-lines?from=${today}&to=${today}`)).length],
  ],
  bensup: [
    [['Inventory.Beneficiaries.View'], '/api/families/facets', async (role) => (await must(role, 'GET', '/api/families/facets')).facets.status.Active ?? 0],
    [['Beneficiaries.Sponsorships.View'], '/api/spn/dashboard', async (role) => (await must(role, 'GET', '/api/spn/dashboard')).rows.filter((r) => r.status === 'Active').length],
  ],
  fin: [
    [['Finance.Transactions.View'], null, async (role) => (await must(role, 'GET', `/api/finance/transactions?from=${today}&to=${today}&page=1&size=1`)).totalCount],
    // The API answers at most 200 loans here: more than that are not compared.
    [['Finance.Loans.View'], '/api/finance/loans', async (role) => {
      const n = (await must(role, 'GET', '/api/finance/loans?lifecycle=Active&page=0&pageSize=200')).length;
      return n < 200 ? n : null;
    }],
  ],
  hr: [
    [['HR.Employees.View'], '/api/employees', async (role) => (await must(role, 'GET', '/api/employees?status=Active&page=0&pageSize=1')).totalCount],
    [['HR.Departments.View'], '/api/departments', async (role) => (await must(role, 'GET', '/api/departments')).length],
  ],
};

const readCards = (page) =>
  page.$$eval('[data-home-card]', (els) =>
    els.map((c) => ({
      id: c.getAttribute('data-home-card'),
      height: Math.round(c.getBoundingClientRect().height),
      rows: [...c.querySelectorAll('[data-work]')].filter((a) => a.checkVisibility()).map((a) => ({ key: a.getAttribute('data-work'), count: Number(a.querySelector('.num').textContent.replace(/,/g, '')), href: a.getAttribute('href') })),
      more: Number(c.querySelector('[data-testid="home-card-all"]')?.textContent.match(/\((\d+)\)/)?.[1] ?? 0),
      figures: [...c.querySelectorAll('[data-testid="home-figure"] dd')].map((d) => d.textContent.trim()),
      failed: c.querySelectorAll('[data-testid="load-retry"]').length,
      text: c.innerText,
    })),
  );
const readBell = (page) =>
  page.$$eval('[data-bell-key]', (els) => els.map((e) => ({ key: e.getAttribute('data-bell-key'), count: Number(e.querySelector('.tb__pop-count').textContent.trim()), href: e.getAttribute('href') })));
const greeting = async (page) => ((await page.locator('[data-testid="home-waiting"]').count()) ? page.locator('[data-testid="home-waiting"]').innerText() : '');

/** The greeting for a total, by its number (one and two are said in words). */
const saysTotal = (line, n) => (n === 0 ? line === NOTHING : n === 1 ? line.startsWith('أمر واحد') : n === 2 ? line.startsWith('أمران') : line.startsWith(`${n} `));

async function checkWork(s) {
  const { page, role } = s;
  const cards = await readCards(page);
  const bell = await readBell(page);
  const kinds = cards.reduce((n, c) => n + c.rows.length + c.more, 0);
  proof.check(`${role}: the cards hold every kind of work in the bell`, kinds === bell.length, `${kinds} of ${bell.length}`);
  const known = new Map(bell.map((b) => [b.key, b]));
  const strange = cards.flatMap((c) => c.rows).filter((r) => known.get(r.key)?.count !== r.count || known.get(r.key)?.href !== r.href);
  proof.check(`${role}: each row has the bell's count and link`, strange.length === 0, strange.map((r) => r.key).join(', '));
  proof.check(`${role}: two rows at most, the larger first, «الكل» for the others`, cards.every((c) => c.rows.length <= 2 && (c.more === 0 || c.rows.length > 0) && (c.rows.length < 2 || c.rows[0].count >= c.rows[1].count)));
  const total = bell.reduce((n, b) => n + b.count, 0);
  const line = await greeting(page);
  proof.check(`${role}: the greeting says the bell's total`, saysTotal(line, total), `${total}: ${line}`);
  return cards;
}

async function desk(browser, role) {
  const s = await login(browser, role);
  const { page, net } = s;
  const from = net.length;
  await visit(page, '/home');
  const held = new Set((await tokenClaims(page)).permissions);
  const has = (p) => held.has(p);
  const want = ORDER.filter((id) => IA_GROUPS.find((g) => g.id === id).pages.some((p) => pageAllowed(p, has)));
  const cards = await checkWork(s);
  proof.check(`${role}: a card for each module it may open`, eq(cards.map((c) => c.id), want), cards.map((c) => c.id).join(' '));
  proof.check(`${role}: every card is of one height`, new Set(cards.map((c) => c.height)).size <= 1, cards.map((c) => c.height).join(' '));
  proof.check(`${role}: a card with nothing waiting says so`, cards.every((c) => (c.rows.length === 0) === c.text.includes('لا شيء مطلوب الآن')));
  proof.check(`${role}: no card failed, two figures each`, cards.every((c) => c.failed === 0 && c.figures.length === 2));

  const calls = net.slice(from).map((c) => c.path.split('?')[0]);
  for (const c of cards.filter((x) => FIGURES[x.id])) {
    for (const [i, [anyOf, path, read]] of FIGURES[c.id].entries()) {
      if (anyOf.some(has)) {
        const value = await read(role);
        if (value !== null) proof.check(`${role}: ${c.id}: figure ${i + 1} is the API's`, c.figures[i] === value.toLocaleString('en-US'), `${c.figures[i]} / ${value}`);
      } else if (!(c.id === 'kit' && i === 0 && has('Kitchen.Stock.View'))) {
        proof.check(`${role}: ${c.id}: figure ${i + 1} is «—», and not asked for`, c.figures[i] === '—' && (!path || !calls.includes(path)), c.figures[i]);
      }
    }
  }
  proof.check(`${role}: the sponsorships are read once at most`, calls.filter((p) => p === '/api/spn/dashboard').length <= 1);

  const activity = page.locator('[data-testid="home-activity"]');
  const feed = await must(role, 'GET', '/api/activity?take=3');
  const texts = (await activity.locator('li a').allInnerTexts()).map((t) => t.trim());
  if (feed.length) proof.check(`${role}: «آخر النشاط» is the API's last three`, eq(texts, feed.map((a) => a.textAr)), `${texts.length} entries`);
  else proof.check(`${role}: «آخر النشاط» says there is none`, (await activity.innerText()).includes('لا نشاط حديث في نطاقك.'));

  // Stored names may hold Latin; they are inside the activity only.
  const latin = [];
  for (const id of want) latin.push(...(await latinWords(page, `[data-home-card="${id}"]`)));
  proof.check(`${role}: the cards are Arabic only`, latin.length === 0, latin.join(' '));
  await shot(s, 'desktop');
  await proof.axe(s, 'Home, the cards');
  await proof.step(s, 'Home', { expectUrl: '/home' });

  const links = cards.flatMap((c) => [...c.rows.map((r) => `[data-home-card="${c.id}"] [data-work="${r.key}"]`), ...(c.more ? [`[data-home-card="${c.id}"] [data-testid="home-card-all"]`] : [])]);
  for (const link of links) {
    await visit(page, '/home');
    const href = await page.locator(link).getAttribute('href');
    await page.click(link);
    await page.waitForLoadState('networkidle');
    const url = new URL(page.url());
    const target = new URL(href, url);
    proof.check(`${role}: a card's link opens ${href}`, url.pathname === target.pathname && [...target.searchParams].every(([k, v]) => url.searchParams.get(k) === v), url.pathname + url.search);
    await proof.step(s, `card → ${href}`);
  }
  await s.context.close();
}

/** The people card's read answered with a 500, in this browser only. */
async function oneFails(browser) {
  const s = await login(browser, 'Admin');
  const { page } = s;
  const people = (url) => url.pathname === '/api/employees' && url.searchParams.get('status') === 'Active';
  await page.route(people, (route) => route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }));
  await visit(page, '/home');
  const failed = (await readCards(page)).filter((c) => c.failed).map((c) => c.id);
  proof.check('Admin: one card fails alone, with «إعادة المحاولة»', eq(failed, ['hr']) && (await page.locator('[data-home-card="hr"] [data-testid="load-retry"]').innerText()).trim() === 'إعادة المحاولة', failed.join(' '));
  await shot(s, 'failed');
  await proof.axe(s, 'Home, a card failed');
  await page.unroute(people);
  await page.click('[data-home-card="hr"] [data-testid="load-retry"] button');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  const back = (await readCards(page)).find((c) => c.id === 'hr');
  proof.check('Admin: the retry brings the card back', back.failed === 0 && /^\d/.test(back.figures[0]), back.figures.join(' '));
  await s.context.close();
}

async function phone(browser, role) {
  const s = await login(browser, role, { viewport: { width: 390, height: 844 } });
  const { page } = s;
  await visit(page, '/home');
  const cards = await checkWork(s);
  proof.check(`${role} (phone): only modules with work waiting, without figures`, cards.every((c) => c.rows.length > 0 && c.figures.length === 0), cards.map((c) => c.id).join(' ') || 'none');
  const small = await page.$$eval('[data-home-card] a', (els) => els.filter((e) => e.getBoundingClientRect().height < 44).length);
  proof.check(`${role} (phone): every target is at least 44px`, small === 0, `${small} lower`);
  proof.check(`${role} (phone): no sideways scroll`, (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  await shot(s, 'phone');
  await proof.axe(s, 'Home on a phone');
  await proof.step(s, 'Home on a phone', { expectUrl: '/home' });
  await s.context.close();
}

todaysBell(); // the counts read below are on that bell (association_docs#293)
const browser = await launch();
try {
  for (const role of ['Admin', 'Storekeeper']) {
    await desk(browser, role);
    await phone(browser, role);
  }
  await oneFails(browser);
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}
