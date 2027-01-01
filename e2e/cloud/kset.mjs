// The kitchen's «الإعدادات»: its live proof (association_docs#101), through the real /login. Nothing is saved.
//   1. As Admin, KitchenManager and Cook, on a desktop and a phone: the side list is exactly the sections the role may open, and
//      each opens from its address with no failed call, no visible id, no Latin word and nothing wider than the screen.
//   2. The default warehouse is chosen in one list, each card has its own save button, and no fund is asked for; the Cook reads it only.
//   3. A default that is not saved asks before another section opens; staying keeps it, and leaving drops it.
//   node e2e/cloud/kset.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { IA_PAGES, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { hubTabs, latinWords, launch, log, login, openSideList, Proof, readUntil, tokenClaims, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kset');
const SETUP = IA_PAGES.find((p) => p.id === 'ksetup');
const DEFAULTS = `${SETUP.path}?tab=production-settings`;
/** The cards of «المخازن والقيم الافتراضية», each with its own button, as they stand on the page. */
const SAVES = ['حفظ المخزن الافتراضي', 'حفظ المواعيد', 'إضافة المخزن'];
const at = (page) => new URL(page.url()).pathname + new URL(page.url()).search;

async function sections(s, name) {
  const { page, net } = s;
  const { permissions } = await tokenClaims(page);
  const want = SETUP.tabs.filter((t) => tabAllowed(t, (p) => permissions.includes(p))).map((t) => t.id);
  await visit(page, SETUP.path);
  const got = await hubTabs(page);
  proof.check(`${name}: exactly the role's sections`, want.length > 0 && JSON.stringify(got) === JSON.stringify(want), got.join(' '));
  for (const id of want) {
    const from = net.length;
    await visit(page, `${SETUP.path}?tab=${id}`);
    const bad = net.slice(from).filter((c) => c.status >= 400).map((c) => `${c.method} ${c.path} ${c.status}`);
    const latin = await latinWords(page, 'main');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    proof.check(`${name} ${id}: clean`, !bad.length && !latin.length && wide <= 0, JSON.stringify({ bad, latin, wide }));
    await proof.axe(s, `${name} ${id}`);
    if (shots) await page.screenshot({ path: `${shots}/kset-${name}-${id}.png` });
    await proof.step(s, `${name} ${id}`, { expectUrl: `${SETUP.path}?tab=${id}` });
  }
}

async function defaults(s, name) {
  const { page } = s;
  await visit(page, DEFAULTS);
  const list = page.getByTestId('kw-rows');
  await list.waitFor();
  const radios = list.locator('input[type="radio"]');
  proof.check(`${name}: one list of the default warehouse, and no fund`, (await page.locator('main input[type="radio"]').count()) === (await radios.count()) && (await page.getByLabel('الصندوق الافتراضي').count()) === 0);

  if (s.role === 'Cook') {
    const open = await page.locator('main .hub__panel').locator('input:enabled, select:enabled').count();
    const saves = await page.getByTestId('settings-save').count();
    proof.check(`${name}: reads only`, open === 0 && saves === 0, `${open} fields, ${saves} buttons`);
    return;
  }
  // The card of the times has its numbers from a read of its own.
  const buttons = await readUntil(() => page.getByTestId('settings-save').allInnerTexts(), (all) => all.length >= SAVES.length);
  proof.check(`${name}: one save button for each card`, buttons.map((b) => b.trim()).join() === SAVES.join(), buttons.join(' | '));
  const chosen = () => radios.evaluateAll((els) => els.findIndex((e) => e.checked));
  const old = await chosen();
  const other = await radios.evaluateAll((els) => els.findIndex((e) => !e.checked && !e.disabled));
  if (other < 0) return proof.check(`${name}: another warehouse to choose`, false, 'the kitchen has one active warehouse only');
  await radios.nth(other).check();
  const question = page.getByRole('dialog', { name: 'تغييرات لم تُحفظ' });
  await openSideList(page);
  await page.locator('[data-section="log"]').click();
  await question.waitFor();
  proof.check(`${name}: another section asks first`, at(page) === DEFAULTS, at(page));
  if (shots) await page.screenshot({ path: `${shots}/kset-${name}-leave.png` });
  await question.getByRole('button', { name: 'متابعة التعديل', exact: true }).click();
  proof.check(`${name}: staying keeps the choice`, (await chosen()) === other);
  await openSideList(page);
  await page.locator('[data-section="log"]').click();
  await question.getByRole('button', { name: 'تجاهل التغييرات', exact: true }).click();
  await page.waitForURL((u) => u.searchParams.get('tab') === 'log');
  await visit(page, DEFAULTS);
  await list.waitFor();
  proof.check(`${name}: what was not saved is not there`, (await chosen()) === old);
  await proof.step(s, `${name} leaving`);
}

async function walk(browser, role, device, opts) {
  const s = await login(browser, role, opts);
  await sections(s, `${role}-${device}`);
  await defaults(s, `${role}-${device}`);
  await s.context.close();
}

const browser = await launch();
try {
  const phone = { viewport: { width: 390, height: 844 }, touch: true };
  const runs = ['Admin', 'KitchenManager', 'Cook'].flatMap((role) => [walk(browser, role, 'desk'), walk(browser, role, 'phone', phone)]);
  for (const r of await Promise.allSettled(runs)) {
    if (r.status === 'rejected') {
      proof.fail(`aborted: ${r.reason.message.split('\n')[0]}`);
      log(r.reason.stack);
    }
  }
} finally {
  await browser.close();
  proof.finish();
}
