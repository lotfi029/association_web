// KWZ workflow (KITCHEN-V2-WEB-PLAN §5): real actions through the screens, against the live API, as Admin.
//   0. a meal created through the «جديد» quick-create window;
//   1. a run confirmed in the line card's dialog → the run, its batch and the produced servings;
//   2. a dispatched distribution delivered in its page's dialog (receiver, a shortfall with its reason) and a proof uploaded;
//   3. the run deleted through the shared delete dialog (preview → reason → cascade → delete) - KPROOF data only.
// The setup (kitchen, store, items, meal, approved line, received materials) uses the API's own kv2 proof library.
//   AMS_TEST_PASSWORD=… AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/cloud/kw2-flow.mjs
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR } from './api.mjs';
import { launch, login, log, visibleGuids, WEB_URL } from './login.mjs';

const kv2 = await import(pathToFileURL(join(API_DIR, 'scripts', 'kproof', 'kv2', 'kv2lib.mjs')).href);
const { api, addDays, sql1 } = kv2;
let failed = 0;
const check = (ok, what) => {
  log(`${ok ? 'PASS' : 'FAIL'} ${what}`);
  if (!ok) failed++;
};
const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString();

const admin = await kv2.adminToken();
const w = await kv2.world(admin);
const m = await kv2.acceptanceMeals(admin, w);
const q = (await api('POST', '/api/kitchen/production-requests', admin, {
  kitchenId: w.kitchenId, seasonId: null, sponsorSupplierId: null, requestedOn: null, periodFrom: null, periodTo: null, responsibleEmployeeId: null, notes: 'KPROOF KWZ',
  lines: [{ mealId: m.lentilSoup.id, servings: 60, plannedDate: addDays(0), sponsorSupplierId: null, operationalPlanId: null, recipeVersionId: null }],
})).id;
await api('POST', `/api/kitchen/production-requests/${q}/approve`, admin, {});
const lineId = (await api('GET', `/api/kitchen/production-requests/${q}`, admin)).lines[0].id;
const mr = await api('POST', `/api/kitchen/production-lines/${lineId}/request-materials`, admin, { sourceWarehouseId: w.main, purchase: false, requestedDeliveryDate: null, notes: null });
await api('POST', `/api/inventory/stock-transfers/${mr.transferDocumentId}/dispatch`, admin, {});
await api('POST', `/api/kitchen/transfers/${mr.transferDocumentId}/receive`, admin, { lines: null, shortfallReason: null });
// A batch for the distribution step, made by the API so step 2 does not depend on step 1.
await api('POST', '/api/kitchen/production-runs', admin, { lineId, runDate: null, startAtUtc: hoursAgo(4), endAtUtc: hoursAgo(3), servings: 20, ingredients: null, notes: null });

