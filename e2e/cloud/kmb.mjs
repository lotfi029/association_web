// «الوجبات الجاهزة» and «الهدر»: the live proof of ready meals and their waste (association_docs#99), through the real /login. It
// makes one ready batch of a KPROOF meal, takes servings from it, records KPROOF waste, and deletes nothing.
//   1. Admin (desktop): the ready lists, soonest first; «صرف» opens a hand-out with the meal, what is left and the exact batch;
//      one serving moves to a warehouse and back, inside the batch's window; its page shows the same record.
//   2. Cook (phone): «صرف» fills the meal and what is left but names no batch; «هدر جديد» refuses more than is left, then records one;
//      the answer about another is lost, it is pressed again, and is recorded once.
//   3. Admin: a record made by the expiry job or by a hand-out says so (checked only when there is one).
//   Every step: no failed call, no visible id, no Latin word, nothing wider than the screen.
//   node e2e/cloud/kmb.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { loseAnswer, readyBatch, SAFE_TO_REPEAT } from './klib.mjs';
import { latinWords, launch, log, login, Proof, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kmb');
const READY = '/kitchen/meals?tab=batches';
const WASTE = '/kitchen/meals?tab=waste';
const PHONE = { viewport: { width: 390, height: 844 }, touch: true };

const isPost = (r, end) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(end);

/** A read with the page's own session. */
const read = (page, path) =>
  page.evaluate(async (url) => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await window.__amsAccessToken()}` } });
    if (!res.ok) throw new Error(`${url} -> ${res.status}`);
    return res.json();
  }, path);
const batchNow = (page, id) => read(page, `/api/kitchen/meal-batches/${id}`);

/** After one step: no failed call, no id, no Latin word, nothing wider than the screen. */
async function clean(s, name, from) {
  const bad = s.net.slice(from).filter((c) => c.status >= 400);
  const latin = await latinWords(s.page);
  const wide = await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${s.role}: ${name}: clean`, !bad.length && !latin.length && wide <= 0, JSON.stringify({ bad: bad.map((c) => `${c.method} ${c.path} ${c.status}`), latin, wide }));
  await proof.step(s, name);
  if (shots) await s.page.screenshot({ path: `${shots}/kmb-${s.role}-${name.replace(/\s+/g, '-')}.png` });
}

/** «صرف» in the batch's window: the hand-out opens filled. `exact` = whether this person's form names the batch itself. */
async function handOutFrom(s, batch, exact) {
  const { page } = s;
  const from = s.net.length;
  await visit(page, `${READY}&open=${batch.id}`);
  await page.getByTestId('kmb-give').click();
  const form = page.getByTestId('hand-out-create');
  await form.waitFor();
  await settled(page);
  const { remaining } = await batchNow(page, batch.id);
  const meal = await form.getByLabel('الوجبة', { exact: true }).inputValue();
  const servings = Number(await form.getByLabel('الحصص', { exact: true }).inputValue());
  proof.check(`${s.role}: «صرف» fills the meal and what is left`, meal === batch.mealId && servings === remaining, JSON.stringify({ meal, servings, remaining }));
  const named = await page.getByTestId('hand-out-from-batch').count();
  proof.check(`${s.role}: the exact batch is ${exact ? 'named' : 'left to the API'}`, (named === 1) === exact, String(named));
  await clean(s, 'a hand-out from a batch', from);
}

async function moveOne(s, batch, button, end, change) {
  const { page } = s;
  const from = s.net.length;
  const before = await batchNow(page, batch.id);
  await page.getByTestId(button).click();
  const section = page.getByTestId('meal-batch-move');
  await section.waitFor();
  await settled(page);
  await section.getByLabel('عدد الحصص', { exact: true }).fill('1');
  const warehouse = section.getByLabel('المخزن', { exact: true });
  await warehouse.selectOption(await warehouse.locator('option:not([disabled])').first().getAttribute('value'));
  const answer = page.waitForResponse((r) => isPost(r, end));
  await page.getByTestId('kmb-move-save').click();
  const res = await answer;
  await section.waitFor({ state: 'detached' });
  await settled(page);
  const after = await batchNow(page, batch.id);
  proof.check(`${s.role}: ${end}: one serving moved`, res.ok() && after.inWarehouse - before.inWarehouse === change, JSON.stringify({ status: res.status(), before: before.inWarehouse, after: after.inWarehouse }));
  await clean(s, `moved ${end}`, from);
}

