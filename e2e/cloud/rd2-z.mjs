// RETIRED (BEN-A, design A): this proof checked the RD2 filter layout of the RD2 dry run - the left facet panel at 1440, the
// inline filter bar at 1100 and the bottom sheet at 390. Design A replaced all three with one «الفلاتر» window and status
// chips, and the page size now fits the screen. Kept as history; it exits without running.
console.log('rd2-z.mjs is retired (BEN-A design A).');
process.exit(0);
// Linux cloud container only. RD2-Z (redesign v2): the acceptance walk (plan v2 §8 items 1–7), quoted per role.
//   node e2e/cloud/rd2-z.mjs
// Read-only. Roles: Admin; the Storekeeper (Beneficiaries.View without Members.Health or Settings.View - the "social
// worker without Health" stand-in: no seeded role is exactly that); the Accountant (Finance only); the InventoryManager
// (Suppliers.View without Finance.Sponsorships.View).
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { collectNav, launch, log, login, Proof, visit } from './login.mjs';

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'redesign-shots', 'acceptance');
mkdirSync(SHOTS, { recursive: true });
const proof = new Proof('rd2-z');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const git = (args) => execFileSync('git', args, { cwd: ROOT }).toString().trim();
const OLD = /رب الأسرة|الأسر والمستفيدون|تسجيل أسرة/;
const waitList = (page, path) => page.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === 'GET', { timeout: 15000 });

