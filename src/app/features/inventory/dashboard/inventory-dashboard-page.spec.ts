import type { HttpRequest } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { PURCHASE_ORDER_WINDOW, type PurchaseOfShortagesOptions, type PurchaseShortage } from '@core/kitchen/purchase-order-window';
import { todayCairo } from '@util/date';
import { detail as documentDetail, effect } from '../documents/document.fixture';
import { day, detail, LENDINGS, loan, openScreen, Refusal } from '../lending/lending.fixture';
import { InventoryDashboardPage } from './inventory-dashboard-page';

const I = 'Inventory';
/** What the pages behind the figures ask for, with the page's own right. */
const AUDITOR: readonly string[] = [
  `${I}.Dashboard.View`, `${I}.Products.View`, `${I}.Stock.View`, `${I}.Reports.View`, `${I}.Lending.View`, `${I}.StockEntries.View`, `${I}.StockCounts.View`,
  `${I}.OpeningBalances.View`, `${I}.PurchaseOrders.View`, `${I}.Warehouses.View`, `${I}.Suppliers.View`,
];
const MANAGER: readonly string[] = [
  ...AUDITOR, ...['StockEntries.Create', 'StockEntries.Submit', 'StockEntries.Receive', 'StockCounts.Create', 'StockCounts.Submit', 'OpeningBalances.Create',
    'OpeningBalances.Submit', 'Lending.Manage', 'Retirement.Request', 'PurchaseOrders.Manage'].map((p) => `${I}.${p}`),
];

const FIGURES = { itemCount: 120, belowMinimum: 7, devicesWithFamilies: 14, receiptsThisMonth: 9, issuesThisMonth: 0 };
const [W1, W2] = [['w1', 'المخزن الرئيسي'], ['w2', 'مخزن الفرع']].map(([id, nameAr]) => ({ id, code: id, nameAr, isActive: true, canOperate: true, isKitchenStore: false }));
/** Every warehouse is the person's, and none is chosen in the header. */
const ALL_WAREHOUSES = { hasAll: true, canOperateAll: true, warehouses: [W1, W2] };

type Wire = Readonly<Record<string, unknown>>;
/** «نظرة عامة» as a person sees it; only the server is answered here: `wire` says what each address gives, the others an empty list. */
async function open(held: readonly string[], wire: Wire = {}, mine: object = ALL_WAREHOUSES) {
  const bought: string[] = [];
  const orders: string[] = [];
  const windows = {
    open: (id: string) => orders.push(id),
    buy: (rows: readonly PurchaseShortage[], o: PurchaseOfShortagesOptions) => bought.push([...rows.map((r) => `${r.itemNameAr} ${r.warehouseId}`), ...(o.warehouseId ? [`at ${o.warehouseId}`] : [])].join(' · ')),
  };
  const answer = (req: HttpRequest<unknown>): unknown => {
    const said = wire[req.url];
    if (said !== undefined) return typeof said === 'function' ? (said as (r: HttpRequest<unknown>) => unknown)(req) : said;
    if (req.url === '/api/inventory/dashboard') return FIGURES;
    return req.url === '/api/inventory/warehouses' ? [W1, W2] : [];
  };
  const page = await openScreen(InventoryDashboardPage, { held, answer, path: 'inventory', mine, providers: [{ provide: PURCHASE_ORDER_WINDOW, useValue: windows }] });
  const all = (selector: string): Element[] => [...page.el.querySelectorAll(selector)];
  const sections = (): Element[] => all('[data-testid^="ov-section-"]');
  const section = (title: string): Element | null => sections().find((s) => page.words(s.querySelector('h2')) === title) ?? null;
  const items = (title: string): Element[] => [...(section(title)?.querySelectorAll('li[data-attention-id]') ?? [])];
  return {
    ...page, bought, orders, section,
    url: () => TestBed.inject(Router).url,
    titles: () => sections().map((s) => page.words(s.querySelector('h2'))),
    rows: (title: string) => items(title).map(page.words),
    /** Which rows are in red. */
    late: (title: string) => items(title).map((r) => !!r.querySelector('.ams-attention__pill--danger')),
    more: (title: string) => [...(section(title)?.querySelectorAll('[data-testid="ov-all"]') ?? [])].map((a) => [page.words(a), a.getAttribute('href')]),
    figures: () => all('ams-stat-card').map((c) => [['.ams-stat__label', '.ams-stat__value'].map((part) => page.words(c.querySelector(part))).join(' '), c.querySelector('a')?.getAttribute('href') ?? null]),
    asked: (url: string) => page.calls.filter((c) => c.url === url).map((c) => c.params.toString()),
  };
}

