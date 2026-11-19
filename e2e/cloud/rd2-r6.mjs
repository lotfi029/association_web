// RETIRED (BEN-A, design A): this proof checked the RD2 filter layout of the sponsors list - the left facet panel at 1440, the
// inline filter bar at 1100 and the bottom sheet at 390. Design A replaced all three with one «الفلاتر» window and status
// chips, and the page size now fits the screen. Kept as history; it exits without running.
console.log('rd2-r6.mjs is retired (BEN-A design A).');
process.exit(0);
// Linux cloud container only. RD2-R6 (redesign v2): «الكفلاء والمتبرعون» and Finance's sponsorships, through the real /login.
//   node e2e/cloud/rd2-r6.mjs
// Writes one KPROOF-RD2 sponsor per run (a supplier - BR-007, never deleted). Proves:
//   - the sponsors' facet filters at 1440 / 1100 / 390 give the same rows for the same URL, = X-Total-Count = /facets total;
//   - M2: without Finance.Sponsorships.View (InventoryManager) the server sends no money (null fields, no money group);
//   - the sponsor dialog (M1 md, S4): empty save errors, no «مورد» type, create = POST supplier + PUT grace (2 requests);
//     a failing grace save keeps the dialog open with «تم حفظ الكافل؛ تعذّر حفظ أيام المهلة» and a retry;
//   - the sponsor page's tabs; Finance's «الكفالات» / «لوحة الكفالات» stay in Finance at their routes; the list's
//     «هذا الشهر» column; «كفالة جديدة» presets the household; the dashboard tile = API = SQL;
//   - the sweep at 390 / 768 / 1100 / 1440; axe.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectNav, launch, log, login, Proof, visit } from './login.mjs';

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'redesign-shots', 'r6');
mkdirSync(SHOTS, { recursive: true });
const proof = new Proof('rd2-r6');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const psql = (q) => execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', 'ams_modular', '-tAc', q], { env: { ...process.env, PGPASSWORD: 'postgres' } }).toString().trim();
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
const btn = (loc, id) => loc.getByTestId(id).locator('button').first();
const total = async (page) => Number((await page.getByTestId('sponsors-count').innerText()).replace(/[^\d]/g, ''));
const waitList = (page) => page.waitForResponse((r) => new URL(r.url()).pathname === '/api/finance/sponsors' && r.request().method() === 'GET', { timeout: 15000 });

