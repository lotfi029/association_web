// The kitchen's windows: their live proof (association_docs#104), through the real /login. As Admin, who has every button, on a
// desktop and a phone:
//   1. Every kitchen record, and every form that makes one, opens in one side window (a bottom sheet on a phone), inside the
//      screen, never centred.
//   2. Every button of that window is pressed, and every item of its «المزيد». What opens on top of it is only a cancel, a
//      delete or «إغلاق بما استُلم», and it is a side window too, with no visible id and no Latin word.
//   3. Those windows did open: each cancel and each delete the kitchen has was met once at least.
//   4. A delete says what goes with it, asks a reason and sends both the reason and the preview's token. (What the server does
//      with it is the API's own proof: no kitchen proof deletes anything.)
// The records are KPROOF ones made for it. In the browser nothing is saved: every call that would write is refused before it
// leaves, so a pressed button shows a refusal and the record stays as it is.
//   node e2e/cloud/kwin.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { kitchenItem, kitchenLine, readyBatch } from './klib.mjs';
import { latinWords, launch, log, login, Proof, settled, visibleGuids, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kwin');
const DEVICES = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const PAGES = 5;
const ORDERS = '/api/inventory/purchase-orders';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

const CENTRED = '.ams-dialog, .ams-confirm-dialog, .ams-reason-dialog, .ams-wizard';
/** What may open on top of another window, by its title (association_docs#109, «Windows»). */
const ON_TOP = /^(إلغاء |حذف |إغلاق بما استُلم$)/;
/** The kitchen's cancels and deletes: each is met once at least, so the rule above is never proved on nothing. */
const MET = [
  'إلغاء البند', 'حذف بند الإنتاج', 'حذف التشغيلة', 'حذف الوجبة', 'حذف النسخة', 'إلغاء أمر الشراء', 'إغلاق بما استُلم', 'إلغاء مسودة الإتلاف', 'حذف إذن الإتلاف',
  'إلغاء الصرف', 'حذف الصرف', 'حذف دفعة الوجبات', 'حذف الهدر',
];

// ─── the records (Admin through the API) ──────────────────────────────────────────────────────────────────────────
async function records() {
  const post = (path, body) => must('Admin', 'POST', path, body);
  const line = {};
  for (const status of ['Draft', 'AwaitingMaterials', 'Ready', 'InProduction', 'Cancelled']) line[status] = (await kitchenLine(status, { name: 'بند نافذة' })).id;
  // It made one fewer, so it still holds materials.
  const produced = await kitchenLine('Produced', { name: 'بند نافذة', finish: 9, bought: true });
  const run = (await must('Admin', 'GET', '/api/kitchen/production-runs')).find((r) => r.lineId === produced.id);

  const batch = await readyBatch(20);
  const handOut = async () =>
    (await post('/api/kitchen/meal-distributions', { mode: 'Bulk', recipientNote: 'KPROOF', plannedDate: today(), lines: [{ mealId: batch.mealId, familyId: null, quantity: 1, overrideBatchId: null, supplierId: null }] })).id;
  const [draft, given] = [await handOut(), await handOut()];
  await post(`/api/kitchen/meal-distributions/${given}/dispatch`, {});
  await post('/api/kitchen/meal-waste', { mealBatchId: batch.id, quantity: 1, reason: 'Spoiled', notes: 'KPROOF', lineId: null });
  const waste = (await must('Admin', 'GET', `/api/kitchen/meal-waste?mealBatchId=${batch.id}`))[0].id;

  const item = await kitchenItem('صنف نافذة', 5);
  const writeOff = (await post('/api/kitchen/write-offs', { lineId: null, reason: 'Other', notes: 'KPROOF', lines: [{ itemId: item.itemId, qty: 1 }] })).id;

  // A draft order, a started one, and one that part of it came: the last can be closed short.
  const store = (await must('Admin', 'GET', '/api/kitchen/warehouses')).find((w) => w.warehouseIsActive);
  const order = async (started, received) => {
    const { id } = await post(ORDERS, { warehouseId: store.warehouseId, supplierId: null, notes: 'KPROOF' });
    await post(`${ORDERS}/${id}/lines`, { productId: item.itemId, quantity: 4, notes: null, uomId: null });
    if (started) await must('Admin', 'PUT', `${ORDERS}/${id}/send`, {});
    if (received) {
      const { lines } = await must('Admin', 'GET', `${ORDERS}/${id}`);
      await post(`/api/kitchen/purchase-orders/${id}/receive`, { lines: [{ purchaseOrderLineId: lines[0].id, qty: 1, rate: 30 }], notes: 'KPROOF' });
    }
    return id;
  };
  const orders = [await order(false), await order(true), await order(true, true)];

  const meal = await must('Admin', 'GET', `/api/kitchen/meals/${batch.mealId}`);
  const versions = [meal.versions[0].id, (await post(`/api/kitchen/meals/${batch.mealId}/recipe-versions`, { nameAr: 'KPROOF', mode: 'PerMeal', yieldServings: 1, copyFromVersionId: meal.versions[0].id })).id];

  // What nothing creates any more: one of each status the database has. None is said, not walked.
  const oneEach = async (path) => {
    const rows = await must('Admin', 'GET', path);
    return [...new Map(rows.map((r) => [r.status, r.id ?? r.documentId])).values()];
  };
  const requests = await oneEach('/api/kitchen/material-requests');
  const transfers = await oneEach('/api/kitchen/transfers');
  const returns = await oneEach('/api/kitchen/returns');
  const deleted = (await must('Admin', 'GET', '/api/kitchen/deletion-log')).slice(0, 1).map((r) => r.id);
  for (const [what, found] of Object.entries({ 'material request': requests, transfer: transfers, return: returns, 'deletion log entry': deleted })) if (!found.length) log(`no ${what} in this database: its window is not walked`);

  const lines = '/kitchen/production?tab=lines';
  const supply = '/kitchen/supply?tab';
  const meals = '/kitchen/meals?tab';
  return [
    ...Object.entries(line).map(([status, id]) => [`${status} line`, `${lines}&open=${id}`]),
    ['Produced line', `${lines}&open=${produced.id}`],
    ['its run', `${lines}&open=${produced.id}&at=log&run=${run.id}`],
    ...['materials', 'cost', 'log'].map((at) => [`Ready line, ${at}`, `${lines}&open=${line.Ready}&at=${at}`]),
    ['new line', `${lines}&new=1`],
    ...versions.map((v, i) => [`meal, version ${i + 1}`, `/kitchen/production?tab=meals&open=${batch.mealId}&version=${v}`]),
    ['new meal', '/kitchen/production?tab=meals&new=1'],
    ['store item', `${supply}=store&item=${item.itemId}`],
    ...orders.map((id, i) => [`${['draft', 'started', 'partly received'][i]} order`, `${supply}=purchase-orders&open=${id}`]),
    ['new order', `${supply}=purchase-orders&new=1`],
    ['write-off', `${supply}=returns&open=${writeOff}`],
    ...returns.map((id) => ['return', `${supply}=returns&open=${id}`]),
    ['new write-off', `${supply}=returns&part=write-offs&new=1`],
    ...requests.map((id) => ['material request', `${supply}=material-requests&part=material-requests&open=${id}`]),
    ...transfers.map((id) => ['transfer', `${supply}=material-requests&part=transfers&open=${id}`]),
    ['batch', `${meals}=batches&open=${batch.id}`],
    ['draft hand-out', `${meals}=distributions&open=${draft}`],
    ['hand-out to deliver', `${meals}=distributions&open=${given}`],
    ['new hand-out', `${meals}=distributions&new=1`],
    ['waste', `${meals}=waste&open=${waste}`],
    ['new waste', `${meals}=waste&new=1`],
    ...deleted.map((id) => ['deletion log entry', `/kitchen/setup?tab=log&open=${id}`]),
  ];
}

// ─── the page ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** Those on screen: the bell's list is a hidden dialog of every page, and a date field's calendar is its popup, not a window. */
const CALENDAR = '.ams-date__pop, .ams-range__pop';
const windows = (page) => page.locator(`[role="dialog"]:not(${CALENDAR})`).filter({ visible: true });
/** The commands of an open «المزيد». */
const MENU = '.ams-menu-button__item, [role="menuitem"]';
const titleOf = async (win) => (await win.locator('h2').first().innerText()).replace(/\s+/g, ' ').trim();

/** The buttons of the window, «المزيد» in its head too, but for its frame (close, full page) and its tabs; one name may be many buttons. */
const buttonsOf = (win) =>
  win.evaluate((el) => {
    const seen = {};
    return [...el.querySelectorAll('button')]
      .filter((b) => !b.disabled && b.offsetParent && !b.closest('[role="tablist"], .ams-drawer__close, .ams-drawer__open'))
      .map((b) => (b.getAttribute('aria-label') ?? b.textContent).replace(/\s+/g, ' ').trim())
      .map((name) => [name, (seen[name] = (seen[name] ?? -1) + 1)]);
  });
/** Presses it as the keyboard does; false = it is not there now. */
const press = (win, [name, nth]) =>
  win.evaluate(
    (el, [wanted, at]) => {
      const all = [...el.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent && (b.getAttribute('aria-label') ?? b.textContent).replace(/\s+/g, ' ').trim() === wanted);
      all[at]?.click();
      return !!all[at];
    },
    [name, nth],
  );

/** Every call that would write is refused in the browser, before it leaves. */
const savesNothing = (page) =>
  page.route('**/api/**', (route) => {
    const request = route.request();
    if (request.method() === 'GET' || request.url().includes('/api/auth/')) return route.continue();
    return route.fulfill({ status: 409, contentType: 'application/problem+json', body: JSON.stringify({ title: 'Proof.NotSaved', status: 409, detail: 'لا يُحفظ شيء في هذا الفحص.' }) });
  });

/** A run's delete, pressed to the end: the request is read, and refused before it leaves. */
async function deletes(browser, all) {
  const { page, context } = await login(browser, 'Admin', { viewport: DEVICES.desk });
  await savesNothing(page);
  await visit(page, all.find(([name]) => name === 'its run')[1]);
  await page.getByRole('button', { name: 'حذف التشغيلة' }).first().click();
  const preview = page.getByTestId('kitchen-delete-preview');
  await preview.waitFor();
  const says = (await preview.innerText()).replace(/\s+/g, ' ');
  proof.check('delete: it says what goes with it, and names no id', /سيُحذف معه|مستندات مخزون ستُلغى/.test(says) && !(await visibleGuids(page)).length, says.slice(0, 120));
  await page.getByTestId('kitchen-delete-reason').locator('textarea').fill('KPROOF سبب');
  const [sent] = await Promise.all([page.waitForRequest((r) => r.method() === 'DELETE', { timeout: 10000 }), windows(page).last().locator('[data-testid="dialog-save"] button').click()]);
  const { reason, token } = sent.postDataJSON() ?? {};
  proof.check('delete: it sends the reason and the token of the preview', sent.url().includes('/api/kitchen/production-runs/') && reason === 'KPROOF سبب' && !!token, `${new URL(sent.url()).pathname.split('/').slice(0, 4).join('/')} ${reason} token ${!!token}`);
  await context.close();
}

/** One page of a device: it takes the next window of `left` until none is left, and adds what opened on top to `met`. */
async function walk(browser, device, left, met) {
  const viewport = DEVICES[device];
  const s = await login(browser, 'Admin', { viewport });
  const { page } = s;
  await savesNothing(page);

  /** Where a window stands, once it has stopped moving. */
  const placed = async (win) => {
    await win.evaluate((el) => {
      const moving = [el, el.parentElement].flatMap((x) => x.getAnimations()).map((a) => a.finished.catch(() => null));
      return Promise.race([Promise.all(moving), new Promise((done) => setTimeout(done, 1000))]);
    });
    const box = await win.boundingBox();
    const seen = await page.evaluate((sel) => ({ centred: document.querySelectorAll(sel).length, wide: document.documentElement.scrollWidth - innerWidth }), CENTRED);
    const inside = box.x >= -1 && box.x + box.width <= viewport.width + 1 && box.y >= -1 && box.y + box.height <= viewport.height + 1;
    const side = device === 'phone' ? box.width >= viewport.width - 24 && box.y + box.height >= viewport.height - 16 : box.x <= 24;
    return { ok: !seen.centred && seen.wide <= 0 && inside && side, says: JSON.stringify({ ...seen, box }) };
  };

  for (let next = left.shift(); next; next = left.shift()) {
    const [name, url] = next;
    const who = `${name} (${device})`;
    try {
      const open = async () => {
        await visit(page, url);
        await windows(page).first().waitFor({ timeout: 10000 });
        await settled(page);
      };
      await open();
      const at = await placed(windows(page).first());
      proof.check(`${who}: one side window inside the screen`, at.ok && (await windows(page).count()) === 1, at.says);
      const [ids, latin] = [await visibleGuids(page), await latinWords(page, '[data-testid="drawer-window"]')];
      proof.check(`${who}: no visible id, no Latin word`, !ids.length && !latin.length, [...ids, ...latin].join(', '));
      if (shots) await page.screenshot({ path: `${shots}/kwin-${name.replace(/\W+/g, '-')}-${device}.png` });

      const wrong = [];
      const pressed = [];
      /** What a press opened on top, judged; true = the window has to be opened again before the next press. */
      const judge = async (what) => {
        await settled(page, { quiet: 150 });
        await page.waitForTimeout(150);
        pressed.push(what);
        const count = await windows(page).count();
        if (count < 2) return count !== 1 || new URL(page.url()).search !== new URL(url, 'http://x').search || (await page.locator(CALENDAR).count()) > 0;
        const top = windows(page).last();
        const title = await titleOf(top);
        const stands = await placed(top);
        if (count > 2 || !ON_TOP.test(title) || !stands.ok) wrong.push(`«${what}» opened «${title}» ${stands.says}`);
        await top.evaluate((el) => el.setAttribute('data-kwin-top', ''));
        const said = [...(await visibleGuids(page)), ...(await latinWords(page, '[data-kwin-top]'))];
        if (said.length) wrong.push(`«${title}» shows ${said.join(', ')}`);
        met.add(title);
        return true;
      };

      for (const button of await buttonsOf(windows(page).first())) {
        if (!(await press(windows(page).first(), button))) {
          await open();
          if (!(await press(windows(page).first(), button))) continue;
        }
        const items = page.locator(MENU).filter({ visible: true });
        const names = await items.allInnerTexts();
        for (const [i, item] of names.entries()) {
          if (i) {
            await open();
            await press(windows(page).first(), button);
          }
          await items.nth(i).click();
          await judge(item.trim());
        }
        if (names.length || (await judge(button[0]))) await open();
      }
      proof.check(`${who}: only a cancel or a delete opens on top`, !wrong.length, wrong.join('; ') || `${pressed.length} pressed`);
    } catch (e) {
      proof.check(`${who}: opens`, false, String(e).split('\n')[0]);
    }
  }
  await s.context.close();
}

/** A device's windows, shared by a few pages at once: nothing is saved, so no page changes what another sees. */
async function device(browser, name, all) {
  const [left, met] = [[...all], new Set()];
  const done = await Promise.allSettled(Array.from({ length: PAGES }, () => walk(browser, name, left, met)));
  for (const r of done) {
    if (r.status === 'rejected') {
      proof.fail(`${name}: aborted: ${r.reason.message.split('\n')[0]}`);
      log(r.reason.stack);
    }
  }
  const missed = MET.filter((title) => ![...met].some((t) => t.startsWith(title)));
  proof.check(`${name}: every cancel and delete was met`, !missed.length && !left.length, missed.length ? `not met: ${missed.join('، ')}` : [...met].join('، '));
}

const browser = await launch();
try {
  const all = await records();
  await Promise.all([
    ...Object.keys(DEVICES).map((name) => device(browser, name, all)),
    deletes(browser, all).catch((e) => proof.fail(`delete: aborted: ${e.message.split('\n')[0]}`)),
  ]);
} finally {
  await browser.close();
  proof.finish();
}