async function admin(browser, batch) {
  const s = await login(browser, 'Admin');
  const { page } = s;
  let from = s.net.length;
  await visit(page, READY);
  const shown = await page.locator('[data-row-id]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-row-id')));
  const soonest = (await read(page, '/api/kitchen/meal-batches?status=Available'))
    .sort((a, b) => a.useByUtc.localeCompare(b.useByUtc) || a.number.localeCompare(b.number))
    .map((b) => b.id);
  proof.check('Admin: «متاحة» opens first, the batch that expires soonest on top', shown.length > 0 && shown.every((id, i) => id === soonest[i]));
  for (const list of ['soon', 'all', 'ready']) await page.getByTestId(`ready-${list}`).click();
  await clean(s, 'the ready lists', from);

  await visit(page, `${READY}&open=${batch.id}`);
  await moveOne(s, batch, 'kmb-move-out', '/meals/to-warehouse', 1);
  await moveOne(s, batch, 'kmb-move-back', '/meals/from-warehouse', -1);

  from = s.net.length;
  await visit(page, `/kitchen/meal-batches/${batch.id}`);
  proof.check('Admin: the batch has a page with the same steps', (await page.getByTestId('kmb-give').count()) === 1 && (await page.getByRole('dialog').count()) === 0);
  await clean(s, 'the page of a batch', from);
  await handOutFrom(s, batch, true);

  const waste = await read(page, '/api/kitchen/meal-waste');
  for (const [name, record, words] of [
    ['the expiry job', waste.find((w) => !w.employeeId && !w.sourceDistributionId), 'انتهت الصلاحية'],
    ['a short delivery', waste.find((w) => w.sourceDistributionId && w.reason !== 'Expired'), 'نقص عند التسليم'],
  ]) {
    if (!record) {
      log(`no waste made by ${name}: not checked`);
      continue;
    }
    from = s.net.length;
    await visit(page, `${WASTE}&open=${record.id}`);
    const says = await page.getByTestId('meal-waste-window').innerText();
    proof.check(`Admin: waste made by ${name} says so`, says.includes(words), says.replace(/\s+/g, ' '));
    await clean(s, `waste by ${name}`, from);
  }
  await s.context.close();
}

async function cook(browser, batch) {
  const s = await login(browser, 'Cook', PHONE);
  const { page } = s;
  let from = s.net.length;
  await visit(page, READY);
  proof.check('Cook: on a phone the batches are cards', (await page.locator('app-kitchen-meal-batches-list table').count()) === 0);
  await clean(s, 'ready meals', from);
  await handOutFrom(s, batch, false);

  from = s.net.length;
  await visit(page, `${WASTE}&new=1&batch=${batch.id}`);
  const form = page.getByTestId('meal-waste-create');
  await page.getByTestId('meal-waste-batch').waitFor();
  const before = await batchNow(page, batch.id);
  await form.getByLabel('السبب', { exact: true }).selectOption('Other');
  await form.getByLabel('عدد الحصص', { exact: true }).fill(String(before.remaining + 1));
  await form.getByTestId('dialog-save').click();
  const refused = await form.getByText('حصة فقط.').waitFor({ timeout: 5000 }).then(() => true, () => false);
  proof.check('Cook: more than is left is refused, and nothing was sent', refused && !s.net.slice(from).some((c) => c.method === 'POST' && c.path.endsWith('/meal-waste')));
  await form.getByLabel('عدد الحصص', { exact: true }).fill('1');
  await form.getByTestId('quick-more').click();
  await form.getByLabel('ملاحظات', { exact: true }).fill('KPROOF هدر تجربة');
  const answer = page.waitForResponse((r) => isPost(r, '/meal-waste'));
  await form.getByTestId('dialog-save').click();
  const res = await answer;
  await form.waitFor({ state: 'detached' });
  await settled(page);
  const after = await batchNow(page, batch.id);
  proof.check('Cook: one serving is recorded as waste', res.status() === 201 && after.remaining === before.remaining - 1, `${res.status()} ${before.remaining} -> ${after.remaining}`);
  await clean(s, 'waste recorded', from);

  from = s.net.length;
  await visit(page, `${WASTE}&new=1&batch=${batch.id}`);
  await page.getByTestId('meal-waste-batch').waitFor();
  await form.getByLabel('السبب', { exact: true }).selectOption('Other');
  await form.getByLabel('عدد الحصص', { exact: true }).fill('1');
  await form.getByTestId('quick-more').click();
  await form.getByLabel('ملاحظات', { exact: true }).fill('KPROOF هدر انقطع رده');
  const lost = await loseAnswer(page, '/api/kitchen/meal-waste');
  await form.getByTestId('dialog-save').click();
  const said = await form.getByText(SAFE_TO_REPEAT).waitFor({ timeout: 15000 }).then(() => true, () => false);
  await settled(page);
  proof.check('Cook: a lost answer: the window says that pressing again is safe', said);
  await form.getByTestId('dialog-save').click();
  await form.waitFor({ state: 'detached' });
  await settled(page);
  const left = (await batchNow(page, batch.id)).remaining;
  const records = (await read(page, `/api/kitchen/meal-waste?mealBatchId=${batch.id}`)).filter((w) => w.notes === 'KPROOF هدر انقطع رده');
  proof.check('Cook: a lost answer: pressed again, there is one record', lost.once() && records.length === 1 && left === after.remaining - 1, `${lost.told()}, records ${records.length}, ${after.remaining} -> ${left}`);
  await clean(s, 'a lost answer', from);
  await s.context.close();
}

const browser = await launch();
try {
  // The only batch of its line, so the two moves cannot take from another one.
  const batch = await readyBatch(8);
  // One after the other: they take from the same batch.
  for (const run of [() => admin(browser, batch), () => cook(browser, batch)]) {
    await run().catch((e) => {
      proof.fail(`aborted: ${e.message.split('\n')[0]}`);
      log(e.stack);
    });
  }
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
} finally {
  await browser.close();
  proof.finish();
}
