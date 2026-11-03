// Linux cloud container only. SPM-W2 (plan §4.1, R7/R8/R11): «لوحة الكفالات» figures and the responsive sweep.
//   AMS_TEST_PASSWORD=… node e2e/cloud/spm-w2.mjs
// Read-only (no write). For two months - the shown (current) month and the next one through the ‹ › switcher:
//   KPIs on screen = Σ of the cards on screen (every page) = the API (`/month`, `/month/sponsors`) = SQL (required and
//   households with a sponsor, straight from fin."Sponsorships" / "SponsorshipAmounts" / "SponsorshipPauses").
// Then screenshots to docs/spm-shots/ at 390 / 768 / 1100 / 1440 (dashboard cards and table, «التفاصيل», the four forms,
// the Finance list) with 0 horizontal overflow at each width.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, log, login, Proof, visit } from './login.mjs';

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'spm-shots');
mkdirSync(SHOTS, { recursive: true });
const proof = new Proof('spm-w2');
const WIDTHS = [390, 768, 1100, 1440];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const psql = (q) =>
  execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', 'ams_modular', '-tAc', q], { env: { ...process.env, PGPASSWORD: 'postgres' } })
    .toString()
    .trim();
const num = (t) => Number((String(t ?? '').match(/-?[\d,]+(?:\.\d+)?/)?.[0] ?? '0').replace(/,/g, '')) || 0;
const r2 = (n) => Math.round(n * 100) / 100;
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const api = (page, path) =>
  page.evaluate(async (path) => {
    const t = JSON.parse(localStorage.getItem('ams.auth.tokens') ?? '{}').accessToken;
    const r = await fetch(path, { headers: { Authorization: `Bearer ${t}` } });
    return { status: r.status, total: Number(r.headers.get('X-Total-Count') ?? '0'), json: await r.json().catch(() => null) };
  }, path);

/** SQL (plan §1; households per `FinanceFamilySponsorshipReader.ActiveForFamiliesAsync`): Σ monthly amounts of the Monthly sponsorships active in `m` (not Draft, inside start/end, not paused). */
function sqlMonth(m) {
  const active = `from fin."Sponsorships" s
    join lateral (select x."Amount" from fin."SponsorshipAmounts" x where x."SponsorshipId" = s."Id" and x."FromMonth" <= date '${m}' order by x."FromMonth" desc limit 1) a on true
    where s."Model" = 2 and s."Status" <> 1 and s."StartMonth" <= date '${m}' and (s."EndMonth" is null or s."EndMonth" >= date '${m}')
      and not exists (select 1 from fin."SponsorshipPauses" p where p."SponsorshipId" = s."Id" and date '${m}' >= p."FromMonth" and (p."ToMonth" is null or date '${m}' <= p."ToMonth"))`;
  const required = psql(`select coalesce(sum(a."Amount"), 0) ${active}`);
  // «مستفيدون لهم كفلاء»: households with a Monthly sponsorship active in the month, plus an Active legacy one (S2).
  const households = psql(`select count(*) from (select s."FamilyId" ${active} union select l."FamilyId" from fin."Sponsorships" l where l."Model" = 1 and l."Status" = 2) h`);
  return { required: Number(required), households: Number(households) };
}

async function uiKpis(page) {
  const out = {};
  for (const k of ['required', 'available', 'remaining', 'with', 'without']) out[k] = num(await page.locator(`[data-kpi="${k}"] .spm-kpi__num`).innerText());
  return out;
}

/** Σ over every card page of the sponsors section (clicks the pager). */
async function uiCards(page) {
  const sum = { required: 0, paidCapped: 0, remaining: 0, balance: 0, count: 0 };
  for (let p = 1; p < 50; p++) {
    await page.locator('[data-testid="spm-card"]').first().waitFor({ timeout: 15000 });
    for (const card of await page.locator('[data-testid="spm-card"]').all()) {
      const req = num(await card.locator('[data-fig="required"]').innerText());
      const paid = num(await card.locator('[data-fig="paid"]').innerText());
      sum.required += req;
      sum.paidCapped += Math.min(paid, req);
      sum.remaining += num(await card.locator('[data-fig="remaining"]').innerText());
      const bal = num(await card.locator('.spm-sponsor__bal b').innerText());
      sum.balance += bal > 0 ? bal : 0;
      sum.count++;
    }
    const next = page.getByTestId('spm-sponsors').getByRole('button', { name: `الصفحة ${p + 1}`, exact: true });
    if (!(await next.count())) break;
    await Promise.all([page.waitForResponse((r) => r.url().includes('/month/sponsors') && r.url().includes(`page=${p + 1}`)), next.click()]);
    await sleep(400);
  }
  return Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, r2(v)]));
}

async function apiRows(page, month) {
  const rows = [];
  for (let p = 1; p < 100; p++) {
    const r = await api(page, `/api/finance/sponsorships/month/sponsors?month=${month}&page=${p}&pageSize=100&sort=remaining`);
    rows.push(...(r.json ?? []));
    if (rows.length >= r.total || !(r.json ?? []).length) break;
  }
  return rows;
}

