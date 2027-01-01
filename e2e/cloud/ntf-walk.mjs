// The walk of the notification center (association_docs#292, #304), through the real /login: «مدير النظام» and «أمين المخزن», each on a
// computer and on a phone. On a computer the whole walk is made with the keyboard: Tab and Shift+Tab to reach a thing, Enter or Space to press
// it, Escape to close. On a phone every press is a tap.
//   1. Receive: a transfer on its way and an own draft, so that everybody has two modules. The bell says its number to a screen reader.
//   2. The list and its filters: each shows what the API gives for it, and «عرض المزيد» reaches the oldest.
//   3. Open and act: the row opens the transfer at its receipt, and writes nothing but the mark; «تأكيد الاستلام» there makes it «تم».
//   4. The settings window: a kind off and on, the days for «مدير النظام» alone. Closing it gives the focus back to the gear, closing the list
//      to the bell.
//   5. Web push: «تفعيل» in the list brings the trial push through the API and the false push server to the browser's script, which shows it; a
//      press on it brings the app forward on the list. A press on a notification opens it (association_docs#310): in the window that is open,
//      in a new one, and after the sign-in for who is signed out; one that is finished says «تم». The sign-out button pauses the device, and signing in again has it on without a
//      question. The switch in the settings turns it off (`pushlib.mjs`).
//   6. An iPhone (association_docs#312): in its browser the list offers «الطريقة», the five steps; the app on its home screen, opened with the
//      cookie that Safari copied, shows the sign-in page and asks for no session, the one in Safari goes on, and after the sign-in both do;
//      there an export waits for «حفظ الملف», which gives it to the share sheet. «طباعة» on a report and on a document (association_docs#260),
//      in the browser and in that app, makes a PDF that waits for «طباعة», which gives it to the share sheet; `window.print` is never
//      called. It is Chromium that says it is an iPhone: it proves what our page does, not what iOS does with it (the copied cookie, the
//      sheet, `standalone`, the printing).
//   7. The newest that waits of every kind the person has (on a phone, of every module) opens what it is about.
// Everywhere: Arabic only, no id, nothing beside the screen, no refused call. It is meant for a stack where the other proofs of the center
// already ran, so that 2 and 7 meet every module; it passes on an empty one too.
// The database is told that the drafts are some days old, and that the morning comes again (`ntflib.mjs`).
// Data: two KPROOF-NTW warehouses, a unit, a group and a supplier (reused), and an item, a transfer and a draft for each of the four (never deleted, BR-007).
//   node e2e/cloud/ntf-walk.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { devices } from 'playwright';
import { draftIssue, must, tokenFor } from './api.mjs';
import { failedCalls, latinWords, launch, login, openLogin, Proof, readUntil, settled, signInOnPage, visibleGuids, visit, WEB_URL } from './login.mjs';
import { listWindow, morning, spaces, sql } from './ntflib.mjs';
import { pushDevice } from './pushlib.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf-walk');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const items = (data) => (Array.isArray(data) ? data : data.items);

const [LOW_STOCK, TRANSFER, DRAFT] = [11, 12, 39];
const TITLE = 'تحويل في الطريق بانتظار الاستلام';
/** What the filter of each module says. */
const MODULES = { sponsorships: 'الكفالات', families: 'الأسر', inventory: 'المخزون', kitchen: 'المطبخ', finance: 'الحسابات', employees: 'الموظفون', me: 'لي' };

// ─── data ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const same = async (path, body, make) => items(await must('Admin', 'GET', path)).find((x) => x.nameAr === body.nameAr)?.id ?? (await must('Admin', 'POST', make ?? path, body)).id;

