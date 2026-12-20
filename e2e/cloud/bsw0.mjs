// BS-W0 live proof (dates): against the API in data/reference/bs-baseline.ts (ben-sponsor-changes @ 7f2cadd).
// 1. the route proof: every BS route answers (non-404), every removed BS-era Needs route is 404 (FC A3 brings back GET /api/families/{id}/needs), the catalog matches FC_BASELINE;
// 2. five date filters, typed as dd/mm/yyyy, reach the API as ISO (never dd/mm/yyyy), and the calendar picks a day;
// 3. every step of this proof fails on a foreign date format on screen (Proof.step → foreignDates).
// The Admin nav sweep for dates is `node e2e/cloud/w12.mjs Admin` (same Proof.step check), run beside this one.
import { fillDate, launch, log, login, Proof, visit } from './login.mjs';
import { BS_BASELINE } from '../../src/app/data/reference/bs-baseline.ts';
import { FC_BASELINE as FAM_BASELINE } from '../../src/app/data/reference/fc-baseline.ts';

const { API_URL, loginAdmin } = await import(`${process.env.AMS_API_DIR ?? '/home/user/association_api'}/scripts/lib/ams-client.mjs`);
const proof = new Proof('bsw0');
const token = await loginAdmin();
const call = async (method, path) => {
  const r = await fetch(API_URL + path, { method, headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
  const text = await r.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: r.status, data };
};

// --- 1. routes -----------------------------------------------------------------------------------------------------------
const bens = await call('GET', '/api/families');
const benId = (Array.isArray(bens.data) ? bens.data : bens.data?.items ?? [])[0]?.id ?? '00000000-0000-0000-0000-000000000001';
const fill = (route) => route.replace('{id}', benId);
for (const route of BS_BASELINE.routes) {
  const [method, path] = route.split(' ');
  if (method !== 'GET') continue; // DELETE /api/families/{id} is proved in BS-W4 (BR-007: never on a live row here)
  const r = await call(method, fill(path));
  // A missing route is a bare 404; a route that exists answers 404 only with its own ProblemDetails (an unknown id).
  const exists = r.status < 500 && (r.status !== 404 || (typeof r.data === 'object' && r.data !== null && !!r.data.title));
  proof.check(`route ${route}`, exists, `→ ${r.status}${r.status === 404 ? ` ${r.data?.title}` : ''}`);
}
// FC A3 (Needs v2) brings back a family's needs under a new contract; the BS-era Needs routes stay removed.
const BACK_IN_FC = new Set(['GET /api/families/{id}/needs']);
for (const route of BS_BASELINE.removed.filter((r) => !BACK_IN_FC.has(r))) {
  const [method, path] = route.split(' ');
  const r = await call(method, fill(path));
  proof.check(`removed ${route}`, r.status === 404 && !(r.data && r.data.title), `→ ${r.status} (bare)`);
}
const catalog = await call('GET', '/api/permissions/catalog');
// FAM (API PR #34) adds Restructure and Members.Health on top of BS's 201.
// INV2-S8: the old inventory document permissions (29) are gone: the catalog was 188 (FAM's 203 + FC's 1 − 29 + 13).
// INV3-W: Inventory V3 (API `## INV3`): + ItemAttributes.*, OpeningBalances.*, Adjustments.Approve, Receipts.OverReceive
// (Batches.* hidden) → 195, the count `core/permissions/permissions.ts` mirrors.
const INV3_CATALOG = 195;
proof.check(`catalog = ${INV3_CATALOG}`, catalog.data.length === INV3_CATALOG, `${catalog.data.length} permissions`);

// --- 2. date filters in the browser ---------------------------------------------------------------------------------------
const PAGES = [
  // INV2-S8: «المستندات» is gone; the stock entries list carries the date range now.
  // INV3-W: the stock entries list is gone (V3); the V3 documents list «المستندات» carries the date range.
  ['documents', '/inventory/documents'],
  ['transactions', '/finance/transactions?tab=register'],
  ['entries', '/finance/transactions?tab=entries'],
  ['report «الأرصدة»', '/reports?m=finance&r=balances'],
  ['report «الإيرادات والمصروفات»', '/reports?m=finance&r=ie'],
];
// FRD (W1 / W3): the register's and the entries' filters sit behind «الفلاتر»; open them when the page has the toggle.
async function openFilters(page) {
  const toggle = page.locator('[data-testid="filters-toggle"]').first();
  if (!(await toggle.count()) || (await page.locator('input[data-date]:visible').count())) return;
  await toggle.click();
  await page.locator('input[data-date]:visible').first().waitFor({ timeout: 5000 }).catch(() => {});
}
const browser = await launch();
try {
  const s = await login(browser, 'Admin');
  const sent = [];
  s.page.on('request', (req) => {
    if (new URL(req.url()).pathname.startsWith('/api/')) sent.push(decodeURIComponent(req.url()) + ' ' + (req.postData() ?? ''));
  });
  for (const [name, path] of PAGES) {
    await visit(s.page, path);
    // UIA-R: a report's date filter is in its chip's editor, applied with «تطبيق».
    const report = path.startsWith('/reports');
    if (report) {
      await s.page.locator('[data-chip="asOf"] .rchip__main, [data-chip="from"] .rchip__main').first().click();
      await s.page.locator('[data-editor] input[data-date]').first().waitFor();
    }
    await openFilters(s.page);
    const field = s.page.locator('input[data-date]:visible').first();
    if (!(await field.count())) {
      proof.fail(`${name}: no date field on ${path}`);
      continue;
    }
    const from = sent.length;
    await fillDate(field, '2026-09-01');
    // A report's chip editor closes on «تطبيق», so its field is read before applying.
    const typed = report ? await field.inputValue() : null;
    if (report) await s.page.click('[data-testid="report-apply"]');
    await s.page.waitForLoadState('networkidle');
    await s.page.waitForTimeout(400);
    const shown = typed ?? (await field.inputValue());
    const calls = sent.slice(from);
    const iso = calls.filter((c) => c.includes('2026-09-01'));
    const dmy = calls.filter((c) => c.includes('01/09/2026'));
    proof.check(`${name}: dd/mm/yyyy typed («${shown}») → ISO to the API`, shown === '01/09/2026' && iso.length > 0 && dmy.length === 0, `${iso.length} ISO call(s), ${dmy.length} dd/mm/yyyy; e.g. ${iso[0]?.slice(0, 140) ?? '-'}`);
    await proof.step(s, `${name} filtered`);
  }

  // INV3-W (not inventory): the register's من/إلى is one `ams-date-range` (DF-W1) - one range calendar for both boxes,
  // opened by a box's button; the first day click sets «من», the second «إلى» and commits both.
  await visit(s.page, PAGES[1][1]);
  await openFilters(s.page);
  const range = s.page.locator('.ams-range').first();
  const fromIn = range.locator('input[data-date]').nth(0);
  const toIn = range.locator('input[data-date]').nth(1);
  const btn = range.locator('.ams-date__btn').first();
  const dialog = range.locator('.ams-range__pop[role="dialog"]');
  const dmy = (i) => `${i.slice(8, 10)}/${i.slice(5, 7)}/${i.slice(0, 4)}`;
  await btn.click();
  await dialog.waitFor({ state: 'visible' });
  await s.page.waitForTimeout(200);
  const title = await dialog.getAttribute('aria-labelledby').then((id) => s.page.locator(`#${id}`).innerText());
  const modal = await dialog.getAttribute('aria-modal');
  await s.page.keyboard.press('Escape');
  const closed = await dialog.waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false);
  const focusBack = await s.page.evaluate(() => document.activeElement?.classList.contains('ams-date__btn') ?? false);
  proof.check('calendar: a named modal dialog; Escape closes it and focus returns to its button', modal === 'true' && !!title && closed && focusBack, `title «${title}», modal ${modal}, closed ${closed}, focus back ${focusBack}`);
  await btn.click();
  await dialog.waitFor({ state: 'visible' });
  await s.page.waitForTimeout(200);
  const days = dialog.locator('button[data-iso]:not([disabled])');
  const isoA = await days.nth(5).getAttribute('data-iso');
  const isoB = await days.nth(10).getAttribute('data-iso');
  await days.nth(5).click();
  await s.page.waitForTimeout(150);
  const stillOpen = await dialog.isVisible();
  await days.nth(10).click();
  await dialog.waitFor({ state: 'detached', timeout: 3000 });
  await s.page.waitForLoadState('networkidle');
  const [fromVal, toVal] = [await fromIn.inputValue(), await toIn.inputValue()];
  proof.check('range calendar: the first day click keeps it open, the second fills من and إلى (dd/mm/yyyy)', stillOpen && fromVal === dmy(isoA) && toVal === dmy(isoB), `${isoA}..${isoB} → «${fromVal}» «${toVal}», open after 1st ${stillOpen}`);
  // the keyboard: the text field opens nothing by itself; Alt+↓ opens the calendar on «من», ← moves to the next day (RTL)
  await fromIn.focus();
  await s.page.keyboard.press('Alt+ArrowDown');
  await dialog.waitFor({ state: 'visible' });
  await s.page.waitForTimeout(250);
  const focused1 = await s.page.evaluate(() => document.activeElement?.getAttribute('data-iso'));
  await s.page.keyboard.press('ArrowLeft');
  await s.page.waitForTimeout(150);
  const focused2 = await s.page.evaluate(() => document.activeElement?.getAttribute('data-iso'));
  await s.page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
  proof.check('calendar: Alt+↓ opens on the committed «من», ← is the next day', !!focused1 && focused1 === isoA && focused2 > focused1, `${focused1} → ${focused2}`);
  // a shortcut commits both ends at once
  await btn.click();
  await dialog.waitFor({ state: 'visible' });
  await dialog.locator('[data-preset="last7"]').click();
  const shut = await dialog.waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false);
  const [f7, t7] = [await fromIn.inputValue(), await toIn.inputValue()];
  proof.check('range calendar: «آخر 7 أيام» fills both boxes and closes', shut && /^\d{2}\/\d{2}\/\d{4}$/.test(f7) && /^\d{2}\/\d{2}\/\d{4}$/.test(t7) && f7 !== t7, `«${f7}» «${t7}»`);
  await proof.step(s, 'calendar');

  // W-R7: an <option> label with the isolate marks renders like the plain text (no boxes): a list-box select renders its
  // options in the page, so their widths can be compared and the row screenshot (out/bsw0-option.png) looked at.
  const widths = await s.page.evaluate(() => {
    const sel = document.createElement('select');
    sel.size = 2;
    sel.style.cssText = 'position:fixed;top:0;left:0;z-index:9999;font-size:16px';
    sel.innerHTML = '<option>ينتهي \u206617/10/2026\u2069</option><option>ينتهي 17/10/2026</option>';
    sel.id = 'wr7';
    document.body.append(sel);
    const [a, b] = [...sel.options].map((o) => {
      const c = document.createElement('canvas').getContext('2d');
      c.font = getComputedStyle(sel).font;
      return c.measureText(o.text).width;
    });
    return { withIsolates: Math.round(a * 10) / 10, plain: Math.round(b * 10) / 10 };
  });
  await s.page.locator('#wr7').screenshot({ path: new URL('./out/bsw0-option.png', import.meta.url).pathname }).catch(() => {});
  proof.check('W-R7: an option label with isolates measures the same as without (Chromium; no boxes)', widths.withIsolates === widths.plain, JSON.stringify(widths));
  await s.page.evaluate(() => document.getElementById('wr7')?.remove());

  await s.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`API ${API_URL}`);
  proof.finish();
}