describe('«نظرة عامة»: the five figures', () => {
  const [today, first] = [todayCairo(), `${todayCairo().slice(0, 8)}01`];

  it('each opens the list it counts', async () => {
    const { figures, el } = await open(MANAGER);
    expect(figures()).toEqual([
      ['عدد الأصناف 120', '/inventory/items'],
      ['تحت حد الطلب 7', '/inventory/items?list=low'],
      ['أجهزة لدى الأسر 14', '/inventory/lending?tab=units&list=OnLoan'],
      ['استلام هذا الشهر 9', `/inventory/documents?tab=pr&status=Submitted&from=${first}&to=${today}`],
      ['صرف هذا الشهر 0', `/inventory/documents?tab=si&status=Submitted&from=${first}&to=${today}`],
    ]);
    expect(el.textContent).not.toMatch(/الحد الأدنى|قيمة|ج\.م/);
  });

  it('one whose list the person may not open is only a number', async () => {
    const { figures } = await open([`${I}.Dashboard.View`, `${I}.Products.View`]);
    expect(figures().map(([said, link]) => [said, !!link])).toEqual([
      ['عدد الأصناف 120', true], ['تحت حد الطلب 7', false], ['أجهزة لدى الأسر 14', false], ['استلام هذا الشهر 9', false], ['صرف هذا الشهر 0', false],
    ]);
  });

  it('with a warehouse chosen in the header, the devices and the documents are counted in it, as their lists then are; the items never', async () => {
    const wire = { '/api/inventory/dashboard': (r: HttpRequest<unknown>) => (r.params.get('warehouseId') === 'w1' ? { itemCount: 120, belowMinimum: 2, devicesWithFamilies: 4, receiptsThisMonth: 3, issuesThisMonth: 1 } : FIGURES) };
    const { figures } = await open(MANAGER, wire, { hasAll: false, canOperateAll: false, warehouses: [W1] });
    expect(figures().map(([said]) => said)).toEqual(['عدد الأصناف 120', 'تحت حد الطلب 7', 'أجهزة لدى الأسر 4', 'استلام هذا الشهر 3', 'صرف هذا الشهر 1']);
  });

  it('figures that cannot be read are «—», never 0, and are asked for again with one press', async () => {
    let down = true;
    const { figures, press, words, el } = await open(MANAGER, { '/api/inventory/dashboard': () => (down ? new Refusal(500, 'x') : FIGURES) });
    expect(figures().map(([said]) => said)).toEqual(['عدد الأصناف —', 'تحت حد الطلب —', 'أجهزة لدى الأسر —', 'استلام هذا الشهر —', 'صرف هذا الشهر —']);
    expect(words(el)).toContain('تعذّر تحميل الأرقام.');
    down = false;
    await press('إعادة المحاولة', el.querySelector('[data-testid="ov-figures-error"]'));
    expect(figures()[0][0]).toBe('عدد الأصناف 120');
    expect(words(el)).not.toContain('تعذّر');
  });
});

const TODAY = todayCairo();
const doc = (id: string, over: object = {}) => ({
  id, number: `D-${id}`, docType: 'PurchaseReceipt', status: 'Draft', postingDate: TODAY, sourceWarehouseId: null, targetWarehouseId: 'w1', receiptKind: 'Purchase', supplierId: 's1',
  issueTo: null, familyId: null, isReturn: false, lineCount: 2, reason: null, blockedReason: null, nextAction: 'submit', createdAtUtc: `${TODAY}T08:00:00Z`, ...over,
});
const transfer = (id: string, over: object = {}) =>
  doc(id, { docType: 'StockTransfer', status: 'InTransit', sourceWarehouseId: 'w1', targetWarehouseId: 'w2', receiptKind: null, supplierId: null, nextAction: 'receive', ...over });
