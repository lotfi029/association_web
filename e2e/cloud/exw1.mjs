// FC W4 (families run) — live proofs of «تصدير» against the A5 API (data/reference/fc-baseline.ts).
//
//   0. Every GET route of FC_BASELINE answers (no 404 / 405) and the catalog is 204 (+ Inventory.Beneficiaries.Export).
//   1. InventoryManager (Export + Health), a KPROOF family: «تصدير» lists the dossier (بي دي إف / وورد), «اختيار
//      الأقسام…», the filled form and the blank form. The dossier PDF downloads under the server's Arabic name
//      (ملف-أسرة-BEN_….pdf), starts with %PDF, and the response is `no-store` with an X-Export-Number; the Word file is a
//      zip (PK). «اختيار الأقسام…» offers ten sections (5 «الاحتياجات الطبية» with Health); choosing 1 and 3 sends
//      `sections=1,3`; none chosen is refused client-side. The filled form downloads.
//   2. Storekeeper (View, no Export): the menu offers only the blank form, which downloads; never a 403.
//   3. The families list: «تصدير» offers the blank form.
//   4. Arabic only (the format names are «بي دي إف» / «وورد»), axe 0 serious, the sweep with the menu.
// Test data: KPROOF-EXW1-prefixed; nothing is deleted (BR-007).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { FC_BASELINE } from '../../src/app/data/reference/fc-baseline.ts';
import { INV3_BASELINE } from '../../src/app/data/inventory/inv3-baseline.ts';
import { api, must, tokenFor } from './api.mjs';
import { familyHead, createFamily } from './famlib.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('exw1');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const TAG = `KPROOF-EXW1 ${tag}`;
const ALLOW = ['KPROOF', 'EXW1', tag];

const statuses = await must('Admin', 'GET', '/api/families/lookups/social-statuses');
const caseTypes = await must('Admin', 'GET', '/api/families/lookups/case-types');
const familyId = (
  await createFamily((m, p, b) => must('Admin', m, p, b), {
    fullNameAr: `${TAG} أسرة`, phone: null, socialStatusId: statuses.find((s) => s.isActive).id, declaredHouseholdSize: null,
    address: null, notes: 'KPROOF FC-W4', caseTypeIds: [caseTypes.find((c) => c.isActive).id], priorityId: null,
    incomeStatusId: null, monthlyIncome: null, incomeSources: null, head: familyHead(`${TAG} رب`), members: [],
  })
).id;
const family = await must('Admin', 'GET', `/api/families/${familyId}`);

// ─── 0. routes and catalog ──────────────────────────────────────────────────────────────────────────────────────────
const catalog = await must('Admin', 'GET', '/api/permissions/catalog');
// INV3-W: the catalog is the V3 one now (FC added Export at 204; INV3 removed the old inventory permissions).
proof.check(`catalog = ${INV3_BASELINE.catalog}, Export present`, catalog.length === INV3_BASELINE.catalog && catalog.some((p) => p.permission === 'Inventory.Beneficiaries.Export'), String(catalog.length));
const missing = [];
for (const route of FC_BASELINE.routes.filter((r) => r.startsWith('GET '))) {
  const path = route.slice(4).replace('{kind}', 'governorates').replace('{id}', familyId);
  if (path.includes('/export')) continue; // proved by the downloads below (rate-limited)
  const r = await api('Admin', 'GET', path);
  if (r.status === 404 || r.status === 405) missing.push(`${route} → ${r.status}`);
}
proof.check('every GET route of the baseline answers', missing.length === 0, missing.join('; ') || `${FC_BASELINE.routes.length} routes`);