async function warehouse(code, nameAr) {
  const category = items(await must('Admin', 'GET', '/api/inventory/warehouse-categories')).find((c) => c.isGeneral);
  const id = await same('/api/inventory/warehouses?includeInactive=true&kind=All', { code, nameAr, warehouseType: 'Branch', categoryId: category.id, address: null, notes: 'KPROOF-NTW' }, '/api/inventory/warehouses');
  for (const role of ['Admin', 'Storekeeper']) {
    const mine = await must(role, 'GET', '/api/inventory/warehouses/mine');
    if (mine.warehouses.find((w) => w.id === id)?.canOperate ?? mine.canOperateAll) continue;
    const employeeId = JSON.parse(Buffer.from((await tokenFor(role)).split('.')[1], 'base64url').toString('utf8')).sub;
    await must('Admin', 'POST', `/api/inventory/warehouses/${id}/keepers`, { employeeId });
  }
  return id;
}
async function document(route, over, itemId, line) {
  const { id } = await must('Admin', 'POST', `/api/inventory/${route}`, {
    header: {
      postingDate: today, sourceWarehouseId: null, targetWarehouseId: null, receiptKind: null, supplierId: null, issueTo: null, familyId: null,
      beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: 'KPROOF-NTW', ...over,
    },
    lines: [{
      itemId, uomId: null, qty: 0, rate: null, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null, autoNumber: false,
      unitIds: null, notes: null, ...line,
    }],
  });
  return id;
}
async function seed() {
  const main = await warehouse('KPNTW', 'KPROOF-NTW مخزن');
  const branch = await warehouse('KPNTX', 'KPROOF-NTW فرع');
  await must('Admin', 'PUT', `/api/inventory/warehouses/${branch}/require-receiving`, { requireReceiving: true });
  const unit = await same('/api/inventory/uoms', { nameAr: 'KPROOF-NTW وحدة', symbol: null, allowsFractions: true });
  const group = await same('/api/inventory/item-groups', { nameAr: 'KPROOF-NTW قسم', parentId: null });
  const vendor = await same('/api/suppliers', { nameAr: 'KPROOF-NTW مورد', supplierType: 'Vendor', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF-NTW' });
  const { id: item } = await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr: `KPROOF-NTW بطانية ${run}`, itemGroupId: group, stockUomId: unit, isTemplate: false, attributeIds: null, description: null });
  const receipt = await document('purchase-receipts', { targetWarehouseId: main, receiptKind: 'Purchase', supplierId: vendor }, item, { qty: 50, rate: 1 });
  await must('Admin', 'POST', `/api/inventory/purchase-receipts/${receipt}/submit`, {});
  return { main, branch, item, receipt };
}
/** Everything the person has, or what one filter leaves of it, newest first. */
const mine = async (role, query = '') => items(await must(role, 'GET', `/api/notifications?${query}`));
const unread = async (role) => (await must(role, 'GET', '/api/notifications/unread-count')).unread;

/** A draft of the person's own that is some days old, told in the morning; then a transfer of its own notification. */
async function receive(role, d) {
  const had = new Set((await mine(role)).map((n) => n.id));
  const draft = await draftIssue(role, `NTW ${run}`, today);
  sql(`update inv."StockDocuments" set "CreatedAtUtc" = now() - interval '3 days' where "Id" = '${draft.id}'`);
  await morning(DRAFT);
  const news = (kind) => readUntil(async () => (await mine(role)).find((n) => n.kind === kind && !had.has(n.id)), Boolean, 40000);
  const waits = await news(DRAFT);
  if (!waits) throw new Error(`${role}: not told of the draft`);
  const transfer = await document('stock-transfers', { sourceWarehouseId: d.main, targetWarehouseId: d.branch }, d.item, { qty: 3 });
  await must('Admin', 'POST', `/api/inventory/stock-transfers/${transfer}/dispatch`, {});
  const told = await news(TRANSFER);
  if (!told) throw new Error(`${role}: not told of the transfer`);
  return { id: transfer, told: told.id, waits, draft: draft.id };
}

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
const bell = (page) => page.locator('[data-testid="bell"] button');
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const settings = (page) => dialog(page, 'إعدادات الإشعارات');
const gear = (page) => listWindow(page).getByRole('button', { name: 'إعدادات الإشعارات', exact: true });
const chip = (page, id) => listWindow(page).locator(`[data-chip="${id}"]`);
const rowOf = (page, id) => listWindow(page).locator(`[data-notification="${id}"]`);
const shownIds = (page) => listWindow(page).locator('[data-notification]').evaluateAll((els) => els.map((e) => e.dataset.notification));
const focused = (at) => at.evaluate((e) => e === document.activeElement);
const focusIn = (at) => at.evaluate((e) => e.contains(document.activeElement));
const called = (n) => (n ? `الإشعارات، ${n} غير مقروء` : 'الإشعارات');

/** A person at a computer uses the keyboard alone, one with a phone the finger alone. */
function hands(s, phone) {
  const { page } = s;
  /** Moves the focus with Tab (or back, with Shift+Tab) until it is on `at`. */
  const reach = async (at, back = false) => {
    await at.waitFor({ timeout: 20000 });
    for (let n = 0; !(await focused(at)); n++) {
      if (n === 1000) throw new Error(`${s.role}: Tab never reaches ${at}`);
      await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
    }
  };
  return {
    reach,
    press: async (at, { back = false, key = 'Enter' } = {}) => {
      if (phone) return at.tap();
      await reach(at, back);
      await page.keyboard.press(key);
    },
    /** Closes the window on top. */
    close: async (at) => {
      if (phone) await at.getByRole('button', { name: 'إغلاق', exact: true }).tap();
      else await page.keyboard.press('Escape');
      await at.waitFor({ state: 'detached', timeout: 10000 });
    },
  };
}

