// BRD live proof: «أسرة جديدة» (the short window and its page). As Admin through the real /login, desktop and phone: an
// empty save names the missing fields, the place search, a national id another family holds, a save from the window; what
// was typed carries over to the page, where people, housing and a file are saved with the family; leaving asks first.
//   node e2e/cloud/famnew.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { lib } from './chain.mjs';
import { freshNationalId } from './famlib.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('famnew');
const TAG = `KPROOF-FN ${Date.now().toString(36)}`;
const one = (q) => lib.sql(q).trim();
const governorate = one(`select "Id" || '|' || "NameAr" from ben."Governorates" where "IsActive" order by "SortOrder" limit 1`).split('|');
const center = (await must('Admin', 'POST', '/api/centers', { nameAr: `${TAG} مركز`, parentId: governorate[0], sortOrder: 1 })).id;
const village = (await must('Admin', 'POST', '/api/villages', { nameAr: `${TAG} قرية`, parentId: center, sortOrder: 1 })).id;
const taken = one(`select m."NationalId" from ben."Beneficiaries" m join ben."Families" f on f."Id"=m."FamilyId" where m."NationalId" ~ '^[23][0-9]{13}$' and m."IdType"=1 and f."MergedIntoId" is null order by m."BeneficiaryNumber" desc limit 1`);

const browser = await launch();
const step = async (name, run) => {
  try {
    const got = await run();
    proof.check(name, got === true, JSON.stringify(got));
  } catch (e) {
    proof.check(name, false, String(e).split('\n')[0]);
  }
};
const family = (id) => must('Admin', 'GET', `/api/families/${id}`);