const browser = await launch();
try {
  const s = await login(browser, 'Admin');
  await visit(s.page, '/finance/sponsorships?tab=dashboard');
  await s.page.getByTestId('spm-kpis').waitFor({ timeout: 15000 });
  await s.page.getByTestId('spm-view').locator('[data-segment="cards"]').click();
  const dash0 = (await api(s.page, '/api/finance/sponsorships/month')).json;
  for (const i of [0, 1]) {
    if (i === 1) {
      await Promise.all([s.page.waitForResponse((r) => r.url().includes('/api/finance/sponsorships/month?') && r.url().includes('month=')), s.page.getByTestId('spm-next').click()]);
      await sleep(800);
    }
    const shown = (await s.page.getByTestId('spm-month-name').innerText()).trim();
    const d = (await api(s.page, `/api/finance/sponsorships/month${i === 1 ? `?month=${nextMonth(dash0.month)}` : ''}`)).json;
    const m = d.month;
    const ui = await uiKpis(s.page);
    const cards = await uiCards(s.page);
    const rows = await apiRows(s.page, m);
    const apiSum = {
      required: r2(rows.reduce((a, r) => a + r.required, 0)),
      paidCapped: r2(rows.reduce((a, r) => a + Math.min(r.paid, r.required), 0)),
      remaining: r2(rows.reduce((a, r) => a + r.remaining, 0)),
      balance: r2(rows.reduce((a, r) => a + Math.max(0, r.balance), 0)),
    };
    const sql = sqlMonth(m);
    log(`${shown}: ui ${JSON.stringify(ui)} cards ${JSON.stringify(cards)} api ${JSON.stringify({ required: d.required, paid: d.paid, remaining: d.remaining, balances: d.balances })} rows ${JSON.stringify(apiSum)} sql ${JSON.stringify(sql)}`);
    proof.check(`${shown}: month name = API`, shown === d.monthAr, `${shown} / ${d.monthAr}`);
    proof.check(`${shown}: «المطلوب» KPI = Σ cards = API = Σ API rows = SQL`, ui.required === d.required && cards.required === d.required && apiSum.required === d.required && sql.required === d.required, `ui ${ui.required} cards ${cards.required} api ${d.required} rows ${apiSum.required} sql ${sql.required}`);
    proof.check(`${shown}: «المتبقي» KPI = Σ cards = API`, ui.remaining === d.remaining && cards.remaining === d.remaining && apiSum.remaining === d.remaining, `ui ${ui.remaining} cards ${cards.remaining} api ${d.remaining}`);
    proof.check(`${shown}: «المتاح» = Σ min(paid, required) + Σ balances (cards) = API`, ui.available === d.available && r2(cards.paidCapped + cards.balance) === d.available && r2(d.paid + d.balances) === d.available, `ui ${ui.available} cards ${r2(cards.paidCapped + cards.balance)} api ${d.available}`);
    proof.check(`${shown}: «مستفيدون لهم كفلاء» KPI = API = SQL`, ui.with === d.householdsWithSponsors && sql.households === d.householdsWithSponsors, `ui ${ui.with} api ${d.householdsWithSponsors} sql ${sql.households}`);
    proof.check(`${shown}: «مستفيدون بلا كافل» KPI = API`, ui.without === d.householdsWithoutSponsor, `ui ${ui.without} api ${d.householdsWithoutSponsor}`);
    proof.check(`${shown}: cards counted = API rows`, cards.count === rows.length, `${cards.count} / ${rows.length}`);
  }
  await proof.step(s, 'dashboard figures');

  // ─── screenshots + overflow ────────────────────────────────────────────────────────────────────────────────────────
  const top = (await api(s.page, '/api/finance/sponsorships/month/sponsors?page=1&pageSize=50&sort=remaining')).json ?? [];
  const withBalance = top.find((r) => r.balance > 0 && r.available > 0) ?? top[0];
  const waiting = (await api(s.page, '/api/finance/sponsorship-needs/waiting?page=1&pageSize=5')).json ?? [];
  const shots = [
    ['dashboard-cards', '/finance/sponsorships?tab=dashboard', null],
    ['dashboard-table', '/finance/sponsorships?tab=dashboard', 'table'],
    ['details', `/finance/sponsorships?tab=dashboard&sponsor=${top[0]?.supplierId}`, '[data-testid="spm-details-body"]'],
    ['form-payment', `/finance/sponsorships?tab=dashboard&pay=${top[0]?.supplierId}`, '[data-testid="spm-payment-dialog"]'],
    ['form-balance', `/finance/sponsorships?tab=dashboard&balance=${withBalance?.supplierId}`, '[data-testid="spm-balance-dialog"]'],
    ...(waiting[0] ? [['form-convert', `/finance/sponsorships?tab=dashboard&convert=${waiting[0].lineId}&familyId=${waiting[0].familyId}`, '[data-testid="spm-convert-summary"]']] : []),
    ['form-wizard', `/finance/sponsorships?tab=dashboard&addHousehold=1&sponsorId=${top[0]?.supplierId}&familyId=${waiting[0]?.familyId ?? ''}`, '[data-testid="spm-add-wizard"]'],
    ['finance-list', '/finance/sponsorships?tab=sponsorships', 'ams-paged-table'],
  ];
  for (const w of WIDTHS) {
    await s.page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    for (const [name, path, wait] of shots) {
      await visit(s.page, path);
      if (wait === 'table') {
        await s.page.getByTestId('spm-view').locator('[data-segment="table"]').click();
        await s.page.getByTestId('spm-table').waitFor({ timeout: 15000 });
      } else if (wait) await s.page.locator(wait).first().waitFor({ timeout: 15000 });
      else await s.page.getByTestId('spm-view').locator('[data-segment="cards"]').click();
      await sleep(700);
      const o = await overflow(s.page);
      proof.check(`${name} @${w}: no horizontal overflow`, o <= 0, `${o}px`);
      await s.page.screenshot({ path: join(SHOTS, `${name}-${w}.png`), fullPage: !wait || wait === 'table' || name === 'finance-list' });
    }
  }
  await visit(s.page, '/finance/sponsorships?tab=dashboard');
  await s.page.getByTestId('spm-view').locator('[data-segment="cards"]').click();
  await proof.step(s, 'screenshots');
} catch (error) {
  proof.fail(`aborted: ${error?.message ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}

function nextMonth(iso) {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}
