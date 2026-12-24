// «أكمل ما بدأته» live proof (Home). As Admin and the storekeeper: Home lists exactly the drafts the API says are the
// person's own, newest first, three and then the rest in place; a draft opens its document; a phone has full-width rows of
// at least 44px. HR, who may open none of the four kinds, has no such section and asks for none of them.
// Data: KPROOF- internal stock issues, only as many as bring a person to four drafts, and left as drafts (BR-007).
//   node e2e/cloud/home-drafts.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must, tokenFor } from './api.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('home-drafts');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const id = (t) => `[data-testid="${t}"]`;
const cairoDay = (instant) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(instant));

const claims = async (role) => JSON.parse(Buffer.from((await tokenFor(role)).split('.')[1], 'base64url').toString('utf8'));
const created = (r, by) => ({ id: r.id, number: r.number, by, day: cairoDay(r.createdAtUtc), at: Date.parse(r.createdAtUtc) });
const dated = (r, by, day) => ({ id: r.id, number: r.number, by, day, at: 0 });

/** The four kinds whose rows say who created them, each with the permissions its list accepts. */
const KINDS = [
  { path: '/api/inventory/documents', views: ['Inventory.StockEntries.View', 'Inventory.StockCounts.View', 'Inventory.OpeningBalances.View'], first: 0, size: 'pageSize', row: (r) => created(r, r.createdByEmployeeId) },
  { path: '/api/finance/transactions', views: ['Finance.Transactions.View'], first: 1, size: 'size', row: (r) => created(r, r.isSystemGenerated ? null : r.createdBy) },
  { path: '/api/finance/entries', views: ['Finance.Entries.View'], first: 0, size: 'pageSize', row: (r) => dated(r, r.isSystemGenerated ? null : r.createdBy, r.date) },
  { path: '/api/kitchen/production-lines', views: ['Kitchen.Production.View'], first: 0, size: 'pageSize', row: (r) => dated(r, r.createdByEmployeeId, r.plannedDate) },
];

/** The person's own drafts as the API has them, newest first. */
async function ownDrafts(role) {
  const me = await claims(role);
  const held = [me.permissions].flat();
  const out = [];
  for (const k of KINDS.filter((x) => x.views.some((v) => held.includes(v)))) {
    for (let page = k.first; ; page++) {
      const data = await must(role, 'GET', `${k.path}?status=Draft&page=${page}&${k.size}=200`);
      const rows = Array.isArray(data) ? data : data.items;
      out.push(...rows.map(k.row).filter((d) => d.by === me.sub));
      if (rows.length < 200) break;
    }
  }
  // A date still to come, on a row with no created time, counts as today's.
  const today = cairoDay(Date.now());
  const day = (d) => (d.at === 0 && d.day > today ? today : d.day);
  return out.sort((a, b) => day(b).localeCompare(day(a)) || b.at - a.at || b.number.localeCompare(a.number));
}

/** Four drafts at least, so that there is a rest to open. */
async function seed(role) {
  const missing = 4 - (await ownDrafts(role)).length;
  if (missing <= 0) return;
  const mine = await must(role, 'GET', '/api/inventory/warehouses/mine');
  const warehouse = mine.warehouses.find((w) => w.isActive && (mine.canOperateAll || w.canOperate));
  if (!warehouse) throw new Error(`${role}: no warehouse to draft in`);
  for (let i = 1; i <= missing; i++) {
    const header = {
      postingDate: cairoDay(Date.now()), sourceWarehouseId: warehouse.id, targetWarehouseId: null, receiptKind: null, supplierId: null, issueTo: 'Internal',
      familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: `KPROOF-مسودة ${i}`, referenceNumber: null, notes: null,
    };
    await must(role, 'POST', '/api/inventory/stock-issues', { header, lines: null });
  }
  log(`${role}: ${missing} KPROOF- drafts added`);
}

const ids = (page, root = id('home-drafts')) => page.$$eval(`${root} [data-draft-id]`, (els) => els.map((e) => e.getAttribute('data-draft-id')));
const failedCalls = (net) => net.filter((c) => c.status >= 400).map((c) => `${c.status} ${c.path}`);

