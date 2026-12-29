// Linux cloud container only. association_docs#240: a finished stock document on paper, on the built app with made-up answers.
//   npm run build && node e2e/cloud/docprint.mjs [folder of the build]      (python3 with pypdf reads the PDF)
//   SHOTS=<folder> keeps each PDF, and a picture of its first page.
// «طباعة» is pressed in the side window and on the document's page, on a laptop and on a phone. The PDF is then read page by page: a
// long document continues on the next page under its column titles, and so does one item with a long list of serial numbers; every item
// and every number is there once and in order, the notes come after them, both signatures stand together on the last page, no page is
// empty, and no id is printed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD, id, openAt, serve, sideBySide } from './fitlib.mjs';
import { launch } from './rules/browser.mjs';
import { SIZES } from './rules/run.mjs';

const log = (text) => console.log(text);

const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const [STORE, VENDOR, KG] = [id(20), id(21), id(22)];
const DOCS = { long: id(30), short: id(31), devices: id(32) };
const LINES = { long: 90, short: 1, devices: 2 };
const SERIALS = { long: 0, short: 0, devices: 700 };
const serialOf = (i) => `SN-${String(i + 1).padStart(6, '0')}`;
const codeOf = (i) => `ITM-${String(i + 1).padStart(5, '0')}`;

const header = (kind, i = 0) => ({
  id: DOCS[kind] ?? id(100 + i), number: `PR-2026-${String(i + 1).padStart(4, '0')}`, docType: 'PurchaseReceipt', status: 'Submitted', postingDate: '2026-12-25',
  sourceWarehouseId: null, targetWarehouseId: STORE, receiptKind: 'Purchase', supplierId: VENDOR, issueTo: null, familyId: null, isReturn: false, returnAgainstId: null,
  amendedFromId: null, lineCount: 1, totalValue: null, createdByEmployeeId: null, createdAtUtc: '2026-12-25T08:00:00Z', submittedAtUtc: '2026-12-25T08:00:00Z', reason: null,
});
const line = (i) => ({
  id: id(1000 + i), lineNo: i + 1, itemId: id(2000 + i), itemCode: codeOf(i), itemNameAr: i % 7 ? 'أرز' : 'كرتونة مواد غذائية متكاملة للأسر الأولى بالرعاية تشمل الأرز والسكر والزيت',
  uomId: KG, qty: 12, conversionFactor: 1, stockQty: 12, stockUomId: KG, rate: 30, valuationRate: 30, amount: 360, systemQty: null, countedQty: null, difference: null,
  receivedQty: null, shortfall: null, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null, unitIds: null, isLendable: false, notes: null,
});
const detail = (kind) => ({
  header: header(kind), beneficiaryId: null, purchaseOrderId: null, reason: null, shortfallReason: null, referenceNumber: 'F-88', notes: kind === 'devices' ? 'تسليم' : null, cancelReason: null, twoStep: false,
  lines: times(LINES[kind], line).map((l, i) => (i || !SERIALS[kind] ? l : { ...l, qty: SERIALS[kind], isLendable: true, serialNumbers: times(SERIALS[kind], serialOf) })), attachments: [], allowedActions: [], version: '1', needs: [],
});
const LETTERHEAD = {
  nameAr: 'جمعية رواد للأعمال الخيرية', nameLatin: 'Rowad', ministryAr: null, ministryLatin: null, registrationNo: '2157', registrationYear: '2014',
  address: null, phone: null, isSaved: true, updatedAtUtc: null, signInLine1: null, signInLine2: null,
};

function answers(path) {
  const kind = Object.keys(DOCS).find((k) => path.includes(DOCS[k]));
  // The server sends the `rows` of an answer as the whole body, so a preview, which has rows of its own, is wrapped.
  if (path.endsWith('/preview')) return { rows: { canSubmit: true, rows: [], problems: [], adjustmentValue: null, lineProblems: [] }, total: 1 };
  if (kind) return detail(kind);
  if (path === '/api/inventory/documents') return { rows: [header('long'), header('short', 1), ...times(18, (i) => header('', i + 2))], total: 20 };
  const store = { id: STORE, code: 'W1', nameAr: 'المخزن الرئيسي', isActive: true, isKitchenStore: false, requireReceiving: false };
  if (path === '/api/inventory/warehouses') return [store];
  // The list waits for it.
  if (path === '/api/inventory/warehouses/mine') return { hasAll: true, canOperateAll: true, warehouses: [{ ...store, canOperate: true }] };
  if (path === '/api/suppliers') return [{ id: VENDOR, nameAr: 'مورد الحبوب', supplierType: 'Vendor', isActive: true }];
  if (path === '/api/inventory/uoms') return [{ id: KG, nameAr: 'كجم', allowsFractions: true, isActive: true }];
  if (path === '/api/organization/letterhead') return LETTERHEAD;
  return undefined;
}

