// The notifications of the kitchen's production lines (association_docs#300), as the Cook, on a computer and on a phone, through the
// real /login. The proof makes one line of each kind: short of materials, ready, in production for a day, and finished with materials left.
//   1. Each is told by the line's name, with its button beside it on a computer.
//   2. The button (on a phone the row) opens the line's window at the action: the form is filled or the button is there, and nothing is sent.
//   3. The action is done there, and the notification says «تم».
// The morning comes when the day the kinds were told on is moved back in the stack's database (as ntflib.mjs of the API does).
// Data: KPROOF- items, meals and lines, new in each run and never deleted (BR-007).
//   node e2e/cloud/ntf-kitchen-lines.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR, must } from './api.mjs';
import { kitchenLine } from './klib.mjs';
import { failedCalls, latinWords, launch, login, Proof, readUntil, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf-kitchen-lines');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

const { psqlText } = await import(pathToFileURL(join(API_DIR, 'scripts', 'lib', 'psql.mjs')).href);
const sql = (q) => psqlText(['-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-v', 'ON_ERROR_STOP=1', '-c', q]).trim();
const check = async () => {
  const since = sql('select now()');
  await readUntil(async () => sql(`select count(*) from ntf."CheckState" where "LastRunAtUtc" > timestamptz '${since}'`), (n) => n === '1', 40000);
};
const morning = async () => {
  await check();
  sql('update ntf."Mornings" set "ToldOn" = "ToldOn" - 1 where "Kind" in (21, 23)');
  await readUntil(async () => sql(`select count(*) from ntf."Mornings" where "Kind" in (21, 23) and "ToldOn" = date '${today}'`), (n) => n === '2', 40000);
};

/** `step`: what is open in the line's window; `sends`: the call its main button makes. */
const KINDS = [
  { kind: 21, status: 'AwaitingMaterials', title: 'بند إنتاج بلا مواد كافية', button: 'شراء المواد', step: 'buy', sends: '/purchase-order' },
  { kind: 22, status: 'Ready', title: 'بند إنتاج بانتظار بدء الإنتاج', button: 'بدء الإنتاج', step: 'start', sends: '/start' },
  { kind: 23, status: 'InProduction', title: 'بند إنتاج بانتظار إنهاء الإنتاج', button: 'إنهاء الإنتاج', step: 'finish', sends: '/finish' },
  { kind: 24, status: 'Produced', title: 'مواد متبقية من بند إنتاج لم تُرجع', button: 'إرجاع للمخزن', step: 'return', sends: '/return-leftover' },
];

/** One line of each kind, told to the Cook. */
async function seed() {
  await morning(); // what was there before
  const lines = [];
  for (const k of KINDS) {
    lines.push({ ...k, line: await kitchenLine(k.status, { name: 'بند إشعار', finish: 6, bought: k.kind === 24 }) });
    if (k.kind === 22) await check(); // told alone: the next lines are ready too for a moment, before they start
  }
  sql(`update kit."ProductionLines" set "FirstRunAtUtc" = "FirstRunAtUtc" - interval '25 hours' where "Id" = '${lines[2].line.id}'`);
  await morning();
  for (const l of lines) l.nameAr = (await must('Admin', 'GET', `/api/kitchen/production-lines/${l.line.id}`)).line.displayNameAr;
  return lines;
}
/** The Cook's notification of this line. */
const told = async ({ kind, nameAr }) => (await must('Cook', 'GET', '/api/notifications?pageSize=100')).items.find((n) => n.kind === kind && n.lineAr === nameAr);

const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });

async function walk(s, l, phone) {
  const { page, net } = s;
  const who = `${phone ? 'phone' : 'desk'} ${l.kind}`;
  const row = await readUntil(() => told(l), Boolean, 40000);
  proof.check(`${who}: told by the line's name`, row?.titleAr === l.title, row?.titleAr);
  await visit(page, '/home');
  await page.locator('[data-testid="bell"] button').click();
  const at = listWindow(page).locator(`[data-notification="${row.id}"]`);
  await at.waitFor({ timeout: 20000 });
  await settled(page);
  if (shots) await page.screenshot({ path: `${shots}/ntf-kitchen-lines-${phone ? 'phone' : 'desk'}-${l.kind}-list.png` });
  const sent = net.length;
  if (phone) await at.locator('[data-testid="notification-open"]').click();
  else await at.getByRole('button', { name: new RegExp(`^${l.button}`) }).click();

  const step = page.locator('[data-testid="line-step"]');
  await step.waitFor({ timeout: 20000 });
  await settled(page);
  const main = page.locator('[data-testid="line-main"] button');
  proof.check(`${who}: the line opens at «${l.button}»`, (await step.getAttribute('data-step')) === l.step && spaces(await main.innerText()) === l.button, `${await step.getAttribute('data-step')} / ${await main.innerText()}`);
  proof.check(`${who}: it is that line`, (await page.getByRole('dialog', { name: l.nameAr }).count()) === 1 && page.url().includes(`open=${l.line.id}`), page.url());
  proof.check(`${who}: and nothing is sent`, !net.slice(sent).some((c) => c.method !== 'GET' && c.path.startsWith('/api/kitchen')));
  const latin = await latinWords(page, '[data-testid="drawer-window"]');
  proof.check(`${who}: Arabic only`, !latin.length, latin.join(' '));
  proof.check(`${who}: no sideways scroll`, (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  if (shots) await page.screenshot({ path: `${shots}/ntf-kitchen-lines-${phone ? 'phone' : 'desk'}-${l.kind}.png` });
  await proof.step(s, `${who}: the line at its action`);

  await main.click();
  // Finishing takes one confirmation, in place.
  if (l.kind === 23) await main.click();
  await proof.until(`${who}: done in that window`, () => net.slice(sent).some((c) => c.method === 'POST' && c.path.endsWith(l.sends) && c.status < 300), () => net.slice(sent).filter((c) => c.method !== 'GET').map((c) => `${c.path} ${c.status}`).join(' '));
  const after = await readUntil(() => told(l), (n) => n?.isDone, 40000);
  proof.check(`${who}: «تم»`, !!after?.isDone);
}

const browser = await launch();
try {
  for (const phone of [false, true]) {
    const lines = await seed();
    const s = await login(browser, 'Cook', phone ? { viewport: { width: 390, height: 844 }, touch: true } : {});
    for (const l of lines) await walk(s, l, phone);
    const failed = failedCalls(s.net);
    proof.check(`${phone ? 'phone' : 'desk'}: no failed call`, failed.length === 0, JSON.stringify(failed));
    await s.context.close();
  }
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  await browser.close();
  proof.finish();
}
