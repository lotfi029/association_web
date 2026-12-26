// «الصادر»: the live proof of returns and write-offs in one list (association_docs#98), through the real /login. It puts one
// KPROOF item in the kitchen store, takes 0.001 of it four times (two write-offs and two returns), and deletes nothing.
//   1. Cook (phone): «صادر جديد» offers a write-off only; the draft is saved, waits, and the cook has no «تأكيد».
//   2. KitchenManager (desktop): the ready lists count both reads; a draft is confirmed from its row, a second from its window,
//      each after the question in the window, and nothing is sent before the answer; a return goes to a main warehouse; one
//      whose answer is lost is pressed again, and is made once.
//   3. Both: the old addresses open the list on their kind.
//   Every step: no failed call, no visible id, no Latin word, nothing wider than the screen.
//   node e2e/cloud/kout.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { kitchenItem, loseAnswer, SAFE_TO_REPEAT } from './klib.mjs';
import { latinWords, launch, log, login, Proof, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kout');
const OUT = '/kitchen/supply?tab=returns';
const PHONE = { viewport: { width: 390, height: 844 }, touch: true };
const QTY = '0.001';

const isPost = (r, end) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(end);

/** A read with the page's own session. */
const read = (page, path) =>
  page.evaluate(async (url) => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await window.__amsAccessToken()}` } });
    if (!res.ok) throw new Error(`${url} -> ${res.status}`);
    return res.json();
  }, path);
const statusOf = async (page, id) => (await read(page, `/api/kitchen/write-offs/${id}`)).status;

/** After one step: no failed call, no id, no Latin word, nothing wider than the screen. */
async function clean(s, name, from) {
  const bad = s.net.slice(from).filter((c) => c.status >= 400);
  const latin = await latinWords(s.page);
  const wide = await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${s.role}: ${name}: clean`, !bad.length && !latin.length && wide <= 0, JSON.stringify({ bad: bad.map((c) => `${c.method} ${c.path} ${c.status}`), latin, wide }));
  await proof.step(s, name);
  if (shots) await s.page.screenshot({ path: `${shots}/kout-${s.role}-${name.replace(/\s+/g, '-')}.png` });
}

/** Picks a warehouse that is not one of the kitchen's own: the API takes no return from a store to itself. */
async function toMainWarehouse(page, form) {
  const own = new Set((await read(page, '/api/kitchen/warehouses')).map((w) => w.warehouseId));
  const select = form.getByLabel('إلى المخزن', { exact: true });
  const values = await select.locator('option:not([disabled])').evaluateAll((all) => all.map((o) => o.value));
  await select.selectOption(values.find((id) => id && !own.has(id)));
}

/** Fills the item row and saves; answers with the new record's id once its window is open. */
async function save(page, form, item, end) {
  await form.getByLabel('الصنف', { exact: true }).selectOption(item.itemId);
  await form.getByLabel('الكمية', { exact: true }).fill(QTY);
  const answer = page.waitForResponse((r) => isPost(r, end));
  await form.getByTestId('dialog-save').click();
  const res = await answer;
  await form.waitFor({ state: 'detached' });
  await settled(page);
  await page.getByTestId('material-out-window').waitFor();
  return { ok: res.ok(), id: new URL(page.url()).searchParams.get('open') };
}

async function writeOffDraft(s, item) {
  const { page } = s;
  const form = page.getByTestId('material-out-create');
  await form.getByLabel('السبب', { exact: true }).selectOption('Other');
  await form.getByTestId('quick-more').click();
  await form.getByLabel('ملاحظات', { exact: true }).fill('KPROOF إتلاف تجربة');
  const { ok, id } = await save(page, form, item, '/write-offs');
  proof.check(`${s.role}: a write-off is saved as a draft`, ok && (await statusOf(page, id)) === 'Draft');
  return id;
}

/** With the question in the window: nothing was sent yet; «تراجع» takes it back, and the second press confirms. */
async function answerQuestion(s, id, from, name) {
  const { page } = s;
  const main = page.getByTestId('material-out-confirm');
  const back = page.getByTestId('material-out-back');
  await back.waitFor();
  await settled(page);
  const windows = await page.locator('[role="dialog"]:visible').count();
  proof.check(`KitchenManager: ${name}: it asks first, in the one window`, (await main.innerText()).includes('تأكيد:') && windows === 1, `${windows} windows`);
  await clean(s, `the question ${name}`, from);
  await back.click();
  await back.waitFor({ state: 'detached' });
  await main.click();
  await back.waitFor();
  const sent = s.net.slice(from).filter((c) => c.path.includes('/confirm'));
  proof.check(`KitchenManager: ${name}: nothing is confirmed before the answer`, !sent.length && (await statusOf(page, id)) === 'Draft', JSON.stringify(sent));
  const answer = page.waitForResponse((r) => isPost(r, `/write-offs/${id}/confirm`));
  await main.click();
  await answer;
  await settled(page);
  proof.check(`KitchenManager: a draft is confirmed ${name}`, (await statusOf(page, id)) === 'Confirmed');
  await clean(s, `confirmed ${name}`, from);
}

async function oldAddresses(s) {
  const { page } = s;
  for (const [address, part] of [['/kitchen/returns', 'returns'], ['/kitchen/write-offs', 'write-offs']]) {
    const from = s.net.length;
    await visit(page, address);
    const on = await page.getByTestId(`ready-${part}`).getAttribute('aria-pressed');
    proof.check(`${s.role}: ${address} opens the list on its kind`, on === 'true', page.url());
    await clean(s, `the old address of ${part}`, from);
  }
}

