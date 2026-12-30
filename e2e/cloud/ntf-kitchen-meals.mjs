// The notifications of the kitchen's meals and purchases (association_docs#301), as the cook on a computer and on a phone, through the
// real /login. The stack has the notification center open for everyone.
//   1. Kinds 19, 25, 26, 27 and 28: each is in the list with its text and its record, Arabic only, and opens at its action with nothing
//      written: a new hand-out from the batch, the order at «تأكيد الأمر» and at the goods to receive, the document at «صرف», the line at the
//      rows to buy.
//   2. A batch that was deleted: «تم», and it opens with nothing left, never an error.
//   3. Meals that the system recorded as waste (20): no button; the row, or the name among several, opens the batch.
//   4. «مواعيد المتابعة» in the kitchen's settings: the manager changes the hours, and the kitchen's home follows them. Put back at the end.
// An order is made to be four days old, and the morning to come again, in the stack's database (as ntfkm.mjs of the API does).
// Data: KPROOF items, meals, lines and orders, new each run (klib.mjs), left as they end; one batch is deleted as a person deletes it.
//   node e2e/cloud/ntf-kitchen-meals.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR, must } from './api.mjs';
import { kitchenLine } from './klib.mjs';
import { failedCalls, latinWords, launch, login, Proof, readUntil, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf-kitchen-meals');
const [LINES, ORDERS, MEALS_OUT, SETTINGS] = ['/api/kitchen/production-lines', '/api/inventory/purchase-orders', '/api/kitchen/meal-distributions', '/api/kitchen/settings'];
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const list = (data) => (Array.isArray(data) ? data : data.items);
const { psqlText } = await import(pathToFileURL(join(API_DIR, 'scripts', 'lib', 'psql.mjs')).href);
const sql = (q) => psqlText(['-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-v', 'ON_ERROR_STOP=1', '-c', q]).trim();

// ─── data ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const batchOf = async (line) => {
  const batch = await readUntil(async () => list(await must('Admin', 'GET', '/api/kitchen/meal-batches')).find((b) => b.lineId === line.id), Boolean, 20000);
  return { id: batch.id, nameAr: batch.mealNameAr, mealId: line.mealId };
};
/** The line's order: a draft, or confirmed and on its way. */
async function bought(line, status = 'InProgress') {
  await must('Admin', 'POST', `${LINES}/${line.id}/purchase-order`, {
    lineIds: null, destinationWarehouseId: null, supplierId: null, purchaseOrderId: null, requestedDeliveryDate: null, notes: 'KPROOF', sendForApproval: status !== 'Draft', items: null,
  });
  const { materialRequests } = await readUntil(() => must('Admin', 'GET', `${LINES}/${line.id}`), (l) => l.materialRequests.some((r) => r.purchaseOrderStatus === status), 30000);
  return materialRequests.find((r) => r.purchaseOrderStatus === status).purchaseOrderId;
}
async function morning(...kinds) {
  const told = `select count(*) from ntf."Mornings" where "Kind" in (${kinds}) and "ToldOn" = date '${today}'`;
  await readUntil(async () => sql(told), (n) => n === String(kinds.length), 40000);
  sql(`update ntf."Mornings" set "ToldOn" = "ToldOn" - 1 where "Kind" in (${kinds})`);
  await readUntil(async () => sql(told), (n) => n === String(kinds.length), 40000);
}
const orderNumber = async (id) => (await must('Admin', 'GET', `${ORDERS}/${id}`)).number;