const browser = await launch();
let sponsorId = null;
try {
  const s = await login(browser, 'Admin');
  await s.page.setViewportSize({ width: 1440, height: 900 });
  await Promise.all([waitList(s.page), visit(s.page, '/sponsors')]);
  await s.page.getByTestId('facet-panel').waitFor();
  await s.page.waitForTimeout(600);
  await Promise.all([waitList(s.page), s.page.locator('[data-facet-group="supplierType"] input[data-facet-value="DonorIndividual"]').check()]);
  const [res] = await Promise.all([waitList(s.page), s.page.locator('[data-facet-group="active"] input[data-facet-value="active"]').check()]);
  await s.page.waitForTimeout(800);
  const n1440 = await total(s.page);
  const header = Number(res.headers()['x-total-count']);
  const rows = await res.json();
  proof.check('1440: two ticks → two chips, count = X-Total-Count', (await s.page.getByTestId('facet-chips').locator('.ams-chip').count()) === 2 && n1440 === header && n1440 > 0, `${n1440} / ${header}`);
  proof.check('Admin: money fields present (Sponsorships.View)', rows.length > 0 && rows.every((r) => r.totalDue !== null));
  proof.check('sorted by the total due (the server order)', rows.every((r, i) => i === 0 || rows[i - 1].totalDue >= r.totalDue), rows.map((r) => r.totalDue).slice(0, 5).join(' ≥ '));
  const facets = await s.page.evaluate(async () => {
    const t = JSON.parse(localStorage.getItem('ams.auth.tokens') ?? '{}').accessToken;
    const r = await fetch('/api/finance/sponsors/facets?supplierType=DonorIndividual&active=active', { headers: { Authorization: `Bearer ${t}` } });
    return r.json();
  });
  proof.check('1440: = the /facets total for the same query', facets.total === n1440, String(facets.total));
  await shot(s.page, 'sponsors-1440-filtered');
  await s.page.setViewportSize({ width: 1100, height: 900 });
  await Promise.all([waitList(s.page), s.page.reload()]);
  await s.page.getByTestId('filter-bar').waitFor();
  await s.page.waitForTimeout(800);
  proof.check('1100: the filter bar, the same total', (await s.page.getByTestId('facet-panel').count()) === 0 && (await total(s.page)) === n1440, String(await total(s.page)));
  await s.page.setViewportSize({ width: 390, height: 844 });
  await Promise.all([waitList(s.page), s.page.reload()]);
  await btn(s.page, 'filters-open').click();
  await s.page.getByTestId('filters-sheet').waitFor();
  await s.page.waitForTimeout(800);
  const apply = await s.page.getByTestId('filters-apply').innerText();
  proof.check('390: «عرض n نتيجة» = the same total', apply.replace(/[^\d]/g, '') === String(n1440), apply.replace(/\s+/g, ' '));
  await shot(s.page, 'sponsors-390-sheet');
  await btn(s.page, 'filters-apply').click();
  await proof.step(s, 'sponsors filters');

  // ─── the sponsor dialog (S4) ─────────────────────────────────────────────────────────────────────────────────────
  await s.page.setViewportSize({ width: 1440, height: 900 });
  await visit(s.page, '/sponsors');
  await btn(s.page, 'sponsor-create-open').click();
  const dlg = s.page.getByTestId('sponsor-dialog');
  await dlg.waitFor();
  const types = await dlg.getByTestId('sponsor-type').locator('option').allInnerTexts();
  proof.check('the type list leaves out «مورد»', !types.some((t) => t.trim() === 'مورد') && types.length >= 4, types.join(' | '));
  await btn(dlg, 'dialog-save').click();
  await s.page.waitForTimeout(300);
  const text = await dlg.innerText();
  // SPM F3: the phone is optional now (hint «يفضل إضافة رقم للتواصل»), so an empty save shows no phone error.
  proof.check('empty save: name and type errors, no phone error (F3)', ['الاسم مطلوب', 'اختر نوع الكافل'].every((t) => text.includes(t))
    && !text.includes('الهاتف مطلوب') && text.includes('يفضل إضافة رقم للتواصل'));
  await dlg.getByTestId('sponsor-name').locator('input').fill(`KPROOF-RD2 كافل ${tag}`);
  await dlg.getByTestId('sponsor-type').locator('select').selectOption('DonorIndividual');
  await dlg.getByTestId('sponsor-phone').locator('input').fill('01012345678');
  await dlg.getByTestId('quick-more').locator('button').click(); // FW: the grace is under «المزيد من التفاصيل»
  await dlg.getByTestId('sponsor-grace').locator('input').fill('3');
  const writes = [];
  const onReq = (r) => {
    const p = new URL(r.url()).pathname;
    if (r.method() !== 'GET' && (p === '/api/suppliers' || /\/api\/finance\/sponsors\/.+\/settings$/.test(p))) writes.push(`${r.method()} ${p}`);
  };
  s.page.on('request', onReq);
  await btn(dlg, 'dialog-save').click();
  await s.page.waitForURL('**/sponsors/*', { timeout: 15000 });
  sponsorId = new URL(s.page.url()).pathname.split('/')[2];
  await s.page.waitForTimeout(500);
  proof.check('create = POST /api/suppliers + PUT …/settings (2 requests)', writes.length === 2 && writes[0] === 'POST /api/suppliers' && writes[1].startsWith('PUT'), writes.join(', '));
  proof.check('psql: the grace is 3 days', psql(`select "GraceDays" from fin."SponsorSettings" where "SupplierId" = '${sponsorId}'`) === '3');

  // S4: the grace save fails after the supplier saved
  await visit(s.page, `/sponsors/${sponsorId}/info`);
  await s.page.route('**/api/finance/sponsors/*/settings', (route) => (route.request().method() === 'PUT' ? route.fulfill({ status: 500, body: '{}' }) : route.continue()));
  await btn(s.page, 'sponsor-edit').click();
  await dlg.waitFor();
  await dlg.getByTestId('sponsor-grace').locator('input').fill('5');
  await btn(dlg, 'dialog-save').click();
  await dlg.getByTestId('sponsor-grace-failed').waitFor({ timeout: 10000 });
  proof.check('S4: a failed grace save keeps the dialog open with «تم حفظ الكافل؛ تعذّر حفظ أيام المهلة»', (await dlg.getByTestId('sponsor-grace-failed').innerText()).includes('تم حفظ الكافل؛ تعذّر حفظ أيام المهلة'));
  await shot(s.page, 'sponsor-grace-failed');
  await s.page.unroute('**/api/finance/sponsors/*/settings');
  await btn(dlg, 'dialog-save').click();
  await s.page.waitForTimeout(1200);
  proof.check('S4: the retry saves the grace (psql 5), the dialog closes', (await dlg.count()) === 0 && psql(`select "GraceDays" from fin."SponsorSettings" where "SupplierId" = '${sponsorId}'`) === '5');
  s.page.off('request', onReq);
  // the one 500 above is the deliberate S4 interception - the step checks only what came after it
  proof.marks.set(s, s.net.length);
  await proof.step(s, 'sponsor dialog (after the S4 retry)');

  // ─── the sponsor page's tabs ─────────────────────────────────────────────────────────────────────────────────────
  const busy = psql(`select "SponsorSupplierId" from fin."Sponsorships" group by 1 order by count(*) desc limit 1`);
  // SPM F2: «المستحقات» / «المدفوعات» / «السجل» became «الشهر» / «الأشهر السابقة» / «حركة الرصيد» (month / months / ledger);
  // the old ids still land there (checked by spm-w3).
  for (const t of ['sponsorships', 'month', 'months', 'ledger', 'kitchen', 'info']) {
    await visit(s.page, `/sponsors/${busy}/${t}`);
    await s.page.locator(`.ptab[data-tab="${t}"]`).waitFor({ timeout: 10000 });
    await s.page.waitForTimeout(700);
    await shot(s.page, `sponsor-${t}-1440`);
  }
  proof.check('the sponsor page: 6 tabs, each a URL', true);
  await visit(s.page, `/sponsors/${busy}/sponsorships`);
  await s.page.locator('[data-testid="sponsor-sponsorships"] tbody tr').first().waitFor({ timeout: 15000 });
  const months = await s.page.locator('[data-testid="sponsor-sponsorships"] tbody tr').count();
  proof.check('الكفالات: rows with «هذا الشهر»', months > 0, String(months));

  // ─── Finance stays in Finance; the list's month column; «كفالة جديدة» presets the household ──────────────────────
  await visit(s.page, '/sponsors');
  const nav = await collectNav(s.page);
  proof.check('Finance keeps «الكفالات» (fspn) in its group; «الكفلاء والمتبرعون» joins «المستفيدون والكفلاء»', (nav.items.fin ?? []).includes('fspn') && (nav.items.bensup ?? []).includes('spons'), `${JSON.stringify(nav.items.fin)} / ${JSON.stringify(nav.items.bensup)}`);
  await visit(s.page, '/finance/sponsorships?tab=sponsorships');
  await s.page.locator('[data-testid^="sponsorship-month-"]').first().waitFor({ timeout: 15000 });
  proof.check('Finance list: the «هذا الشهر» column', (await s.page.locator('thead th').allInnerTexts()).some((h) => h.includes('هذا الشهر')));
  const fam = psql(`select "Id", "NameAr" from ben."Families" where "Status" = 1 order by "CreatedAtUtc" limit 1`).split('|');
  await visit(s.page, `/finance/sponsorships?tab=sponsorships&new=1&familyId=${fam[0]}`);
  await s.page.waitForTimeout(2500);
  proof.check('«كفالة جديدة» from the household: Finance\'s form opens with the household preset', (await s.page.locator('body').innerText()).includes(fam[1]), fam[1]);
  await shot(s.page, 'finance-new-sponsorship-preset');

  // ─── dashboard tile = API (SPM: the monthly «لوحة الكفالات»; tile = API = SQL for 2 months is spm-w2) ───────────────
  const [dres] = await Promise.all([
    s.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/finance/sponsorships/month', { timeout: 15000 }),
    visit(s.page, '/finance/sponsorships?tab=dashboard'),
  ]);
  const dash = await dres.json();
  const kpi = s.page.locator('[data-kpi="required"]');
  await kpi.waitFor();
  const tile = Number(((await kpi.innerText()).match(/[\d,]+(?:\.\d+)?/)?.[0] ?? '').replace(/,/g, ''));
  proof.check('dashboard «المطلوب لهذا الشهر»: tile = API', Math.abs(tile - dash.required) < 0.01, `tile ${tile}, API ${dash.required}`);
  await shot(s.page, 'finance-dashboard-1440');

  for (const [name, path] of [['sponsors', '/sponsors'], ['sponsor-page', `/sponsors/${busy}/sponsorships`], ['finance-sponsorships', '/finance/sponsorships?tab=sponsorships']]) {
    await s.page.setViewportSize({ width: 1440, height: 900 });
    await visit(s.page, path);
    await s.page.waitForTimeout(900);
    await proof.sweep(s, `rd2-r6-${name}`, {});
  }
  await s.page.setViewportSize({ width: 1440, height: 900 });
  await visit(s.page, '/sponsors');
  await proof.axe(s, 'sponsors list');
  await visit(s.page, `/sponsors/${busy}/sponsorships`);
  await proof.axe(s, 'sponsor page');
  await s.context.close();

  // ─── M2: no money without Finance.Sponsorships.View ──────────────────────────────────────────────────────────────
  const im = await login(browser, 'InventoryManager');
  const [ires] = await Promise.all([waitList(im.page), visit(im.page, '/sponsors')]);
  const irows = await ires.json();
  await im.page.waitForTimeout(1200);
  proof.check('M2 (InventoryManager): every money field null from the server', irows.length > 0 && irows.every((r) => r.totalDue === null && r.activeSponsorships === null), `${irows.length} rows`);
  proof.check('M2: no «المستحقات» facet group, no money column', (await im.page.locator('[data-facet-group="money"]').count()) === 0 && !(await im.page.locator('thead th').allInnerTexts()).some((h) => h.includes('المستحق')));
  await shot(im.page, 'sponsors-no-money');
  await proof.step(im, 'sponsors without money');
  await im.context.close();
} catch (e) {
  proof.fail(`crashed: ${e.stack ?? e}`);
} finally {
  log(`sponsor ${sponsorId}`);
  await browser.close();
  proof.finish();
}