const purchase = (id: string, over: object = {}) => ({
  id, number: `PO-${id}`, warehouseId: 'w1', warehouseNameAr: 'المخزن الرئيسي', supplierId: 's1', supplierNameAr: `مورد ${id}`, source: 'Manual', status: 'InProgress', lineCount: 3,
  orderedQuantity: 9, receivedQuantity: 0, createdAtUtc: `${TODAY}T08:00:00Z`, toKitchen: false, requestedDeliveryDate: null, ...over,
});
const short = (itemId: string, warehouseId: string, qty: number, minQty: number, over: object = {}) => ({
  itemId, itemCode: itemId, itemNameAr: itemId, warehouseId, warehouseNameAr: warehouseId === 'w1' ? W1.nameAr : W2.nameAr, qty, minQty, shortfall: minQty - qty, templateId: null, onOrder: 0, ...over,
});
const item = (id: string, nameAr: string) => ({ id, code: id, nameAr, itemGroupId: 'g', stockUomId: 'kg', kind: 'Plain', variantOfId: null, isLendable: false, isActive: true, variantCount: 0 });
const request = (id: string, over: object = {}) => ({
  id, number: `RTR_${id}`, warehouseId: 'w1', reason: 'Damaged', reasonAr: 'تالف', status: 'Pending', canDecide: true, isMine: false, sourceReturnId: null, disposalMethod: null,
  details: 'انكسر الإطار', items: [{ nameAr: 'كرسي متحرك', quantity: 1 }], lines: 1, ...over,
});

const TRANSFERS = '/api/inventory/stock-transfers';
const DOCS = '/api/inventory/documents';
const ORDERS = '/api/inventory/purchase-orders';
const LOW = '/api/inventory/reports/low-stock';
const REQUESTS = '/api/inventory/retirement-requests';
/** The orders by what is asked: those that wait for receipt, and the drafts. */
const orders = (waiting: readonly object[], drafts: readonly object[] = []) => (r: HttpRequest<unknown>) => (r.params.get('awaitingReceipt') === 'true' ? waiting : r.params.get('status') === 'Draft' ? drafts : []);
/** One piece of each kind of work, none of it late but the loan. */
const EVERYTHING: Wire = {
  [TRANSFERS]: [transfer('t1')], [LENDINGS]: [loan(1)], [ORDERS]: orders([purchase('o1')]), '/api/inventory/items': [item('rice', 'أرز')], [LOW]: [short('rice', 'w1', 2, 10)],
  [DOCS]: [doc('d1')], [REQUESTS]: [request('r1')], '/api/suppliers': [{ id: 's1', nameAr: 'مورد الحبوب', supplierType: 'Vendor', isActive: true }],
};
const NOTHING = 'لا شيء ينتظرك الآن.';

