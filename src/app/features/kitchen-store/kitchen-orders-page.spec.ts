import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { ToastBus } from '@util/toast-bus';
import { ORDER_ID, ORDER_URL, button, control, order, orderLine, orderProviders, refusal, type } from './drawers/order-window.fixture';
import { KitchenOrdersPage } from './kitchen-orders-page';

const MANAGE = 'Kitchen.Purchases.Manage';
const RECEIVE = 'Kitchen.Purchases.Receive';
const SUBMIT = 'Kitchen.MaterialRequests.Submit';
const COOK = [RECEIVE, SUBMIT, 'Kitchen.Store.View'];
const MANAGER = [...COOK, MANAGE];
const LIST = '/api/inventory/purchase-orders?kind=All&kitchen=true';
const ORDERS = '/api/inventory/purchase-orders';
const STORES = '/api/kitchen/warehouses';

const row = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  id, number: `PO_${id}`, warehouseId: 'w1', warehouseNameAr: 'مخزن المطبخ', fundId: null, supplierId: 's1', supplierNameAr: `مورد ${id}`, source: 'Manual', status,
  lineCount: 2, orderedQuantity: 5, receivedQuantity: 0, createdAtUtc: '2026-12-24T08:00:00Z', toKitchen: true, ...over,
});
const store = (id: string, nameAr: string) => ({ id: `k-${id}`, warehouseId: id, warehouseCode: null, warehouseNameAr: nameAr, warehouseIsActive: true, isDefault: true, sortOrder: 1, openLines: 0 });

const ROWS = [
  row('1', 'Draft'),
  row('2', 'Draft', { source: 'KitchenLine' }),
  row('3', 'InProgress'),
  row('4', 'PartiallyReceived', { receivedQuantity: 3 }),
  row('5', 'Received', { receivedQuantity: 5 }),
  row('6', 'ClosedShort', { receivedQuantity: 3 }),
  row('7', 'Cancelled'),
];

