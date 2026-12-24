// FC Z — the acceptance dry run of FAMILY-MODULE-PLAN §9 on dev, walked through the WEB with real roles, against the
// sample family «KPROOF-FC أسرة العينة» (seeded through the API by association_api `scripts/fc/seed-sample-family.mjs`,
// idempotent). Screenshots go to association_api/docs/proof-shots/Z-*.png.
//
//   §9.1 the family is listed with its head; its five people are shown.
//   §9.2 registration in one step is fcw0's (quoted in PROGRESS ## Z).
//   §9.3 address chain, housing, research, net −500 / per person −100 on screen.
//   §9.4 needs: the medical need gets a report document; «زواج» is excluded for the married son and the 12-year-old.
//        NWF N5 retired the need-line steps (a second line joining a need, a line → «انتظار» moving the family).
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
import { clickTid, closeOverlay, openTab } from './famlib.mjs';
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
  await im.page.getByTestId('families-search').fill(SAMPLE);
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
  // NWF N5 (one need = one item with a type): the need-line steps are retired - «a second line joins the need
  // (created=false)» twice, «the fridge line → انتظار with نقل الأسرة» and «the family is on قائمة الانتظار» (a line
  // status and its family prompt no longer exist; «غير متاح» is a tag the stock decides, N2). Ported: the medical report
  // document (the need window's «المرفقات») and the «زواج» eligibility (the category picker's hint per person).
  await openTab(im.page, visit, familyId, 'needs');
  const needs = await must('Admin', 'GET', `/api/families/${familyId}/needs`);
  const medical = needs.find((n) => n.rootId === ROOT.medical && n.description === 'KPROOF متابعة قلب');
  const fridge = needs.find((n) => n.rootId === ROOT.appliances && n.status !== 'Cancelled');
  await im.page.getByTestId(`need-row-${medical.number}`).waitFor({ timeout: 15000 });
  const docTypes = await must('Admin', 'GET', '/api/families/lookups/case/document-types');
  const report = docTypes.find((d) => d.nameAr.includes('تقرير طبي')) ?? docTypes[0];
  // The need window opens from the row; a document is the dialog `need-document-dialog` («رفع»).
  await im.page.getByTestId(`need-status-${medical.number}`).click();
  await im.page.getByTestId('need-doc-add').waitFor({ timeout: 10000 });
  await clickTid(im.page, 'need-doc-add');
  const docDlg = im.page.getByTestId('need-document-dialog');
  const png = join(API_DIR, 'docs', 'proof-shots', 'Z-1-list.png');
  await docDlg.locator('input[type="file"]').setInputFiles(png);
  await docDlg.getByTestId('need-doc-type').locator('select').selectOption(report.id);
  const [docRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/needs/${medical.id}/documents`)),
    clickTid(docDlg, 'dialog-save'),
  ]);
  proof.check('§9.4 a medical report document', docRes.status() === 200, String(docRes.status()));
  await im.page.locator('app-need-window .doc-row').first().waitFor({ timeout: 10000 });
  await shot(im.page, '4-medical-window');
  await im.page.getByTestId('drawer-close').first().click();

  // «زواج» per person: the married son and the 12-year-old get it excluded with the reason; the daughter does not.
  await clickTid(im.page, 'profile-need-add');
  const create = im.page.getByTestId('need-create');
  await create.waitFor({ timeout: 10000 });
  const person = create.getByTestId('need-person').locator('select');
  const hintFor = async (name) => {
    const value = await person.locator('option', { hasText: name }).first().getAttribute('value');
    await person.selectOption(value);
    await im.page.waitForTimeout(300);
    return (await create.getByTestId('need-category-excluded').count()) ? ((await create.getByTestId('need-category-excluded').textContent()) ?? '') : '';
  };
  const son = await hintFor('KPROOF-FC الابن المتزوج');
  const child = await hintFor('KPROOF-FC الطفل');
  const daughter = await hintFor('KPROOF-FC الابنة');
  proof.check('§9.4 «زواج»: excluded for the married son and the 12-year-old with the reason, offered for the daughter',
    son.includes('زواج') && child.includes('زواج') && !daughter.includes('زواج'), `${son} | ${child} | ${daughter}`);
  await shot(im.page, '4-marriage-eligibility');
  await closeOverlay(im.page, create);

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
    await sk.page.getByTestId(`need-row-${fridge.number}`).waitFor({ timeout: 15000 });
    const needsText = (await sk.page.locator('main').textContent()) ?? '';
    proof.check('§9.5 no medical row, no medical text', (await sk.page.getByTestId(`need-row-${medical.number}`).count()) === 0 && !needsText.includes('متابعة قلب') && !needsText.includes('KPROOF صورة إيكو'));
    await shot(sk.page, '5-no-health-needs');
    await openTab(sk.page, visit, familyId, 'attachments');
    await sk.page.waitForLoadState('networkidle');
    proof.check('§9.5 no medical document in «المرفقات»', !((await sk.page.locator('main').textContent()) ?? '').includes(medical.number));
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
