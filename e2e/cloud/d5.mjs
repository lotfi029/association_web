// D5 live proof (design v2: Beneficiaries + Suppliers — docs/DESIGN-V2-PLAN.md §2 D5), through the real /login; KPROOF data
// through the UI (UTF-8) or the API (Node fetch, UTF-8).
//   1. Beneficiaries — a row opens «ملف المستفيد» /beneficiaries/:id (header + every drawer tab inline); `?open=` keeps
//      the drawer; an old `/beneficiaries/needs` URL still reaches its tab (not the profile).
//   2. InventoryManager: a need's lifecycle on the profile — created, paused, resumed, completed; a second one cancelled
//      with a reason — each = the API.
//   3. The sponsorship card («الكفالات», Finance, gated): a role holding Finance.Sponsorships.View + the beneficiaries
//      list sees the fixture's sponsorship; a role without the Finance permission has no such tab.
//   4. Suppliers — the side panel: «الاستلامات» lists the vendor's receipts (each opens its InvDoc page); «إذن استلام
//      جديد» opens the receipt form with the supplier preset; the Storekeeper saves a receipt from there.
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
const tab = (page, label) => page.locator('.ams-drawer--page [role="tab"]', { hasText: label }).first();

try {
  const f = await chain();
  const admin = f.tokens.admin;
  const ben = f.ids.beneficiary;
  const benName = lib.sql1(`select "FullNameAr" from ben."Beneficiaries" where "Id"='${ben}'`);
  const vendorName = lib.sql1(`select "NameAr" from sup."Suppliers" where "Id"='${f.ids.vendor}'`);
  const whName = lib.sql1(`select "NameAr" from inv."Warehouses" where "Id"='${f.ids.main}'`);
  const product = await f.product('D5');
  const pName = lib.sql1(`select "NameAr" from inv."Products" where "Id"='${product}'`);
  const rcvId = await f.receipt(f.ids.main, [[product, 6, 4]], { token: f.tokens.sk });
  const rcvNumber = (await lib.api('GET', `/api/inventory/receipts/${rcvId}`, f.tokens.sk)).receiptNumber;
  // a Finance sponsorship of the fixture beneficiary by the fixture donor (Accountant, activated)
  const fin = await finlib();
  const ff = await fin.financeFixture(f, { scoped: true });
  const acc = ff.tokens.accountant;
  const spn = (await lib.api('POST', '/api/finance/sponsorships', acc, {
    sponsorSupplierId: f.ids.donor, beneficiaryId: ben, fundId: null, categoryId: null, amount: 250, preset: 'Monthly', intervalUnit: null,
    intervalCount: null, startDate: lib.today(), endDate: lib.dayOffset(180), purpose: `KPROOF-D5 كفالة ${f.tag}`, notes: null,
  }, [201])).id;
  await lib.api('POST', `/api/finance/sponsorships/${spn}/activate`, acc, undefined, [204]);
  numbers.sponsorship = (await lib.api('GET', `/api/finance/sponsorships/${spn}`, acc)).number;
  log(`data ${f.tag}: ${benName}, receipt ${rcvNumber}, sponsorship ${numbers.sponsorship}`);

  // ─── 1 + 2. InventoryManager: profile + need lifecycle ───────────────────────────────────────────────────────────
  const im = await login(browser, 'InventoryManager');
  await visit(im.page, '/beneficiaries');
  const search = im.page.locator('input[type="search"], input[placeholder*="بحث"]').first();
  if (await search.count()) await search.fill(benName);
  const row = im.page.locator('tr.ams-table-row', { hasText: benName }).first();
  await row.waitFor({ timeout: 15000 });
  await row.click();
  await im.page.waitForURL(new RegExp(`/beneficiaries/${ben}$`));
  const head = im.page.locator('[data-testid="beneficiary-profile"]');
  await head.waitFor({ timeout: 10000 });
  const headText = (await head.innerText()).replace(/\s+/g, ' ');
  proof.check('InventoryManager: a row opens «ملف المستفيد» with name, status, number', headText.includes(benName) && headText.includes('نشط') && /BEN_/.test(headText), headText);
  const tabs = (await im.page.locator('.ams-drawer--page [role="tab"]').allInnerTexts()).map((t) => t.trim());
  proof.check('Profile: the drawer tabs inline', tabs.slice(0, 3).join('|') === 'البيانات|الاحتياجات|ما صُرف له', tabs.join(' | '));
  await proof.step(im, 'beneficiary profile');
  await latin(im, 'the beneficiary profile');

  await tab(im.page, 'الاحتياجات').click();
  const page = im.page.locator('.ams-drawer--page');
  const addNeed = async (note) => {
    await page.getByRole('button', { name: 'احتياج جديد' }).click();
    await page.getByLabel('الصنف').selectOption({ label: pName });
    await page.getByLabel('الكمية').fill('2');
    await page.getByLabel('ملاحظات').fill(note);
    const [r] = await Promise.all([resp(im.page, 'POST', '/api/needs'), page.getByRole('button', { name: 'حفظ', exact: true }).click()]);
    return (await r.json()).id;
  };
  const needRow = (note) => page.locator('.row', { hasText: note });
  const needStatus = async (id) => (await lib.api('GET', `/api/needs/${id}`, f.tokens.im)).status;
  const note1 = `KPROOF-D5 احتياج ${f.tag}`;
  const need1 = await addNeed(note1);
  const trail = [await needStatus(need1)];
  for (const [label, verb] of [['إيقاف مؤقت', 'pause'], ['استئناف', 'resume'], ['إكمال', 'complete']]) {
    await needRow(note1).getByRole('button', { name: label, exact: true }).waitFor({ timeout: 10000 });
    const [r] = await Promise.all([resp(im.page, 'PUT', `/api/needs/${need1}/${verb}`), needRow(note1).getByRole('button', { name: label, exact: true }).click()]);
    await im.page.waitForTimeout(300);
    trail.push(`${r.status()}→${await needStatus(need1)}`);
  }
  proof.check('InventoryManager: a need created → paused → resumed → completed on the profile (= the API)', trail.join(' ') === 'Active 204→Paused 204→Active 204→Completed', trail.join(' '));
  const note2 = `KPROOF-D5 احتياج للإلغاء ${f.tag}`;
  const need2 = await addNeed(note2);
  await needRow(note2).getByRole('button', { name: 'إلغاء', exact: true }).click();
  const dialog = im.page.getByRole('dialog');
  await dialog.locator('textarea').fill(`KPROOF-D5 سبب الإلغاء ${f.tag}`);
  const [cx] = await Promise.all([resp(im.page, 'PUT', `/api/needs/${need2}/cancel`), dialog.getByRole('button').filter({ hasText: /إلغاء الاحتياج|تأكيد|إلغاء/ }).last().click()]);
  proof.check('InventoryManager: a second need cancelled with a reason (= the API)', cx.status() === 204 && (await needStatus(need2)) === 'Cancelled', `${cx.status()}`);
  numbers.needs = `${trail.join(' ')}; cancel ${cx.status()}`;
  await proof.step(im, 'need lifecycle');
  await shoot(im, 'd5-beneficiary-profile');

  // old deep links
  await visit(im.page, `/beneficiaries/list?open=${ben}`);
  proof.check('`/beneficiaries/list?open=` still opens the drawer', await im.page.locator('.ams-scrim .ams-drawer').waitFor({ timeout: 10000 }).then(() => true, () => false));
  await im.page.keyboard.press('Escape');
  await visit(im.page, '/beneficiaries/needs');
  proof.check('`/beneficiaries/needs` still lands on the needs tab (not a profile)', (await im.page.locator('.hub').getAttribute('data-tab-id')) === 'needs');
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
    await tab(s.page, 'الكفالات').click();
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
    const t = (await im.page.locator('.ams-drawer--page [role="tab"]').allInnerTexts()).map((x) => x.trim());
    proof.check('InventoryManager (no Finance.Sponsorships.View): no «الكفالات» tab', !t.includes('الكفالات'), t.join(' | '));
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
  await sk.page.waitForURL(new RegExp(`/inventory/documents/receipt/${rcvId}$`));
  proof.check('a listed receipt opens its InvDoc page', true);
  await visit(sk.page, `/suppliers?open=${f.ids.vendor}`);
  await panel.getByRole('tab', { name: 'الاستلامات' }).click();
  await panel.locator('[data-testid="supplier-new-receipt"]').click();
  await sk.page.waitForURL((u) => u.pathname === '/inventory/documents' && !u.searchParams.has('new') && !u.searchParams.has('supplier'), { timeout: 15000 });
  const supSel = sk.page.getByLabel('المورد / المتبرع').first();
  await supSel.waitFor({ timeout: 10000 });
  const preset = await supSel.evaluate((el) => el.selectedOptions[0]?.textContent?.trim() ?? '');
  proof.check('«إذن استلام جديد» opens the receipt form with the supplier preset', preset.startsWith(vendorName), preset);
  await sk.page.getByLabel('المخزن', { exact: true }).first().selectOption({ label: whName });
  const [rc] = await Promise.all([resp(sk.page, 'POST', '/api/inventory/receipts'), sk.page.getByRole('button', { name: 'حفظ', exact: true }).first().click()]);
  const newRcv = await lib.api('GET', `/api/inventory/receipts/${(await rc.json()).id}`, f.tokens.sk);
  numbers.receiptFromPanel = newRcv.receiptNumber;
  proof.check(`Storekeeper: receipt ${newRcv.receiptNumber} from the supplier panel, supplier = the vendor`, rc.status() === 201 && newRcv.supplierId === f.ids.vendor);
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
