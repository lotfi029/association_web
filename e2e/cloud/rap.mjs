// RAP (2026-12) live proof: Finance fixed assets «الأصول الثابتة» and payroll posting «ترحيل الرواتب» are gone from the
// web, through the real /login. Reads only: nothing is created or deleted (BR-007). For Admin and Accountant, each on
// desktop (1440) and phone (390):
//   1. The sidebar and the Finance pages name no «الأصول» / «الرواتب» page; Settings has no «فئات الأصول».
//   2. Old links land on /finance: /finance/assets (+ ?tab=register), /finance/payroll and /finance/payroll/<id>.
//   3. «ما نملكه وما علينا» has no «الأصول» tile or column, and its columns match the API (no `assets` key).
//   4. A document made by an old payroll posting shows «من ترحيل الرواتب» as plain text, never a link; so does an
//      entry it made (when the database has one — the API's own rap proof and fin14 leave them).
//   Every step: no failed call (≥ 400), no GUID, Arabic only, no foreign date.
//
//   AMS_TEST_PASSWORD=… [AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium] node e2e/cloud/rap.mjs
import { api, must } from './api.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('rap');
const browser = await launch();
const GONE = /الأصول|الرواتب/;
const VIEWPORTS = [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
];

/** No failed call and Arabic only since `from`; GUIDs, dates and 403s are checked by proof.step. */
async function clean(s, label, from) {
  const failed = s.net.slice(from).filter((r) => r.status >= 400);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.map((f) => `${f.method} ${f.path} ${f.status}`).join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  await proof.step(s, label);
}

/** The first row of a paged list that matches, through the API (the register pages are 1-based, 200 a page). */
async function findDoc(role, predicate) {
  for (let page = 1; page <= 20; page++) {
    const p = await must(role, 'GET', `/api/finance/transactions?page=${page}&size=200`);
    const hit = p.items.find(predicate);
    if (hit) return hit;
    if (p.items.length < 200) return null;
  }
  return null;
}

