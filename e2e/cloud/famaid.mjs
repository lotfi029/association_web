// BRD live proof: «المساعدات» → «الكل» (association_docs#57), the family's needs, sponsorships, distributions and lent
// devices in one table. As Admin (desktop and phone) and as the beneficiaries-only reader through the real /login: `/aid`
// opens it, both pages hold the API's rows in the API's order (that the order is newest first is the API's own proof, nwf 75),
// the kind buttons open each of the four kinds at its old address, a row of each kind links to its record (a need is also
// opened), who may not read them sees no medical need, document or payment, and a device without a link; an empty family, a
// failed read with its retry. Every caller has all the warehouses today (KL-A6), so the row of a warehouse outside the
// caller's is proved by the unit spec (profile/aid-all-tab.spec.ts), not here.
//   node e2e/cloud/famaid.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR, must, tokenFor } from './api.mjs';
import { finlib, lib } from './chain.mjs';
import { createFamily, familyHead } from './famlib.mjs';
import { latinWords, launch, log, login, plainText, Proof, ROLES, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('famaid');
const TAG = `KPROOF-AID ${Date.now().toString(36)}`;
const admin = (method, path, body) => must('Admin', method, path, body);
const f = await lib.fixture();
const leaf = (root) => lib.sql1(`with recursive t as (select "Id" from ben."NeedCategories" where "Id"='${root}' union all select c."Id" from ben."NeedCategories" c join t on c."ParentId"=t."Id") select c."Id" from ben."NeedCategories" c join t on t."Id"=c."Id" where c."IsSelectable" and c."IsActive" order by c."SortOrder" limit 1`);
const [medical, appliances] = [leaf('0f1c0205-0000-7000-8000-000001000000'), leaf('0f1c0205-0000-7000-8000-000003000000')];
const social = lib.sql1('select "Id" from ben."SocialStatuses" where "IsActive" order by "CreatedAtUtc" limit 1');
const caseType = lib.sql1('select "Id" from ben."CaseTypes" where "IsActive" order by "CreatedAtUtc" limit 1');
const family = async (label) => (await createFamily(admin, { fullNameAr: `${TAG} ${label}`, socialStatusId: social, caseTypeIds: [caseType], head: familyHead(`${TAG} ${label}`) })).id;
const need = (fam, o) => admin('POST', `/api/families/${fam}/needs`, {
  beneficiaryId: null, kind: 'Inventory', itemId: null, quantity: 1, warehouseId: null, receiverName: null, receiverNationalId: null, receiverPhone: null, periodType: null,
  amount: null, accountId: null, expenseCategoryId: null, description: null, priority: null, neededBy: null, notes: null, categoryId: appliances, ...o,
});

// The family: twenty open needs so the list has two pages, a medical need, a direct distribution, a lent device and an
// executed sponsorship payment. Every kind is made here, so none can be missing.
const [bed, drug] = [await f.product('سرير'), await f.product('دواء')];
await f.receipt(f.ids.main, [[bed, 50, 10], [drug, 5, 10]]);
const [full, empty] = [await family('كاملة'), await family('خالية')];
const head = (await admin('GET', `/api/families/${full}/beneficiaries`)).find((m) => m.isHead).id;
for (let i = 0; i < 20; i++) await need(full, { itemId: bed });
const ill = await need(full, { itemId: drug, categoryId: medical, beneficiaryId: head });
const dst = await f.familyIssue(full, [[bed, 2]]);
const fin = await finlib();

/** A device lent to the family through a need, which then becomes the lending's row. */
async function lend(fam) {
  // A lendable item counts whole pieces only.
  const piece = lib.sql1('select "Id" from inv."UnitsOfMeasure" where not "AllowsFractions" and "IsActive" order by "Code" limit 1')
    || (await admin('POST', '/api/inventory/uoms', { nameAr: `${TAG} قطعة`, symbol: null, allowsFractions: false })).id;
  const chair = (await admin('POST', '/api/inventory/items', {
    code: null, nameAr: `${TAG} كرسي متحرك`, itemGroupId: f.ids.category, stockUomId: piece, isTemplate: false, attributeIds: null, description: null,
  })).id;
  await admin('PUT', `/api/inventory/items/${chair}/lendable`, { isLendable: true, defaultLoanDays: 30 });
  await admin('POST', '/api/inventory/lendable-units/register', {
    productId: chair, warehouseId: f.ids.main, count: 1, condition: 'Good', serialNumbers: null, notes: 'KPROOF', acquiredOn: null, unitValue: 100,
  });
  const loan = await need(fam, { itemId: chair, warehouseId: f.ids.main });
  const { made, refused } = await admin('POST', '/api/inventory/lendings/from-needs', { needIds: [loan.id] });
  if (made[0]?.status !== 'Active') throw new Error(`the device was not lent: ${JSON.stringify({ made, refused })}`);
  await lib.waitFor(() => lib.sql1(`select 1 from ben."Needs" where "Id"='${loan.id}' and "Status"=2`), 'the need completed by its lending');
  return made[0].id;
}

/** A sponsorship with a pocket of its own, one month paid by its sponsor and paid out to the family. An account never opens on a
 * pocket (only its sponsors' money enters one), so the cash box is the general fund's. */
async function sponsor(fam) {
  const today = lib.today();
  const monthly = lib.sql1('select "Id" from spn."DurationTypes" where "Unit" = 3 and "Every" = 1 and "IsActive" limit 1');
  const supplierId = (await admin('POST', '/api/suppliers', {
    nameAr: `${TAG} كافل`, supplierType: 'DonorIndividual', phone: `0106${Math.floor(Math.random() * 9e6) + 1e6}`, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF',
  })).id;
  const id = (await admin('POST', '/api/spn/sponsorships', {
    type: 'Direct',
    sponsorship: { nameAr: `${TAG} كفالة`, fundId: null, createFund: true, targetFamilies: null, startDate: today, endDate: null, notes: null },
    sponsor: { supplierId, share: 'Full', paysIn: 'Cash', durationTypeId: null, amount: null, startDate: today, endDate: null, notes: null },
  })).id;
  const detail = await admin('GET', `/api/spn/sponsorships/${id}`);
  const fundId = detail.sponsorship?.fundId ?? detail.fundId;
  await lib.waitFor(() => lib.sql1(`select 1 from fin."Funds" where "Id"='${fundId}' and "IsActive"`), 'the fund of the sponsorship');
  const accountId = await fin.createAccount(await tokenFor('Admin'), { nameAr: `${TAG} خزينة`, fundId: fin.FUND.general() });
  const needId = (await admin('POST', `/api/spn/families/${fam}/needs`, {
    need: { beneficiaryId: null, titleAr: `${TAG} مصروف`, kind: 'Repeating', nature: 'Cash', durationTypeId: monthly, dueDate: today, endDate: null, itemId: null, warehouseId: null, priceSource: 'Manual', notes: null },
    cost: { quantity: null, unitPrice: null, amount: 300 }, cashAlternative: null,
  })).id;
  await admin('POST', `/api/spn/needs/${needId}/submit`);
  await admin('POST', `/api/spn/sponsorships/${id}/activate`);
  await admin('POST', `/api/spn/sponsorships/${id}/assignments`, { needId, memberId: null, fromDate: today });
  const paid = (await admin('POST', `/api/spn/sponsorships/${id}/payments`, { memberId: detail.members[0].id, amount: 300, paidOn: today, reference: TAG, notes: null })).id;
  await admin('POST', `/api/spn/payments/${paid}/confirm`, { accountId });
  const due = (await admin('GET', `/api/spn/due?sponsorshipId=${id}`)).rows.find((r) => r.needId === needId);
  if (!due) throw new Error('the sponsorship has nothing due');
  const order = (await admin('POST', '/api/spn/orders', { sponsorshipId: id, kind: 'Cash', rows: [{ assignmentId: due.assignmentId, day: due.day }], notes: TAG })).id;
  await admin('POST', `/api/spn/orders/${order}/execute`, { accountId });
  return id;
}

const [lending, sponsorship] = [await lend(full), await sponsor(full)];
const all = await admin('GET', `/api/families/${full}/aid`);
/** One row of each kind, with the word of its kind and the address it must open. */
const KINDS = [
  { what: 'a need', kind: 'Need', openId: ill.id, word: 'احتياج', href: `/beneficiaries/needs/${ill.id}` },
  { what: 'a sponsorship payment', kind: 'Sponsorship', openId: sponsorship, word: 'كفالة', href: `/sponsorships/${sponsorship}` },
  { what: 'a distribution', kind: 'Distribution', openId: dst.id, word: 'توزيع', href: `/inventory/documents/${dst.id}` },
  { what: 'a device', kind: 'Lending', openId: lending, word: 'إعارة', href: `/inventory/lending?tab=lendings&open=${lending}` },
].map((k) => ({ ...k, row: all.find((r) => r.kind === k.kind && r.openId === k.openId) }));
for (const k of KINDS) proof.check(`the API lists ${k.what}`, !!k.row, k.row ? '' : 'missing from GET /aid');
const lentRow = KINDS.find((k) => k.kind === 'Lending').row;
proof.check('the API names the warehouse of the device', lentRow?.warehouseId === f.ids.main, String(lentRow?.warehouseId));
// The reader: no role, one grant (Inventory.Beneficiaries.View).
const { newUser } = await import(pathToFileURL(join(API_DIR, 'scripts', 'kproof', 'proofs', 'rvlib.mjs')).href);
const user = await newUser(f.tokens.admin, 'nwfaidread', []);
await fin.grantPermission(f.tokens.admin, user, 'Inventory.Beneficiaries.View');
ROLES.AidReader = user.userName;

const browser = await launch();
const step = async (name, run) => {
  try {
    const got = await run();
    proof.check(name, got === true, JSON.stringify(got)?.slice(0, 400));
  } catch (e) {
    proof.check(name, false, String(e).split('\n')[0]);
  }
};
/** A row of the table, a card on a phone: both carry the row's kind and id. */
const ROW = 'app-family-aid-all-tab [data-row-id]';
const keyOf = (r) => `${r.kind}:${r.id}`;
const rowsOf = (page) => page.locator(ROW);
const rowOf = (page, r) => page.locator(`app-family-aid-all-tab [data-row-id="${keyOf(r)}"]`);
const keysOf = (page) => rowsOf(page).evaluateAll((els) => els.map((e) => e.dataset.rowId));
const open = async (page, fam, query = '') => {
  await visit(page, `/beneficiaries/${fam}/aid${query}`);
  await page.getByTestId('aid-all').waitFor({ timeout: 15000 });
};
const chosen = (page) => page.getByTestId('aid-kinds').locator('[aria-checked="true"]').innerText();

async function walk(device, viewport) {
  const session = await login(browser, 'Admin', { viewport });
  const { page } = session;
  const at = (text) => `${text} (${device})`;
  const shot = (name) => (shots ? page.screenshot({ path: `${shots}/${name}-${device}.png`, fullPage: true }) : null);

  await open(page, full);
  await step(at('«المساعدات» opens on «الكل», with twenty rows and the pager'), async () => {
    const got = [plainText(await chosen(page)).trim(), await rowsOf(page).count(), plainText(await page.getByTestId('list-pager').innerText()).includes(`من ${all.length}`)];
    return (got[0] === 'الكل' && got[1] === 20 && got[2]) || got;
  });
  await step(at('the rows are the API\'s, in its order'), async () => {
    const keys = await keysOf(page);
    return keys.join() === all.slice(0, 20).map(keyOf).join() || keys;
  });
  await step(at('the distribution: its item, «توزيع», «صُرف», and a link to its document'), async () => {
    const row = rowOf(page, { kind: 'Distribution', id: dst.id });
    const text = plainText(await row.innerText());
    return (['سرير', 'توزيع', 'صُرف'].every((t) => text.includes(t)) && (await row.locator('a').getAttribute('href')) === `/inventory/documents/${dst.id}`) || text;
  });
  await step(at('nothing runs past the screen'), async () => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    return over <= 0 || over;
  });
  await shot('all');
  await proof.step(session, at('«الكل»'));
  await step(at('no Latin word on screen'), async () => { const w = await latinWords(page); return !w.length || w; });
  await proof.axe(session, at('«الكل»'));

  await step(at('the second page holds the API\'s other rows, in its order, and the address keeps it'), async () => {
    await page.getByRole('button', { name: 'الصفحة التالية' }).click();
    await page.waitForURL(/page=2/);
    await page.waitForFunction(([row, n]) => document.querySelectorAll(row).length === n, [ROW, all.length - 20]);
    const keys = await keysOf(page);
    return keys.join() === all.slice(20).map(keyOf).join() || keys;
  });
  for (const [segment, tab] of [['needs', 'app-family-needs-tab'], ['sponsorships', 'app-beneficiary-sponsorships'], ['distributions', 'app-family-distributions-tab'], ['lendings', 'app-family-lendings-tab'], ['aid', 'app-family-aid-all-tab']]) {
    await step(at(`«${segment}» opens its kind at its own address, on page one`), async () => {
      await page.getByTestId('aid-kinds').locator(`[data-segment="${segment}"]`).click();
      await page.waitForURL((u) => u.pathname === `/beneficiaries/${full}/${segment}` && !u.searchParams.has('page'));
      await page.locator(tab).waitFor({ timeout: 10000 });
      return true;
    });
  }
  await step(at('a need opens on its own page'), async () => {
    const first = all.find((r) => r.kind === 'Need');
    await rowOf(page, first).locator('a').click();
    await page.waitForURL(`**/beneficiaries/needs/${first.id}`);
    await page.getByTestId('need-pagehead').waitFor({ state: 'attached', timeout: 10000 });
    return true;
  });

  await open(page, full, '?pageSize=50');
  for (const { what, word, href, row } of KINDS) {
    await step(at(`${what} is a row that links to its record`), async () => {
      const shown = rowOf(page, row);
      const got = [plainText(await shown.innerText()).includes(word), await shown.locator('a').getAttribute('href', { timeout: 10000 })];
      return (got[0] && got[1] === href) || got;
    });
  }
  await shot('kinds');
  await proof.step(session, at('every kind on one page'));

  await open(page, empty);
  await step(at('a family that got nothing says so'), async () => (await page.getByTestId('aid-all').innerText()).includes('لم يُقدَّم لهذه الأسرة شيء بعد'));
  await page.route('**/aid?*', (r) => r.abort());
  await open(page, full);
  await step(at('a failed read says so, and «إعادة المحاولة» reads again'), async () => {
    await page.getByTestId('load-retry').waitFor();
    await shot('failed');
    await page.unroute('**/aid?*');
    await page.getByTestId('load-retry').locator('button').click();
    await rowsOf(page).first().waitFor();
    return (await rowsOf(page).count()) === 20;
  });
  await session.context.close();
}

