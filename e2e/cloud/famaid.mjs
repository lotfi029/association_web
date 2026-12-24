// BRD live proof: «المساعدات» → «الكل» (association_docs#57), the family's needs, sponsorships, distributions and lent
// devices in one table. As Admin (desktop and phone) and as the beneficiaries-only reader through the real /login: `/aid`
// opens it, the kind buttons open each kind at its old address, newest first, a row opens its record, a medical need and the
// documents stay out of sight for who may not read them, the pager, an empty family, a failed read with its retry.
//   node e2e/cloud/famaid.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR, must } from './api.mjs';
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

// The family: an open need, a medical need, a direct distribution, then twenty more needs so the list has two pages.
const [bed, drug] = [await f.product('سرير'), await f.product('دواء')];
await f.receipt(f.ids.main, [[bed, 50, 10], [drug, 5, 10]]);
const [full, empty] = [await family('كاملة'), await family('خالية')];
const head = (await admin('GET', `/api/families/${full}/beneficiaries`)).find((m) => m.isHead).id;
for (let i = 0; i < 20; i++) await need(full, { itemId: bed });
const ill = await need(full, { itemId: drug, categoryId: medical, beneficiaryId: head });
const dst = await f.familyIssue(full, [[bed, 2]]);
const all = await admin('GET', `/api/families/${full}/aid`);
// The reader: no role, one grant (Inventory.Beneficiaries.View).
const { newUser } = await import(pathToFileURL(join(API_DIR, 'scripts', 'kproof', 'proofs', 'rvlib.mjs')).href);
const user = await newUser(f.tokens.admin, 'nwfaidread', []);
await (await finlib()).grantPermission(f.tokens.admin, user, 'Inventory.Beneficiaries.View');
ROLES.AidReader = user.userName;
/** A family of another proof with a payment or a device, when the database has one. */
const other = (table, where) => lib.sql1(`select "FamilyId" from ${table} where ${where} order by "Id" desc limit 1`);
const sponsored = other('spn."OrderLines"', '"FamilyId" is not null and "Delivery" = 2');
const lent = other('inv."Lendings"', '"Status" in (2, 3, 4)');

const browser = await launch();
const step = async (name, run) => {
  try {
    const got = await run();
    proof.check(name, got === true, JSON.stringify(got)?.slice(0, 400));
  } catch (e) {
    proof.check(name, false, String(e).split('\n')[0]);
  }
};
const rowsOf = (page) => page.locator('app-family-aid-all-tab tbody tr');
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
    const ids = await rowsOf(page).evaluateAll((els) => els.map((e) => e.dataset.id));
    return ids.join() === all.slice(0, 20).map((r) => r.id).join() || ids;
  });
  await step(at('the distribution: its item, «توزيع», «صُرف», and a link to its document'), async () => {
    const row = page.locator(`tr[data-id="${dst.id}"]`);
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

  await step(at('the second page holds the rest, and the address keeps it'), async () => {
    await page.getByRole('button', { name: 'الصفحة التالية' }).click();
    await page.waitForURL(/page=2/);
    await page.waitForFunction((n) => document.querySelectorAll('app-family-aid-all-tab tbody tr').length === n, all.length - 20);
    return true;
  });
  for (const [segment, tab] of [['needs', 'app-family-needs-tab'], ['distributions', 'app-family-distributions-tab'], ['lendings', 'app-family-lendings-tab'], ['aid', 'app-family-aid-all-tab']]) {
    await step(at(`«${segment}» opens its kind at its own address, on page one`), async () => {
      await page.getByTestId('aid-kinds').locator(`[data-segment="${segment}"]`).click();
      await page.waitForURL((u) => u.pathname === `/beneficiaries/${full}/${segment}` && !u.searchParams.has('page'));
      await page.locator(tab).waitFor({ timeout: 10000 });
      return true;
    });
  }
  await step(at('a need opens on its own page'), async () => {
    const id = all.find((r) => r.kind === 'Need').id;
    await page.locator(`tr[data-id="${id}"] a`).click();
    await page.waitForURL(`**/beneficiaries/needs/${id}`);
    await page.getByTestId('need-pagehead').waitFor({ timeout: 10000 });
    return true;
  });

  for (const [what, fam, kind, word] of [['a sponsorship payment', sponsored, 'Sponsorship', 'كفالة'], ['a device', lent, 'Lending', 'إعارة']]) {
    if (!fam) log(`SKIP ${what}: this database has none (run the API's nwf and spn3 proofs)`);
    else {
      await open(page, fam);
      await step(at(`${what} is a row that opens its record`), async () => {
        const row = page.getByTestId(`aid-${kind}`).first();
        const text = plainText(await row.innerText());
        return (text.includes(word) && (await row.locator('a').count()) === 1) || text;
      });
      await shot(kind);
    }
  }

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
  await step('the beneficiaries-only reader: neither the medical need nor the document, and no refused call', async () => {
    await rowsOf(page).first().waitFor();
    const text = plainText(await page.getByTestId('aid-all').innerText());
    const refused = session.net.filter((c) => c.status === 403).map((c) => c.path);
    const seen = [await rowsOf(page).count(), text.includes('دواء'), await page.locator(`tr[data-id="${ill.id}"], tr[data-id="${dst.id}"]`).count(), refused];
    return (seen[0] === 20 && !seen[1] && seen[2] === 0 && !refused.length) || seen;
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