/** The page as one looks at it, with whatever is open on it. */
async function looks(s, name, phone, shot = name) {
  const { page, who } = s;
  await settled(page);
  const latin = await latinWords(page);
  proof.check(`${who}: ${name}: no Latin word`, latin.length === 0, latin.join(' '));
  const guids = await visibleGuids(page);
  proof.check(`${who}: ${name}: no id`, guids.length === 0, guids.join(' '));
  const beside = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${who}: ${name}: nothing beside the screen`, beside <= 0, String(beside));
  if (shots) await page.screenshot({ path: `${shots}/ntf-walk-${s.role}-${phone ? 'phone' : 'desk'}-${shot}.png` });
}

/** The list opens on the first page; the focus goes into it. */
async function openList(s, hand, phone) {
  const { page, who } = s;
  await hand.press(bell(page));
  await listWindow(page).locator('[data-notification]').first().waitFor({ timeout: 20000 });
  await settled(page);
  if (!phone) proof.check(`${who}: the focus is in the list`, await focusIn(listWindow(page)));
}

async function filters(s, hand, phone) {
  const { page, role, who } = s;
  const { modules } = await must(role, 'GET', '/api/notifications');
  const chips = (await listWindow(page).locator('[data-chip]').allInnerTexts()).map(spaces);
  proof.check(`${who}: a filter for each of their modules`, modules.length > 1 && JSON.stringify(chips) === JSON.stringify(['الكل', `غير مقروء (${await unread(role)})`, 'تنتظر إجراء', ...modules.map((m) => MODULES[m])]), chips.join(' | '));
  const use = async (id, query, name, how) => {
    await hand.press(chip(page, id), how);
    await settled(page);
    const [shown, expected] = [await shownIds(page), (await mine(role, `${query}&page=0&pageSize=20`)).map((n) => n.id)];
    proof.check(`${who}: «${name}» shows what it says`, JSON.stringify(shown) === JSON.stringify(expected) && (await chip(page, id).getAttribute('aria-pressed')) === String(how?.off !== true), `${shown.length} of ${expected.length}`);
  };
  await use('unread', 'unread=true', 'غير مقروء');
  await use('waiting', 'waiting=true', 'تنتظر إجراء');
  await use('all', '', 'الكل', { back: true });
  for (const m of modules) {
    await use(m, `module=${m}`, MODULES[m]);
    await use(m, '', `${MODULES[m]}, off again`, { off: true });
  }

  const more = listWindow(page).locator('[data-testid="notifications-more"] button');
  while (await more.count()) {
    const before = (await shownIds(page)).length;
    await hand.press(more);
    if ((await readUntil(async () => (await shownIds(page)).length, (n) => n > before, 20000)) === before) throw new Error(`${who}: «عرض المزيد» brings nothing`);
    await settled(page);
  }
  const all = await mine(role);
  proof.check(`${who}: «عرض المزيد» reaches the oldest`, JSON.stringify(await shownIds(page)) === JSON.stringify(all.map((n) => n.id)), `${all.length}, of ${modules.length} modules`);
  if (phone) {
    const small = await listWindow(page).locator('button').filter({ visible: true }).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5 && !e.classList.contains('ams-opener')).map((e) => e.getAttribute('aria-label') ?? e.textContent.trim()));
    proof.check(`${who}: big enough for a finger`, small.length === 0, small.join(' | '));
  }
  await looks(s, 'the whole list', phone, 'list');
  await proof.axe(s, 'the whole list');
}

/** The transfer: opened from its row, received in its window, «تم» in the list. */
async function act(s, hand, phone, transfer) {
  const { page, role, who, net } = s;
  const opener = rowOf(page, transfer.told).locator('[data-testid="notification-open"]');
  proof.check(`${who}: the row says what it is and that it is new`, (await listWindow(page).getByRole('button', { name: `${TITLE}، غير مقروء`, exact: true }).count()) > 0 && (await opener.getAttribute('aria-label')) === `${TITLE}، غير مقروء`, await opener.getAttribute('aria-label'));
  const [had, sent] = [await unread(role), net.length];
  await hand.press(opener);
  const receipt = page.locator('[data-testid="doc-receive-dialog"]');
  await receipt.waitFor({ timeout: 20000 });
  await settled(page);
  proof.check(`${who}: it opens that transfer at its receipt`, page.url().includes(`open=${transfer.id}`) && (await listWindow(page).count()) === 0, page.url());
  if (!phone) proof.check(`${who}: with the focus in it`, await page.getByRole('dialog').filter({ has: receipt }).or(receipt).last().evaluate((e) => (e.closest('[role="dialog"]') ?? e).contains(document.activeElement)));
  // `/preview` only works out what a document would do to the balance.
  const wrote = () => net.slice(sent).filter((c) => c.method !== 'GET' && !c.path.endsWith('/preview')).map((c) => `${c.method} ${c.path}`);
  await proof.until(`${who}: only the mark is written`, () => wrote().join() === `PUT /api/notifications/${transfer.told}/read`, () => wrote().join());
  await proof.until(`${who}: the bell says one less`, async () => (await unread(role)) === had - 1 && (await bell(page).getAttribute('aria-label')) === called(had - 1), () => bell(page).getAttribute('aria-label'));
  await looks(s, 'the receipt', phone, 'receipt');

  await hand.press(receipt.getByRole('button', { name: 'تأكيد الاستلام' }));
  const done = await readUntil(async () => (await mine(role)).find((n) => n.id === transfer.told)?.isDone, Boolean, 40000);
  proof.check(`${who}: received there, nothing waits any more`, !!done);
  await settled(page);
  for (let open = page.getByRole('dialog').last(); await page.getByRole('dialog').count(); open = page.getByRole('dialog').last()) {
    const n = await page.getByRole('dialog').count();
    if (phone) await open.getByRole('button', { name: 'إغلاق', exact: true }).tap();
    else await page.keyboard.press('Escape');
    if ((await readUntil(() => page.getByRole('dialog').count(), (now) => now < n, 10000)) >= n) throw new Error(`${who}: a window of the transfer does not close`);
  }

  await openList(s, hand, phone);
  const row = rowOf(page, transfer.told);
  const text = spaces(await row.innerText());
  proof.check(`${who}: the row says «تم», and has no button`, text.startsWith(TITLE) && / تم \d\d:\d\d$/.test(text) && (await row.locator('ams-button').count()) === 0, text);
  proof.check(`${who}: and says it to a screen reader`, (await row.locator('[data-testid="notification-open"]').getAttribute('aria-label')) === `${TITLE}، تم`);
}

/** From the open list to the settings and back to the bell. */
async function settingsWindow(s, hand, phone) {
  const { page, role, who } = s;
  await hand.press(gear(page));
  const turn = settings(page).locator(`[data-kind="${LOW_STOCK}"]`).getByRole('switch');
  await turn.waitFor({ timeout: 20000 });
  await looks(s, 'the settings', phone, 'settings');
  const isOn = async () => (await must(role, 'GET', '/api/notifications/kinds')).find((k) => k.kind === LOW_STOCK).isOn;
  for (const on of [false, true]) {
    await hand.press(turn, { key: 'Space' });
    await proof.until(`${who}: the switch is ${on ? 'on again' : 'off'}`, async () => (await turn.getAttribute('aria-checked')) === String(on) && (await isOn()) === on, () => turn.getAttribute('aria-checked'));
  }
  const tabs = settings(page).getByRole('tab');
  if (role === 'Admin') {
    if (phone) await tabs.nth(1).tap();
    else {
      await hand.reach(tabs.nth(0), true);
      await page.keyboard.press('ArrowLeft');
    }
    await settings(page).locator('app-notification-days input').first().waitFor({ timeout: 20000 });
    await looks(s, 'the days for everyone', phone, 'days');
  } else proof.check(`${who}: no days for everyone`, (await tabs.count()) === 0);
  await hand.close(settings(page));
  await proof.until(`${who}: closing the settings gives the focus back to the gear`, () => focused(gear(page)));
  await hand.close(listWindow(page));
  await proof.until(`${who}: closing the list gives the focus back to the bell`, () => focused(bell(page)));
}

/** What the web server says about the two files that the browser reads by itself, and that the app's icons are there. */
async function served() {
  const script = await fetch(`${WEB_URL}/push-sw.js`);
  proof.check('the script is served, and never from a cache', script.status === 200 && /javascript/.test(script.headers.get('content-type')) && script.headers.get('cache-control') === 'no-cache', `${script.status} ${script.headers.get('content-type')} ${script.headers.get('cache-control')}`);
  const answer = await fetch(`${WEB_URL}/manifest.webmanifest`);
  const type = answer.headers.get('content-type');
  proof.check('the manifest is served, and never from a cache', answer.status === 200 && /^application\/(manifest\+)?json/.test(type) && answer.headers.get('cache-control') === 'no-cache', `${answer.status} ${type} ${answer.headers.get('cache-control')}`);
  const manifest = await answer.json().catch(() => ({}));
  proof.check('the app is named «رواد», and opens without the bar of the browser', manifest.name === 'رواد' && manifest.short_name === 'رواد' && manifest.display === 'standalone' && manifest.lang === 'ar' && manifest.dir === 'rtl', JSON.stringify(manifest));
  proof.check('it opens at its own start, clear of a pressed push', new URL(manifest.start_url ?? 'x:', WEB_URL).href === `${WEB_URL}/` && manifest.scope === '/', `${manifest.start_url} ${manifest.scope}`);
  const page = await (await fetch(`${WEB_URL}/`)).text();
  proof.check('the page names the manifest and the icon of the home screen', /<link rel="manifest" href="manifest\.webmanifest"/.test(page) && /<link rel="apple-touch-icon" href="brand\/apple-touch-icon\.png"/.test(page));
  for (const { src, sizes } of [...(manifest.icons ?? [{}]), { src: '/brand/apple-touch-icon.png', sizes: '180x180' }]) {
    const icon = Buffer.from(await (await fetch(new URL(src ?? '/none', WEB_URL))).arrayBuffer());
    proof.check(`the icon ${src} is a picture of ${sizes}`, icon.subarray(1, 4).toString('latin1') === 'PNG' && `${icon.readUInt32BE(16)}x${icon.readUInt32BE(20)}` === sizes);
  }
}

/** What a press on a push opened: the notification's records with this draft among them, or the draft itself, with the reason it was made with. */
async function opensDraft(s, draft, name) {
  const { page, who } = s;
  const reason = `KPROOF-NTW ${run}`;
  const row = page.locator(`[data-testid="notification-window"] [data-record="${draft}"]`);
  const isDraft = async () => {
    const { pathname, search } = new URL(page.url());
    if (pathname === '/login' || !`${pathname}${search}`.includes(draft)) return false;
    return page.evaluate((text) => document.body.innerText.includes(text) || [...document.querySelectorAll('input, textarea')].some((field) => field.value === text), reason);
  };
  await proof.until(`${who}: ${name}`, async () => (await row.count()) > 0 || (await isDraft()), () => page.url());
  await settled(page);
  const guids = await visibleGuids(page);
  proof.check(`${who}: ${name}: no id`, guids.length === 0 && !page.url().includes('notification='), `${guids.join(' ')} ${page.url()}`);
}
/** A press on what the device shows while no window of the app is open: it opens at the address the script gives. */
async function pressWithNoWindow(s, device, id) {
  const { page, who } = s;
  await page.goto('about:blank');
  const opened = await device.click();
  proof.check(`${who}: with no window open, a press opens the app on that notification`, opened.join() === `open /home?notification=${id}`, opened.join());
  await page.goto(`${WEB_URL}${opened[0].slice('open '.length)}`);
}

/** From «تفعيل» to the push on the screen, and the press on it. */
async function push(s, hand, phone, { device, transfer }) {
  const { page, role, who } = s;
  await openList(s, hand, phone);
  const line = listWindow(page).locator('[data-testid="push-offer"]');
  proof.check(`${who}: the list offers push`, spaces(await line.innerText()) === 'فعّل الإشعارات على هذا الجهاز لتصلك حتى والنظام مغلق. تفعيل ليس الآن', spaces(await line.innerText()));
  proof.check(`${who}: nothing is asked of the browser before the press`, (await device.key()) === null);
  await looks(s, 'the offer of push', phone, 'push-offer');
  await hand.press(line.getByRole('button', { name: 'تفعيل', exact: true }));
  await line.waitFor({ state: 'detached', timeout: 20000 });
  if (!phone) proof.check(`${who}: the focus stays in the list, on the gear`, await focused(gear(page)));
  proof.check(`${who}: the address is made with the server's key`, (await device.key()) === (await must(role, 'GET', '/api/employees/me/preferences')).pushKey);

  const [trial, ...more] = await device.messages(1);
  if (!trial) throw new Error(`${who}: the trial push does not come`);
  proof.check(`${who}: one trial push, with its text alone`, more.length === 0 && JSON.stringify(JSON.parse(trial)) === JSON.stringify({ title: 'الإشعارات تعمل على هذا الجهاز.', tag: 'trial', notificationId: null }), trial);
  const title = 'الإشعارات تعمل على هذا الجهاز.';
  const isShown = (all) => JSON.stringify(all) === JSON.stringify([{ title, body: '', tag: 'trial' }]);
  await device.deliver(trial);
  proof.check(`${who}: the browser's script shows it`, isShown(await readUntil(device.shown, isShown)), JSON.stringify(await device.shown()));
  await device.deliver(trial);
  await page.waitForTimeout(500);
  proof.check(`${who}: the same one again takes its place`, isShown(await device.shown()), JSON.stringify(await device.shown()));
  proof.check(`${who}: a press on it brings the open window forward`, (await device.click()).join() === 'focus /home');
  proof.check(`${who}: and takes it off the screen`, (await device.shown()).length === 0);
  await listWindow(page).locator('[data-notification]').first().waitFor({ timeout: 20000 });
  await settled(page);
  proof.check(`${who}: on the list, once`, (await listWindow(page).count()) === 1);
  const errors = await device.errors(() => device.deliverEmpty());
  proof.check(`${who}: a push with no message shows nothing and breaks nothing`, errors.length === 0 && (await device.shown()).length === 0, errors.join());
  await device.deliver(JSON.stringify({ title: TITLE, tag: transfer.told, notificationId: transfer.told }));
  const next = await readUntil(device.shown, (all) => all.length);
  proof.check(`${who}: a notification shows with its title alone`, JSON.stringify(next) === JSON.stringify([{ title: TITLE, body: '', tag: transfer.told }]), JSON.stringify(next));
  proof.check(`${who}: a press brings the open window forward`, (await device.click()).join() === 'focus /home');
  const one = page.locator('[data-testid="notification-window"]');
  await one.waitFor({ timeout: 20000 });
  await settled(page);
  const said = spaces(await one.innerText());
  proof.check(`${who}: which opens that notification, and it says «تم»`, said.includes(TITLE) && said.includes('تم، ولا شيء ينتظر هنا.') && s.context.pages().length === 1, said);
  await looks(s, 'a finished notification', phone, 'push-done');
  await hand.close(one);

  const draft = JSON.stringify({ title: transfer.waits.titleAr, tag: transfer.waits.id, notificationId: transfer.waits.id });
  await device.deliver(draft);
  await readUntil(device.shown, (all) => all.length);
  const before = s.net.length;
  await pressWithNoWindow(s, device, transfer.waits.id);
  await opensDraft(s, transfer.draft, 'signed in, it opens on the draft');
  const registered = () => s.net.slice(before).filter((c) => c.path.startsWith('/api/notifications/devices/')).map((c) => `${c.method} ${c.status}`);
  await proof.until(`${who}: a page that starts registers the device`, () => registered().join() === 'PUT 200', () => registered().join());
  proof.check(`${who}: the script keeps no copy of the app`, (await page.evaluate(() => caches.keys())).length === 0);
  if (!phone) {
    const left = s.net.length;
    await hand.press(page.getByRole('button', { name: 'تسجيل الخروج', exact: true }), { back: true });
    await page.waitForURL('**/login', { timeout: 20000 });
    const sent = s.net.slice(left).filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path.replace(/[0-9a-f-]{36}/, '…')} ${c.status}`);
    proof.check(`${who}: the sign-out button pauses the device, then ends the session`, sent.join() === 'PUT /api/notifications/devices/…/paused 204,POST /api/auth/logout 204', sent.join());
    await device.deliver(draft);
    await readUntil(device.shown, (all) => all.length);
    await pressWithNoWindow(s, device, transfer.waits.id);
    await page.waitForURL('**/login', { timeout: 20000 });
    await signInOnPage(page, role);
    await opensDraft(s, transfer.draft, 'signed out, it goes on to the draft after the sign-in');
    // The page that started with nobody signed in asked for a session once, and was refused.
    const refused = s.net.findIndex((c, i) => i >= left && c.path === '/api/auth/refresh' && c.status === 401);
    if (refused >= 0) s.net.splice(refused, 1);
  }
  await visit(page, '/home');
  proof.check(`${who}: the next start is on «الرئيسية» alone`, new URL(page.url()).pathname === '/home' && (await page.getByRole('dialog').count()) === 0, page.url());
  await openList(s, hand, phone);
  proof.check(`${who}: nothing is offered any more`, (await line.count()) === 0);
  await hand.press(gear(page));
  const turn = settings(page).getByRole('switch', { name: 'الإشعارات على هذا الجهاز', exact: true });
  await turn.waitFor({ timeout: 20000 });
  proof.check(`${who}: the switch is on`, (await turn.getAttribute('aria-checked')) === 'true');
  await looks(s, 'the switch of this device', phone, 'push-switch');
  await hand.press(turn, { key: 'Space' });
  await proof.until(`${who}: and turns it off`, async () => (await turn.getAttribute('aria-checked')) === 'false', () => turn.getAttribute('aria-checked'));
  proof.check(`${who}: no other push came`, (await device.messages(1)).length === 1);
  await hand.close(settings(page));
  await hand.close(listWindow(page));
}

/** The newest that waits, or informs, of every kind (or module) opens what it is about: a window, a page, or its records and then the first of them. */
async function everyOne(s, phone) {
  const { page, role, who } = s;
  const groupOf = (n) => (phone ? n.module : n.kind);
  const opened = [];
  for (const group of new Set((await mine(role)).filter((n) => !n.isDone).map(groupOf))) {
    // Read anew for each: at midnight a late one takes the place of the one before it.
    const n = (await mine(role)).find((x) => !x.isDone && groupOf(x) === group);
    if (!n) continue;
    opened.push(n);
    await visit(page, '/home');
    await bell(page).click();
    await listWindow(page).locator('[data-notification]').first().waitFor({ timeout: 20000 });
    await settled(page);
    await chip(page, n.module).click();
    await settled(page);
    const row = rowOf(page, n.id);
    const more = listWindow(page).locator('[data-testid="notifications-more"] button');
    while (!(await row.count()) && (await more.count())) {
      await more.click();
      await settled(page);
    }
    await row.locator('[data-testid="notification-open"]').click();
    await listWindow(page).waitFor({ state: 'detached', timeout: 20000 });
    await settled(page);
    const one = page.locator('[data-testid="notification-window"]');
    if (await one.count()) {
      await looks(s, `${n.kind}: its records`, phone, `${n.kind}-records`);
      const first = one.locator('[data-record]').first().locator('button').first();
      if (await first.count()) {
        await first.click();
        await settled(page);
      }
    }
    const at = new URL(page.url()).pathname;
    proof.check(`${who}: ${n.kind} «${n.titleAr}» opens`, at !== '/home' || (await page.getByRole('dialog').count()) > 0, at);
    await looks(s, `${n.kind}: opened`, phone, String(n.kind));
    const failed = failedCalls(s.net);
    proof.check(`${who}: ${n.kind}: no refused call`, failed.length === 0, failed.join(' '));
    s.net.length = 0;
  }
  proof.check(`${who}: opened one of each, their draft too`, opened.some((n) => n.module === 'me'), opened.map((n) => n.kind).join(' '));
}

const { userAgent, viewport, deviceScaleFactor } = devices['iPhone 15'];
const IPHONE = { userAgent, viewport, deviceScaleFactor, touch: true };
const STEPS = [
  'افتح النظام في متصفح Safari.', 'اضغط زر المشاركة. إن لم يظهر، فاضغط زر المزيد (•••) أولًا.', 'اختر «إضافة إلى الشاشة الرئيسية»، ثم «إضافة».',
  'افتح «رواد» من الشاشة الرئيسية وسجّل الدخول.', 'افتح الإشعارات واضغط «تفعيل».',
];
/** What the app asked about a session since `from`. */
const sessions = (s, from = 0) => s.net.slice(from).filter((c) => c.path.startsWith('/api/auth/')).map((c) => `${c.method} ${c.path.slice('/api/auth/'.length)} ${c.status}`).join();
/** The page read again: still signed in, with a renewed session. */
async function goesOn(s, name) {
  const from = s.net.length;
  await visit(s.page, '/home');
  proof.check(`${s.who}: ${name}`, new URL(s.page.url()).pathname === '/home' && sessions(s, from) === 'POST refresh 200', `${s.page.url()} ${sessions(s, from)}`);
}

/** In the browser of an iPhone: the guide. */
async function guide(s, hand) {
  const { page, who } = s;
  await openList(s, hand, true);
  const line = listWindow(page).locator('[data-testid="push-offer"]');
  const said = spaces(await line.innerText());
  proof.check(`${who}: the list says that the app goes on the home screen first`, said === 'على الآيفون، أضف النظام إلى الشاشة الرئيسية أولًا لتصلك الإشعارات. الطريقة ليس الآن', said);
  await looks(s, 'the offer on an iPhone', true, 'iphone-offer');
  await hand.press(line.getByRole('button', { name: 'الطريقة', exact: true }));
  const window = dialog(page, 'إضافة النظام إلى الشاشة الرئيسية');
  await window.waitFor({ timeout: 20000 });
  const steps = window.locator('ol > li');
  const texts = (await steps.locator('p').allInnerTexts()).map(spaces);
  proof.check(`${who}: «الطريقة» opens the five steps`, JSON.stringify(texts) === JSON.stringify(STEPS), texts.join(' | '));
  const drawn = await steps.locator('svg').evaluateAll((all) => all.filter((e) => e.getBoundingClientRect().height > 40).length);
  proof.check(`${who}: each with its drawing`, drawn === 5, String(drawn));
  await looks(s, 'the guide', true, 'iphone-guide');
  await proof.axe(s, 'the guide');
  await hand.close(window);
  proof.check(`${who}: and «إغلاق» leads back to the list`, await listWindow(page).isVisible());
  await hand.close(listWindow(page));
}

/** The share sheet of an iPhone, which this browser has none of, and a count of what the browser is asked to print. */
function shareSheet() {
  window.shared = [];
  window.printed = 0;
  window.print = () => (window.printed += 1);
  navigator.canShare = () => true;
  navigator.share = async ({ files }) => {
    if (!navigator.userActivation.isActive) throw new DOMException('no press', 'NotAllowedError');
    for (const f of files) window.shared.push({ name: f.name, type: f.type, starts: (await f.text()).slice(0, 4) });
  };
}

/** «طباعة» of a report and of a finished document. */
async function prints(s, receipt) {
  const { page, who } = s;
  let downloads = 0;
  page.on('download', () => downloads++);
  for (const [name, path, button] of [
    ['a report', '/reports?m=inventory&r=stock-balance', page.locator('.rshell__actions').getByRole('button', { name: 'طباعة', exact: true })],
    ['a document', `/inventory/documents?open=${receipt}`, page.locator('[data-testid="doc-print"] button')],
  ]) {
    await visit(page, path);
    await page.evaluate(() => ([window.shared, window.printed] = [[], 0]));
    await button.filter({ visible: true }).first().tap();
    const ready = dialog(page, 'الملف جاهز');
    await ready.waitFor({ timeout: 60000 });
    const said = spaces(await ready.locator('[data-testid="save-file"]').innerText());
    proof.check(`${who}: «طباعة» of ${name} has a file ready, and says what to press`, said.endsWith('اضغط «طباعة»، ثم اختر الطباعة من قائمة الآيفون.'), said);
    await looks(s, `${name} to print`, true, `print-${name.split(' ')[1]}`);
    await proof.axe(s, `${name} to print`);
    await ready.getByRole('button', { name: 'طباعة', exact: true }).tap();
    await ready.waitFor({ state: 'detached', timeout: 10000 });
    const { shared, printed } = await page.evaluate(() => ({ shared: window.shared, printed: window.printed }));
    proof.check(
      `${who}: and «طباعة» there gives one PDF of ${name} to the share sheet; the browser prints and saves nothing`,
      shared.length === 1 && shared[0].type === 'application/pdf' && shared[0].starts === '%PDF' && printed === 0 && downloads === 0,
      `${JSON.stringify(shared)} ${printed} ${downloads}`,
    );
  }
}

/** The app on the home screen of that iPhone, with the cookies of the browser. */
async function homeScreen(safari, transfer, receipt) {
  const cookies = await safari.context.cookies();
  if (!cookies.some((c) => c.httpOnly)) throw new Error('the browser holds no cookie of a sign-in to copy');
  const s = await openLogin(browser, 'Admin', {
    ...IPHONE,
    prepare: async (context) => {
      await context.addCookies(cookies);
      // As iOS says it of an app on the home screen.
      await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
      await context.addInitScript(shareSheet);
    },
  });
  s.who = 'Admin home screen';
  const { page, who } = s;
  const hand = hands(s, true);
  for (const time of ['first', 'second']) {
    await page.goto(WEB_URL);
    await page.waitForURL('**/login', { timeout: 20000 });
    await settled(page);
    proof.check(`${who}: the ${time} opening shows the sign-in page, and leaves the copied session alone`, sessions(s) === '', sessions(s));
  }
  await looks(s, 'the sign-in page', true, 'sign-in');
  await goesOn(safari, 'the session in the browser goes on');
  await signInOnPage(page, 'Admin');
  await settled(page);
  proof.check(`${who}: the sign-in there is its own`, sessions(s) === 'POST login 200', sessions(s));
  await goesOn(s, 'from then on it is opened signed in');
  await goesOn(safari, 'and so is the browser');
  await goesOn(s, 'both of them, again');

  await openList(s, hand, true);
  const said = spaces(await listWindow(page).locator('[data-testid="push-offer"]').innerText());
  proof.check(`${who}: push is offered there as anywhere`, said === 'فعّل الإشعارات على هذا الجهاز لتصلك حتى والنظام مغلق. تفعيل ليس الآن', said);
  await hand.close(listWindow(page));

  let downloads = 0;
  page.on('download', () => downloads++);
  await visit(page, `/inventory/documents?open=${transfer}`);
  await page.locator('[data-testid="doc-export"]').filter({ visible: true }).first().tap();
  await page.locator('[data-action-id="pdf"]').filter({ visible: true }).first().tap();
  const ready = dialog(page, 'الملف جاهز');
  await ready.waitFor({ timeout: 40000 });
  await looks(s, 'an exported file', true, 'save-file');
  await proof.axe(s, 'an exported file');
  await ready.getByRole('button', { name: 'حفظ الملف', exact: true }).tap();
  await ready.waitFor({ state: 'detached', timeout: 10000 });
  const shared = await page.evaluate(() => window.shared);
  proof.check(`${who}: «حفظ الملف» gives the export to the share sheet, and the browser saves nothing`, shared.length === 1 && shared[0].name.endsWith('.pdf') && shared[0].starts === '%PDF' && downloads === 0, `${JSON.stringify(shared)} ${downloads}`);
  proof.check(`${who}: and the person is where they were`, page.url().includes(transfer) && (await page.getByRole('dialog').count()) === 1, page.url());
  await prints(s, receipt);
  const failed = failedCalls(s.net);
  proof.check(`${who}: no refused call`, failed.length === 0, failed.join(' '));
  await s.context.close();
}

async function iphone(d) {
  const safari = await login(browser, 'Admin', { ...IPHONE, prepare: (context) => context.addInitScript(shareSheet) });
  safari.who = 'Admin iPhone';
  await visit(safari.page, '/home');
  await guide(safari, hands(safari, true));
  await prints(safari, d.receipt);
  await homeScreen(safari, await document('stock-transfers', { sourceWarehouseId: d.main, targetWarehouseId: d.branch }, d.item, { qty: 1 }), d.receipt);
  const failed = failedCalls(safari.net);
  proof.check(`${safari.who}: no refused call`, failed.length === 0, failed.join(' '));
  await safari.context.close();
}

const browser = await launch({ whole: true });
try {
  const d = await seed();
  await served();
  await iphone(d);
  for (const role of ['Admin', 'Storekeeper']) {
    await must(role, 'PUT', `/api/notifications/kinds/${LOW_STOCK}`, { isOn: true });
    for (const phone of [false, true]) {
      const transfer = await receive(role, d);
      const s = await login(browser, role, phone ? { viewport: { width: 390, height: 844 }, touch: true } : {});
      s.who = `${role} ${phone ? 'phone' : 'desk'}`;
      const { page } = s;
      const hand = hands(s, phone);
      const device = await pushDevice(s);
      await visit(page, '/home');
      const n = await unread(role);
      await proof.until(`${s.who}: the bell says its number`, async () => (await page.getByRole('button', { name: called(n), exact: true }).count()) === 1, () => bell(page).getAttribute('aria-label'));
      await openList(s, hand, phone);
      await filters(s, hand, phone);
      await act(s, hand, phone, transfer);
      await settingsWindow(s, hand, phone);
      await push(s, hand, phone, { device, transfer });
      await looks(s, 'the page again', phone, 'home');
      const failed = failedCalls(s.net);
      proof.check(`${s.who}: no refused call`, failed.length === 0, failed.join(' '));
      s.net.length = 0;
      await everyOne(s, phone);
      await s.context.close();
    }
  }
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  await browser.close();
  proof.finish();
}
