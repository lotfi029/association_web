// DR-W: the API's shared Domain.* codes (every domain returns Result since API DR - an argument that slipped past a
// validator is now a 400 with an Arabic `detail` and no `errors` member, where it used to be a 500) read as the server's
// Arabic text on one create form per module. Each form's POST is intercepted and answered with the 400, so nothing is
// written to the database. Run: node e2e/cloud/drw.mjs  (API on :5280, web on :4200, AMS_TEST_PASSWORD).
import { launch, log, login, visit } from './login.mjs';

const UNEXPECTED = 'حدث خطأ غير متوقع';
const TAG = `KPROOF-DRW-${Date.now().toString(36)}`;

/** One create form per module; each answers its POST with a different one of the six codes and its resx text. `open` is the
 * button that shows the create card (`nth` when the page has several), `fields` are filled by label, `save` submits. */
const NAME = `${TAG} اسم`;
const CASES = [
  { module: 'HR', url: '/departments', open: 'قسم جديد', fields: [['الرمز', `${TAG}-D`], ['الاسم بالعربية', NAME]], save: 'حفظ',
    post: '/api/departments', code: 'Domain.NameRequired', detail: 'الاسم مطلوب.' },
  // INV3-W: V3 units are «الأصناف» → «الوحدات والتحويل» (`/inventory/items?tab=uoms`), posted to /api/inventory/uoms.
  { module: 'Inventory', url: '/inventory/items?tab=uoms', open: 'وحدة جديدة', nth: 0, fields: [['الاسم بالعربية', NAME]], save: 'حفظ',
    post: '/api/inventory/uoms', code: 'Domain.ValueOutOfRange', detail: 'قيمة خارج المدى المسموح.' },
  { module: 'Suppliers', url: '/suppliers', open: 'إضافة مورد أو متبرع', fields: [['الاسم بالعربية', NAME]], save: 'حفظ',
    post: '/api/suppliers', code: 'Domain.IdRequired', detail: 'معرّف مطلوب غير موجود.' },
  { module: 'Families', url: '/beneficiaries/settings/prio', open: 'أولوية جديدة', fields: [['الاسم بالعربية', NAME], ['الترتيب', '99']], save: 'حفظ',
    post: '/api/beneficiary-priorities', code: 'Domain.ValueRequired', detail: 'قيمة مطلوبة غير موجودة.' },
  { module: 'Kitchen', url: '/kitchen/meals', open: 'وجبة جديدة', fields: [['الاسم بالعربية', NAME], ['عدد الحصص في الدفعة', '10'], ['صلاحية العرض (ساعة)', '4']], save: 'حفظ',
    post: '/api/meals', code: 'Domain.NumberRequired', detail: 'الرقم مطلوب.' },
  { module: 'Finance', url: '/settings?s=funds', open: 'صندوق جديد', fields: [['الكود', `${TAG}-F`], ['الاسم', NAME]], save: 'إنشاء الصندوق',
    post: '/api/finance/funds', code: 'Domain.ValueInvalid', detail: 'قيمة غير صالحة هنا.' },
];

const OUT = new URL('./out/', import.meta.url).pathname;

async function runCase(page, c) {
  let intercepted = 0;
  const match = (url) => url.pathname === c.post;
  await page.route(match, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    intercepted += 1;
    return route.fulfill({ status: 400, contentType: 'application/problem+json', body: JSON.stringify({ title: c.code, status: 400, detail: c.detail }) });
  });
  try {
    await visit(page, c.url);
    await page.getByRole('button', { name: c.open, exact: true }).nth(c.nth ?? 0).click();
    for (const [label, value] of c.fields) await page.getByLabel(label, { exact: true }).last().fill(value);
    await page.getByRole('button', { name: c.save, exact: true }).last().click();
    await page.getByText(c.detail).first().waitFor({ timeout: 10000 }).catch(() => undefined);
    const body = await page.locator('body').innerText();
    const shown = body.includes(c.detail);
    const rawCode = body.includes('Domain.');
    const unexpected = body.includes(UNEXPECTED);
    const kept = (await page.getByLabel(c.fields.at(-1)[0], { exact: true }).last().inputValue()) === c.fields.at(-1)[1];
    const pass = intercepted === 1 && shown && !rawCode && !unexpected && kept;
    log(`${pass ? 'PASS' : 'FAIL'} drw ${c.module}: ${c.code} → intercepted ${intercepted}, Arabic shown ${shown}, raw code ${rawCode}, unexpected ${unexpected}, input kept ${kept}`);
    if (!pass) await page.screenshot({ path: `${OUT}drw-${c.module}.png`, fullPage: true });
    return pass;
  } finally {
    await page.unroute(match);
  }
}

const browser = await launch();
let passed = 0;
try {
  const { page } = await login(browser, 'Admin');
  for (const c of CASES) {
    try {
      if (await runCase(page, c)) passed += 1;
    } catch (error) {
      log(`FAIL drw ${c.module}: ${error.message.split('\n')[0]}`);
      await page.screenshot({ path: `${OUT}drw-${c.module}.png`, fullPage: true }).catch(() => undefined);
    }
  }
} finally {
  await browser.close();
}
log(`drw: ${passed}/${CASES.length}`);
process.exit(passed === CASES.length ? 0 : 1);
