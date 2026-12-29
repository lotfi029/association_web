// What `inv-walk.mjs` presses in the windows of the inventory (association_docs#250), each step as a person does it. Nothing here
// knows the data or signs anybody in: a step gets the page, and the names it is about.

/** Why this walk may not run here, or null. It writes data that is never deleted, so it runs only against a server on this computer
 * whose database was named twice, as the API's own proofs ask (`scripts/kproof/proofs/lib.mjs`); `stack.sh walk` sets all four. */
export function refusal(env = process.env) {
  const local = (address) => {
    try {
      return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(address).hostname);
    } catch {
      return false;
    }
  };
  for (const name of ['AMS_WEB_URL', 'AMS_API_URL']) {
    if (!env[name]) return `${name} is not set: name the stack this walk may write to`;
    if (!local(env[name])) return `${name} is not on this computer`;
  }
  if (!/^ams_modular(_\w+)?$/.test(env.AMS_KPROOF_DB ?? '')) return 'AMS_KPROOF_DB does not name an ams_modular test database';
  if (env.AMS_KPROOF_CONFIRM !== env.AMS_KPROOF_DB) return 'AMS_KPROOF_CONFIRM must repeat the name of the database';
  return null;
}

const tid = (id) => `[data-testid="${id}"]`;
/** The button inside an `ams-button` with this test id. */
export const button = (scope, id) => scope.locator(`${tid(id)} button`).filter({ visible: true }).first();
export const press = (scope, id) => button(scope, id).click();
/** The one window on top with this test id. */
export async function windowOf(page, id) {
  const win = page.getByTestId(id);
  await win.first().waitFor({ timeout: 15000 });
  return win.last();
}
const gone = (win) => win.waitFor({ state: 'detached', timeout: 30000 });
const spaces = (text) => (text ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
export const words = async (locator) => spaces(await locator.innerText());

/** Types a name in a picker and takes the first that has it. */
export async function pick(scope, label, name) {
  await scope.getByRole('combobox', { name: label }).first().fill(name);
  await scope.getByRole('option').filter({ hasText: name }).first().click({ timeout: 15000 });
}
/** Chooses in a list by the words of the option, which may have more around them. */
export async function choose(select, text) {
  const option = select.locator('option').filter({ hasText: text }).first();
  await option.waitFor({ state: 'attached', timeout: 15000 });
  await select.selectOption(await option.getAttribute('value'));
}

// ─── stock documents ───────────────────────────────────────────────────────────────────────────────────────────────────

/** «مستند جديد» on the list of its type: the window it is typed in. `tab`: the type's id in the menu table (pr, si, st, sa). */
export async function newDocument(page, tab) {
  await page.locator('.ams-menu-button__btn').filter({ visible: true }).first().click();
  await page.locator(`.ams-menu-button__pop [data-action-id="${tab}"]`).filter({ visible: true }).first().click();
  return windowOf(page, 'draft-window');
}
export const from = (win, warehouse) => choose(win.locator(`${tid('draft-source')} select`), warehouse);
export const into = (win, warehouse) => choose(win.locator(`${tid('draft-target')} select`), warehouse);
/** The row of an item in what is typed. */
export const lineOf = (scope, item) => scope.locator('app-draft-fields .line').filter({ hasText: item });
export async function addItem(win, item, fields) {
  await pick(win, 'أضف صنفًا', item);
  const line = lineOf(win, item);
  for (const [label, value] of Object.entries(fields)) await line.getByLabel(label, { exact: true }).fill(String(value));
  return line;
}
/** What «الأثر على الرصيد» says the balance becomes in a warehouse; waits for the answer to what was typed last. */
export async function becomes(scope, warehouse, wanted) {
  const cell = scope.locator(`${tid('doc-effect')} tbody tr`).filter({ hasText: warehouse }).locator('[data-label="بعد"]');
  await cell.filter({ hasText: new RegExp(`^\\s*${wanted}\\s*$`) }).waitFor({ timeout: 15000 }).catch(() => undefined);
  return (await cell.count()) ? words(cell.first()) : 'لا سطر';
}
/** The main button of the window; the document then opens in the place of what was typed. */
export async function finishInWindow(page, win) {
  await press(win, 'quick-second');
  await gone(win);
  await page.waitForURL((u) => u.searchParams.has('open'), { timeout: 15000 });
  await page.getByTestId('doc-status').first().waitFor({ timeout: 15000 });
  return new URL(page.url()).searchParams.get('open');
}
/** The same on the page of a draft. */
export async function finishOnPage(page) {
  await press(page, 'draft-finish');
  await page.waitForURL((u) => /^\/inventory\/documents\/[0-9a-f-]{36}$/.test(u.pathname) && !u.searchParams.has('returnOf'), { timeout: 30000 });
  await page.getByTestId('doc-status').first().waitFor({ timeout: 15000 });
  return new URL(page.url()).pathname.split('/').at(-1);
}
export const statusOf = (page) => words(page.getByTestId('doc-status').first());
/** The price of the first line of a document on screen. */
export const priceShown = (page) => words(page.locator(`${tid('doc-lines')} [data-label="سعر الوحدة"]`).first());

/** The receipt of a two-step transfer that came short: refused without a reason, then with it. Returns what the refusal said. */
export async function receiveShort(page, item, came, reason) {
  await press(page, 'doc-receive');
  const win = await windowOf(page, 'doc-receive-dialog');
  await win.getByLabel(`المستلم من ${item}`).fill(String(came));
  await press(win, 'dialog-save');
  const said = await words(win.getByRole('alert').first());
  await win.locator(`${tid('doc-shortfall-reason')} textarea`).fill(reason);
  await press(win, 'dialog-save');
  await gone(win);
  return said;
}

/** A window that asks for a reason: writes it and presses the button that names what happens. */
export async function giveReason(page, reason, confirm) {
  const win = await windowOf(page, 'reason-window');
  await win.locator('textarea').fill(reason);
  // Not by its name alone: «إغلاق» is the name of the window's ✕ too.
  await win.locator('.ams-reason-dialog__danger').getByRole('button', { name: confirm, exact: true }).click();
  await gone(win);
}

// ─── purchase orders ───────────────────────────────────────────────────────────────────────────────────────────────────

/** «شراء» of an item that is short: the order's form, already filled. */
export async function buy(page) {
  await press(page, 'item-buy');
  return windowOf(page, 'purchase-order-new');
}
export const quantityOf = (win, item) => win.getByRole('group', { name: item }).getByLabel('الكمية', { exact: true }).inputValue();
/** The supplier the form chose by itself. */
export const supplierOf = async (win) => words(win.locator('ams-supplier-lookup-picker .ams-entity-picker__chosen').first());
/** «تأكيد الأمر»: the order opens in its own window. */
export async function confirmOrder(page, win) {
  await press(win, 'quick-second');
  await gone(win);
  await button(page, 'po-receive').waitFor({ timeout: 20000 });
}
/** «استلام» of an order: the receipt opens as a page with what is left of the order. Returns its line. */
export async function receiveOrder(page, item) {
  await press(page, 'po-receive');
  await page.waitForURL((u) => u.pathname === '/inventory/documents/new' && u.searchParams.has('purchaseOrderId'), { timeout: 15000 });
  const line = lineOf(page, item);
  await line.waitFor({ timeout: 15000 });
  return line;
}

// ─── lending ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** «إعارة جديدة» filled and handed over: the loan opens. */
export async function lend(page, { family, warehouse, device, purpose, pledge }) {
  const win = await windowOf(page, 'lnd-create');
  await pick(win, 'الأسرة', family);
  await choose(win.getByLabel('من مخزن'), warehouse);
  await win.getByLabel('ابحث في الأجهزة').fill(device);
  await win.locator('ams-check-list label').filter({ hasText: device }).locator('input').check({ timeout: 15000 });
  await win.getByLabel('سبب الإعارة').fill(purpose);
  await win.locator('app-pledge-field input[type=file]').setInputFiles(pledge);
  await press(win, 'quick-second');
  await page.getByTestId('lnd-lending-page').waitFor({ timeout: 30000 });
  return new URL(page.url()).searchParams.get('open');
}
/** Opens one of the forms of a loan from its window: `period`, `return`. */
export async function loanForm(page, form) {
  await press(page, `lnd-${form}`);
  return windowOf(page, 'lnd-form');
}
export async function save(win) {
  await press(win, 'dialog-save');
  await gone(win);
}
