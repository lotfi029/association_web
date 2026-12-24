// «الصادر»: the live proof of returns and write-offs in one list (association_docs#98), through the real /login. It takes 0.001 of
// one KPROOF item of the kitchen store three times (two write-offs and a return), and deletes nothing.
//   1. Cook (phone): «صادر جديد» offers a write-off only; the draft is saved, waits, and the cook has no «تأكيد».
//   2. KitchenManager (desktop): the ready lists count both reads; the draft is confirmed from its row, a second from its window;
//      a return goes to a main warehouse.
//   3. Both: the old addresses open the list on their kind.
//   Every step: no failed call, no visible id, no Latin word, nothing wider than the screen.
//   node e2e/cloud/kout.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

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

/** Fills the item row and saves; answers with the new record's id once its window is open. */
async function save(page, form, item, end) {
  await form.getByLabel('الصنف', { exact: true }).selectOption(item.itemId);
  await form.getByLabel('الكمية', { exact: true }).fill(QTY);
  const answer = page.waitForResponse((r) => isPost(r, end));
  await form.getByTestId('dialog-save').click();
  const res = await answer;
  const { id } = await res.json();
  await form.waitFor({ state: 'detached' });
  await page.waitForLoadState('networkidle');
  await page.getByTestId('material-out-window').waitFor();
  return { ok: res.ok(), id };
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
  await page.waitForLoadState('networkidle');
  const choices = (await form.getByRole('radio').count()) + (await form.getByLabel('إلى المخزن', { exact: true }).count());
  proof.check('Cook: a write-off is all there is to make', choices === 0, String(choices));
  const id = await writeOffDraft(s, item);
  proof.check('Cook: the draft has no «تأكيد»', (await page.getByTestId('material-out-confirm').count()) === 0);
  await clean(s, 'a draft', from);
  await oldAddresses(s);
  await s.context.close();
  return id;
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
  let answer = page.waitForResponse((r) => isPost(r, `/write-offs/${draftId}/confirm`));
  await page.getByTestId(`material-out-confirm-${draft.number}`).click();
  await answer;
  await page.waitForLoadState('networkidle');
  proof.check('KitchenManager: a draft is confirmed from its row', (await statusOf(page, draftId)) === 'Confirmed');
  await clean(s, 'confirmed from its row', from);

  from = s.net.length;
  await visit(page, `${OUT}&part=write-offs&new=1`);
  await page.getByTestId('material-out-create').waitFor();
  await page.waitForLoadState('networkidle');
  const second = await writeOffDraft(s, item);
  answer = page.waitForResponse((r) => isPost(r, `/write-offs/${second}/confirm`));
  await page.getByTestId('material-out-confirm').click();
  await answer;
  await page.waitForLoadState('networkidle');
  proof.check('KitchenManager: a draft is confirmed from its window', (await statusOf(page, second)) === 'Confirmed');
  await clean(s, 'confirmed from its window', from);

  from = s.net.length;
  await visit(page, OUT);
  await page.getByTestId('material-out-new').click();
  const form = page.getByTestId('material-out-create');
  await form.waitFor();
  proof.check('KitchenManager: the kind comes first', (await form.getByLabel('الصنف', { exact: true }).count()) === 0);
  await form.getByText('مرتجع', { exact: true }).click();
  await page.waitForLoadState('networkidle');
  const warehouse = form.getByLabel('إلى المخزن', { exact: true });
  await warehouse.selectOption(await warehouse.locator('option:not([disabled])').first().getAttribute('value'));
  await form.getByLabel('السبب', { exact: true }).fill('KPROOF مرتجع تجربة');
  const { ok } = await save(page, form, item, '/returns');
  proof.check('KitchenManager: a return goes to a main warehouse', ok);
  await clean(s, 'a return', from);
  await oldAddresses(s);
  await s.context.close();
}

const browser = await launch();
try {
  const first = await login(browser, 'KitchenManager');
  const store = await read(first.page, '/api/kitchen/store');
  await first.context.close();
  // Only proof data leaves the store.
  const item = store.items.find((i) => i.itemNameAr?.includes('KPROOF') && i.shared >= 0.01);
  if (!item) throw new Error('no KPROOF item with a shared balance in the kitchen store: run the kitchen proof of the API first');
  const draftId = await cook(browser, item);
  await manager(browser, item, draftId);
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}