try {
  // The API side first: the routes the web used are 404, and the position report has no `assets`.
  for (const path of ['/api/finance/assets', '/api/finance/payroll?year=2026']) {
    const { status } = await api('Admin', 'GET', path);
    proof.check(`API ${path} → 404`, status === 404, String(status));
  }
  const position = await must('Admin', 'GET', '/api/finance/reports/position');
  proof.check('API position: no `assets` key (total and funds)', !('assets' in position) && position.funds.every((f) => !('assets' in f)), '');
  const payDoc = await findDoc('Admin', (d) => !!d.payrollPostingId);
  if (!payDoc) log('no payroll-made document on this database — step 4 (transaction) is not exercised');
  const entries = await must('Admin', 'GET', '/api/finance/entries');
  const payEntry = (Array.isArray(entries) ? entries : entries.items ?? []).find((e) => !!e.payrollPostingId) ?? null;
  if (!payEntry) log('no payroll-made entry in the header fund — step 4 (entry) is not exercised');

  for (const role of ['Admin', 'Accountant']) {
    for (const [vp, viewport] of VIEWPORTS) {
      const s = await login(browser, role, { viewport });
      const tag = `${role} ${vp}`;

      // ─── 1. no page named «الأصول» / «الرواتب» ─────────────────────────────────────────────────────────────
      let from = s.net.length;
      await visit(s.page, '/finance');
      const navText = await s.page.locator('[data-nav-id]').allTextContents();
      const navIds = await s.page.locator('[data-nav-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-nav-id')));
      proof.check(`${tag}: the sidebar has no «الأصول» / «الرواتب»`, !navText.some((t) => GONE.test(t)), navText.filter((t) => GONE.test(t)).join(', '));
      proof.check(`${tag}: no fasset / fpay nav item`, !navIds.includes('fasset') && !navIds.includes('fpay'), navIds.join(','));
      proof.check(`${tag}: no link to /finance/assets or /finance/payroll`, (await s.page.locator('a[href^="/finance/assets"], a[href^="/finance/payroll"]').count()) === 0, '');
      await clean(s, `${tag} · /finance`, from);

      from = s.net.length;
      await visit(s.page, '/settings?s=categories');
      const settingsTabs = await s.page.locator('[data-tab-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab-id')));
      proof.check(`${tag}: Settings has no «فئات الأصول» section`, !settingsTabs.includes('asset-categories'), settingsTabs.join(','));
      await clean(s, `${tag} · settings`, from);

      // ─── 2. old links land on /finance ─────────────────────────────────────────────────────────────────────
      const oldId = payDoc?.payrollPostingId ?? '00000000-0000-0000-0000-000000000001';
      for (const old of ['/finance/assets', '/finance/assets?tab=register', '/finance/payroll', `/finance/payroll/${oldId}`]) {
        from = s.net.length;
        await visit(s.page, old);
        const at = new URL(s.page.url());
        proof.check(`${tag}: ${old.replace(oldId, '<id>')} → /finance`, at.pathname === '/finance' && !at.search.includes('open='), at.pathname + at.search);
        await clean(s, `${tag} · ${old.replace(oldId, '<id>')}`, from);
      }

      // ─── 3. the position report ────────────────────────────────────────────────────────────────────────────
      from = s.net.length;
      await visit(s.page, '/reports?m=finance&r=position');
      const view = s.page.locator('[data-report-view="position"]');
      await view.getByText('الصافي').first().waitFor({ timeout: 15000 });
      // KPROOF-named data (e.g. an old proof's «KPROOF-صندوق الأصول» fund) is stored content, not a label: skipped.
      const text = (await view.innerText()).split('\n').filter((l) => !l.includes('KPROOF')).join('\n');
      if (vp === 'desktop') {
        const heads = (await view.locator('table thead th').allInnerTexts()).map((h) => h.trim());
        proof.check(`${tag}: position columns have no «الأصول»`, heads.length > 0 && !heads.some((h) => h.includes('الأصول')), heads.join(' | '));
      }
      // the phone shows the rows as cards: the whole view's text carries no «الأصول» label or «قيمة الأصول» tile
      proof.check(`${tag}: position shows no «الأصول» anywhere`, !text.includes('الأصول'), (text.match(/.{0,40}الأصول.{0,40}/g) ?? []).join(' ‖ '));
      await clean(s, `${tag} · position report`, from);

      // ─── 4. a payroll-made document / entry: plain text ────────────────────────────────────────────────────
      if (payDoc) {
        from = s.net.length;
        await visit(s.page, `/finance/transactions?open=${payDoc.id}`);
        const pl = s.page.locator('[data-testid="tx-links"] [data-testid="tx-payroll-link"]');
        await pl.waitFor({ timeout: 15000 });
        proof.check(
          `${tag}: ${payDoc.number} shows «من ترحيل الرواتب» as plain text`,
          (await pl.innerText()).trim() === 'من ترحيل الرواتب' &&
            (await pl.evaluate((el) => el.tagName)) === 'SPAN' &&
            (await pl.locator('xpath=ancestor-or-self::a').count()) === 0,
          await pl.evaluate((el) => el.outerHTML),
        );
        await clean(s, `${tag} · payroll document`, from);
      }
      if (payEntry) {
        from = s.net.length;
        await visit(s.page, `/finance/transactions?tab=entries&open=${payEntry.id}`);
        const et = s.page.locator('[data-testid="entry-payroll-text"]');
        await et.waitFor({ timeout: 15000 });
        proof.check(
          `${tag}: entry ${payEntry.number} shows «من ترحيل الرواتب» as plain text`,
          (await et.innerText()).trim() === 'من ترحيل الرواتب' && (await et.locator('a').count()) === 0,
          '',
        );
        await clean(s, `${tag} · payroll entry`, from);
      }
      await s.context.close();
    }
  }
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}