async function seed() {
  const expired = await batchOf(await kitchenLine('Produced', { name: 'بند وجبات منتهية' }));
  sql(`update kit."MealBatches" set "UseByUtc" = now() - interval '1 hour' where "Id" = '${expired.id}'`);
  const [batch, gone] = [await batchOf(await kitchenLine('Produced', { name: 'بند الوجبات' })), await batchOf(await kitchenLine('Produced', { name: 'بند محذوف الدفعة' }))];
  // Raised by the kitchen: the cook may confirm it.
  const draft = await bought(await kitchenLine('AwaitingMaterials', { name: 'بند لم يُؤكَّد أمره' }), 'Draft');
  sql(`update inv."PurchaseOrders" set "CreatedAtUtc" = "CreatedAtUtc" - interval '4 days' where "Id" = '${draft}'`);
  const coming = await bought(await kitchenLine('AwaitingMaterials', { name: 'بند ينتظر الاستلام' }));
  const cut = await kitchenLine('AwaitingMaterials', { name: 'بند أُلغي شراؤه' });
  await must('Admin', 'PUT', `${ORDERS}/${await bought(cut)}/cancel`, { reason: 'KPROOF' });
  const document = (await must('Admin', 'POST', MEALS_OUT, {
    mode: 'Bulk', recipientNote: 'KPROOF مسجد', plannedDate: today, lines: [{ mealId: batch.mealId, familyId: null, quantity: 1, overrideBatchId: null }],
  })).id;
  await morning(25, 27);
  return {
    batch, gone, expired,
    draft: { id: draft, nameAr: await orderNumber(draft) },
    coming: { id: coming, nameAr: await orderNumber(coming) },
    document: { id: document, nameAr: (await must('Admin', 'GET', `${MEALS_OUT}/${document}`)).number },
    cut: { id: cut.id, nameAr: (await must('Admin', 'GET', `${LINES}/${cut.id}`)).line.displayNameAr },
  };
}

/** The cook's notification of this record. It may have been sent with others. */
async function told(kind, record) {
  const holds = async () => {
    for (const n of list(await must('Cook', 'GET', '/api/notifications?pageSize=100')).filter((x) => x.kind === kind && !x.isDone)) {
      if ((await must('Cook', 'GET', `/api/notifications/${n.id}`)).records.some((r) => r.recordId === record.id && r.nameAr === record.nameAr)) return n;
    }
    return null;
  };
  return readUntil(holds, Boolean, 40000);
}

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });
const id = (t) => `[data-testid="${t}"]`;

async function openNotification(page, n) {
  await visit(page, '/home');
  await page.locator('[data-testid="bell"] button').click();
  const row = listWindow(page).locator(`[data-notification="${n.id}"]`);
  await row.waitFor({ timeout: 20000 });
  await settled(page);
  const text = spaces(await row.innerText());
  await row.locator(id('notification-open')).click();
  return text;
}

/** Opens the notification at its action: straight from the list, or from its records when it was sent with several. */
async function act(s, kind, title, record, button, reached, name) {
  const { page, net } = s;
  const n = await told(kind, record);
  const sent = net.length;
  const text = await openNotification(page, n);
  proof.check(`${name}: its text`, n.total === 1 ? text.startsWith(`${title} ${record.nameAr}`) : text.length > 0, text);
  if (n.total > 1) await page.locator(`app-notification-records [data-record="${record.id}"]`).getByRole('button', { name: button }).click();
  await proof.until(`${name}: «${button}» opens at the action`, () => reached(page), () => page.url());
  await settled(page);
  const wrote = net.slice(sent).filter((c) => c.method !== 'GET' && !c.path.startsWith('/api/notifications') && c.path !== '/api/auth/refresh'); // a page that loads renews the session
  proof.check(`${name}: and nothing is written`, wrote.length === 0, wrote.map((c) => `${c.method} ${c.path}`).join(' '));
  if (shots) await page.screenshot({ path: `${shots}/ntfkm-${s.role}-${name.replace(/\s+/g, '-')}.png` });
  await proof.step(s, name);
}
const shown = (page, selector) => page.locator(selector).filter({ visible: true }).count().then((n) => n > 0);

async function cook(browser, d, options, on) {
  const s = await login(browser, 'Cook', options);
  await act(s, 19, 'قرب انتهاء صلاحية دفعة وجبات', d.batch, 'صرف', (p) => shown(p, id('hand-out-create')), `19 ${on}`);
  await act(s, 25, 'أمر شراء للمطبخ بانتظار التأكيد', d.draft, 'تأكيد الأمر', (p) => shown(p, `${id('po-finance-approve')} button`), `25 ${on}`);
  await act(s, 26, 'أمر شراء للمطبخ بانتظار الاستلام', d.coming, 'استلام', (p) => shown(p, `${id('po-kitchen-receive')} button`), `26 ${on}`);
  await act(s, 27, 'إذن صرف وجبات بانتظار الصرف', d.document, 'صرف', (p) => shown(p, `${id('kmd-dispatch')} button`), `27 ${on}`);
  await act(s, 28, 'إلغاء أو نقص في شراء مواد بند إنتاج', d.cut, 'شراء المواد', (p) => shown(p, 'app-kitchen-purchase-rows'), `28 ${on}`);
  const latin = await latinWords(s.page, '[role="dialog"]');
  proof.check(`${on}: Arabic only`, latin.length === 0, latin.join(' '));
  return s;
}