const browser = await launch();
try {
  const { page, net } = await login(browser, 'Admin');

  // 0. a meal created through the «جديد» window (quick-create)
  await page.goto(`${WEB_URL}/kitchen/masters?tab=meals&new=1`);
  await page.waitForLoadState('networkidle');
  const qc = page.getByTestId('kmeal-create');
  await qc.waitFor();
  const mealName = `KPROOF وجبة KWZ ${w.t}`;
  await qc.getByLabel('اسم الوجبة').fill(mealName);
  await qc.getByLabel('الوحدة').fill('علبة');
  await qc.getByLabel('مدة الصلاحية').fill('6');
  const [mealRes] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/kitchen/meals') && r.request().method() === 'POST'),
    qc.getByRole('button', { name: 'إنشاء الوجبة' }).click(),
  ]);
  log(`  POST /meals -> ${mealRes.status()}`);
  check(mealRes.status() === 201 && sql1(`select count(*) from kit."Meals" where "NameAr"='${mealName}'`) === '1', 'a meal is created from the quick-create window');

  // 1. confirm a run in the browser
  await page.goto(`${WEB_URL}/kitchen/lines/${lineId}`);
  await page.waitForLoadState('networkidle');
  await page.getByTestId('line-run').click();
  const dialog = page.getByTestId('kitchen-run-confirm');
  await dialog.waitFor();
  await page.waitForLoadState('networkidle');
  await dialog.getByLabel('عدد الحصص').fill('15');
  // Review fix: a changed servings count must be recalculated before confirming (the rows are the preview's quantities).
  const previewWait = page.waitForResponse((r) => r.url().includes('/run-preview') && r.status() === 200, { timeout: 15000 });
  await dialog.getByRole('button', { name: 'إعادة حساب الكميات' }).click();
  await previewWait;
  await dialog.getByLabel('وقت البداية').fill('05:00');
  await dialog.getByLabel('وقت النهاية').fill('06:00');
  const runWait = page.waitForResponse((r) => r.url().endsWith('/api/kitchen/production-runs') && r.request().method() === 'POST', { timeout: 15000 });
  await dialog.getByRole('button', { name: 'تأكيد التشغيلة' }).click();
  const runRes = await runWait.catch(async (e) => {
    log(`  dialog says: ${(await dialog.innerText()).replace(/\s+/g, ' ').slice(0, 600)}`);
    throw e;
  });
  const run = await runRes.json().catch(() => ({}));
  log(`  POST /production-runs -> ${runRes.status()} ${run.number ?? run.title ?? ''}`);
  check([200, 201].includes(runRes.status()) && !!run.batchId, 'the run is confirmed from the line card and makes a batch');
  const produced = sql1(`select "ProducedServings" from kit."ProductionLines" where "Id"='${lineId}'`);
  check(produced === '35', `the line has produced 20 + 15 = ${produced}`);

  // 2. deliver a distribution and upload its proof
  const d = (await api('POST', '/api/kitchen/meal-distributions', admin, {
    kitchenId: w.kitchenId, seasonId: null, method: 'Direct', destinationId: null, recipientNote: 'KPROOF KWZ مدرسة', plannedDate: addDays(0), mode: 'Bulk',
    lines: [{ mealId: m.lentilSoup.id, familyId: null, quantity: 10, overrideBatchId: null }],
  })).id;
  await api('POST', `/api/kitchen/meal-distributions/${d}/approve`, admin, {});
  await api('POST', `/api/kitchen/meal-distributions/${d}/dispatch`, admin, {});
  await page.goto(`${WEB_URL}/kitchen/meal-distributions/${d}`);
  await page.waitForLoadState('networkidle');
  await page.getByTestId('kmd-deliver').click();
  const dd = page.getByTestId('kmd-deliver-dialog');
  await dd.waitFor();
  await dd.getByLabel('اسم المستلم').fill('KPROOF مدير المدرسة');
  const qty = dd.locator('input[type="number"]').first();
  await qty.fill('8');
  await dd.getByLabel('سبب النقص (تُسجَّل الحصص الناقصة هدرًا)').fill('KPROOF انسكبت حصتان');
  const [delRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(`/meal-distributions/${d}/deliver`)),
    dd.getByRole('button', { name: 'تأكيد التسليم' }).click(),
  ]);
  log(`  POST /deliver -> ${delRes.status()}`);
  const status = sql1(`select "Status" from kit."MealDistributions" where "Id"='${d}'`);
  check(delRes.status() === 204 && status === '4', `delivered with a shortfall (status ${status} = Delivered)`);
  const png = join(tmpdir(), 'kwz-proof.png');
  writeFileSync(png, Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5f0000000049454e44ae426082', 'hex'));
  await page.waitForLoadState('networkidle');
  const [upRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(`/meal-distributions/${d}/proof`) && r.request().method() === 'PUT'),
    page.locator('input[type="file"]').first().setInputFiles(png),
  ]);
  const shown = await page.getByTestId('kmd-proof-download').waitFor({ timeout: 10000 }).then(() => true, () => false);
  log(`  PUT /proof -> ${upRes.status()}`);
  check(upRes.status() === 204 && shown, 'the proof is uploaded and offered for download');

  // 3. delete the browser's run through the shared dialog
  await page.goto(`${WEB_URL}/kitchen/runs/${run.id}`);
  await page.waitForLoadState('networkidle');
  await page.getByTestId('run-delete').click();
  const del = page.getByTestId('kitchen-delete-dialog');
  await page.getByTestId('kitchen-delete-preview').waitFor();
  const preview = await page.getByTestId('kitchen-delete-preview').innerText();
  log(`  preview: ${preview.replace(/\s+/g, ' ').slice(0, 160)}`);
  check((await visibleGuids(page)).length === 0, 'the preview names no ids');
  await page.getByTestId('kitchen-delete-reason').locator('textarea').fill('KPROOF KWZ حذف تشغيلة تجربة');
  if (await page.getByTestId('kitchen-delete-cascade').count()) await page.getByTestId('kitchen-delete-cascade').check();
  const [delRun] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(`/production-runs/${run.id}`) && r.request().method() === 'DELETE'),
    del.getByRole('button', { name: 'حذف' }).click(),
  ]);
  const gone = sql1(`select count(*) from kit."ProductionRuns" where "Id"='${run.id}'`);
  const logged = sql1(`select count(*) from kit."DeletionLog" where "EntityId"='${run.id}'`);
  log(`  DELETE run -> ${delRun.status()}; rows left ${gone}; log entries ${logged}`);
  check(delRun.status() === 200 && gone === '0' && logged === '1', 'the run is deleted and logged');
  check(sql1(`select "ProducedServings" from kit."ProductionLines" where "Id"='${lineId}'`) === '20', 'the line is back to 20 produced');

  const bad = net.filter((c) => c.status >= 400 && !c.path.includes('/auth/'));
  check(bad.length === 0, `no failed API call in the browser (${bad.map((c) => `${c.method} ${c.path} ${c.status}`).join(', ') || 'none'})`);
} finally {
  await browser.close();
}
log(failed ? `kw2-flow: ${failed} failed` : 'kw2-flow: all pass');
process.exit(failed ? 1 : 0);
