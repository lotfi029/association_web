// The kitchen's «الإعدادات»: its live proof (association_docs#101), through the real /login. Nothing is saved.
//   1. As Admin, KitchenManager and Cook, on a desktop and a phone: the side list is exactly the sections the role may open, and
//      each opens from its address with no failed call, no visible id, no Latin word and nothing wider than the screen.
//   2. The default warehouse is chosen in one list, with the default fund and one save button; the Cook reads it only.
//   3. A default that is not saved asks before another section opens; staying keeps it, and leaving drops it.
//   node e2e/cloud/kset.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { IA_PAGES, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { hubTabs, latinWords, launch, log, login, Proof, tokenClaims, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kset');
const SETUP = IA_PAGES.find((p) => p.id === 'ksetup');
const DEFAULTS = `${SETUP.path}?tab=production-settings`;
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
  const fund = page.getByLabel('الصندوق الافتراضي', { exact: true });
  proof.check(`${name}: one list of the default warehouse, one of the default fund`, (await page.locator('main input[type="radio"]').count()) === (await radios.count()) && (await fund.count()) === 1);

  if (s.role === 'Cook') {
    const open = await page.locator('main .hub__panel').locator('input:enabled, select:enabled').count();
    const saves = await page.getByTestId('settings-save').count();
    proof.check(`${name}: reads only`, open === 0 && saves === 0, `${open} fields, ${saves} buttons`);
    return;
  }
  proof.check(`${name}: one save button for each card`, (await page.getByTestId('settings-save').count()) === 2);
  // The fund always has another choice, «بدون صندوق افتراضي» or a fund.
  const old = await fund.inputValue();
  const other = await fund.locator('option').evaluateAll((els, now) => els.map((e) => e.value).find((v) => v !== now), old);
  if (other === undefined) return proof.check(`${name}: a fund to choose`, false, 'the kitchen has no active fund');
  await fund.selectOption(other);
  const question = page.getByRole('dialog', { name: 'تغييرات لم تُحفظ' });
  await page.locator('[data-section="log"]').click();
  await question.waitFor();
  proof.check(`${name}: another section asks first`, at(page) === DEFAULTS, at(page));
  if (shots) await page.screenshot({ path: `${shots}/kset-${name}-leave.png` });
  await question.getByRole('button', { name: 'متابعة التعديل', exact: true }).click();
  proof.check(`${name}: staying keeps the choice`, (await fund.inputValue()) === other);
  await page.locator('[data-section="log"]').click();
  await question.getByRole('button', { name: 'تجاهل التغييرات', exact: true }).click();
  await page.waitForURL((u) => u.searchParams.get('tab') === 'log');
  await visit(page, DEFAULTS);
  await list.waitFor();
  proof.check(`${name}: what was not saved is not there`, (await fund.inputValue()) === old);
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