async function walk(browser, role, viewport, name) {
  const who = `${role} (${name})`;
  const want = await ownDrafts(role);
  const s = await login(browser, role, { viewport });
  const { page } = s;
  await visit(page, '/home');
  await page.locator(id('home-drafts')).waitFor({ timeout: 15000 });
  proof.check(`${who}: the newest three of the person's own drafts`, eq(await ids(page), want.slice(0, 3).map((d) => d.id)), want.slice(0, 3).map((d) => d.number).join(' '));
  const entries = await page.$$eval(`${id('home-drafts')} [data-draft-id]`, (els) => els.map((e) => e.innerText));
  proof.check(`${who}: each entry has its number, and no two are alike`, entries.every((t, i) => t.includes(want[i].number)) && new Set(entries).size === entries.length, entries.join(' | '));

  await page.click(id('home-drafts-more'));
  proof.check(`${who}: the rest open in place`, eq(await ids(page), want.map((d) => d.id)), `${want.length} drafts`);
  const small = await page.$$eval(`${id('home-drafts')} a, ${id('home-drafts')} button`, (els) => els.filter((e) => e.getBoundingClientRect().height < 44).length);
  proof.check(`${who}: every target is at least 44px`, small === 0, `${small} lower`);
  if (name === 'phone') {
    const narrow = await page.$$eval(`${id('home-drafts')} [data-draft-id]`, (els) => {
      const full = els[0].closest('section').getBoundingClientRect().width;
      return els.filter((e) => Math.abs(e.getBoundingClientRect().width - full) > 1).length;
    });
    proof.check(`${who}: the entries are full-width rows`, narrow === 0, `${narrow} narrower`);
  }
  proof.check(`${who}: no sideways scroll`, (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  const latin = await latinWords(page, id('home-drafts'));
  proof.check(`${who}: Arabic only`, latin.length === 0, latin.join(' '));
  if (shots) await page.screenshot({ path: `${shots}/${role}-${name}.png`, fullPage: true });
  await proof.axe(s, `Home, ${name}`);
  await proof.step(s, `Home, ${name}`);

  // The first draft of each kind of address: its document opens there.
  const hrefs = await page.$$eval(`${id('home-drafts')} [data-draft-id]`, (els) => els.map((e) => e.getAttribute('href')));
  const kinds = new Map();
  want.forEach((d, i) => {
    const kind = hrefs[i]?.replace(d.id, '');
    if (kind && !kinds.has(kind)) kinds.set(kind, d);
  });
  for (const [kind, d] of kinds) {
    await visit(page, '/home');
    const link = page.locator(`[data-draft-id="${d.id}"]`);
    if (!(await link.count())) await page.click(id('home-drafts-more'));
    await link.click();
    await page.waitForURL((u) => u.pathname !== '/home', { timeout: 15000 });
    await page.getByText(d.number).first().waitFor({ timeout: 15000 }).catch(() => undefined);
    proof.check(`${who}: ${d.number} opens`, (await page.getByText(d.number).count()) > 0 && page.url().includes(d.id), kind);
    await proof.step(s, `open ${d.number}`);
  }
  proof.check(`${who}: no failed call`, failedCalls(s.net).length === 0, failedCalls(s.net).join(', '));
  await s.context.close();
}

async function none(browser, role) {
  const s = await login(browser, role);
  await visit(s.page, '/home');
  proof.check(`${role}: no section`, (await s.page.locator(id('home-drafts')).count()) === 0);
  const asked = s.net.filter((c) => c.path.includes('status=Draft') && c.path.includes('=200')).map((c) => c.path);
  proof.check(`${role}: asks for no drafts`, asked.length === 0, asked.join(', '));
  await proof.step(s, 'Home');
  await s.context.close();
}

const browser = await launch();
try {
  for (const role of ['Admin', 'Storekeeper']) {
    await seed(role);
    await walk(browser, role, { width: 1440, height: 900 }, 'desktop');
    await walk(browser, role, { width: 390, height: 844 }, 'phone');
  }
  await none(browser, 'HR');
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