const browser = await launch();
/** Clicks a menu item and returns the download (name + bytes) and the HTTP response. */
async function exportVia(page, actionId, urlPart) {
  const [download, response] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.waitForResponse((r) => r.url().includes(urlPart), { timeout: 30000 }),
    page.locator(`[data-action-id="${actionId}"]`).click(),
  ]);
  const bytes = readFileSync(await download.path());
  log(`download «${download.suggestedFilename()}» ${bytes.length} bytes`);
  return { name: download.suggestedFilename(), bytes, response };
}
try {
  // ─── 1. InventoryManager ──────────────────────────────────────────────────────────────────────────────────────────
  const im = await login(browser, 'InventoryManager');
  await visit(im.page, `/families/${familyId}`);
  const menu = im.page.getByTestId('family-export');
  await menu.click();
  const actions = await im.page.locator('app-family-export .ams-menu-button__pop [data-action-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-action-id')));
  proof.check('the menu: dossier ×2, sections, filled form ×2, blank ×2', actions.join(',') === 'dossier-pdf,dossier-docx,sections,form-pdf,form-docx,blank-pdf,blank-docx', actions.join(','));
  const menuLatin = await latinWords(im.page, 'app-family-export .ams-menu-button__pop', { allow: ALLOW });
  proof.check('the menu: Arabic only', menuLatin.length === 0, menuLatin.join(', ') || 'none');
  await proof.axe(im, 'export menu open');

  const pdf = await exportVia(im.page, 'dossier-pdf', `/api/families/${familyId}/export`);
  proof.check(`dossier PDF: «${pdf.name}», %PDF`, pdf.name === `ملف-مستفيد-${family.familyNumber}.pdf` && pdf.bytes.subarray(0, 4).toString() === '%PDF', pdf.name);
  const headers = await pdf.response.allHeaders();
  proof.check('no-store + X-Export-Number', headers['cache-control'] === 'no-store' && /^EXP-\d{4}-/.test(headers['x-export-number'] ?? ''), `${headers['cache-control']} ${headers['x-export-number']}`);
  await menu.click();
  const docx = await exportVia(im.page, 'dossier-docx', `/api/families/${familyId}/export`);
  proof.check(`dossier Word: «${docx.name}», a zip`, docx.name.endsWith('.docx') && docx.bytes.subarray(0, 2).toString() === 'PK', docx.name);

  await menu.click();
  await im.page.locator('[data-action-id="sections"]').click();
  const box = im.page.getByTestId('export-sections');
  await box.waitFor();
  const boxes = box.locator('input[type="checkbox"]');
  proof.check('ten sections with Health («الاحتياجات الطبية» offered)', (await boxes.count()) === 10 && ((await box.textContent()) ?? '').includes('الاحتياجات الطبية'), String(await boxes.count()));
  for (let i = 0; i < 10; i++) await boxes.nth(i).uncheck();
  await im.page.getByTestId('export-dialog').getByTestId('dialog-save').locator('button').click();
  proof.check('no section → refused client-side', ((await box.getByTestId('export-error').textContent().catch(() => '')) ?? '').includes('قسمًا'));
  await boxes.nth(0).check();
  await boxes.nth(2).check();
  await box.getByTestId('export-format').locator('select').selectOption('docx');
  await proof.axe(im, 'export sections drawer');
  const secLatin = await latinWords(im.page, '[data-testid="export-sections"]', { allow: ALLOW });
  proof.check('sections drawer: Arabic only', secLatin.length === 0, secLatin.join(', ') || 'none');
  const [secDl, secRes] = await Promise.all([
    im.page.waitForEvent('download', { timeout: 30000 }),
    im.page.waitForResponse((r) => r.url().includes(`/api/families/${familyId}/export`), { timeout: 30000 }),
    im.page.getByTestId('export-dialog').getByTestId('dialog-save').locator('button').click(),
  ]);
  const secUrl = new URL(secRes.url());
  proof.check('sections=1,3, format docx, template dossier', secUrl.searchParams.get('sections') === '1,3' && secUrl.searchParams.get('format') === 'docx' && secRes.status() === 200, secUrl.search);
  proof.check('the chosen-sections file is a Word file', secDl.suggestedFilename().endsWith('.docx'));
  await box.waitFor({ state: 'detached', timeout: 10000 }).catch(() => null);

  await menu.click();
  const form = await exportVia(im.page, 'form-pdf', `/api/families/${familyId}/export`);
  proof.check(`filled form: «${form.name}»`, form.name === `استمارة-بحث-حالة-${family.familyNumber}.pdf` && form.bytes.subarray(0, 4).toString() === '%PDF', form.name);
  await proof.step(im, 'exports');
  await proof.sweep(im, 'exw1-family');

  // ─── 2. Storekeeper ───────────────────────────────────────────────────────────────────────────────────────────────
  const sk = await login(browser, 'Storekeeper');
  const forbidden = [];
  sk.page.on('response', (r) => { if (r.status() === 403) forbidden.push(r.url()); });
  await visit(sk.page, `/families/${familyId}`);
  await sk.page.getByTestId('family-export').click();
  const skActions = await sk.page.locator('app-family-export .ams-menu-button__pop [data-action-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-action-id')));
  proof.check('no Export: only the blank form', skActions.join(',') === 'blank-pdf,blank-docx', skActions.join(','));
  const blank = await exportVia(sk.page, 'blank-pdf', '/api/families/export/blank-form');
  proof.check(`blank form: «${blank.name}»`, blank.name === 'استمارة-بحث-حالة-فارغة.pdf' && blank.bytes.subarray(0, 4).toString() === '%PDF', blank.name);
  proof.check('Storekeeper: zero 403', forbidden.length === 0, forbidden.join(', ') || 'none');
  await sk.context.close();

  // ─── 2b. Export without Health: a per-user grant to the Storekeeper, reset afterwards (an override row, BR-007's
  //         recorded exception) ───────────────────────────────────────────────────────────────────────────────────────
  const claims = JSON.parse(Buffer.from((await tokenFor('Storekeeper')).split('.')[1], 'base64url').toString('utf8'));
  const me = { id: claims.sub ?? claims['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'] };
  await must('Admin', 'POST', `/api/employees/${me.id}/permissions/grant`, { permission: 'Inventory.Beneficiaries.Export', reason: 'KPROOF exw1: export without Health', expiresAt: null });
  try {
    const sx = await login(browser, 'Storekeeper');
    await visit(sx.page, `/families/${familyId}`);
    await sx.page.getByTestId('family-export').click();
    await sx.page.locator('[data-action-id="sections"]').click();
    const sbox = sx.page.getByTestId('export-sections');
    await sbox.waitFor();
    const n = await sbox.locator('input[type="checkbox"]').count();
    proof.check('Export without Health: nine sections, no «الاحتياجات الطبية»', n === 9 && !((await sbox.textContent()) ?? '').includes('الاحتياجات الطبية'), String(n));
    const [dl] = await Promise.all([sx.page.waitForEvent('download', { timeout: 30000 }), sx.page.getByTestId('export-dialog').getByTestId('dialog-save').locator('button').click()]);
    const file = await dl.path();
    const text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
    proof.check('the PDF without Health has no medical section', !text.includes('الطبية') && !text.includes('ةيبطلا'), `${text.length} chars`);
    await sx.context.close();
  } finally {
    await must('Admin', 'DELETE', `/api/employees/${me.id}/permissions/Inventory.Beneficiaries.Export`);
    log('the Storekeeper grant was reset');
  }

  // ─── 3. list ──────────────────────────────────────────────────────────────────────────────────────────────────────
  await visit(im.page, '/families');
  await im.page.getByTestId('family-export').click();
  const listActions = await im.page.locator('app-family-export .ams-menu-button__pop [data-action-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-action-id')));
  proof.check('the list: the blank form only', listActions.join(',') === 'blank-pdf,blank-docx', listActions.join(','));
  const listDocx = await exportVia(im.page, 'blank-docx', '/api/families/export/blank-form');
  proof.check('blank Word from the list', listDocx.name === 'استمارة-بحث-حالة-فارغة.docx' && listDocx.bytes.subarray(0, 2).toString() === 'PK', listDocx.name);
  await proof.axe(im, 'families list with the export menu');
} catch (error) {
  proof.check('crashed', false, String(error?.stack ?? error));
} finally {
  log(`family ${familyId}`);
  await browser.close();
  proof.finish();
}