const browser = await launch();
try {
  // ─── 1. the sidebar ──────────────────────────────────────────────────────────────────────────────────────────────
  // INV3-W (not inventory): pinned to the RD2 commits - "vs master" broke on any later branch that touches the shell's
  // spec fixture (INV2-S8 renamed a fixture page in app-sidebar.spec.ts). RD2_BASE = the parent of RD2-R0, RD2_Z = RD2-Z.
  const RD2_BASE = '8da2653';
  const RD2_Z = '52ad4cd';
  const shellDiff = git(['diff', '--stat', RD2_BASE, RD2_Z, '--', 'src/app/layout/shell/']);
  proof.check(`§8.1 RD2 left the sidebar component files untouched (${RD2_BASE}..${RD2_Z})`, shellDiff === '', shellDiff || 'empty');
  const base = git(['merge-base', 'master', 'HEAD']);
  const branchDiff = git(['diff', '--stat', base, '--', 'src/app/layout/shell/', ':(exclude)*.spec.ts']);
  proof.check('§8.1 this branch changes no sidebar component file vs its master base (specs excluded)', branchDiff === '', branchDiff || 'empty');
  const a = await login(browser, 'Admin');
  await visit(a.page, '/beneficiaries');
  const nav = await collectNav(a.page);
  const groupLabel = (await a.page.locator('[data-group-id="bensup"]').first().innerText()).trim();
  proof.check('§8.1 the group reads «المستفيدون والكفلاء» and holds «إعدادات الوحدة»', groupLabel.includes('المستفيدون والكفلاء') && (nav.items.bensup ?? []).includes('bset'), `${groupLabel.split('\n')[0]} · ${JSON.stringify(nav.items.bensup)}`);

  // ─── 2. filters: «عالية» + «القاهرة» ─────────────────────────────────────────────────────────────────────────────
  await a.page.setViewportSize({ width: 1440, height: 900 });
  await visit(a.page, '/beneficiaries');
  await a.page.getByTestId('facet-panel').waitFor();
  const high = a.page.locator('[data-facet-group="priority"] label', { hasText: 'عالية' }).locator('input');
  const cairo = a.page.locator('[data-facet-group="governorate"] label', { hasText: 'القاهرة' }).locator('input');
  await Promise.all([waitList(a.page, '/api/families'), high.check()]);
  const [res] = await Promise.all([waitList(a.page, '/api/families'), cairo.check()]);
  await a.page.waitForTimeout(800);
  const n = Number(res.headers()['x-total-count']);
  const shown = Number((await a.page.getByTestId('families-count').innerText()).replace(/[^\d]/g, ''));
  const chips = await a.page.getByTestId('facet-chips').locator('.ams-chip').count();
  const url = new URL(a.page.url()).search;
  proof.check('§8.2 1440: the filters on the left; «عالية» + «القاهرة» → 2 chips and the matching rows', chips === 2 && n === shown && n > 0, `${chips} chips, ${shown} rows (X-Total-Count ${n})`);
  const panelX = await a.page.getByTestId('facet-panel').boundingBox();
  const tableX = await a.page.getByTestId('families-table').boundingBox();
  proof.check('§8.2 the panel sits on the LEFT of the results', !!panelX && !!tableX && panelX.x < tableX.x, `panel x ${Math.round(panelX?.x ?? -1)}, table x ${Math.round(tableX?.x ?? -1)}`);
  await a.page.screenshot({ path: join(SHOTS, 'filters-1440.png') });
  for (const [w, h] of [[1100, 900], [768, 1024]]) {
    await a.page.setViewportSize({ width: w, height: h });
    await Promise.all([waitList(a.page, '/api/families'), visit(a.page, `/beneficiaries${url}`)]);
    await a.page.waitForTimeout(900);
    const c = Number((await a.page.getByTestId('families-count').innerText()).replace(/[^\d]/g, ''));
    proof.check(`§8.2 ${w}: no left panel, the filter bar; the same rows`, (await a.page.getByTestId('facet-panel').count()) === 0 && (await a.page.getByTestId('filter-bar').count()) === 1 && c === n, `${c}`);
  }
  await a.page.setViewportSize({ width: 390, height: 844 });
  await Promise.all([waitList(a.page, '/api/families'), visit(a.page, `/beneficiaries${url}`)]);
  await a.page.getByTestId('filters-open').locator('button').first().click();
  await a.page.getByTestId('filters-sheet').waitFor();
  await a.page.waitForTimeout(800);
  const sheetBox = await a.page.getByTestId('filters-sheet').boundingBox();
  const apply = (await a.page.getByTestId('filters-apply').innerText()).replace(/[^\d]/g, '');
  proof.check('§8.2 390: «فلاتر» opens a bottom sheet with the same count', !!sheetBox && sheetBox.y + sheetBox.height >= 840 && apply === String(n), `sheet bottom ${Math.round((sheetBox?.y ?? 0) + (sheetBox?.height ?? 0))}, «عرض ${apply} نتيجة»`);
  await a.page.screenshot({ path: join(SHOTS, 'filters-390-sheet.png') });

  // ─── 2b. Finance keeps its sponsorships ──────────────────────────────────────────────────────────────────────────
  await a.page.setViewportSize({ width: 1440, height: 900 });
  proof.check('§8.2b «الكفالات» + «لوحة الكفالات» still under «الحسابات» (fspn)', (nav.items.fin ?? []).includes('fspn'), JSON.stringify(nav.items.fin));
  for (const path of ['/finance/sponsorships?tab=sponsorships', '/finance/sponsorships?tab=dashboard']) {
    const at = await visit(a.page, path);
    proof.check(`§8.2b ${path} opens at its old route`, at === path, at);
  }
  await visit(a.page, '/settings?s=finance');
  await a.page.waitForTimeout(800);
  proof.check('§8.2b the sponsorship settings (grace days) are still in Finance settings', (await a.page.locator('main').innerText()).includes('مهلة التأخر'));

  // ─── 3. 20 rows a page ───────────────────────────────────────────────────────────────────────────────────────────
  for (const [path, api] of [['/beneficiaries', '/api/families'], ['/sponsors', '/api/finance/sponsors'], ['/beneficiaries/waiting', '/api/waiting-list']]) {
    const [r] = await Promise.all([waitList(a.page, api), visit(a.page, path)]);
    const size = new URL(r.url()).searchParams.get('pageSize');
    proof.check(`§8.3 ${path} asks for 20 rows`, size === '20', `${api}?pageSize=${size}`);
  }

  // ─── 4. wording ──────────────────────────────────────────────────────────────────────────────────────────────────
  const [lres] = await Promise.all([waitList(a.page, '/api/families'), visit(a.page, '/beneficiaries')]);
  const fid = (await lres.json())[0]?.id;
  const pages = ['/beneficiaries', `/beneficiaries/${fid}/general`, `/beneficiaries/${fid}/members`, '/beneficiaries/waiting', '/sponsors', '/finance/sponsorships?tab=sponsorships', '/inventory/documents/new?type=StockIssue&issueTo=Family', '/kitchen/distributions']; // INV2-S8: the family issue form; INV3-W: the V3 stock issue document
  const oldHits = [];
  for (const p of pages) {
    await visit(a.page, p);
    await a.page.waitForTimeout(900);
    const t = await a.page.locator('body').innerText();
    if (OLD.test(t)) oldHits.push(p);
  }
  proof.check('§8.4 no «رب الأسرة» / «الأسر والمستفيدون» / «تسجيل أسرة» on 8 screens', oldHits.length === 0, oldHits.join(', ') || 'none');
  await visit(a.page, `/beneficiaries/${fid}/members`);
  await a.page.waitForTimeout(900);
  const famText = await a.page.locator('body').innerText();
  proof.check('§8.4 the household page says «العائل» and «أفراد الأسرة»', famText.includes('العائل') && famText.includes('أفراد الأسرة'));
  await visit(a.page, '/inventory/documents/new?type=StockIssue&issueTo=Family'); // INV2-S8: the stock entry form; INV3-W: the V3 stock issue document
  await a.page.waitForTimeout(1200);
  proof.check('§8.4 the inventory picker says «المستفيد»', (await a.page.locator('body').innerText()).includes('المستفيد'));

  // ─── 5. settings ─────────────────────────────────────────────────────────────────────────────────────────────────
  await visit(a.page, '/settings?s=modules');
  proof.check('§8.5 the main Settings hub: a link to the module, no beneficiaries section', (await a.page.locator('[data-module="bset"]').count()) === 1 && (await a.page.locator('[data-tab-id="ben-lookups"]').count()) === 0);
  const back = await visit(a.page, '/settings?s=ben-lookups');
  proof.check('§8.5 an old settings link lands on the module section', back === '/beneficiaries/settings/gov', back);
  await proof.step(a, 'acceptance as Admin');
  await a.context.close();

  // ─── 6. roles ────────────────────────────────────────────────────────────────────────────────────────────────────
  const k = await login(browser, 'Storekeeper');
  const kcalls = [];
  k.page.on('request', (r) => kcalls.push(new URL(r.url()).pathname + new URL(r.url()).search));
  const knav = await collectNav(k.page);
  proof.check('§8.6 Storekeeper (no Settings.View): no «إعدادات الوحدة»', !(knav.items.bensup ?? []).includes('bset'), JSON.stringify(knav.items.bensup));
  await visit(k.page, `/beneficiaries/${fid}/needs`);
  await k.page.waitForTimeout(1500);
  const medical = kcalls.filter((c) => /health|hasDisabledMember/i.test(c));
  proof.check('§8.6 without Health: no health request, the sensitive roots hidden (server)', medical.length === 0, medical.join(' | ') || `${kcalls.length} requests`);
  await proof.step(k, 'acceptance as Storekeeper');
  await k.context.close();

  const acc = await login(browser, 'Accountant');
  const anav = await collectNav(acc.page);
  // INV3-W: since RVF (H7) the sponsors page opens for Finance.Sponsorships.View too, so «الداعمون» is the Accountant's only
  // item in the beneficiaries module.
  proof.check('§8.6 Accountant: Finance «الكفالات» yes, the beneficiaries module only «الداعمون»', (anav.items.fin ?? []).includes('fspn') && (anav.items.bensup ?? []).every((id) => id === 'spons'), `${JSON.stringify(anav.items.fin)} / ${JSON.stringify(anav.items.bensup ?? [])}`);
  await visit(acc.page, '/finance/sponsorships?tab=sponsorships');
  await acc.page.locator('[data-testid^="sponsorship-month-"]').first().waitFor({ timeout: 15000 }).catch(() => {});
  await proof.step(acc, 'acceptance as Accountant');
  await acc.context.close();

  const im = await login(browser, 'InventoryManager');
  const [ires] = await Promise.all([waitList(im.page, '/api/finance/sponsors'), visit(im.page, '/sponsors')]);
  const irows = await ires.json();
  proof.check('§8.6 InventoryManager: sponsors listed with no money (server-side)', irows.length > 0 && irows.every((r) => r.totalDue === null));
  await proof.step(im, 'acceptance as InventoryManager');
  await im.context.close();
} catch (e) {
  proof.fail(`crashed: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
  log('§8.7 (forms) is proved by rd2-r5.mjs (20 form checks) and rd2-r4.mjs / rd2-r6.mjs (the dialogs).');
}
