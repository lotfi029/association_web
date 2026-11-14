// RVF-LOW (web): one check per fixed screen item. Admin, KPROOF / existing data only; nothing is deleted (BR-007).
//   W1  the document page (INV3-W: was the stock entry view) drops a late answer for an entry it no longer shows (A → B → back to A, B's answer late)
//   W4  clearing a sponsor's grace days brings the default back (no own row)
//   W5  opening another sponsor in the same page starts it fresh (no month carried over)
//   W6  the sponsorship dashboard's page lives in the URL (dPage) and survives a reload
//   W7  «إعارة جديدة» by link opens once: `new=1` leaves the URL, a reload doesn't reopen it
//   W8  a failed month read in the payment dialog is said, with a retry, and blocks the save
//   W9  a segmented radiogroup is one tab stop; the arrows move and select
import { execFileSync } from 'node:child_process';
import { launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('rvl');
const browser = await launch();
const sql = (q) => execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', 'ams_modular', '-At', '-c', q], { env: { ...process.env, PGPASSWORD: 'postgres' } }).toString().trim();
const sql1 = (q) => sql(q).split('\n')[0];
const settle = async (page) => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); };
/** An in-app navigation (the same component is reused): push the URL, then let the Angular router read it. */
const appNavigate = (page, url) => page.evaluate((u) => { history.pushState({}, '', u); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, url);

const admin = await login(browser, 'Admin');
const page = admin.page;
try {
  // W1 — two submitted documents; B's read held back while the page goes back to A
  // INV3-W: the INV2 stock entry view (/inventory/stock-entries/:id, StockEntries) is the V3 document page
  // (/inventory/documents/:id, read through /api/inventory/documents/:id, StockDocuments) - same race, same check.
  const [a, b] = sql(`select "Id" || '|' || "Number" from inv."StockDocuments" where "Status" = 2 and "IsActive" order by "CreatedAtUtc" desc limit 2`).split('\n').map((x) => x.split('|'));
  await visit(page, `/inventory/documents/${a[0]}`);
  await settle(page);
  await page.route(`**/api/inventory/documents/${b[0]}`, async (route) => { await new Promise((r) => setTimeout(r, 2500)); await route.continue(); });
  await appNavigate(page, `/inventory/documents/${b[0]}`);
  await page.waitForTimeout(300);
  await appNavigate(page, `/inventory/documents/${a[0]}`);
  await page.waitForTimeout(3500);
  const shown = await page.locator('main h1').first().innerText();
  proof.check('W1: A stays on screen after B\'s late answer', shown.includes(a[1]) && !shown.includes(b[1]), `h1 «${shown}» (A ${a[1]}, B ${b[1]})`);
  await page.unroute(`**/api/inventory/documents/${b[0]}`);

  // W4 — a KPROOF sponsor: a custom grace, then cleared
  const sponsor = sql1(`select "Id" from sup."Suppliers" where "IsActive" and "SupplierType" <> 1 and "NameAr" like 'KPROOF%' order by "CreatedAtUtc" desc limit 1`);
  const putGrace = (g) => page.evaluate(async ([id, grace]) => {
    const t = JSON.parse(localStorage.getItem('ams.auth.tokens') ?? '{}').accessToken;
    return (await fetch(`/api/finance/sponsors/${id}/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify({ graceDays: grace }) })).status;
  }, [sponsor, g]);
  proof.check('W4: a custom grace is set first', (await putGrace(5)) === 204, '');
  await visit(page, `/sponsors/${sponsor}?tab=info`);
  await settle(page);
  await page.locator('[data-testid="sponsor-edit"]').click();
  const grace = page.locator('[data-testid="sponsor-grace"] input');
  await grace.waitFor({ timeout: 10000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="sponsor-grace"] input')?.value === '5', null, { timeout: 10000 });
  proof.check('W4: the dialog shows the custom value', (await grace.inputValue()) === '5', await grace.inputValue());
  await grace.fill('');
  const [settingsPut] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/settings') && r.request().method() === 'PUT', { timeout: 15000 }),
    page.locator('[role="dialog"]').getByRole('button', { name: 'حفظ' }).click(),
  ]);
  proof.check('W4: the save sends graceDays null', settingsPut.request().postData()?.includes('"graceDays":null') && settingsPut.status() === 204, `${settingsPut.status()} ${settingsPut.request().postData()}`);
  await page.waitForTimeout(500);
  proof.check('W4: clearing the grace removes the own value', sql1(`select count(*) from fin."SponsorSettings" where "SupplierId" = '${sponsor}'`) === '0', '');

  // W5 — sponsor A on the next month, then sponsor B in the same page
  // two sponsors with a monthly sponsorship (the month view exists only for them)
  const [monthA, sponsorB] = sql(`select distinct s."SponsorSupplierId" from fin."Sponsorships" s join sup."Suppliers" p on p."Id" = s."SponsorSupplierId"
    where s."Model" = 2 and s."Status" = 2 and p."IsActive" limit 2`).split('\n');
  const monthTab = () => page.getByRole('tab', { name: 'الشهر', exact: true }).click();
  await visit(page, `/sponsors/${monthA}`);
  await settle(page);
  await monthTab();
  await settle(page);
  await page.locator('[data-testid="sponsor-month-next"]').click();
  await settle(page);
  proof.check('W5: sponsor A shows a chosen month', (await page.locator('[data-testid="sponsor-month-back"]').count()) === 1, '');
  await appNavigate(page, `/sponsors/${sponsorB}`);
  await settle(page);
  await monthTab();
  await settle(page);
  proof.check('W5: sponsor B opens on its own shown month', (await page.locator('[data-testid="sponsor-month-back"]').count()) === 0, '');

  // W6 — the dashboard's page in the URL
  await visit(page, '/finance/sponsorships?tab=dashboard');
  await settle(page);
  const pager = page.locator('[data-testid="sponsorship-dashboard"] [data-testid="list-pager"]').first();
  if (await pager.count()) {
    await pager.locator('button[aria-label="الصفحة التالية"], button:has-text("التالي")').first().click();
    await settle(page);
    const url = page.url();
    proof.check('W6: the page is in the URL', url.includes('dPage=2'), url);
    await page.reload();
    await settle(page);
    const current = await page.locator('[data-testid="sponsorship-dashboard"] [aria-current="page"]').first().innerText().catch(() => '');
    proof.check('W6: a reload keeps page 2', page.url().includes('dPage=2') && current.trim() === '2', `url ${page.url()} current «${current}»`);
  } else {
    proof.check('W6: the dashboard has more than one page here', false, 'no pager - fewer than 21 sponsors this month');
  }

  // W7 — a link with new=1 opens the lending wizard once
  await visit(page, '/inventory/lending?tab=lendings&new=1');
  await settle(page);
  const openDialogs = () => page.locator('[role="dialog"]:visible').count();
  proof.check('W7: the wizard opens', (await openDialogs()) > 0, '');
  proof.check('W7: new=1 leaves the URL', !page.url().includes('new=1'), page.url());
  await page.reload();
  await settle(page);
  proof.check('W7: a reload does not reopen it', (await openDialogs()) === 0, '');

  // W8 — the payment dialog with its month read failing
  await visit(page, '/finance/sponsorships?tab=dashboard');
  await settle(page);
  await page.route('**/api/finance/sponsors/*/month*', (route) => route.fulfill({ status: 500, body: '' }));
  await page.locator('[data-testid="spm-card-pay"]').first().click();
  await page.waitForTimeout(1500);
  const loadError = page.locator('[data-testid="spm-pay-load-error"]');
  proof.check('W8: the failed read is said', (await loadError.count()) === 1 && (await loadError.innerText()).includes('تعذّر تحميل بيانات الشهر'), '');
  proof.check('W8: a retry is offered', (await loadError.getByRole('button', { name: 'إعادة المحاولة' }).count()) === 1, '');
  await page.unroute('**/api/finance/sponsors/*/month*');
  await loadError.getByRole('button', { name: 'إعادة المحاولة' }).click();
  await page.waitForTimeout(1500);
  proof.check('W8: the retry clears it', (await loadError.count()) === 0, '');
  await page.keyboard.press('Escape');
  admin.net.length = 0; // W8's 500 was forced on purpose - the final step checks the rest of the run only
  proof.marks.set(admin, 0);

  // W9 — the dashboard's view switch is one tab stop with arrow keys
  await visit(page, '/finance/sponsorships?tab=dashboard');
  await settle(page);
  const radios = page.locator('[data-testid="spm-view"] [role="radio"]');
  const tabs = await radios.evaluateAll((els) => els.map((e) => e.getAttribute('tabindex')));
  proof.check('W9: one tab stop', tabs.filter((t) => t === '0').length === 1 && tabs.filter((t) => t === '-1').length === tabs.length - 1, JSON.stringify(tabs));
  const before = await radios.evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-checked') === 'true'));
  await radios.nth(before).focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(300);
  const after = await radios.evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-checked') === 'true'));
  proof.check('W9: an arrow selects the next one', after !== before && after >= 0, `${before} → ${after}`);
  await page.keyboard.press('ArrowRight'); // back to where it was
  await proof.step(admin, 'rvl done');
} catch (e) {
  proof.fail(`Admin: ${e.message.split('\n')[0]}`);
}

await browser.close();
log(proof.failures.length ? `FAILED (${proof.failures.length})\n${proof.failures.join('\n')}` : `rvl: all checks passed (${proof.rows.length} rows)`);
process.exit(proof.failures.length ? 1 : 0);
