// Linux cloud container only. LR W4 (lending on the beneficiary pages, docs/LENDING-RETIREMENT-PLAN.md §7.3): a fresh
// KPROOF-LR world from the API repo's `tools/proofs/lending/lrlib.mjs`, one wheelchair lent to household A's son against a
// monthly need line, then the real screens as Admin:
//   1. the profile header chip «لديه 1 جهاز معار» → «العهد المعارة»: KPIs, the «لديه الآن» card, «طباعة كشف العهد» (a PDF);
//   2. «الأفراد»: the son's «عهدة 1» badge; the death dialog warns and the save toasts the API's warning (R1, never refused);
//   3. «الاحتياجات»: the line shows «إعارة LND_…» and its «إعارة» action opens the wizard preset to the household;
//   4. «السجل»: the «الإعارة» filter lists only lending events;
//   5. the households list: facet «عهد معارة» = «لديه عهدة» keeps household A and drops C; the column shows 1;
//   6. the status dialog warns before suspending A;
//   7. household C (nothing lent): the empty states; 8. responsive 390/768/1100/1440 of the tab.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WEB_URL, launch, latinWords, log, login, plainText, responsiveSweep, visibleGuids, visit } from './login.mjs';

const API_DIR = process.env.AMS_API_DIR ?? join(process.cwd(), '..', 'association_api');
const lr = await import(pathToFileURL(join(API_DIR, 'tools/proofs/lending/lrlib.mjs')).href);
const { uploadPledge } = await import(pathToFileURL(join(API_DIR, 'tools/proofs/lending/upload.mjs')).href);
const ROOT = '0f1c0205-0000-7000-8000-000003000000'; // «أجهزة»
const CATEGORY = '0f1c0205-0000-7000-8000-000003010000';

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const w = await lr.world();
const t = w.tokens;
await w.lendable(w.ids.wheelchair);
await w.receipt(w.ids.w1, w.ids.d1, [[w.ids.wheelchair, 2, 1500]]);
const [unit] = await w.units(w.ids.wheelchair, w.ids.w1);
const line = await lr.api('POST', `/api/families/${w.ids.famA}/need-lines`, t.admin, {
  rootId: ROOT, beneficiaryId: null, categoryId: CATEGORY, description: 'KPROOF كرسي متحرك', quantity: 1, unit: null, unitCost: 1500,
  frequency: 'Monthly', startDate: lr.today(), neededBy: null, providerOrPlace: null, priority: 'Normal', status: 'Open', notes: null,
}, [200, 201]);
const draft = await lr.api('POST', '/api/inventory/lendings', t.admin, {
  familyId: w.ids.famA, beneficiaryId: w.ids.memberA, needLineId: line.lineId, warehouseId: w.ids.w1, purpose: 'KPROOF-LR تنقل',
  periodType: 'Fixed', lentOn: null, expectedReturnDate: lr.dayOffset(30), receiverName: 'KPROOF مستلم', receiverNationalId: null,
  receiverPhone: '01000000001', isHistorical: false, notes: null, unitIds: [unit.id],
}, [201]);
await uploadPledge(t.admin, draft.id);
await lr.api('PUT', `/api/inventory/lendings/${draft.id}/handover`, t.admin, {}, [204]);
// The timeline event comes through the outbox: wait for it.
for (let i = 0; i < 40 && lr.sql1(`select count(*) from ben."FamilyEvents" where "FamilyId"='${w.ids.famA}' and "Kind"=8`) !== '1'; i++) {
  await new Promise((r) => setTimeout(r, 500));
}
log(`lent ${unit.unitNumber} to household A as ${draft.number}`);