/** association_docs#97: «أوامر الشراء» in the kitchen - the list with each order's next button, and the new order. */
describe('KitchenOrdersPage', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  afterEach(() => TestBed.resetTestingModule());

  const el = (): HTMLElement => harness.routeNativeElement!;
  const settle = async (ms = 0): Promise<void> => {
    harness.detectChanges();
    await new Promise((r) => setTimeout(r, ms));
    harness.detectChanges();
  };
  /** Every row on screen: its order, and the button it offers. */
  const rows = (): Record<string, string | null> =>
    Object.fromEntries([...el().querySelectorAll<HTMLElement>('[data-row-id]')].map((r) => [r.dataset['rowId']!, r.querySelector('button')?.textContent?.trim() ?? null]));
  const pageButton = (text: string): HTMLButtonElement | undefined => [...el().querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(text));
  const said = (): string[] => TestBed.inject(ToastBus).messages().map((m) => m.text);
  const windows = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];

  async function open(held: readonly string[], options: { readonly address?: string; readonly list?: readonly unknown[] | null } = {}): Promise<void> {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'orders', component: KitchenOrdersPage }]), ...orderProviders(held), { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }],
    });
    harness = await RouterTestingHarness.create(options.address ?? '/orders');
    http = TestBed.inject(HttpTestingController);
    if (options.list !== null) http.expectOne(LIST).flush(options.list ?? ROWS);
    if (held.includes(MANAGE)) http.expectOne(STORES).flush([store('w1', 'مخزن المطبخ')]);
    await settle();
  }

  // association_docs#333
  it('two chosen orders are one file; «إكسل» is for who may export, and another list drops the choice', async () => {
    await open(MANAGER);
    el().querySelectorAll<HTMLElement>('[data-row-id] [role="checkbox"]').forEach((t, i) => i < 2 && t.click());
    await settle();
    pageButton('تصدير')!.click();
    await settle();
    const formats = [...el().querySelectorAll<HTMLButtonElement>('[data-action-id]')];
    expect(formats.map((b) => b.getAttribute('data-action-id'))).toEqual(['pdf']);
    formats[0].click();
    expect(http.expectOne(`${ORDERS}/export`).request.body).toEqual({ ids: ['4', '3'], format: 'pdf' });
    pageButton('مستلمة')!.click();
    await settle();
    expect(pageButton('تصدير')).toBeUndefined();
  });

  it('opens on what is still open; the three ready lists carry their counts and stay in the address', async () => {
    await open(MANAGER);
    const lists = () => [...el().querySelectorAll('.ams-list__pick')].map((b) => b.textContent!.trim().replace(/\s+/g, ' '));
    expect(lists()).toEqual(['مفتوحة 4', 'مستلمة 2', 'الكل 7']);
    // The newest number first.
    expect([...el().querySelectorAll<HTMLElement>('[data-row-id]')].map((r) => r.dataset['rowId'])).toEqual(['4', '3', '2', '1']);
    pageButton('مستلمة')!.click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/orders?list=received');
    expect(rows()).toEqual({ '6': null, '5': null });
    pageButton('الكل')!.click();
    await settle();
    // No window can be measured here: the list shows the fewest rows, five, and the pager has the other two.
    expect(Object.keys(rows()).sort()).toEqual(['3', '4', '5', '6', '7']);
    expect(rows()['7']).toBeNull();
  });

  it('gives each row its next button, by its status and what the person may do', async () => {
    await open(MANAGER);
    expect(rows()).toEqual({ '4': 'استلام', '3': 'استلام', '2': 'تأكيد الأمر', '1': 'تأكيد الأمر' });
  });

  it('the cook starts what the kitchen raised, receives, and writes no order by hand', async () => {
    await open(COOK);
    expect(rows()).toEqual({ '4': 'استلام', '3': 'استلام', '2': 'تأكيد الأمر', '1': null });
    http.expectNone(STORES);
    expect(pageButton('أمر شراء جديد')).toBeUndefined();
  });

  it('offers no button for an empty draft, nor to receive what goes to another store', async () => {
    await open(MANAGER, { list: [row('1', 'Draft', { lineCount: 0 }), row('3', 'InProgress', { toKitchen: false })] });
    expect(rows()).toEqual({ '3': null, '1': null });
  });

  it('starts from the row: one call, one sentence, and the list is read again', async () => {
    await open(MANAGER, { list: [row('1', 'Draft')] });
    pageButton('تأكيد الأمر')!.click();
    await settle();
    expect(pageButton('تأكيد الأمر')!.disabled).toBe(true);
    http.expectOne(`${ORDERS}/1/send`).flush(null);
    await settle();
    expect(said()).toEqual(['تأكَّد أمر الشراء PO_1.']);
    expect(windows()).toEqual([]);
    http.expectOne(LIST).flush([row('1', 'InProgress')]);
    await settle();
    expect(rows()).toEqual({ '1': 'استلام' });
  });

  it('says the server\'s words when a start is refused, and the row stays', async () => {
    await open(MANAGER, { list: [row('1', 'Draft')] });
    pageButton('تأكيد الأمر')!.click();
    http.expectOne(`${ORDERS}/1/send`).flush(...refusal('المخزن موقوف.'));
    await settle();
    expect(said()).toEqual(['المخزن موقوف.']);
    http.expectOne(LIST).flush([row('1', 'Draft')]);
    await settle();
    expect(rows()).toEqual({ '1': 'تأكيد الأمر' });
    expect(pageButton('تأكيد الأمر')!.disabled).toBe(false);
  });

  it('«استلام» on a row opens the order\'s window on its rows', async () => {
    await open(COOK, { list: [row(ORDER_ID, 'InProgress')] });
    pageButton('استلام')!.click();
    await settle();
    http.expectOne(ORDER_URL).flush(order({ status: 'InProgress' }));
    await settle();
    expect(windows()).toHaveLength(1);
    expect(windows()[0].querySelector('ams-receive-rows')).not.toBeNull();
  });

  it('finds an order by its supplier or its number', async () => {
    await open(COOK);
    const search = el().querySelector<HTMLInputElement>('input[type="search"]')!;
    type(search, 'مورد 3');
    await settle();
    expect(Object.keys(rows())).toEqual(['3']);
    type(search, 'PO_2');
    await settle();
    expect(Object.keys(rows())).toEqual(['2']);
    type(search, 'غير موجود');
    await settle();
    expect(el().textContent).toContain('لا نتائج');
  });

  it('says that the list did not load, and tries again', async () => {
    await open(COOK, { list: null });
    http.expectOne(LIST).flush(...refusal('x'));
    await settle();
    expect(el().textContent).toContain('تعذّر تحميل أوامر الشراء.');
    pageButton('إعادة المحاولة')!.click();
    await settle();
    http.expectOne(LIST).flush(ROWS);
    await settle();
    expect(Object.keys(rows())).toHaveLength(4);
  });

  it('who only sees the kitchen\'s requests sees their orders through them, and nothing is refused', async () => {
    await open(['Kitchen.Store.View', 'Kitchen.MaterialRequests.View'], { list: null });
    http.expectNone(LIST);
    http.expectOne('/api/kitchen/material-requests').flush([
      { id: 'r1', number: 'KMR_1', lineId: 'l1', lineNumber: 'KL_1', purchaseOrderId: 'p1', purchaseOrderNumber: 'PO_9', purchaseOrderStatus: 'InProgress', requestedDeliveryDate: '2026-12-26' },
    ]);
    await settle();
    expect(el().textContent).toContain('PO_9');
    TestBed.resetTestingModule();
    await open(['Kitchen.Store.View'], { list: null });
    expect(el().textContent).toContain('عرض أوامر الشراء يحتاج صلاحية');
  });

  describe('a new order', () => {
    /** Finds an item by its name, as a person does, and leaves it in the order's rows. */
    async function add(id: string, nameAr: string, quantity: string): Promise<void> {
      const picker = control('إضافة صنف', windows()[0]);
      type(picker, nameAr);
      await settle(320);
      http.expectOne((r) => r.url === '/api/kitchen/lookups/products').flush([{ id, nameAr, isActive: true, allowsFractions: true }]);
      await settle();
      windows()[0].querySelector('[role="option"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await settle();
      http.expectOne(`/api/inventory/items/${id}/uoms`).flush([{ uomId: 'kg', nameAr: 'كجم', factor: 1, source: 'Stock' }]);
      await settle();
      type(control('الكمية', item(nameAr)), quantity);
      await settle();
    }
    const item = (nameAr: string): HTMLElement => windows()[0].querySelector<HTMLElement>(`[role="group"][aria-label="${nameAr}"]`)!;
    const write = async (): Promise<void> => {
      await open(MANAGER);
      pageButton('أمر شراء جديد')!.click();
      await settle();
    };
    const created = () => http.expectOne((r) => r.method === 'POST' && r.url === ORDERS);
    const line = () => http.expectOne((r) => r.method === 'POST' && r.url === `${ORDER_URL}/lines`);

    it('«تأكيد الأمر» writes the order, its items, starts it, and shows it ready to receive', async () => {
      await write();
      await add('p1', 'أرز', '5');
      await add('p2', 'زيت', '2');
      button('تأكيد الأمر')!.click();
      const header = created();
      expect(header.request.body).toEqual({ warehouseId: 'w1', supplierId: null, notes: null });
      header.flush({ id: ORDER_ID });
      await settle();
      const first = line();
      expect(first.request.body).toEqual({ productId: 'p1', quantity: 5, notes: null, uomId: 'kg' });
      first.flush({ id: 'l1' });
      await settle();
      line().flush({ id: 'l2' });
      await settle();
      http.expectOne(`${ORDER_URL}/send`).flush(null);
      await settle();
      http.expectOne(ORDER_URL).flush(order({ status: 'InProgress' }));
      await settle();
      expect(TestBed.inject(Router).url).toBe(`/orders?open=${ORDER_ID}`);
      expect(windows()).toHaveLength(1);
      expect(windows()[0].textContent).toContain('شراء من مورد الحبوب');
      expect(document.querySelector('[data-testid="po-notice"]')).toBeNull();
      http.expectOne(LIST);
    });

    it('«حفظ مسودة» does not start it, and takes an order with no items yet', async () => {
      await write();
      button('حفظ مسودة')!.click();
      created().flush({ id: ORDER_ID });
      await settle();
      http.expectNone(`${ORDER_URL}/send`);
      http.expectOne(ORDER_URL).flush(order({ lines: [] }));
      await settle();
      expect(windows()[0].textContent).toContain('لم يُؤكَّد الأمر بعد');
    });

    it('sends nothing while an item has no quantity, or a start has no items', async () => {
      await write();
      button('تأكيد الأمر')!.click();
      await settle();
      expect(windows()[0].querySelector('[role="alert"]')!.textContent).toContain('أضف صنفًا واحدًا على الأقل');
      await add('p1', 'أرز', '');
      button('حفظ مسودة')!.click();
      await settle();
      expect(item('أرز').textContent).toContain('الكمية مطلوبة.');
      http.expectNone((r) => r.method === 'POST');
    });

    it('an item is in the order once, and can be taken out', async () => {
      await write();
      await add('p1', 'أرز', '5');
      type(control('إضافة صنف', windows()[0]), 'أرز');
      await settle(320);
      http.expectOne((r) => r.url === '/api/kitchen/lookups/products').flush([{ id: 'p1', nameAr: 'أرز', isActive: true, allowsFractions: true }]);
      await settle();
      windows()[0].querySelector('[role="option"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await settle();
      expect(windows()[0].querySelectorAll('[role="group"]')).toHaveLength(1);
      expect(control('الكمية', item('أرز')).value).toBe('5');
      item('أرز').querySelector<HTMLButtonElement>('button[aria-label="حذف أرز"], [aria-label="حذف أرز"] button')!.click();
      await settle();
      expect(item('أرز')).toBeNull();
    });

    it('looking for an item: a slow answer does not replace a later one, and a failure is said in words', async () => {
      await write();
      const look = async (word: string) => {
        type(control('إضافة صنف', windows()[0]), word);
        await settle(320);
        return http.expectOne((r) => r.url === '/api/kitchen/lookups/products' && r.params.get('search') === word);
      };
      const found = () => [...windows()[0].querySelectorAll('[role="option"]')].map((o) => o.textContent!.trim());
      const slow = await look('أر');
      (await look('أرز')).flush([{ id: 'p1', nameAr: 'أرز', isActive: true, allowsFractions: true }]);
      await settle();
      slow.flush([{ id: 'p9', nameAr: 'أرنب', isActive: true, allowsFractions: true }]);
      await settle();
      expect(found()).toEqual(['أرز']);
      (await look('زيت')).flush(...refusal('x'));
      await settle();
      expect(windows()[0].querySelector('[role="listbox"]')!.textContent).toContain('تعذّر البحث');
    });

    it('a refused item leaves the order a draft that says what is missing: it is not started, and not written twice', async () => {
      await write();
      await add('p1', 'أرز', '5');
      await add('p2', 'زيت', '2');
      button('تأكيد الأمر')!.click();
      created().flush({ id: ORDER_ID });
      await settle();
      line().flush(...refusal('الصنف موقوف.'));
      await settle();
      line().flush({ id: 'l2' });
      await settle();
      http.expectNone(`${ORDER_URL}/send`);
      http.expectOne(ORDER_URL).flush(order({ lines: [orderLine({ productNameAr: 'زيت' })] }));
      await settle();
      expect(windows()).toHaveLength(1);
      const notice = windows()[0].querySelector('[data-testid="po-notice"]')!.textContent!;
      expect(notice).toContain('أرز: الصنف موقوف.');
      expect(notice).not.toContain('زيت');
      http.expectNone((r) => r.method === 'POST' && r.url === ORDERS);
    });

    it('a refused start leaves the draft, with the server\'s words', async () => {
      await write();
      await add('p1', 'أرز', '5');
      button('تأكيد الأمر')!.click();
      created().flush({ id: ORDER_ID });
      await settle();
      line().flush({ id: 'l1' });
      await settle();
      http.expectOne(`${ORDER_URL}/send`).flush(...refusal('المخزن موقوف.'));
      await settle();
      http.expectOne(ORDER_URL).flush(order());
      await settle();
      expect(windows()[0].querySelector('[data-testid="po-notice"]')!.textContent).toContain('المخزن موقوف.');
    });

    it('a refused order keeps the form and what was typed', async () => {
      await write();
      await add('p1', 'أرز', '5');
      button('حفظ مسودة')!.click();
      created().flush(...refusal('المخزن ليس من مخازن المطبخ.'));
      await settle();
      expect(windows()[0].querySelector('[role="alert"]')!.textContent).toContain('المخزن ليس من مخازن المطبخ.');
      expect(control('الكمية', item('أرز')).value).toBe('5');
      http.expectNone(ORDER_URL);
    });

    it('no answer to the order: it may have been made, so this is said and the list is read again', async () => {
      await write();
      await add('p1', 'أرز', '5');
      button('حفظ مسودة')!.click();
      created().error(new ProgressEvent('error'));
      await settle();
      expect(windows()[0].querySelector('[role="alert"]')!.textContent).toContain('انقطع الاتصال قبل وصول الرد، وقد يكون أمر الشراء أُنشئ. راجع قائمة أوامر الشراء قبل المحاولة مرة أخرى.');
      http.expectOne(LIST);
      expect(control('الكمية', item('أرز')).value).toBe('5');
    });

    it('no answer to an item or to the start: what may have been done is said, and nothing is claimed', async () => {
      await write();
      await add('p1', 'أرز', '5');
      button('تأكيد الأمر')!.click();
      created().flush({ id: ORDER_ID });
      await settle();
      line().error(new ProgressEvent('error'));
      await settle();
      http.expectNone(`${ORDER_URL}/send`);
      http.expectOne(ORDER_URL).flush(order());
      await settle();
      const notice = () => windows()[0].querySelector('[data-testid="po-notice"]')!.textContent!;
      expect(notice()).toContain('انقطع الاتصال قبل وصول الرد عن: أرز. راجع أصناف الأمر قبل إضافتها مرة أخرى.');
      expect(notice()).not.toContain('لم يُضف');
      TestBed.resetTestingModule();
      await write();
      await add('p1', 'أرز', '5');
      button('تأكيد الأمر')!.click();
      created().flush({ id: ORDER_ID });
      await settle();
      line().flush({ id: 'l1' });
      await settle();
      http.expectOne(`${ORDER_URL}/send`).error(new ProgressEvent('error'));
      await settle();
      http.expectOne(ORDER_URL).flush(order());
      await settle();
      expect(notice()).toContain('انقطع الاتصال قبل وصول الرد، وقد يكون الأمر تأكَّد. راجع حالته قبل المحاولة مرة أخرى.');
      expect(notice()).not.toContain('لم يُؤكَّد');
    });

    it('`?new=1` opens it for who may write one, and does nothing for a cook', async () => {
      await open(MANAGER, { address: '/orders?new=1' });
      await settle();
      expect(button('تأكيد الأمر')).not.toBeNull();
      expect(TestBed.inject(Router).url).toBe('/orders');
      TestBed.resetTestingModule();
      await open(COOK, { address: '/orders?new=1' });
      await settle();
      expect(windows()).toEqual([]);
    });
  });
});
