// «الصرف»: the hand-outs' live proof (association_docs#100), through the real /login. It writes KPROOF- hand-outs from a ready
// batch of a KPROOF meal (at least 6 servings left) and deletes nothing.
//   1. Admin (desktop) and KitchenManager (phone): the window opened with a batch already chosen; families and sponsors have one
//      picker a row and no written receiver, «عام» has one; «حفظ وصرف» is one save and one hand-out; delivering fewer asks why;
//      the delivery proof is added, replaced and opened.
//   2. Admin: a hand-out of more than there is stays a draft, the window says why, «صرف» tries again with no second draft, and
//      cancelling asks a reason. Cancelling after a hand-out says the servings go back to their batches.
//   3. Cook: hands out and delivers, and is never offered cancelling or deleting.
//   Every step: no failed call but the refusals asked for, no visible id, no Latin word, nothing wider than the screen.
//   node e2e/cloud/kmd.mjs [shots dir]
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kmd');
const TAG = `KPROOF-صرف ${Date.now().toString(36).toUpperCase()}`;
const LIST = '/kitchen/meals?tab=distributions';
const HAND_OUTS = '/api/kitchen/meal-distributions';
const png = join(tmpdir(), 'kmd-proof.png');
writeFileSync(png, Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5f0000000049454e44ae426082', 'hex'));

const isStep = (r, step) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(`/${step}`);
const isCreate = (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === HAND_OUTS;

/** The batches that can be handed out now, read with the page's own session. */
const readyBatches = (page) =>
  page.evaluate(async () => {
    const res = await fetch('/api/kitchen/meal-batches?status=Available', { headers: { Authorization: `Bearer ${await window.__amsAccessToken()}` } });
    if (!res.ok) throw new Error(`meal-batches -> ${res.status}`);
    return res.json();
  });

/** After one step: only the refusals asked for failed, no id, no Latin word, nothing wider than the screen. */
async function clean(s, name, from, refused = 0) {
  const bad = s.net.slice(from).filter((c) => c.status >= 400);
  const latin = await latinWords(s.page);
  const wide = await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${s.role}: ${name}: clean`, bad.length === refused && !latin.length && wide <= 0, JSON.stringify({ bad: bad.map((c) => `${c.method} ${c.path} ${c.status}`), latin, wide }));
  await proof.step(s, name);
  if (shots) await s.page.screenshot({ path: `${shots}/kmd-${s.role}-${name.replace(/\s+/g, '-')}.png` });
}

/** Fills the open window as «عام» and presses «حفظ وصرف»; the answers of the save and of the hand-out. */
async function saveAndHandOut(page, receiver, servings) {
  const win = page.getByTestId('hand-out-create');
  await win.locator('[data-segment="Bulk"]').click();
  await win.getByLabel('المستلم', { exact: true }).fill(receiver);
  await win.getByLabel('الحصص', { exact: true }).fill(String(servings));
  const answers = Promise.all([page.waitForResponse(isCreate), page.waitForResponse((r) => isStep(r, 'dispatch'))]);
  await win.getByTestId('quick-second').click();
  const [created, handedOut] = await answers;
  await page.getByTestId('hand-out-window').waitFor();
  await page.waitForLoadState('networkidle');
  return { created: created.status(), handedOut };
}

/** Opens the window from the address another screen uses, with the meal and, when named, the batch. */
async function openNew(page, batch, withBatch = true) {
  await visit(page, `${LIST}&new=1&meal=${batch.mealId}${withBatch ? `&batch=${batch.id}` : ''}`);
  await page.getByTestId('hand-out-create').waitFor();
}

async function cancelWithReason(page) {
  await page.getByTestId('kmd-cancel').click();
  const ask = page.getByTestId('reason-window');
  const says = await ask.innerText();
  await ask.getByLabel('السبب', { exact: true }).fill('KPROOF إلغاء تجربة');
  const answer = page.waitForResponse((r) => isStep(r, 'cancel'));
  await ask.getByRole('button', { name: 'إلغاء الصرف' }).click();
  const res = await answer;
  await page.waitForLoadState('networkidle');
  return { says, ok: res.ok() };
}

/** 1. write, hand out, deliver fewer, prove. */
async function walk(browser, role, batch, opts) {
  const s = await login(browser, role, opts);
  const { page } = s;
  let from = s.net.length;
  await openNew(page, batch);
  const win = page.getByTestId('hand-out-create');
  await page.getByTestId('hand-out-from-batch').waitFor();
  proof.check(`${role}: opened from a batch, its servings are filled in`, Number(await win.getByLabel('الحصص', { exact: true }).inputValue()) > 0);
  for (const [mode, picker] of [['Beneficiaries', 'الأسرة'], ['Sponsor', 'الكفيل أو المتبرع']]) {
    await win.locator(`[data-segment="${mode}"]`).click();
    await win.getByRole('button', { name: 'إضافة سطر' }).click();
    const rows = await win.getByTestId('hand-out-row').count();
    const pickers = await win.getByLabel(picker, { exact: true }).count();
    const written = await win.getByLabel('المستلم', { exact: true }).count();
    proof.check(`${role}: ${mode}: one receiver a row, none written`, pickers === rows && written === 0, JSON.stringify({ rows, pickers, written }));
    await win.getByRole('button', { name: 'حذف السطر' }).last().click();
  }
  await clean(s, 'the new window', from);

  from = s.net.length;
  const made = await saveAndHandOut(page, `${TAG} ${role}`, 3);
  proof.check(`${role}: «حفظ وصرف» saves, then hands out`, made.created === 201 && made.handedOut.ok(), `${made.created} ${made.handedOut.status()}`);
  await clean(s, 'handed out', from);

  from = s.net.length;
  const delivery = page.getByTestId('hand-out-deliver');
  const servings = delivery.getByLabel('المسلَّم', { exact: true });
  proof.check(`${role}: «تسليم» is filled as handed out`, (await servings.inputValue()) === '3');
  await delivery.getByLabel('اسم المستلم', { exact: true }).fill('KPROOF مستلم');
  await servings.fill('2');
  await page.getByTestId('kmd-deliver').click();
  const asked = await delivery.getByText('اكتب سبب النقص.').waitFor({ timeout: 5000 }).then(() => true, () => false);
  proof.check(`${role}: fewer asks why, and nothing was sent`, asked && !s.net.slice(from).some((c) => c.path.endsWith('/deliver')));
  await delivery.getByLabel('سبب النقص', { exact: true }).fill('KPROOF انسكبت حصة');
  const delivered = page.waitForResponse((r) => isStep(r, 'deliver'));
  await page.getByTestId('kmd-deliver').click();
  proof.check(`${role}: delivered with the shortfall`, (await delivered).ok());
  await delivery.waitFor({ state: 'detached' });
  await clean(s, 'delivered', from);

  from = s.net.length;
  for (const what of ['added', 'replaced']) {
    const put = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/proof'));
    await page.getByTestId('hand-out-proof').locator('input[type="file"]').setInputFiles(png);
    const res = await put;
    await page.waitForLoadState('networkidle');
    proof.check(`${role}: the delivery proof is ${what}`, res.ok() && (await page.getByTestId('kmd-proof-open').count()) === 1, String(res.status()));
  }
  const tab = page.waitForEvent('popup');
  const file = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().endsWith('/proof'));
  await page.getByTestId('kmd-proof-open').click();
  proof.check(`${role}: the delivery proof opens`, (await file).ok());
  await (await tab).close();
  await clean(s, 'proved', from);
  await s.context.close();
}

/** 2. a refused hand-out keeps its one draft; cancelling, before and after the hand-out. */
async function refusedAndCancelled(browser, batch, more) {
  const s = await login(browser, 'Admin');
  const { page } = s;
  let from = s.net.length;
  await openNew(page, batch, false);
  const made = await saveAndHandOut(page, `${TAG} أكثر من المتاح`, more);
  proof.check('refused: the draft is saved and nothing is handed out', made.created === 201 && made.handedOut.status() >= 400 && made.handedOut.status() < 500, `${made.created} ${made.handedOut.status()}`);
  const { detail } = await made.handedOut.json();
  const why = await page.getByTestId('hand-out-refused').innerText();
  proof.check("refused: the window says why, in the server's words", !!detail && why.includes(detail), why);
  const again = page.waitForResponse((r) => isStep(r, 'dispatch'));
  await page.getByTestId('kmd-dispatch').click();
  await again;
  await page.waitForLoadState('networkidle');
  const drafts = s.net.slice(from).filter((c) => c.method === 'POST' && c.path === HAND_OUTS).length;
  proof.check('refused: «صرف» tries again with no second draft', drafts === 1, `${drafts} saved`);
  await clean(s, 'refused twice', from, 2);

  from = s.net.length;
  proof.check('a draft is cancelled with a reason', (await cancelWithReason(page)).ok);
  await clean(s, 'draft cancelled', from);

  from = s.net.length;
  await openNew(page, batch);
  await saveAndHandOut(page, `${TAG} يُلغى بعد الصرف`, 1);
  const { says, ok } = await cancelWithReason(page);
  proof.check('cancelling after the hand-out says where the servings go', ok && says.includes('إلى دفعاتها'), says.replace(/\s+/g, ' '));
  await clean(s, 'cancelled after the hand-out', from);
  await s.context.close();
}

/** 3. the Cook hands out and delivers, and has no button the API would refuse. */
async function cook(browser, batch) {
  const s = await login(browser, 'Cook');
  const { page } = s;
  const from = s.net.length;
  await openNew(page, batch);
  const made = await saveAndHandOut(page, `${TAG} الطباخ`, 1);
  proof.check('Cook: «حفظ وصرف»', made.created === 201 && made.handedOut.ok(), `${made.created} ${made.handedOut.status()}`);
  const offered = (await page.getByTestId('kmd-cancel').count()) + (await page.getByTestId('kmd-delete').count());
  proof.check('Cook: no cancelling and no deleting', offered === 0, String(offered));
  const delivered = page.waitForResponse((r) => isStep(r, 'deliver'));
  await page.getByTestId('kmd-deliver').click();
  proof.check('Cook: delivered as handed out', (await delivered).ok());
  await page.getByTestId('hand-out-deliver').waitFor({ state: 'detached' });
  await clean(s, 'handed out and delivered', from);
  await s.context.close();
}

const browser = await launch();
try {
  const admin = await login(browser, 'Admin');
  const ready = await readyBatches(admin.page);
  await admin.context.close();
  // Only proof data is handed out.
  const batch = ready.find((b) => b.mealNameAr?.includes('KPROOF') && b.remaining >= 6);
  if (!batch) throw new Error('no ready batch of a KPROOF meal with 6 servings left: run the kitchen proof of the API first');
  const more = ready.filter((b) => b.mealId === batch.mealId).reduce((n, b) => n + b.remaining, 0) + 1000;
  // One after the other: they take from the same batch.
  for (const run of [
    () => walk(browser, 'Admin', batch),
    () => refusedAndCancelled(browser, batch, more),
    () => cook(browser, batch),
    () => walk(browser, 'KitchenManager', batch, { viewport: { width: 390, height: 844 }, touch: true }),
  ]) {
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