const faults = [];
/** The text of each page of a PDF. */
const READ = 'import io, json, sys, pypdf; print(json.dumps([p.extract_text() for p in pypdf.PdfReader(io.BytesIO(sys.stdin.buffer.read())).pages]))';
const pagesOf = (pdf) => JSON.parse(execFileSync('python3', ['-I', '-c', READ], { input: pdf, maxBuffer: 1 << 26 }).toString('utf8'));
/** The reader gives Arabic in the order it is drawn or in the order it is read, so a word is looked for both ways. */
const says = (text, word) => {
  const plain = text.normalize('NFKC').replace(/[\u064B-\u0652\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '');
  return plain.includes(word) || plain.includes([...word].reverse().join(''));
};

async function onPaper(browser, site, where, kind, size, path) {
  const say = (what) => faults.push(`${where}: ${what}`);
  const page = await openAt(browser, site.url, path, size, { ready: '[data-testid="doc-print"] button', before: () => (window.print = () => (window.printed = (window.printed ?? 0) + 1)) });
  await page.locator('[data-testid="doc-print"] button').click();
  await page.waitForFunction(() => window.printed, null, { timeout: 10000 });
  if ((await page.evaluate(() => window.printed)) !== 1) say('was printed more than once');
  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true });
  if (SHOTS) {
    const file = join(SHOTS, where.replace(/\W+/g, '-'));
    writeFileSync(`${file}.pdf`, pdf);
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 700, height: 990 });
    await page.screenshot({ path: `${file}.png` });
  }
  const sheets = pagesOf(pdf);
  const items = sheets.map((s) => s.match(/ITM-\d{5}/g) ?? []);
  log(`  ${where}: ${sheets.length} pages, items on each ${items.map((x) => x.length).join(' + ')}`);

  if (kind === 'long' && sheets.length < 2) say('a document of 90 items is on one page');
  if (kind === 'short' && sheets.length !== 1) say(`one item takes ${sheets.length} pages`);
  const numbers = sheets.map((s) => s.match(/SN-\d{6}/g) ?? []);
  if (kind === 'devices' && numbers.filter((n) => n.length).length < 2) say(`${SERIALS[kind]} serial numbers are on one page`);
  // The reader gives a line of them from left to right and they are read from right to left, so the order is looked at page by page.
  if (numbers.flatMap((n) => [...n].sort()).join() !== times(SERIALS[kind], serialOf).join()) say(`${numbers.flat().length} of ${SERIALS[kind]} serial numbers are on paper, once each and in order`);
  if (kind === 'devices' && !numbers[0].length) say('the serial numbers do not start under their item');
  if (sheets.some((s) => says(s, 'ملاحظات')) !== (kind === 'devices')) say(`the notes are ${kind === 'devices' ? 'not ' : ''}on paper`);
  if (items.flat().join() !== times(LINES[kind], codeOf).join()) say(`${items.flat().length} of ${LINES[kind]} items are on paper, once each and in order`);
  sheets.forEach((s, i) => {
    if (!s.trim()) say(`page ${i + 1} is empty`);
    if ((items[i].length || numbers[i].length) && !says(s, 'الصنف')) say(`page ${i + 1} has items and no column titles`);
    if (says(s, 'الإجمالي') !== (i === items.findLastIndex((x) => x.length))) say(`the total is ${says(s, 'الإجمالي') ? '' : 'not '}on page ${i + 1}`);
  });
  if (!says(sheets.at(-1), 'التوقيع')) say('the last page has no place for the signatures');
  for (const word of ['رواد', 'المخزن', 'مورد']) if (!says(sheets[0], word)) say(`the first page does not say «${word}»`);
  if (/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(sheets.join(''))) say('an id is printed');
  for (const e of page.errors) say(`the page broke: ${e}`);
  await page.context().close();
}

const [LAPTOP, PHONE] = [SIZES.find((s) => s.width === 1366) ?? SIZES[1], SIZES.at(-1)];
const site = await serve(answers, { root: process.argv[2] ?? BUILD });
const browser = await launch();
const checks = [['a laptop', LAPTOP], ['a phone', PHONE]].flatMap(([on, size]) =>
  Object.keys(DOCS).flatMap((kind) => [
    [`${kind}, window, ${on}`, kind, size, `/inventory/documents?tab=all&list=all&open=${DOCS[kind]}`],
    [`${kind}, page, ${on}`, kind, size, `/inventory/documents/${DOCS[kind]}`],
  ]),
);
try {
  await sideBySide(checks, async ([where, ...rest]) => {
    try {
      await onPaper(browser, site, where, ...rest);
    } catch (e) {
      faults.push(`${where}: the proof stopped: ${e.message.split('\n')[0]}`);
    }
  }, 2);
} finally {
  await browser.close();
  site.close();
}
for (const f of faults) log(`  - ${f}`);
log(faults.length ? `${faults.length} faults in ${checks.length} checks` : `${checks.length} checks: a finished document prints whole`);
if (faults.length) process.exitCode = 1;