async function deletedBatch(s, { gone }) {
  const n = await told(19, gone);
  const path = `/api/kitchen/meal-batches/${gone.id}`;
  const { token } = await must('Admin', 'GET', `${path}/delete-preview`);
  await must('Admin', 'DELETE', path, { reason: 'KPROOF', token });
  const mine = async () => (await must('Cook', 'GET', `/api/notifications/${n.id}`)).records.some((r) => r.recordId === gone.id);
  await readUntil(mine, (there) => !there, 40000);
  const { page } = s;
  const text = await openNotification(page, n);
  if (n.total === 1) {
    proof.check('a deleted batch: «تم»', text.includes('تم'), text);
    await proof.until('and it opens with nothing left', async () => spaces(await page.locator('app-notification-records').innerText().catch(() => '')).includes('تم، ولا شيء ينتظر هنا.'));
  } else {
    await page.locator('app-notification-records').waitFor({ timeout: 20000 });
    proof.check('a deleted batch is not among what remains', (await page.locator(`app-notification-records [data-record="${gone.id}"]`).count()) === 0);
  }
}

async function wasted(s, { expired }) {
  const { page, net } = s;
  const n = await told(20, expired);
  const sent = net.length;
  const text = await openNotification(page, n);
  proof.check('20: its text, with no button', n.total > 1 || spaces(text).startsWith(`تسجيل دفعة وجبات هدرًا لانتهاء الصلاحية ${expired.nameAr}`), text);
  if (n.total > 1) await page.locator(`app-notification-records [data-record="${expired.id}"]`).getByRole('button', { name: expired.nameAr }).click();
  await proof.until('20: the batch opens', () => shown(page, 'app-meal-batch-window [role="dialog"]'), () => page.url());
  await settled(page);
  proof.check('20: of these meals', spaces(await page.locator('app-meal-batch-window').innerText()).includes(expired.nameAr));
  const wrote = net.slice(sent).filter((c) => c.method !== 'GET' && !c.path.startsWith('/api/notifications') && c.path !== '/api/auth/refresh');
  proof.check('20: and nothing is written', wrote.length === 0, wrote.map((c) => `${c.method} ${c.path}`).join(' '));
  await proof.step(s, '20');
}

async function times(browser) {
  const s = await login(browser, 'KitchenManager');
  const { page } = s;
  const hours = page.getByLabel('التنبيه قبل انتهاء صلاحية الوجبات (ساعة)');
  const save = async (value) => {
    await visit(page, '/kitchen/setup?tab=production-settings');
    await hours.waitFor({ timeout: 20000 });
    await hours.fill(value);
    await page.locator(id('kitchen-times')).locator(`${id('settings-save')} button`).click();
    await proof.until(`the hours are saved: ${value}`, async () => spaces(await page.locator(id('kitchen-times')).locator(id('settings-saved')).innerText()) === 'تم الحفظ');
  };
  try {
    await save('48');
    if (shots) await page.screenshot({ path: `${shots}/ntfkm-times.png`, fullPage: true });
    await proof.axe(s, 'the times');
    await proof.step(s, 'the times');
    const { mealsExpiringHours, draftOrderDays } = await must('Admin', 'GET', SETTINGS);
    proof.check('the API keeps them, and the days stay', mealsExpiringHours === 48 && draftOrderDays === 3, `${mealsExpiringHours} ${draftOrderDays}`);
    await visit(page, '/kitchen');
    await proof.until('the kitchen\'s home says the new hours', async () => spaces(await page.locator('main').innerText()).includes('تنتهي خلال 48 ساعة'), () => page.url());
  } finally {
    await must('Admin', 'PUT', SETTINGS, { defaultWarehouseId: null, mealsExpiringHours: 24 });
  }
  return s;
}

const browser = await launch();
try {
  const d = await seed();
  const desk = await cook(browser, d, {}, 'computer');
  const phone = await cook(browser, d, { viewport: { width: 390, height: 844 }, touch: true }, 'phone');
  await wasted(desk, d);
  await deletedBatch(desk, d);
  const manager = await times(browser);
  for (const s of [desk, phone, manager]) {
    const failed = failedCalls(s.net);
    proof.check(`${s.role}: no failed call`, failed.length === 0, JSON.stringify(failed));
    await s.context.close();
  }
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  await browser.close();
  proof.finish();
}