async function walk(device, viewport) {
  const session = await login(browser, 'Admin', { viewport });
  const { page } = session;
  const at = (text) => `${text} (${device})`;
  const shot = (name) => (shots ? page.screenshot({ path: `${shots}/${name}-${device}.png`, fullPage: name.startsWith('page') }) : null);
  const win = page.getByTestId('family-create');
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const creates = [];
  page.on('request', (r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/families' && creates.push(r));
  const open = async () => {
    await visit(page, '/beneficiaries');
    await page.getByTestId('family-create-open').locator('button').click();
    await win.getByTestId('family-create-phone').waitFor();
  };
  const choosePlace = async (scope, text, label) => {
    await scope.getByTestId('family-place').locator('input').fill(text);
    await scope.getByRole('option').filter({ hasText: label }).first().click();
  };
  const type = async (scope, name, nid) => {
    await scope.getByLabel('اسم رب الأسرة').fill(name);
    await scope.getByTestId('member-nid').locator('input').fill(nid);
  };

  await open();
  await step(at('a side window with five fields and a way to its page'), async () =>
    (await win.locator('input, select').count()) === 5 && (await win.getByTestId('drawer-page-link').count()) === 1 && (await wide()) <= 0);
  await win.getByTestId('dialog-save').locator('button').click();
  await step(at('an empty save sends nothing, names each missing field and focuses the first'), async () => {
    await win.getByTestId('place-error').waitFor();
    const text = await win.innerText();
    const focused = await page.evaluate(() => document.activeElement?.closest('[data-testid="family-create-head"]') !== null);
    return (!creates.length && ['اسم الفرد مطلوب', 'رقم الهوية مطلوب', 'اختر القرية', 'اختر نوع حالة'].every((t) => text.includes(t)) && focused) || { text, focused };
  });
  await shot('window-errors');
  await proof.axe(session, at('the short window'));

  const name = `${TAG} ${device} أولى`;
  await type(win, name, taken);
  await win.getByTestId('family-create-phone').locator('input').fill('01012345678');
  await step(at('the place search finds the village with its centre and governorate'), async () => {
    await choosePlace(win, `${TAG} قر`, `${TAG} قرية، ${TAG} مركز، ${governorate[1]}`);
    return (await win.getByTestId('family-place').innerText()).includes(`${TAG} قرية`);
  });
  await win.getByTestId('family-create-case-type').locator('select').selectOption({ index: 1 });
  await win.getByTestId('dialog-save').locator('button').click();
  await step(at('a national id another family holds: said under it, with a link, and nothing typed is lost'), async () => {
    const c = win.getByTestId('nid-conflict');
    await c.waitFor({ timeout: 10000 });
    return (await c.locator('a').count()) === 1 && (await win.getByLabel('اسم رب الأسرة').inputValue()) === name;
  });
  await shot('window-conflict');
  await win.getByTestId('member-nid').locator('input').fill(freshNationalId());
  await step(at('a new number clears the message'), async () => (await win.getByTestId('nid-conflict').count()) === 0);
  await win.getByTestId('dialog-save').locator('button').click();
  await step(at('saved: its file opens, with the name, phone, place and type'), async () => {
    await page.waitForURL(/\/beneficiaries\/[0-9a-f-]{36}\/general/, { timeout: 15000 });
    const f = await family(page.url().match(/[0-9a-f-]{36}/)[0]);
    return (f.nameAr === name && f.phone === '01012345678' && f.standardAddress.villageId === village && f.caseTypes.length === 1) || f;
  });

  // The window becomes its page.
  const second = `${TAG} ${device} ثانية`;
  await open();
  await type(win, second, freshNationalId());
  await choosePlace(win, `${TAG} مر`, `${TAG} مركز، ${governorate[1]}`);
  await win.getByTestId('drawer-page-link').click();
  const form = page.getByTestId('new-family-page');
  await form.waitFor();
  await step(at('the page opens with what was typed, and nothing of it is in the address'), async () => {
    const got = [new URL(page.url()).pathname + new URL(page.url()).search, await page.getByTestId('member-form-head').locator('input').first().inputValue(), await page.getByTestId('family-place').innerText()];
    return (got[0] === '/beneficiaries/new' && got[1] === second && got[2].includes(`${TAG} مركز`)) || got;
  });
  await step(at('the page fits'), async () => (await wide()) <= 0 || (await wide()));
  await page.getByTestId('new-family-save').locator('button').click();
  await step(at('the page names the missing case type'), async () => await page.getByText('اختر خيارًا واحدًا على الأقل.').waitFor({ timeout: 5000 }).then(() => creates.length === 2));
  await page.getByRole('checkbox').first().check();
  await page.getByTestId('create-add-member').locator('button').click();
  const m = page.getByTestId('create-member-0');
  await m.getByLabel('الاسم', { exact: true }).fill(`${TAG} ابن`);
  await m.locator('select').first().selectOption({ index: 1 });
  await m.getByTestId('member-nid').locator('input').fill(freshNationalId());
  await page.getByTestId('new-family-rooms').locator('input').fill('3');
  await page.getByTestId('new-family-files').locator('input[type=file]').setInputFiles({ name: 'بطاقة.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
  await page.getByTestId('new-family-file-0').waitFor();
  await shot('page');
  await proof.axe(session, at('the page'));
  await page.getByTestId('new-family-cancel').locator('button').click();
  await step(at('leaving asks first'), async () => page.getByTestId('new-family-drop').waitFor({ timeout: 5000 }).then(() => page.url().endsWith('/new')));
  await page.getByRole('button', { name: 'متابعة الكتابة' }).click();
  // The save at the page's end is for wider screens; on a phone the one at the top is fixed in sight.
  await page.getByTestId(device === 'phone' ? 'new-family-save' : 'new-family-save-end').locator('button').click();
  await step(at('saved with its person, housing and file'), async () => {
    await page.waitForURL(/\/beneficiaries\/[0-9a-f-]{36}\/general/, { timeout: 20000 });
    const key = page.url().match(/[0-9a-f-]{36}/)[0];
    const [f, housing, files] = [await family(key), await must('Admin', 'GET', `/api/families/${key}/housing`), await must('Admin', 'GET', `/api/families/${key}/attachments`)];
    const people = Number(one(`select count(*) from ben."Beneficiaries" where "FamilyId"='${key}'`));
    return (f.nameAr === second && people === 2 && housing.roomsCount === 3 && files.length === 1 && files[0].title === 'بطاقة' && f.standardAddress.centerId === center && !f.standardAddress.villageId) || { f, people, housing, files };
  });

  await visit(page, '/beneficiaries/new');
  await step(at('a new page starts empty'), async () => (await page.getByTestId('member-form-head').locator('input').first().inputValue()) === '');
  await shot('page-empty');
  await session.context.close();
}

try {
  await Promise.all([walk('desk', { width: 1440, height: 900 }), walk('phone', { width: 390, height: 844 })]);
} catch (e) {
  proof.check('the walk ends', false, String(e).slice(0, 400));
} finally {
  // The two places leave the pickers; the families stay (BR-007), tagged KPROOF-FN.
  await must('Admin', 'PUT', `/api/villages/${village}`, { nameAr: `${TAG} قرية`, sortOrder: 1, isActive: false });
  await must('Admin', 'PUT', `/api/centers/${center}`, { nameAr: `${TAG} مركز`, sortOrder: 1, isActive: false });
  await browser.close();
}
log(proof.failures.length ? `FAILED (${proof.failures.length})\n${proof.failures.join('\n')}` : `famnew: all checks passed (${proof.rows.length} rows)`);
process.exit(proof.failures.length ? 1 : 0);
