// FC Z — the acceptance dry run of FAMILY-MODULE-PLAN §9 on dev, walked through the WEB with real roles, against the
// sample family «KPROOF-FC أسرة العينة» (seeded through the API by association_api `scripts/fc/seed-sample-family.mjs`,
// idempotent). Screenshots go to association_api/docs/proof-shots/Z-*.png.
//
//   §9.1 the family is listed with its head; its five people are shown.
//   §9.2 registration in one step is fcw0's (quoted in PROGRESS ## Z).
//   §9.3 address chain, housing, research, net −500 / per person −100 on screen.
//   §9.4 needs: the medical need gets a second line (joins, created=false) and a report document; «زواج» names the
//        married son and the 12-year-old as ineligible; the fridge line → «انتظار» with «نقل الأسرة» → the family waits;
//        a second appliance line joins the fridge's need.
//   §9.5 a user without Health (Storekeeper) sees no medical card, document or history text — and, with a temporary
//        Export grant, the exported PDF has none either.
//   §9.6 PDF and Word export of the sample family: Arabic names, the logo image on every PDF page, the export number in
//        the audit (`ben."FamilyExports"` + `shared.audit_logs`).
//   §9.7 Accountant and Storekeeper: zero 403 on the families screens they reach (w12 covers every page).
// Test data: the KPROOF sample family; nothing is deleted (BR-007). A rerun adds lines again (a dry run, KPROOF data).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_DIR, must, tokenFor } from './api.mjs';
import { sql1 } from './crlib.mjs';
import { clickTid, closeOverlay, openTab, wizardNext, wizardSave } from './famlib.mjs';
import { latinWords, launch, log, login, Proof, visibleGuids, visit } from './login.mjs';

const proof = new Proof('fcz');
const SHOTS = join(API_DIR, 'docs', 'proof-shots');
mkdirSync(SHOTS, { recursive: true });
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `Z-${name}.png`), fullPage: false });
const SAMPLE = 'KPROOF-FC أسرة العينة';
const ROOT = { medical: '0f1c0205-0000-7000-8000-000001000000', marriage: '0f1c0205-0000-7000-8000-000002000000', appliances: '0f1c0205-0000-7000-8000-000003000000' };

execFileSync('node', [join(API_DIR, 'scripts', 'fc', 'seed-sample-family.mjs')], { cwd: API_DIR, stdio: 'inherit', env: { ...process.env, AMS_KPROOF_CONFIRM: 'ams_modular' } });
const familyId = sql1(`select "Id" from ben."Families" where "NameAr"='${SAMPLE}'`);
const family = await must('Admin', 'GET', `/api/families/${familyId}`);
log(`sample family ${family.familyNumber} ${familyId}`);

/** pdftotext splits the lam-alef ligature («اال») and keeps the bidi marks: normalise before comparing (the A4 proofs' way). */
const pdfText = (path) => execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' }).replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/اال/g, 'ال').replace(/\s+/g, ' ');

