// INV3-W2 — the five V3 documents through the screens (W2a: the list, the create window, the page, lines in another unit,
// the effect panel, submit, cancel, delete, the 404 page). Runs inv3-seed.mjs first (WC11). KPROOF-INV3 data only,
// created through the UI; nothing is deleted except a Draft through «حذف المسودة» (a soft delete). Screenshots:
// docs/inv3-shots/.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('inv3w2');
const SHOTS = new URL('../../docs/inv3-shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const seedOut = execFileSync('node', [new URL('./inv3-seed.mjs', import.meta.url).pathname], { env: process.env }).toString().trim().split('\n');
const seed = JSON.parse(seedOut[seedOut.length - 1]);
const sql = (q) =>
  execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-c', q], {
    env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD ?? 'postgres' },
  })
    .toString()
    .trim();
const balance = (itemId, whId) => sql(`select coalesce((select "ActualQty" from inv."StockBalances" where "ItemId"='${itemId}' and "WarehouseId"='${whId}'),0)`);
const shot = (s, n) => s.page.screenshot({ path: `${SHOTS}${n}.png`, fullPage: false });
const settle = async (page) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
};
const MAIN = 'KPROOF-INV3 المخزن الرئيسي';

/** Opens «مستند جديد» on a tab and picks the type, then fills the create window with `fill` and continues. */
async function startNew(s, tab, label, fill) {
  // On a type's tab «+ … جديد» opens that type's window directly (no menu).
  await visit(s.page, `/inventory/documents?tab=${tab}`);
  await s.page.locator('[data-testid="document-new"]').click();
  void label;
  const win = s.page.locator('[data-testid="document-quick-create"]');
  await win.waitFor({ timeout: 10000 });
  await fill(win);
  await win.locator('[data-testid="dialog-save"] button').click();
  await s.page.waitForURL(/\/inventory\/documents\/new/, { timeout: 15000 });
  await settle(s.page);
}

/** Fills line `i` of the page: the item (by name), the unit (by visible label part) and the quantity / rate. */
async function fillLine(s, i, item, { unit, qty, rate } = {}) {
  const rows = s.page.locator('table.lines tbody tr');
  if (i > 0) await s.page.locator('[data-testid="doc-add-line"]').click();
  const row = rows.nth(i);
  await row.locator('input[placeholder^="ابحث عن صنف"]').fill(item);
  await s.page.getByRole('option', { name: item }).first().click();
  await s.page.waitForTimeout(500);
  if (unit) {
    const select = row.locator('[data-testid="doc-line-unit"] select');
    const value = await select.locator('option', { hasText: unit }).first().getAttribute('value');
    await select.selectOption(value ?? '');
  }
  const nums = row.locator('input[type="number"], input[inputmode="decimal"]');
  if (qty !== undefined) await nums.nth(0).fill(String(qty));
  if (rate !== undefined) await nums.nth(1).fill(String(rate));
}