async function cook(browser, item) {
  const s = await login(browser, 'Cook', PHONE);
  const { page } = s;
  let from = s.net.length;
  await visit(page, OUT);
  proof.check('Cook: on a phone the records are cards', (await page.locator('app-kitchen-material-out-list table').count()) === 0);
  await clean(s, 'the list', from);

  from = s.net.length;
  await page.getByTestId('material-out-new').click();
  const form = page.getByTestId('material-out-create');
  await form.waitFor();
  await settled(page);
  // By its name: on a phone the window has another choice, its height.
  const kinds = form.getByRole('region', { name: 'النوع', exact: true });
  const choices = (await kinds.getByRole('radio').count()) + (await form.getByLabel('إلى المخزن', { exact: true }).count());
  const only = await kinds.innerText();
  proof.check('Cook: a write-off is all there is to make', choices === 0 && only.includes('إتلاف') && !only.includes('مرتجع'), `${choices} choices: ${only.replace(/\s+/g, ' ')}`);
  const id = await writeOffDraft(s, item);
  proof.check('Cook: the draft has no «تأكيد»', (await page.getByTestId('material-out-confirm').count()) === 0);
  await clean(s, 'a draft', from);
  await oldAddresses(s);
  await s.context.close();
  return id;
}

/** The API makes the return and its answer is lost: the same press makes no second one. */
async function lostReturn(s, item) {
  const { page } = s;
  const from = s.net.length;
  const reason = `KPROOF مرتجع انقطع رده ${item.nameAr.split(' ').at(-1)}`;
  await visit(page, `${OUT}&part=returns&new=1`);
  const form = page.getByTestId('material-out-create');
  await form.waitFor();
  await settled(page);
  await toMainWarehouse(page, form);
  await form.getByLabel('السبب', { exact: true }).fill(reason);
  await form.getByLabel('الصنف', { exact: true }).selectOption(item.itemId);
  await form.getByLabel('الكمية', { exact: true }).fill(QTY);
  const lost = await loseAnswer(page, '/api/kitchen/returns');
  await form.getByTestId('dialog-save').click();
  const said = await form.getByText(SAFE_TO_REPEAT).waitFor({ timeout: 15000 }).then(() => true, () => false);
  await settled(page);
  proof.check('KitchenManager: a lost answer: the window says that pressing again is safe', said);
  await form.getByTestId('dialog-save').click();
  await form.waitFor({ state: 'detached' });
  await settled(page);
  const made = (await read(page, '/api/kitchen/returns')).filter((r) => r.reason === reason);
  proof.check('KitchenManager: a lost answer: pressed again, there is one return', lost.once() && made.length === 1, `${lost.told()}, returns ${made.length}`);
  await clean(s, 'a lost answer', from);
}

async function manager(browser, item, draftId) {
  const s = await login(browser, 'KitchenManager');
  const { page } = s;
  let from = s.net.length;
  await visit(page, OUT);
  const [returns, writeOffs] = await Promise.all([read(page, '/api/kitchen/returns'), read(page, '/api/kitchen/write-offs')]);
  const counts = {};
  for (const list of ['all', 'returns', 'write-offs', 'waiting']) counts[list] = Number((await page.getByTestId(`ready-${list}`).innerText()).replace(/\D/g, ''));
  const wanted = { all: returns.length + writeOffs.length, returns: returns.length, 'write-offs': writeOffs.length, waiting: writeOffs.filter((w) => w.status === 'Draft').length };
  proof.check('KitchenManager: the ready lists count both reads', JSON.stringify(counts) === JSON.stringify(wanted), JSON.stringify({ counts, wanted }));
  await clean(s, 'the list', from);

  from = s.net.length;
  await page.getByTestId('ready-waiting').click();
  const draft = writeOffs.find((w) => w.id === draftId);
  await page.getByTestId(`material-out-confirm-${draft.number}`).click();
  await answerQuestion(s, draftId, from, 'from its row');

  from = s.net.length;
  await visit(page, `${OUT}&part=write-offs&new=1`);
  await page.getByTestId('material-out-create').waitFor();
  await settled(page);
  const second = await writeOffDraft(s, item);
  await page.getByTestId('material-out-confirm').click();
  await answerQuestion(s, second, from, 'from its window');

  from = s.net.length;
  await visit(page, OUT);
  await page.getByTestId('material-out-new').click();
  const form = page.getByTestId('material-out-create');
  await form.waitFor();
  proof.check('KitchenManager: the kind comes first', (await form.getByLabel('الصنف', { exact: true }).count()) === 0);
  await form.getByText('مرتجع', { exact: true }).click();
  await settled(page);
  await toMainWarehouse(page, form);
  await form.getByLabel('السبب', { exact: true }).fill('KPROOF مرتجع تجربة');
  const { ok } = await save(page, form, item, '/returns');
  proof.check('KitchenManager: a return goes to a main warehouse', ok);
  await clean(s, 'a return', from);
  await lostReturn(s, item);
  await oldAddresses(s);
  await s.context.close();
}

const browser = await launch();
try {
  const item = await kitchenItem('ملح', 1);
  const draftId = await cook(browser, item);
  await manager(browser, item, draftId);
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}