const browser = await launch();
try {
  // ─── §9.1 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const im = await login(browser, 'InventoryManager');
  await visit(im.page, '/families');
  await im.page.getByTestId('family-search').fill(SAMPLE);
  const row = im.page.locator('tr', { hasText: family.familyNumber }).first();
  await row.waitFor({ timeout: 15000 });
  proof.check('§9.1 listed with its head', ((await row.textContent()) ?? '').includes('KPROOF-FC الأب'));
  await shot(im.page, '1-list');
  // RD2: every household tab is its own URL (/beneficiaries/<id>/<tab>).
  await openTab(im.page, visit, familyId, 'members');
  await im.page.getByText('KPROOF-FC الطفل').first().waitFor({ timeout: 15000 });
  const members = (await im.page.locator('main').textContent()) ?? '';
  proof.check('§9.1 the five people', ['الأب', 'الأم', 'الابن المتزوج', 'الابنة', 'الطفل'].every((n) => members.includes(`KPROOF-FC ${n}`)));
  await shot(im.page, '1-members');

  // ─── §9.3 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  await openTab(im.page, visit, familyId, 'general');
  const addr = (await im.page.getByTestId('ben-address').textContent()) ?? '';
  proof.check('§9.3 the address chain (governorate first)', addr.includes(family.standardAddress.governorateAr), addr);
  await openTab(im.page, visit, familyId, 'money');
  const net = (await im.page.getByTestId('money-net').textContent()) ?? '';
  const per = (await im.page.getByTestId('money-per-capita').textContent()) ?? '';
  proof.check('§9.3 net −500.00, per person −100.00 (red)', net.includes('-500.00') && per.includes('-100.00') && (await im.page.getByTestId('money-net').getAttribute('class'))?.includes('negative'), `${net} / ${per}`);
  await shot(im.page, '3-money');
  await openTab(im.page, visit, familyId, 'housing');
  const housing = (await im.page.getByTestId('housing-view').textContent()) ?? '';
  proof.check('§9.3 housing in Arabic', housing.includes('منزل') && housing.includes('إيجار'), housing.slice(0, 80));
  await openTab(im.page, visit, familyId, 'research');
  proof.check('§9.3 research «تستحق»', ((await im.page.getByTestId('research-opinion').textContent()) ?? '').includes('تستحق'));

  // ─── §9.4 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  await openTab(im.page, visit, familyId, 'needs');
  const needs = await must('Admin', 'GET', `/api/families/${familyId}/needs`);
  const medical = needs.find((n) => n.rootId === ROOT.medical);
  const fridge = needs.find((n) => n.rootId === ROOT.appliances);
  const drawer = im.page.getByTestId('need-drawer');
  const medCard = im.page.getByTestId(`need-card-${medical.needNumber}`);
  await medCard.waitFor({ timeout: 15000 });
  // RD2: «+ بند» opens the wizard `need-drawer` (category · item · qty · review).
  await clickTid(medCard, `need-add-line-${medical.needNumber}`);
  await wizardNext(drawer);
  const cat = drawer.getByTestId('need-category').locator('select');
  await cat.locator('option').nth(1).waitFor({ state: 'attached', timeout: 15000 });
  await cat.selectOption({ index: Math.min(2, (await cat.locator('option').count()) - 1) });
  await drawer.getByTestId('need-description').locator('input').fill('KPROOF صورة إيكو');
  await wizardNext(drawer);
  await drawer.getByTestId('need-quantity').locator('input').fill('1');
  await drawer.getByTestId('need-unit-cost').locator('input').fill('400');
  const [medRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/families/${familyId}/need-lines`)),
    wizardSave(drawer),
  ]);
  const medAdd = await medRes.json();
  proof.check('§9.4 the medical need\'s second line joins it (created=false)', medAdd.created === false && medAdd.needNumber === medical.needNumber, `${medAdd.created} ${medAdd.needNumber}`);
  const docTypes = await must('Admin', 'GET', '/api/families/lookups/case/document-types');
  const report = docTypes.find((d) => d.nameAr.includes('تقرير طبي')) ?? docTypes[0];
  // RD2: a need document is the dialog `need-document-dialog` («رفع»).
  await clickTid(medCard, `need-doc-add-${medical.needNumber}`);
  const docDlg = im.page.getByTestId('need-document-dialog');
  const png = join(API_DIR, 'docs', 'proof-shots', 'Z-1-list.png');
  await docDlg.locator('input[type="file"]').setInputFiles(png);
  await docDlg.getByTestId('need-doc-type').locator('select').selectOption(report.id);
  const [docRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/needs/${medical.id}/documents`)),
    clickTid(docDlg, 'dialog-save'),
  ]);
  proof.check('§9.4 a medical report document', docRes.status() === 200, String(docRes.status()));
  await medCard.locator('.doc-row').first().waitFor({ timeout: 10000 });

  // RD2: a fresh page so «+ بند احتياج» opens on its first step (see fcw2's wizard-reopen product finding).
  await openTab(im.page, visit, familyId, 'needs');
  await clickTid(im.page, 'need-add');
  await drawer.getByTestId('need-root').locator('select').selectOption(ROOT.marriage);
  const excluded = (await drawer.getByTestId('need-excluded').textContent()) ?? '';
  const offered = await drawer.getByTestId('need-person').locator('option').allTextContents();
  proof.check('§9.4 «زواج»: the married son and the 12-year-old are not offered, with the reason', excluded.includes('الابن المتزوج') && excluded.includes('الطفل') && !offered.some((o) => o.includes('الابن المتزوج') || o.includes('الطفل')) && offered.some((o) => o.includes('الابنة')), excluded);
  await shot(im.page, '4-marriage-eligibility');
  await closeOverlay(im.page, drawer);

  const fridgeLine = fridge.lines.find((l) => l.status !== 'Cancelled');
  const fCard = im.page.getByTestId(`need-card-${fridge.needNumber}`);
  if (fridgeLine.status !== 'Waiting') {
    // RD2: the line status is the dialog `need-status-dialog`.
    await clickTid(fCard, `need-line-status-${fridgeLine.id}`);
    const stDlg = im.page.getByTestId('need-status-dialog');
    await stDlg.getByTestId('need-status-select').locator('select').selectOption('Waiting');
    await stDlg.getByTestId('need-status-note').locator('textarea').fill('KPROOF لا يتوفر جهاز حاليًا');
    await stDlg.getByTestId('need-mark-family').check().catch(() => null);
    await shot(im.page, '4-waiting-prompt');
    await clickTid(stDlg, 'dialog-save');
    await fCard.getByTestId(`need-line-${fridgeLine.id}`).filter({ hasText: 'انتظار' }).waitFor({ timeout: 10000 });
  }
  const famAfter = await must('Admin', 'GET', `/api/families/${familyId}`);
  proof.check('§9.4 the fridge waits and the family is on the waiting list', famAfter.status === 'Waiting', famAfter.status);
  await clickTid(fCard, `need-add-line-${fridge.needNumber}`);
  await wizardNext(drawer);
  const c2 = drawer.getByTestId('need-category').locator('select');
  await c2.locator('option').nth(1).waitFor({ state: 'attached', timeout: 15000 });
  if (!(await c2.inputValue())) await c2.selectOption({ index: 1 });
  const [fRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/families/${familyId}/need-lines`)),
    wizardSave(drawer),
  ]);
  const fAdd = await fRes.json();
  proof.check('§9.4 a second appliance line joins the fridge\'s need', fAdd.created === false && fAdd.needNumber === fridge.needNumber, `${fAdd.created} ${fAdd.needNumber}`);
  await shot(im.page, '4-needs');
  await visit(im.page, '/families?tab=waiting');
  await im.page.getByTestId('waiting-search').fill(SAMPLE);
  await im.page.getByTestId('waiting-table').getByText(family.familyNumber).first().waitFor({ timeout: 15000 });
  proof.check('§9.4 the family is on «قائمة الانتظار»', true);
  await shot(im.page, '4-waiting-list');

  // ─── §9.6 export ──────────────────────────────────────────────────────────────────────────────────────────────────
  const exportAs = async (page, actionId) => {
    await page.getByTestId('family-export').click();
    const [dl, res] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.waitForResponse((r) => r.url().includes(`/api/families/${familyId}/export`), { timeout: 30000 }),
      page.locator(`[data-action-id="${actionId}"]`).click(),
    ]);
    const path = await dl.path();
    return { name: dl.suggestedFilename(), path, size: readFileSync(path).length, number: (await res.allHeaders())['x-export-number'] };
  };
  await visit(im.page, `/families/${familyId}`);
  const pdf = await exportAs(im.page, 'dossier-pdf');
  const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [pdf.path], { encoding: 'utf8' }))?.[1] ?? 0);
  const images = execFileSync('pdfimages', ['-list', pdf.path], { encoding: 'utf8' }).split('\n').slice(2).filter((l) => l.trim()).map((l) => Number(l.trim().split(/\s+/)[0]));
  const pagesWithImage = new Set(images).size;
  proof.check(`§9.6 PDF «${pdf.name}» ${pdf.size} B, ${pages} pages, the logo on every page`, pdf.name === `ملف-مستفيد-${family.familyNumber}.pdf` && pages > 0 && pagesWithImage === pages, `${pagesWithImage}/${pages} pages with an image`);
  execFileSync('pdftoppm', ['-png', '-r', '60', '-f', '1', '-l', '1', pdf.path, join(SHOTS, 'Z-6-dossier')]);
  const withHealth = pdfText(pdf.path);
  proof.check('§9.5 control: WITH Health the dossier has the medical section and line', withHealth.includes('حتياجات الطبية') && ['متابعة قلب', 'بلق ةعباتم'].some((t) => withHealth.includes(t)));
  const docx = await exportAs(im.page, 'dossier-docx');
  proof.check(`§9.6 Word «${docx.name}» ${docx.size} B`, docx.name === `ملف-مستفيد-${family.familyNumber}.docx`);
  const audited = sql1(`select count(*) from ben."FamilyExports" e where e."ExportNumber" in ('${pdf.number}','${docx.number}')
    and exists (select 1 from shared.audit_logs a where a.entity_id = e."Id"::text and a.action = 1)`);
  proof.check(`§9.6 the audit shows the export numbers (${pdf.number}, ${docx.number})`, audited === '2', audited);

  // ─── §9.5 without Health ─────────────────────────────────────────────────────────────────────────────────────────
  const claims = JSON.parse(Buffer.from((await tokenFor('Storekeeper')).split('.')[1], 'base64url').toString('utf8'));
  const skId = claims.sub ?? claims['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'];
  await must('Admin', 'POST', `/api/employees/${skId}/permissions/grant`, { permission: 'Inventory.Beneficiaries.Export', reason: 'KPROOF fcz: §9.5 export without Health', expiresAt: null });
  try {
    const sk = await login(browser, 'Storekeeper');
    const forbidden = [];
    const medicalCalls = [];
    sk.page.on('response', (r) => {
      if (r.status() === 403) forbidden.push(r.url());
      if (r.url().includes(medical.id)) medicalCalls.push(r.url());
    });
    await openTab(sk.page, visit, familyId, 'needs');
    await sk.page.getByTestId(`need-card-${fridge.needNumber}`).waitFor({ timeout: 15000 });
    const needsText = (await sk.page.locator('main').textContent()) ?? '';
    proof.check('§9.5 no medical card, no medical text', (await sk.page.getByTestId(`need-card-${medical.needNumber}`).count()) === 0 && !needsText.includes('متابعة قلب') && !needsText.includes('KPROOF صورة إيكو'));
    await shot(sk.page, '5-no-health-needs');
    await openTab(sk.page, visit, familyId, 'attachments');
    await sk.page.waitForLoadState('networkidle');
    proof.check('§9.5 no medical document in «المرفقات»', !((await sk.page.locator('main').textContent()) ?? '').includes(medical.needNumber));
    await openTab(sk.page, visit, familyId, 'history');
    await sk.page.getByTestId('audit-redacted').first().waitFor({ timeout: 15000 });
    proof.check('§9.5 the history shows «بيانات صحية مخفية», never the text', !((await sk.page.locator('main').textContent()) ?? '').includes('متابعة قلب'));
    await shot(sk.page, '5-no-health-history');
    await openTab(sk.page, visit, familyId, 'general');
    const skPdf = await exportAs(sk.page, 'dossier-pdf');
    const text = pdfText(skPdf.path);
    // The medical LINES (their descriptions and place) and section 5; an expense TYPE's name («كشف طبي / … / أشعة») is a
    // lookup, not health data, and stays.
    const medicalText = ['متابعة قلب', 'بلق ةعباتم', 'KPROOF مستشفى', 'ىفشتسم', 'حتياجات الطبية', 'صورة إيكو', 'وكيإ ةروص'].filter((t) => text.includes(t));
    writeFileSync(join(SHOTS, '..', '..', '..', 'association_web', 'e2e', 'cloud', 'out', 'fcz-no-health.txt'), text);
    proof.check('§9.5 the export without Health has no medical line or section', medicalText.length === 0, medicalText.join(', ') || `${text.length} chars`);
    proof.check('§9.5 no request for the medical need, zero 403', medicalCalls.length === 0 && forbidden.length === 0, `${medicalCalls.length} / ${forbidden.length}`);
    const words = await latinWords(sk.page, 'main', { allow: ['KPROOF', 'FC'] });
    proof.check('§9.5 Arabic only, no GUID', words.length === 0 && (await visibleGuids(sk.page)).length === 0, words.join(', ') || 'clean');
    await sk.context.close();
  } finally {
    await must('Admin', 'DELETE', `/api/employees/${skId}/permissions/Inventory.Beneficiaries.Export`);
    log('the Storekeeper grant was reset');
  }

  // ─── §9.7 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  for (const role of ['Accountant', 'Storekeeper']) {
    const s = await login(browser, role);
    const forbidden = [];
    s.page.on('response', (r) => { if (r.status() === 403) forbidden.push(new URL(r.url()).pathname); });
    if (role === 'Storekeeper') {
      await visit(s.page, '/families');
      await visit(s.page, `/families/${familyId}`);
    } else {
      await visit(s.page, '/finance/sponsorships');
    }
    await s.page.waitForLoadState('networkidle');
    proof.check(`§9.7 ${role}: zero 403`, forbidden.length === 0, forbidden.join(', ') || 'none');
    await s.context.close();
  }
} catch (error) {
  proof.check('crashed', false, String(error?.stack ?? error));
} finally {
  await browser.close();
  proof.finish();
}
