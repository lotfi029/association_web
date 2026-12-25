// «المخزن»: the live proof of the kitchen's store with what is on the way (association_docs#96), through the real /login.
// Nothing is saved: «إرجاع للمخزن» opens the line, and the line is closed again.
//   1. KitchenManager (desktop) and Cook (phone): one row per item of the store's read; the ready lists count what the reads
//      hold, and an item that is only on the way is not in «لا مشترك منها»; the cook's value is «—».
//   2. An item opens its figures and movements in one side window.
//   3. What closed lines still hold is this warehouse's only; «إرجاع للمخزن» opens the line on its rows to return.
//   4. With more than one kitchen warehouse the choice shows, and each warehouse shows its own items.
//   5. The settings have no leftovers any more.
//   Every step: no failed call, no visible id, no Latin word, nothing wider than the screen.
//   node e2e/cloud/kstore.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kstore');
const TAB = '/kitchen/supply?tab=store';
const PHONE = { viewport: { width: 390, height: 844 }, touch: true };
const ROW = 'ams-list-frame [data-row-id]';

/** A read with the page's own session. */
const read = (page, path) =>
  page.evaluate(async (url) => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await window.__amsAccessToken()}` } });
    if (!res.ok) throw new Error(`${url} -> ${res.status}`);
    return res.json();
  }, path);

/** After one step: no failed call, no id, no Latin word, nothing wider than the screen. */
async function clean(s, name, from) {
  const bad = s.net.slice(from).filter((c) => c.status >= 400);
  const latin = await latinWords(s.page);
  const wide = await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${s.role}: ${name}: clean`, !bad.length && !latin.length && wide <= 0, JSON.stringify({ bad: bad.map((c) => `${c.method} ${c.path} ${c.status}`), latin, wide }));
  await proof.step(s, name);
  if (shots) await s.page.screenshot({ path: `${shots}/kstore-${s.role}-${name.replace(/\s+/g, '-')}.png` });
}

/** The reads as the page should show them. */
function expected(store, leftovers) {
  const left = new Set(leftovers.filter((l) => l.warehouseId === store.storeWarehouseId).flatMap((l) => l.items.map((i) => i.itemId)));
  const { items } = store;
  return {
    all: items.length,
    leftovers: items.filter((i) => left.has(i.itemId)).length,
    'none-shared': items.filter((i) => (i.qty > 0 || i.attributed > 0) && i.shared <= 0).length,
    'on-the-way': items.filter((i) => i.inTransit > 0).length,
  };
}

async function lists(s, store, leftovers, name) {
  const counts = {};
  const wanted = expected(store, leftovers);
  for (const list of Object.keys(wanted)) counts[list] = Number((await s.page.getByTestId(`ready-${list}`).innerText()).replace(/\D/g, ''));
  proof.check(`${s.role}: ${name}: the ready lists count the reads`, JSON.stringify(counts) === JSON.stringify(wanted), JSON.stringify({ counts, wanted }));
}

async function walk(browser, role, device) {
  const s = await login(browser, role, device);
  const { page } = s;
  let from = s.net.length;
  await visit(page, TAB);
  const [store, leftovers, warehouses] = await Promise.all(['/api/kitchen/store', '/api/kitchen/production-lines/leftovers', '/api/kitchen/warehouses'].map((path) => read(page, path)));
  await lists(s, store, leftovers, 'the store');
  if (role === 'Cook') {
    const text = await page.locator('ams-list-frame').innerText();
    proof.check('Cook: no money', !text.includes('ج.م') && store.items.every((i) => i.value === null), '');
    proof.check('Cook: on a phone the items are cards', (await page.locator('ams-list-frame table').count()) === 0);
  }
  await clean(s, 'the store', from);

  const onlyOnTheWay = store.items.filter((i) => i.qty === 0 && i.attributed === 0 && i.inTransit > 0);
  if (onlyOnTheWay.length) {
    await page.getByTestId('ready-none-shared').click();
    const shown = await page.locator(ROW).evaluateAll((els) => els.map((e) => e.getAttribute('data-row-id')));
    proof.check(`${role}: an item only on the way is not one with nothing shared`, onlyOnTheWay.every((i) => !shown.includes(i.itemId)));
    await page.getByTestId('ready-all').click();
  } else log(`${role}: no item is only on the way: that rule is not walked`);

  if (store.items.length) {
    from = s.net.length;
    await page.locator(ROW).first().click();
    await page.getByTestId('store-item-window').waitFor();
    await page.waitForLoadState('networkidle');
    proof.check(`${role}: an item opens in one window, kept in the address`, (await page.getByRole('dialog').count()) === 1 && new URL(page.url()).searchParams.has('item'), page.url());
    await clean(s, 'an item', from);
    await page.getByTestId('drawer-close').click();
  }

  const mine = leftovers.filter((l) => l.warehouseId === store.storeWarehouseId);
  if (mine.length) {
    from = s.net.length;
    await page.getByTestId('ready-leftovers').click();
    await page.getByTestId('store-return').first().click();
    // Held by several lines: the item's window asks which.
    const which = page.getByTestId('store-item-left').getByRole('button', { name: 'إرجاع للمخزن' }).first();
    await page.getByTestId('line-step').or(which).first().waitFor();
    if (await which.count()) await which.click();
    await page.getByTestId('line-leftovers').waitFor();
    proof.check(`${role}: «إرجاع للمخزن» opens the line on its rows, with no window on top`, (await page.getByRole('dialog').count()) === 1);
    await page.waitForLoadState('networkidle');
    await clean(s, 'a line to return from', from);
  } else log(`${role}: nothing is left on a closed line of this warehouse: the return is not walked`);

  const choice = page.getByLabel('مخزن المطبخ', { exact: true });
  await visit(page, TAB);
  proof.check(`${role}: the choice of warehouse shows only with more than one`, (await choice.count()) === (warehouses.length > 1 ? 1 : 0), String(warehouses.length));
  const other = warehouses.find((w) => !w.isDefault);
  if (other) {
    from = s.net.length;
    await choice.selectOption(other.warehouseId);
    await page.waitForLoadState('networkidle');
    await lists(s, await read(page, `/api/kitchen/store?warehouseId=${other.warehouseId}`), leftovers, 'another warehouse');
    await clean(s, 'another warehouse', from);
  }

  from = s.net.length;
  await visit(page, '/kitchen/setup?tab=production-settings');
  proof.check(`${role}: the settings do not list the leftovers`, !s.net.slice(from).some((c) => c.path.includes('/leftovers')));
  await clean(s, 'the settings', from);
  await s.context.close();
}

const browser = await launch();
try {
  await walk(browser, 'KitchenManager');
  await walk(browser, 'Cook', PHONE);
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}