describe('«المطلوب الآن»', () => {
  it('has the six sections in their order, the late loans first', async () => {
    const { titles, el } = await open(MANAGER, EVERYTHING);
    expect(titles()).toEqual(['إعارات متأخرة', 'تحويلات تنتظر الاستلام', 'أوامر شراء تنتظر الاستلام', 'أصناف تحت حد الطلب', 'مسودات لم تُنفَّذ', 'طلبات تكهين']);
    expect(el.textContent).not.toContain(NOTHING);
  });

  it('each section is only for a person who may act on it, and nothing is read for the others', async () => {
    const without = async (...rights: string[]) => {
      TestBed.resetTestingModule();
      const { titles } = await open(MANAGER.filter((p) => !rights.includes(p.replace(`${I}.`, ''))), EVERYTHING);
      return titles();
    };
    expect(await without('StockEntries.Receive')).not.toContain('تحويلات تنتظر الاستلام');
    expect(await without('Lending.Manage')).not.toContain('إعارات متأخرة');
    expect(await without('StockEntries.Create')).not.toContain('أوامر شراء تنتظر الاستلام');
    expect(await without('PurchaseOrders.Manage')).not.toContain('أصناف تحت حد الطلب');
    expect(await without('Retirement.Request')).not.toContain('طلبات تكهين');
    TestBed.resetTestingModule();
    const auditor = await open(AUDITOR, { ...EVERYTHING, [DOCS]: [doc('d1', { nextAction: null })] });
    expect(auditor.titles()).toEqual([]);
    expect(auditor.words(auditor.el)).toContain(NOTHING);
    expect([LENDINGS, TRANSFERS, REQUESTS, LOW].flatMap(auditor.asked)).toEqual([]);
  });

  it('an empty section is not there, and one line says so when all are empty', async () => {
    const one = await open(MANAGER, { [REQUESTS]: [request('r1')] });
    expect(one.titles()).toEqual(['طلبات تكهين']);
    TestBed.resetTestingModule();
    const none = await open(MANAGER);
    expect(none.titles()).toEqual([]);
    expect(none.words(none.el)).toContain(NOTHING);
  });

  it('a row the person cannot act on is not among their work', async () => {
    const { rows } = await open(MANAGER, { [TRANSFERS]: [transfer('t1', { nextAction: null }), transfer('t2')], [REQUESTS]: [request('r1', { canDecide: false })], [DOCS]: [doc('d1', { nextAction: null })] });
    expect(rows('تحويلات تنتظر الاستلام')).toHaveLength(1);
    expect(rows('طلبات تكهين')).toEqual([]);
    expect(rows('مسودات لم تُنفَّذ')).toEqual([]);
  });

  it('a section shows three rows, then «عرض الكل» with the count, which opens the whole list', async () => {
    const { rows, more } = await open(MANAGER, {
      [TRANSFERS]: ['1', '2', '3', '4', '5'].map((n) => transfer(n)), [LENDINGS]: [1, 2, 3, 4].map((n) => loan(n)), [ORDERS]: orders(['1', '2', '3', '4'].map((n) => purchase(n))),
      [REQUESTS]: [1, 2, 3].map((n) => request(`${n}`)),
    });
    expect(rows('تحويلات تنتظر الاستلام')).toHaveLength(3);
    expect(more('تحويلات تنتظر الاستلام')).toEqual([['عرض الكل (5)', '/inventory/documents?tab=st&status=InTransit']]);
    expect(more('إعارات متأخرة')).toEqual([['عرض الكل (4)', '/inventory/lending?tab=lendings&due=overdue']]);
    expect(more('أوامر شراء تنتظر الاستلام')).toEqual([['عرض الكل (4)', '/inventory/purchase-orders']]);
    expect(rows('طلبات تكهين')).toHaveLength(3);
    expect(more('طلبات تكهين')).toEqual([]);
  });

  it('an order past its date is late: red, at the top of its section, the longest late first', async () => {
    const { rows, late, titles } = await open(MANAGER, {
      [TRANSFERS]: [transfer('t1')],
      [ORDERS]: orders([purchase('new'), purchase('yesterday', { requestedDeliveryDate: day(-1), isLate: true }), purchase('today', { requestedDeliveryDate: TODAY }), purchase('old', { requestedDeliveryDate: day(-9), isLate: true })]),
    });
    expect(titles()[0]).toBe('أوامر شراء تنتظر الاستلام');
    expect(rows('أوامر شراء تنتظر الاستلام').map((r) => r.match(/مورد [a-z]+/)![0])).toEqual(['مورد old', 'مورد yesterday', 'مورد new']);
    expect(late('أوامر شراء تنتظر الاستلام')).toEqual([true, true, false]);
  });

  it('an item low in two warehouses is one row that names both, and «شراء» takes both shortages', async () => {
    const { rows, press, section, bought } = await open(MANAGER, {
      '/api/inventory/items': [item('rice', 'أرز')], [LOW]: [short('rice', 'w1', 2, 10, { onOrder: 5 }), short('rice', 'w2', 0, 4)],
    });
    expect(rows('أصناف تحت حد الطلب')).toHaveLength(1);
    for (const said of ['أرز', 'المخزن الرئيسي: 2 من 10', 'مخزن الفرع: 0 من 4']) expect(rows('أصناف تحت حد الطلب')[0]).toContain(said);
    await press('شراء', section('أصناف تحت حد الطلب'));
    expect(bought).toEqual(['rice w1 · rice w2']);
  });

  it('a section that cannot be read says so and is asked for again; nobody is told that nothing waits', async () => {
    let down = true;
    const { el, words, press, section, rows } = await open(MANAGER, { [REQUESTS]: () => (down ? new Refusal(500, 'x') : [request('r1')]) });
    expect(words(section('طلبات تكهين'))).toContain('تعذّر تحميل');
    expect(words(el)).not.toContain(NOTHING);
    down = false;
    await press('إعادة المحاولة', section('طلبات تكهين'));
    expect(rows('طلبات تكهين')).toHaveLength(1);
  });
});