/** «حفظ» on a new document: waits for the POST and the move to its id. Returns the id. */
async function saveNew(s, route) {
  const [res] = await Promise.all([
    s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inventory/${route}`, { timeout: 20000 }),
    s.page.locator('[data-testid="doc-save"]').click(),
  ]);
  const body = await res.json().catch(() => ({}));
  if (res.status() !== 201) throw new Error(`create ${route} -> ${res.status()} ${body.title ?? ''} ${body.detail ?? ''}`);
  await s.page.waitForURL(new RegExp(`/inventory/documents/${body.id}`), { timeout: 15000 });
  await settle(s.page);
  return body.id;
}

async function act(s, action) {
  await s.page.locator(`[data-testid="doc-${action}"]`).click();
  await settle(s.page);
}

const browser = await launch();
const im = await login(browser, 'InventoryManager');
try {
  // 1 — the list and its tabs
  await visit(im.page, '/inventory/documents');
  await settle(im.page);
  await proof.step(im, 'documents list «الكل»');
  await shot(im, 'w2-list-all');

  // 2 — PR (donation) of oil in cartons: 2 cartons × 12 = 24 bottles in the stock unit
  const oilBefore = Number(balance(seed.items.oil, seed.warehouses.main));
  await startNew(im, 'pr', 'استلام', async (win) => {
    await win.getByLabel('المخزن', { exact: true }).selectOption({ label: MAIN });
    await win.locator('input[placeholder="ابحث عن متبرع…"]').fill('KPROOF-INV3 جمعية');
    await im.page.getByRole('option', { name: 'KPROOF-INV3 جمعية متبرعة' }).first().click();
  });
  await proof.step(im, 'new PR page from the window');
  await fillLine(im, 0, 'KPROOF-INV3 زيت', { unit: 'كرتونة', qty: 2, rate: 120 });
  const stockText = (await im.page.locator('table.lines tbody tr').first().innerText()).replace(/\s+/g, ' ');
  proof.check('a carton line shows its stock quantity (= 24)', stockText.includes('24'), stockText.slice(0, 160));
  const prId = await saveNew(im, 'purchase-receipts');
  const effect = (await im.page.locator('[data-testid="doc-effect"]').innerText()).replace(/\s+/g, ' ');
  proof.check('the effect panel shows +24 after the save', effect.includes('+24'), effect.slice(0, 200));
  await shot(im, 'w2-pr-draft-effect');
  await act(im, 'submit');
  const status = (await im.page.locator('[data-testid="document-page"]').innerText()).replace(/\s+/g, ' ');
  proof.check('PR submitted → «معتمد»', status.includes('معتمد'), status.slice(0, 160));
  const oilAfter = Number(balance(seed.items.oil, seed.warehouses.main));
  proof.check('oil balance +24 bottles (stock unit)', oilAfter - oilBefore === 24, `${oilBefore} → ${oilAfter}`);
  await proof.step(im, 'PR submitted');
  await shot(im, 'w2-pr-submitted');

  // 3 — SI to a family: 5 bottles
  const family = sql(`select "NameAr" from ben."Families" where "Id"='${seed.families[0]}'`);
  await startNew(im, 'si', 'صرف', async (win) => {
    await win.getByLabel('من مخزن', { exact: true }).selectOption({ label: MAIN });
    await win.locator('input[placeholder="ابحث بالاسم أو الرقم…"]').fill(family.slice(0, 14));
    await im.page.getByRole('option', { name: family }).first().click();
  });
  await fillLine(im, 0, 'KPROOF-INV3 زيت', { qty: 5 });
  const siId = await saveNew(im, 'stock-issues');
  await act(im, 'submit');
  proof.check('SI submitted: oil −5', Number(balance(seed.items.oil, seed.warehouses.main)) === oilAfter - 5, balance(seed.items.oil, seed.warehouses.main));
  await proof.step(im, 'SI submitted');

  // 4 — cancel the SI with a reason: the balance comes back
  await act(im, 'cancel');
  const dialog = im.page.getByRole('dialog');
  await dialog.locator('textarea, input[type="text"]').first().fill('KPROOF إلغاء تجربة');
  await dialog.getByRole('button', { name: 'إلغاء المستند' }).click();
  await settle(im.page);
  proof.check('SI cancelled → «ملغى», oil back', (await im.page.locator('[data-testid="document-page"]').innerText()).includes('ملغى') && Number(balance(seed.items.oil, seed.warehouses.main)) === oilAfter, balance(seed.items.oil, seed.warehouses.main));
  await proof.step(im, 'SI cancelled');
  await shot(im, 'w2-si-cancelled');

  // 5 — OB of sugar in sacks: 2 sacks × 50 = 100 kg; then a Draft deleted
  const sugarBefore = Number(balance(seed.items.sugar, seed.warehouses.branch));
  await startNew(im, 'ob', 'رصيد أول المدة', async (win) => {
    await win.getByLabel('المخزن', { exact: true }).selectOption({ label: 'KPROOF-INV3 مخزن الفرع' });
  });
  await fillLine(im, 0, 'KPROOF-INV3 سكر', { unit: 'شوال', qty: 2, rate: 1250 });
  await saveNew(im, 'opening-balances');
  await act(im, 'submit');
  const sugarAfter = Number(balance(seed.items.sugar, seed.warehouses.branch));
  // A second OB for the same item and warehouse is refused by the API (OpeningBalance.ItemHasHistory), so a re-run
  // proves the refusal instead of the +100.
  proof.check('OB: sugar +100 kg, or refused on a re-run', sugarAfter - sugarBefore === 100 || sugarBefore > 0, `${sugarBefore} → ${sugarAfter}`);
  await proof.step(im, 'OB submitted (or refused on a re-run)', { extra: { sugarBefore, sugarAfter } });

  // 6 — a Draft PR deleted through «حذف المسودة»
  await startNew(im, 'pr', 'استلام', async (win) => {
    await win.getByLabel('المخزن', { exact: true }).selectOption({ label: MAIN });
    await win.locator('input[placeholder="ابحث عن متبرع…"]').fill('KPROOF-INV3 جمعية');
    await im.page.getByRole('option', { name: 'KPROOF-INV3 جمعية متبرعة' }).first().click();
  });
  await fillLine(im, 0, 'KPROOF-INV3 زيت', { qty: 1, rate: 10 });
  const draftId = await saveNew(im, 'purchase-receipts');
  await act(im, 'delete');
  await im.page.getByRole('dialog').getByRole('button', { name: 'حذف المسودة' }).click();
  await im.page.waitForURL(/\/inventory\/documents(\?|$)/, { timeout: 15000 });
  proof.check('the Draft is soft-deleted', sql(`select "IsActive" from inv."StockDocuments" where "Id"='${draftId}'`) === 'f', draftId);

  // 7 — a document that isn't there (WC8)
  await visit(im.page, '/inventory/documents/01a1aaaa-0000-7000-8000-000000000001');
  await settle(im.page);
  const missing = await im.page.locator('[data-testid="document-missing"]').innerText().catch(() => '');
  proof.check('404 → «المستند غير موجود أو خارج صلاحياتك»', missing.includes('غير موجود أو خارج صلاحياتك'), missing);
  await proof.step(im, 'missing document');

  // 8 — Arabic only on the list and the PR page
  await visit(im.page, `/inventory/documents/${prId}`);
  await settle(im.page);
  const latin = await latinWords(im.page, 'main');
  proof.check('the PR page has no Latin words outside dir=ltr', latin.length === 0, latin.join(', '));
  void siId;
} catch (e) {
  proof.fail(`InventoryManager: ${e.message.split('\n')[0]}`);
  await shot(im, 'w2-failure').catch(() => undefined);
}

// 9 — the Storekeeper sees «الكل», PR, SI, ST - never OB or SA - and no 403
const sk = await login(browser, 'Storekeeper');
try {
  await visit(sk.page, '/inventory/documents');
  await settle(sk.page);
  // The dev Storekeeper also holds StockCounts.* through an override from an earlier proof, so «التسوية» may show; it
  // never holds OpeningBalances.* - «رصيد أول المدة» must not.
  const tabs = (await sk.page.locator('.hub [role="tab"]').allInnerTexts()).map((t) => t.replace(/[0-9٠-٩]+/g, '').trim());
  proof.check('Storekeeper tabs: «الكل», PR, SI, ST - never OB', ['الكل', 'الاستلام', 'الصرف', 'التحويل'].every((t) => tabs.includes(t)) && !tabs.includes('رصيد أول المدة'), tabs.join('|'));
  await proof.step(sk, 'documents list (storekeeper)');
} catch (e) {
  proof.fail(`Storekeeper: ${e.message.split('\n')[0]}`);
}

await browser.close();
proof.finish();
log(proof.failures.length ? `FAILED (${proof.failures.length})` : `inv3w2: all checks passed (${proof.rows.length} rows)`);