async function reader() {
  const session = await login(browser, 'AidReader', { viewport: { width: 768, height: 1024 } });
  const { page } = session;
  await open(page, full, '?pageSize=50');
  await step('the beneficiaries-only reader: the open needs and the device without a link; no medical need, document or payment, no refused call', async () => {
    await rowsOf(page).first().waitFor();
    const text = plainText(await page.getByTestId('aid-all').innerText());
    const refused = session.net.filter((c) => c.status === 403).map((c) => c.path);
    const want = all.filter((r) => (r.kind === 'Need' && r.id !== ill.id) || r.kind === 'Lending').map(keyOf);
    const seen = [(await keysOf(page)).join() === want.join(), text.includes('دواء'), await rowOf(page, lentRow).locator('a').count(), refused];
    return (seen[0] && !seen[1] && seen[2] === 0 && !refused.length) || seen;
  });
  if (shots) await page.screenshot({ path: `${shots}/reader-tablet.png`, fullPage: true });
  await session.context.close();
}

try {
  await Promise.all([walk('desk', { width: 1440, height: 900 }), walk('phone', { width: 390, height: 844 }), reader()]);
} catch (e) {
  proof.check('the walk ends', false, String(e).slice(0, 400));
} finally {
  await browser.close();
}
log(proof.failures.length ? `FAILED (${proof.failures.length})\n${proof.failures.join('\n')}` : `famaid: all checks passed (${proof.rows.length} rows)`);
process.exit(proof.failures.length ? 1 : 0);
