// D5 live proof (design v2: Beneficiaries + Suppliers — docs/DESIGN-V2-PLAN.md §2 D5), through the real /login; KPROOF data
// through the UI (UTF-8) or the API (Node fetch, UTF-8).
//   1. Beneficiaries — a row opens «ملف الأسرة» /beneficiaries/:id (header + every drawer tab inline); `?open=` keeps
//      the drawer; an old `/beneficiaries/needs` URL lands on the list (BS-W1: Needs removed with the API's BS-A1).
//   2. (BS-W1: the need lifecycle proof is gone with Needs.)
//   3. The sponsorship card («الكفالات», Finance, gated): a role holding Finance.Sponsorships.View + the beneficiaries
//      list sees the fixture's sponsorship; a role without the Finance permission has no such tab.
//   4. Suppliers — the side panel: «الاستلامات» lists the vendor's receipts (INV2-S8: each opens its stock entry page);
//      «+ وارد جديد» opens the stock entry form with the supplier preset; the Storekeeper saves a Draft receipt there.
//      INV3-W: the V3 document page (/inventory/documents/:id and /new) in place of the stock entry page / form.
//   5. Sweep 390/768/1440 + axe; 1440 screenshots; zero 403, no GUID, Arabic only.
import { chain, finlib, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, ROLES, tokenClaims, visit } from './login.mjs';

const proof = new Proof('d5');
const browser = await launch();
const numbers = {};
const out = (name) => new URL(`./out/${name}`, import.meta.url).pathname;
const resp = (page, method, pathPart) =>
  page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname.includes(pathPart), { timeout: 20000 });

async function latin(session, what) {
  const words = await latinWords(session.page, 'main', { allow: ['KPROOF', 'D5', 'VEN', 'DON'] });
  proof.check(`${session.role}: ${what} is Arabic only`, words.length === 0, words.join(' '));
}
async function shoot(session, name, opts = {}) {
  await session.page.waitForTimeout(600);
  await session.page.screenshot({ path: out(`${name}-1440.png`), fullPage: true });
  await proof.axe(session, name);
  await proof.sweep(session, name, opts);
}
// INV3-W (not inventory): the household page is a page with its own `ams-tabs` (RD2), not an inline drawer.
const TABS = '[role="tablist"][aria-label="أقسام ملف المستفيد"] [role="tab"]';
const tab = (page, id) => page.locator(`${TABS}[data-tab-id="${id}"]`).first();
const tabIds = (page) => page.locator(TABS).evaluateAll((els) => els.map((e) => e.getAttribute('data-tab-id')));