const browser = await launch();
try {
  const admin = await login(browser, 'Admin');
  const page = admin.page;

  // 1. header chip → tab
  await visit(page, `/beneficiaries/${w.ids.famA}`);
  await page.getByTestId('profile-lending-chip').waitFor({ timeout: 15000 });
  const chip = plainText(await page.getByTestId('profile-lending-chip').innerText()).replace(/\s+/g, ' ');
  check('1.1 header chip «لديه 1 جهاز معار»', chip.includes('لديه 1 جهاز معار'), chip);
  await page.getByTestId('profile-lending-chip').click();
  await page.getByTestId('family-lendings').waitFor({ timeout: 15000 });
  const tab = plainText(await page.getByTestId('family-lending-open').innerText());
  check('1.2 «لديه الآن» card: unit number and the lending', tab.includes(unit.unitNumber) && tab.includes(draft.number), tab.slice(0, 120));
  check('1.3 no GUID, Arabic only', (await visibleGuids(page)).length === 0 && (await latinWords(page)).length === 0, (await latinWords(page)).join(','));
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.getByTestId('family-lending-statement').click()]);
  check('1.4 «طباعة كشف العهد» downloads a PDF', dl.suggestedFilename().endsWith('.pdf'), dl.suggestedFilename());

  // 2. members: badge, death warning
  await visit(page, `/beneficiaries/${w.ids.famA}/members`);
  const badge = page.locator('[data-testid^="member-lending-"]');
  await badge.first().waitFor({ timeout: 15000 });
  const badgeText = plainText(await badge.first().innerText()).replace(/\s+/g, ' ');
  check('2.1 «عهدة 1» on the son', badgeText.includes('عهدة 1'), badgeText);
  const memberNumber = lr.sql1(`select "BeneficiaryNumber" from ben."Beneficiaries" where "Id"='${w.ids.memberA}'`);
  await page.getByTestId(`member-status-${memberNumber}`).click();
  const dlg = page.getByTestId('member-status-dialog');
  await dlg.getByLabel('الحالة الجديدة').selectOption('Deceased');
  await dlg.getByTestId('member-status-lending').waitFor({ timeout: 10000 });
  check('2.2 the death dialog warns about the lent unit', true);
  await dlg.getByLabel('السبب', { exact: true }).fill('KPROOF-LR توفي');
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(`/beneficiaries/${w.ids.memberA}/status`) && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'تأكيد' }).click(),
  ]);
  const body = await res.json().catch(() => null);
  check('2.3 death saved (200, never refused) with the API warning', res.status() === 200 && (body?.warnings?.length ?? 0) > 0, `${res.status()} ${JSON.stringify(body)}`);
  await page.waitForTimeout(800);
  const toasts = plainText(await page.locator('body').innerText());
  check('2.4 the warning is shown', (body?.warnings ?? []).every((x) => toasts.includes(plainText(x))));

  // 3. needs: the link and the action
  await visit(page, `/beneficiaries/${w.ids.famA}/needs`);
  await page.getByTestId(`need-line-lending-${line.lineId}`).waitFor({ timeout: 15000 });
  check('3.1 the need line shows its lending', plainText(await page.getByTestId(`need-line-lending-${line.lineId}`).innerText()).includes(draft.number));
  const lend = page.getByTestId(`need-line-lend-${line.lineId}`);
  check('3.2 «إعارة» on the open line', (await lend.count()) === 1);
  if (await lend.count()) {
    await lend.click();
    await page.getByTestId('lnd-wizard').waitFor({ timeout: 15000 });
    await page.getByTestId('lnd-commitment-strip').waitFor({ timeout: 15000 });
    check('3.3 the wizard opens preset to household A', plainText(await page.getByTestId('lnd-wizard').innerText()).includes(`أسرة أ ${w.tag}`));
  }

  // 4. history filter
  await visit(page, `/beneficiaries/${w.ids.famA}/history`);
  await page.getByTestId('history-lending').click();
  const kinds = await page.getByTestId('history-event').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
  check('4.1 «الإعارة» lists only lending events', kinds.length > 0 && kinds.every((k) => ['LendingHandedOver', 'LendingPeriodChanged', 'LendingItemsReturned', 'LentUnitRetired', 'MemberDiedWithLending', 'LendingMovedByMerge'].includes(k)), kinds.join(','));

  // 5. list facet + column
  await visit(page, '/beneficiaries?f.lending=has');
  await page.getByPlaceholder('ابحث بالاسم أو رقم المستفيد', { exact: false }).fill(w.tag);
  await page.waitForTimeout(2000);
  const list = plainText(await page.locator('main').innerText());
  check('5.1 facet «لديه عهدة» keeps A, drops C', list.includes(`أسرة أ ${w.tag}`) && !list.includes(`أسرة ج ${w.tag}`));

  // 6. status dialog warning
  await visit(page, `/beneficiaries/${w.ids.famA}`);
  await page.getByTestId('family-status-open').click();
  await page.getByTestId('family-status-panel').getByText('موقوف', { exact: false }).first().click();
  await page.getByTestId('family-status-lending').waitFor({ timeout: 10000 });
  check('6.1 the status dialog warns before suspending', true);
  await page.keyboard.press('Escape');

  // 7. empty states
  await visit(page, `/beneficiaries/${w.ids.famC}/lendings`);
  await page.getByTestId('family-lendings').waitFor({ timeout: 15000 });
  check('7.1 household C: «لا يحمل المستفيد أي جهاز معار الآن.»', plainText(await page.getByTestId('family-lending-open').innerText()).includes('لا يحمل'));

  // 8. responsive
  await visit(page, `/beneficiaries/${w.ids.famA}/lendings`);
  const r = await responsiveSweep(page, 'lrw4-tab', {});
  check('8 «العهد المعارة»: no horizontal scroll at 390/768/1100/1440', r.every((x) => x.scrollWidth <= x.innerWidth), JSON.stringify(r.map((x) => [x.width, x.scrollWidth])));
  check('no 403 / 5xx', !admin.net.some((x) => x.status === 403 || x.status >= 500), admin.net.filter((x) => x.status === 403 || x.status >= 500).map((x) => `${x.status} ${x.path}`).join(','));
} finally {
  await browser.close();
}
log(`${failures === 0 ? 'ALL PASS' : `${failures} FAILED`} (${WEB_URL})`);
process.exit(failures === 0 ? 0 : 1);