describe('«المطلوب الآن»: the one button of each row', () => {
  it('«استلام» of a transfer opens its receipt', async () => {
    const { press, section, dialog, words } = await open(MANAGER, {
      [TRANSFERS]: [transfer('t1')], [`${DOCS}/t1`]: documentDetail({ ...transfer('t1'), number: 'ST-1' } as object, { twoStep: true, allowedActions: ['receive'] }), [`${TRANSFERS}/t1/preview`]: effect(),
    });
    await press('استلام', section('تحويلات تنتظر الاستلام'));
    expect(words(dialog())).toMatch(/استلام التحويل.*المستلم من أرز.*تأكيد الاستلام/);
  });

  it('the receipt of a transfer opens once: closed, it does not come back when the document is read again', async () => {
    const { press, section, words, el, fill, sent } = await open(MANAGER, {
      [TRANSFERS]: [transfer('t1')], [`${DOCS}/t1`]: () => documentDetail({ ...transfer('t1'), number: 'ST-1' } as object, { twoStep: true, allowedActions: ['receive', 'cancel'] }), [`${TRANSFERS}/t1/preview`]: effect(),
      [`${TRANSFERS}/t1/cancel`]: new Refusal(409, 'لا يمكن إلغاء التحويل الآن.'),
    });
    const receipt = () => el.querySelector('[data-testid="doc-receive-dialog"]');
    await press('استلام', section('تحويلات تنتظر الاستلام'));
    expect(receipt()).not.toBeNull();
    await press('إلغاء', receipt()!);
    expect(receipt()).toBeNull();
    await press('إلغاء المستند');
    await fill('سبب الإلغاء', 'أُرسل خطأ');
    await press('إلغاء المستند', el.querySelector('[data-testid="reason-window"]'));
    expect(sent('POST')).toHaveLength(1);
    expect(words(el)).toContain('لا يمكن إلغاء التحويل الآن.');
    expect(receipt()).toBeNull();
  });

  it('«إرجاع» of a late loan opens the return of its devices, and the work is read again once it is done', async () => {
    const { press, section, dialog, words, asked, fill, sent } = await open(MANAGER, { [LENDINGS]: [loan(1)], [`${LENDINGS}/${loan(1).id}`]: detail(loan(1)) });
    expect(words(section('إعارات متأخرة'))).toMatch(/أسرة 1.*كرسي متحرك.*متأخرة 5 أيام/);
    await press('إرجاع', section('إعارات متأخرة'));
    expect(words(dialog())).toContain('إرجاع الأجهزة');
    const before = asked(LENDINGS).length;
    await fill('اسم من أعاد الأجهزة', 'منى');
    await press('إرجاع', dialog());
    expect(sent('POST')).toHaveLength(1);
    expect(asked(LENDINGS).length).toBeGreaterThan(before);
  });

  it('«استلام» of an order opens the receipt filled with it; one for a kitchen store opens its window, for who receives there', async () => {
    const stock = await open(MANAGER, { [ORDERS]: orders([purchase('o1')]) });
    await stock.press('استلام', stock.section('أوامر شراء تنتظر الاستلام'));
    expect(stock.url()).toBe('/inventory/documents/new?type=PurchaseReceipt&receiptKind=Purchase&purchaseOrderId=o1');
    TestBed.resetTestingModule();
    const kitchen = await open([...MANAGER, 'Kitchen.Purchases.Receive'], { [ORDERS]: orders([purchase('o2', { toKitchen: true })]) });
    await kitchen.press('استلام', kitchen.section('أوامر شراء تنتظر الاستلام'));
    expect(kitchen.orders).toEqual(['o2']);
  });

  it('a draft names its action, or what it lacks with «إكمال البيانات», which opens it to be typed', async () => {
    const drafts = [doc('d1'), doc('d2', { nextAction: 'edit', blockedReason: 'أدخل السعر لكل صنف.' })];
    const opened = { [`${DOCS}/d1`]: documentDetail({ ...doc('d1'), number: 'PR-1' } as object, { allowedActions: ['submit'] }), '/api/inventory/purchase-receipts/d1/preview': effect() };
    const { press, section, rows, dialog, words, url } = await open(MANAGER, { ...EVERYTHING, ...opened, [DOCS]: drafts });
    const title = 'مسودات لم تُنفَّذ';
    expect(rows(title)[0]).toMatch(/استلام مشتريات: مورد الحبوب.*استلام$/);
    expect(rows(title)[1]).toMatch(/أدخل السعر لكل صنف\..*إكمال البيانات$/);
    await press('استلام', section(title));
    expect(words(dialog())).toContain('PR-1');
    await press('إكمال البيانات', section(title));
    expect(url()).toBe('/inventory/documents/d2?edit=1');
  });

  it('a draft purchase order is among the drafts, never red though its day has passed, and opens in its window', async () => {
    const late = purchase('p1', { status: 'Draft', requestedDeliveryDate: day(-3) });
    const { press, section, rows, late: red, more, orders: opened } = await open(MANAGER, { [ORDERS]: orders([], [late, purchase('p2', { status: 'Draft', supplierId: null, supplierNameAr: null })]), [DOCS]: [doc('d1'), doc('d2')] });
    const title = 'مسودات لم تُنفَّذ';
    expect(rows(title)[2]).toMatch(/أمر شراء: مورد p1.*فات موعده ولم يُؤكَّد.*تأكيد الأمر$/);
    expect(red(title)).toEqual([false, false, false]);
    expect(more(title)).toEqual([['عرض المستندات (2)', '/inventory/documents?tab=all&status=Draft'], ['عرض أوامر الشراء (2)', '/inventory/purchase-orders?list=drafts']]);
    await press('تأكيد الأمر', section(title));
    expect(opened).toEqual(['p1']);
  });

  it('«تكهين» opens the request to be carried out', async () => {
    const { press, section, dialog, words } = await open(MANAGER, { [REQUESTS]: [request('r1')] });
    expect(words(section('طلبات تكهين'))).toMatch(/كرسي متحرك.*انكسر الإطار/);
    await press('تكهين', section('طلبات تكهين'));
    expect(words(dialog())).toContain('يخرج من المخزون نهائيًا');
  });
});

describe('«نظرة عامة»: «مستند جديد»', () => {
  const types = (el: HTMLElement): (string | null)[] => [...el.querySelectorAll('[data-action-id]')].map((a) => a.getAttribute('href'));

  it('is the one place to start a document, with the types the person may create', async () => {
    const { el } = await open(MANAGER);
    expect(types(el)).toEqual([
      '/inventory/documents?tab=ob&new=1&type=OpeningBalance', '/inventory/documents?tab=pr&new=1&type=PurchaseReceipt', '/inventory/documents?tab=si&new=1&type=StockIssue',
      '/inventory/documents?tab=st&new=1&type=StockTransfer', '/inventory/documents?tab=sa&new=1&type=StockAdjustment',
    ]);
    expect(el.textContent).not.toContain('إنشاء مستند');
  });

  it('lists fewer for who may create fewer, and is not there for who may create none', async () => {
    const counts = await open([`${I}.Dashboard.View`, `${I}.StockCounts.View`, `${I}.StockCounts.Create`]);
    expect(types(counts.el)).toEqual(['/inventory/documents?tab=sa&new=1&type=StockAdjustment']);
    TestBed.resetTestingModule();
    expect((await open(AUDITOR)).el.textContent).not.toContain('مستند جديد');
  });
});