try {
  const f = await chain();
  const admin = f.tokens.admin;
  const ben = f.ids.beneficiary;
  const benName = lib.sql1(`select "NameAr" from ben."Families" where "Id"='${ben}'`);
  const vendorName = lib.sql1(`select "NameAr" from sup."Suppliers" where "Id"='${f.ids.vendor}'`);
  const whName = lib.sql1(`select "NameAr" from inv."Warehouses" where "Id"='${f.ids.main}'`);
  const product = await f.product('D5');
  const pName = lib.sql1(`select "NameAr" from inv."Items" where "Id"='${product}'`); // INV3-W: Products → Items
  const rcvId = await f.receipt(f.ids.main, [[product, 6, 4]], { token: f.tokens.sk });
  const rcvNumber = (await lib.api('GET', `/api/inventory/documents/${rcvId}`, f.tokens.sk)).header.number; // INV3-W: a purchase receipt
  // a Finance sponsorship of the fixture beneficiary by the fixture donor (Accountant, activated)
  const fin = await finlib();
  const ff = await fin.financeFixture(f, { scoped: true });
  const acc = ff.tokens.accountant;
  const spn = (await lib.api('POST', '/api/finance/sponsorships', acc, {
    sponsorSupplierId: f.ids.donor, familyId: ben, fundId: null, categoryId: null, amount: 250, preset: 'Monthly', intervalUnit: null,
    intervalCount: null, startDate: lib.today(), endDate: lib.dayOffset(180), purpose: `KPROOF-D5 كفالة ${f.tag}`, notes: null,
  }, [201])).id;
  await lib.api('POST', `/api/finance/sponsorships/${spn}/activate`, acc, undefined, [204]);
  numbers.sponsorship = (await lib.api('GET', `/api/finance/sponsorships/${spn}`, acc)).number;
  log(`data ${f.tag}: ${benName}, receipt ${rcvNumber}, sponsorship ${numbers.sponsorship}`);

  // ─── 1 + 2. InventoryManager: profile + need lifecycle ───────────────────────────────────────────────────────────
  const im = await login(browser, 'InventoryManager');
  await visit(im.page, '/families');
  const search = im.page.locator('input[type="search"], input[placeholder*="بحث"]').first();
  if (await search.count()) await search.fill(benName);
  const row = im.page.locator('tr.ams-table-row', { hasText: benName }).first();
  await row.waitFor({ timeout: 15000 });
  await row.click();
  // INV3-W (not inventory): the family page now carries `?returnUrl=` back to the list - match the path only.
  await im.page.waitForURL((u) => u.pathname === `/beneficiaries/${ben}`);
  const head = im.page.locator('[data-testid="beneficiary-profile"]');
  await head.waitFor({ timeout: 10000 });
  const headText = (await head.innerText()).replace(/\s+/g, ' ');
  proof.check('InventoryManager: a row opens «ملف المستفيد» with name, status, number', headText.includes(benName) && headText.includes('نشط') && /BEN_/.test(headText), headText);
  const tabs = await tabIds(im.page);
  proof.check('Profile: the page tabs (general, members, money first)', tabs.slice(0, 3).join('|') === 'general|members|money', tabs.join(' | '));
  await proof.step(im, 'beneficiary profile');
  await latin(im, 'the beneficiary profile');

  await shoot(im, 'd5-beneficiary-profile');

  // old deep links
  await visit(im.page, `/families/list?open=${ben}`);
  const opened = await im.page.waitForURL((u) => u.pathname === `/beneficiaries/${ben}`, { timeout: 10000 }).then(
    () => im.page.locator('[data-testid="beneficiary-profile"]').waitFor({ timeout: 10000 }).then(() => true, () => false),
    () => false,
  );
  proof.check('an old `?open=` link opens the household page', opened, im.page.url());
  await visit(im.page, '/beneficiaries/needs');
  proof.check('`/beneficiaries/needs` lands on the beneficiary list (BS-W1)', new URL(im.page.url()).pathname === '/beneficiaries' && (await im.page.locator('.hub').getAttribute('data-tab-id')) === 'list');
  await proof.step(im, 'old beneficiary URLs');
  await visit(im.page, '/beneficiaries');
  await shoot(im, 'd5-beneficiaries', { table: true });

  // ─── 3. the sponsorship card ──────────────────────────────────────────────────────────────────────────────────────
  let cardRole = null;
  for (const role of ['Accountant', 'FinanceManager', 'Admin']) {
    const s = await login(browser, role);
    const c = await tokenClaims(s.page);
    const ok = c.permissions.includes('Finance.Sponsorships.View') && c.permissions.includes('Inventory.Beneficiaries.View');
    if (!ok) {
      log(`${role}: no ${c.permissions.includes('Finance.Sponsorships.View') ? 'Inventory.Beneficiaries.View' : 'Finance.Sponsorships.View'} — skipped for the card`);
      await s.context.close();
      continue;
    }
    await visit(s.page, `/beneficiaries/${ben}`);
    await tab(s.page, 'sponsorships').click();
    const table = s.page.locator('[data-testid="beneficiary-sponsorships"]');
    await table.waitFor({ timeout: 15000 });
    proof.check(`${role}: the profile's «الكفالات» card shows ${numbers.sponsorship} (Finance, gated)`, (await table.innerText()).includes(numbers.sponsorship));
    await proof.step(s, 'sponsorship card');
    cardRole = role;
    await s.context.close();
    break;
  }
  numbers.cardRole = cardRole;
  proof.check('a role holding both permissions sees the sponsorship card', !!cardRole, cardRole ?? 'none');
  const imClaims = await tokenClaims(im.page);
  if (!imClaims.permissions.includes('Finance.Sponsorships.View')) {
    await visit(im.page, `/beneficiaries/${ben}`);
    await im.page.locator('[data-testid="beneficiary-profile"]').waitFor({ timeout: 10000 });
    const t = await tabIds(im.page);
    proof.check('InventoryManager (no Finance.Sponsorships.View): no «الكفالات» tab', t.length > 0 && !t.includes('sponsorships'), t.join(' | '));
  }
  await im.context.close();

  // ─── 4. supplier panel: receipts + a new receipt ─────────────────────────────────────────────────────────────────
  const sk = await login(browser, 'Storekeeper');
  await visit(sk.page, `/suppliers?open=${f.ids.vendor}`);
  const panel = sk.page.locator('.ams-scrim .ams-drawer');
  await panel.waitFor({ timeout: 10000 });
  await panel.getByRole('tab', { name: 'الاستلامات' }).click();
  const list = panel.locator('[data-testid="supplier-receipts"]');
  await list.locator(`[data-receipt="${rcvNumber}"]`).waitFor({ timeout: 15000 });
  proof.check(`Storekeeper supplier panel «الاستلامات»: ${rcvNumber} listed`, true);
  await proof.step(sk, 'supplier panel receipts');
  await shoot(sk, 'd5-supplier-panel', { drawer: '.ams-drawer' });
  await list.locator(`[data-receipt="${rcvNumber}"]`).click();
  // INV3-W: a listed receipt opens its V3 document page; «+ وارد جديد» opens /inventory/documents/new preset to the
  // supplier (type PurchaseReceipt, kind Purchase for a vendor).
  await sk.page.waitForURL(new RegExp(`/inventory/documents/${rcvId}$`));
  await sk.page.locator('[data-testid="document-page"]', { hasText: rcvNumber }).waitFor({ timeout: 15000 });
  proof.check('a listed receipt opens its document page', true);
  await visit(sk.page, `/suppliers?open=${f.ids.vendor}`);
  await panel.getByRole('tab', { name: 'الاستلامات' }).click();
  await panel.locator('[data-testid="supplier-new-receipt"]').click();
  await sk.page.waitForURL((u) => u.pathname === '/inventory/documents/new' && u.searchParams.get('supplierId') === f.ids.vendor && u.searchParams.get('type') === 'PurchaseReceipt', { timeout: 15000 });
  const form = sk.page.locator('main');
  await sk.page.locator('[data-testid="document-page"]').waitFor({ timeout: 10000 });
  const chosen = form.locator('ams-supplier-lookup-picker .ams-entity-picker__chosen').first();
  await chosen.waitFor({ timeout: 10000 });
  const preset = (await chosen.innerText()).trim();
  proof.check('«+ وارد جديد» opens the document page with the supplier preset', preset.startsWith(vendorName), preset);
  await sk.page.locator('[data-testid="doc-target"] select').selectOption({ label: whName });
  if ((await form.locator('app-item-picker').count()) === 0) await sk.page.locator('[data-testid="doc-add-line"]').click();
  const productInput = form.locator('app-item-picker .ams-entity-picker__input').first();
  await productInput.fill(pName);
  await sk.page.getByRole('option', { name: pName }).first().click();
  await form.locator('input[aria-label="الكمية"]').first().fill('2');
  await form.locator('input[aria-label="سعر الوحدة"]').first().fill('4');
  const [rc] = await Promise.all([resp(sk.page, 'POST', '/api/inventory/purchase-receipts'), sk.page.locator('[data-testid="doc-save"]').click()]);
  const newRcv = (await lib.api('GET', `/api/inventory/documents/${(await rc.json()).id}`, f.tokens.sk)).header;
  numbers.receiptFromPanel = newRcv.number;
  proof.check(`Storekeeper: receipt ${newRcv.number} from the supplier panel, supplier = the vendor`, rc.status() === 201 && newRcv.supplierId === f.ids.vendor && newRcv.docType === 'PurchaseReceipt' && newRcv.status === 'Draft', `${rc.status()} ${newRcv.docType} ${newRcv.status}`);
  await proof.step(sk, 'receipt from the supplier panel');
  await visit(sk.page, '/suppliers');
  await shoot(sk, 'd5-suppliers', { table: true });
  await sk.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`numbers ${JSON.stringify(numbers)}`);
  proof.rows.push({ numbers });
  proof.finish();
}
