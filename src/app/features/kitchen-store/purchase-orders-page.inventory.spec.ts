import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { ScopeStore } from '@data/reference/scope.store';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { plainText } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { control, orderProviders, refusal, type } from './drawers/order-window.fixture';
import { PurchaseOrdersPage } from './purchase-orders-page';

const VIEW = 'Inventory.PurchaseOrders.View';
const MANAGE = 'Inventory.PurchaseOrders.Manage';
const RECEIVE = 'Inventory.StockEntries.Create';
const KEEPER = [VIEW, MANAGE, RECEIVE, 'Inventory.StockEntries.View'];
const ORDERS = '/api/inventory/purchase-orders';

const row = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  id, number: `PO_${id}`, warehouseId: 'w1', warehouseNameAr: 'المخزن الرئيسي', supplierId: 's1', supplierNameAr: `مورد ${id}`, source: 'Manual', status,
  lineCount: 2, orderedQuantity: 5, receivedQuantity: 0, createdAtUtc: '2026-12-24T08:00:00Z', toKitchen: false, createdByEmployeeId: null, requestedDeliveryDate: null, ...over,
});
type Row = ReturnType<typeof row>;

const ROWS: readonly Row[] = [
  row('1', 'Draft'),
  row('2', 'InProgress'),
  row('3', 'PartiallyReceived', { receivedQuantity: 3 }),
  row('4', 'Received', { receivedQuantity: 5 }),
];
const WAITING = ['InProgress', 'PartiallyReceived'];

/** association_docs#241: «أوامر الشراء» of the inventory - three ready lists, the search, «تصفية», and each row's next step. */
describe('PurchaseOrdersPage on the inventory side', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  /** What the faked API holds; its answers follow the filters the page sends. */
  let held: readonly Row[];
  afterEach(() => TestBed.resetTestingModule());

  const el = (): HTMLElement => harness.routeNativeElement!;
  const words = (node: Element | null | undefined): string => plainText(node?.textContent).replace(/\s+/g, ' ').trim();
  const wait = async (ms = 0): Promise<void> => {
    harness.detectChanges();
    await new Promise((r) => setTimeout(r, ms));
    harness.detectChanges();
  };
  const isList = (r: HttpRequest<unknown>): boolean => r.method === 'GET' && r.url === ORDERS;
  /** Answers every read of the list as the API does, and gives what was asked. */
  const answer = async (): Promise<Record<string, string>[]> => {
    const asked: Record<string, string>[] = [];
    for (const call of http.match(isList).filter((c) => !c.cancelled)) {
      const query = Object.fromEntries(call.request.params.keys().map((k) => [k, call.request.params.get(k)!]));
      asked.push(query);
      const found = held.filter(
        (r) => (query['awaitingReceipt'] !== 'true' || WAITING.includes(r.status)) && (!query['status'] || r.status === query['status']),
      );
      const [page, size] = [Number(query['page']), Number(query['pageSize'])];
      call.flush(found.slice(page * size, (page + 1) * size), { headers: { 'X-Total-Count': String(found.length) } });
    }
    await wait();
    return asked;
  };
  const lists = (): string[] => [...el().querySelectorAll('.ams-list__pick')].map(words);
  const shown = (): (string | undefined)[] => [...el().querySelectorAll<HTMLElement>('[data-row-id]')].map((r) => r.dataset['rowId']);
  const rowOf = (id: string): HTMLElement => el().querySelector<HTMLElement>(`[data-row-id="${id}"]`)!;
  const pageButton = (text: string): HTMLButtonElement | undefined => [...el().querySelectorAll('button')].find((b) => words(b).startsWith(text));

  async function open(permissions: readonly string[] = KEEPER, options: { readonly address?: string; readonly rows?: readonly Row[] } = {}): Promise<Record<string, string>[]> {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    held = options.rows ?? ROWS;
    const warehouses = [{ id: 'w1', nameAr: 'المخزن الرئيسي', isActive: true, isKitchenStore: false }, { id: 'w2', nameAr: 'مخزن الملابس', isActive: true, isKitchenStore: false }];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'orders', component: PurchaseOrdersPage, data: { context: 'inventory' } }, { path: '**', children: [] }]),
        ...orderProviders(permissions),
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        {
          provide: ScopeStore,
          useValue: { warehouseScope: () => ({ warehouses }), warehouseScopeLoaded: signal(true), warehouseScopeError: signal(false), warehouseScopeSettled: () => true, ensureWarehouseScopeLoaded: () => undefined, canOperateWarehouse: () => true },
        },
      ],
    });
    harness = await RouterTestingHarness.create(options.address ?? '/orders');
    http = TestBed.inject(HttpTestingController);
    await wait();
    return answer();
  }

  it('opens on what waits for receipt; the three ready lists carry their counts and stay in the address', async () => {
    await open();
    expect(lists()).toEqual(['تنتظر الاستلام 2', 'مسودات 1', 'الكل 4']);
    expect(shown()).toEqual(['2', '3']);
    pageButton('مسودات')!.click();
    await wait();
    await answer();
    expect(TestBed.inject(Router).url).toBe('/orders?list=drafts');
    expect(shown()).toEqual(['1']);
    pageButton('الكل')!.click();
    await wait();
    await answer();
    expect(shown()).toEqual(['1', '2', '3', '4']);
  });

  it('says when each order is needed by, and shows a date that passed in red until the order is received or closed', async () => {
    const past = { requestedDeliveryDate: '2026-01-05' };
    await open(KEEPER, {
      address: '/orders?list=all',
      rows: [
        row('late', 'InProgress', { ...past, isLate: true }),
        row('late2', 'PartiallyReceived', { ...past, isLate: true }),
        row('soon', 'InProgress', { requestedDeliveryDate: '2099-01-05' }),
        row('none', 'InProgress'),
        row('done', 'Received', past),
      ],
    });
    const needed = (id: string) => rowOf(id).querySelector('[data-testid="order-needed"]')!;
    expect(['late', 'late2', 'soon', 'none', 'done'].map((id) => [...needed(id).children].map(words).join(' '))).toEqual(['05/01/2026 مضى موعده', '05/01/2026 مضى موعده', '05/01/2099', '—', '05/01/2026']);
    expect(['late', 'late2', 'soon', 'none', 'done'].filter((id) => needed(id).classList.contains('is-late'))).toEqual(['late', 'late2']);
  });

  it('«مسودات» puts the drafts whose day has passed first, whatever page they were on, and they are never red', async () => {
    const drafts = Array.from({ length: 24 }, (_, i) => row(`d${i + 1}`, 'Draft'));
    const past = { requestedDeliveryDate: '2026-01-05' };
    await open(KEEPER, { address: '/orders?list=drafts&pageSize=20', rows: [...drafts, row('late', 'Draft', past), row('later', 'Draft', { requestedDeliveryDate: '2025-12-01' })] });
    expect(shown().slice(0, 3)).toEqual(['later', 'late', 'd1']);
    expect(shown()).toHaveLength(20);
    expect(words(rowOf('late').querySelector('[data-testid="order-lacks"]'))).toBe('فات موعده ولم يُؤكَّد');
    expect(rowOf('late').querySelector('[data-testid="order-lacks"]')!.classList.contains('is-mine')).toBe(true);
    expect(words(rowOf('late').querySelector('ams-button'))).toBe('تأكيد الأمر');
    expect(words(rowOf('late').querySelector('[data-testid="order-needed"]'))).toBe('05/01/2026');
    expect(rowOf('late').querySelector('.is-late')).toBeNull();
    expect(lists()[1]).toBe('مسودات 26');

    await TestBed.inject(Router).navigateByUrl('/orders?list=drafts&pageSize=20&page=2');
    await wait();
    await answer();
    expect(shown()).toEqual(['d19', 'd20', 'd21', 'd22', 'd23', 'd24']);
  });

  describe('the next step of a row', () => {
    /** Every row on screen: what it says it waits for, and its button. */
    const steps = () =>
      Object.fromEntries(shown().map((id) => [id!, [words(rowOf(id!).querySelector('[data-testid="order-lacks"]')) || null, words(rowOf(id!).querySelector('ams-button')) || null]]));
    const press = async (id: string): Promise<void> => {
      rowOf(id).querySelector<HTMLButtonElement>('ams-button button')!.click();
      await wait();
    };
    const said = (): string[] => TestBed.inject(ToastBus).messages().map((m) => plainText(m.text));
    const DRAFTS = [row('ready', 'Draft'), row('nobody', 'Draft', { supplierId: null, supplierNameAr: null }), row('empty', 'Draft', { lineCount: 0 })];

    it('a draft is confirmed or completed, a confirmed order is received, and a finished one has nothing left', async () => {
      await open(KEEPER, { address: '/orders?list=all', rows: [...DRAFTS, row('sent', 'InProgress'), row('done', 'Received')] });
      expect(steps()).toEqual({
        ready: [null, 'تأكيد الأمر'],
        nobody: ['اختر المورد', 'إكمال البيانات'],
        empty: ['أضف الأصناف', 'إكمال البيانات'],
        sent: [null, 'استلام'],
        done: [null, null],
      });
    });

    it('who may only read the orders has no button', async () => {
      await open([VIEW], { address: '/orders?list=all', rows: [...DRAFTS, row('sent', 'InProgress')] });
      expect(Object.values(steps()).map(([, button]) => button)).toEqual([null, null, null, null]);
      expect(pageButton('أمر شراء جديد')).toBeUndefined();
    });

    it('«تأكيد الأمر» confirms it from the row in one press, and the list and its counts are read again', async () => {
      await open(KEEPER, { address: '/orders?list=drafts', rows: [row('ready', 'Draft')] });
      await press('ready');
      expect(rowOf('ready').querySelector('button')!.disabled).toBe(true);
      http.expectOne((r) => r.method === 'PUT' && r.url === `${ORDERS}/ready/send`).flush(null);
      held = [row('ready', 'InProgress')];
      await wait();
      await answer();
      expect(said()).toEqual(['تأكَّد أمر الشراء PO_ready، وينتظر الاستلام.']);
      expect(lists()).toEqual(['تنتظر الاستلام 1', 'مسودات 0', 'الكل 1']);
      expect(shown()).toEqual([]);
    });

    it('a refusal is said in the server\'s words, and the row stays', async () => {
      await open(KEEPER, { address: '/orders?list=drafts', rows: [row('ready', 'Draft')] });
      await press('ready');
      http.expectOne(`${ORDERS}/ready/send`).flush(...refusal('المورد موقوف.'));
      await wait();
      await answer();
      expect(said()).toEqual(['المورد موقوف.']);
      expect(rowOf('ready').querySelector('button')!.disabled).toBe(false);
    });

    it('«استلام» opens the receipt of what is left of the order', async () => {
      await open(KEEPER, { rows: [row('sent', 'PartiallyReceived')] });
      await press('sent');
      expect(TestBed.inject(Router).url).toBe('/inventory/documents/new?type=PurchaseReceipt&receiptKind=Purchase&purchaseOrderId=sent');
    });

    it('«إكمال البيانات» opens the order in its window', async () => {
      await open(KEEPER, { address: '/orders?list=drafts', rows: [row('empty', 'Draft', { lineCount: 0 })] });
      await press('empty');
      expect(TestBed.inject(Router).url).toBe('/orders?list=drafts&open=empty');
      http.expectOne(`${ORDERS}/empty`);
    });

    it('an order for a kitchen store opens its window, for who may receive into the kitchen', async () => {
      await open([...KEEPER, 'Kitchen.Purchases.Receive'], { rows: [row('sent', 'InProgress', { toKitchen: true })] });
      await press('sent');
      expect(TestBed.inject(Router).url).toBe('/orders?open=sent');
    });
  });

  it('searches by the order\'s number or the supplier once the typing stops, in every ready list', async () => {
    await open();
    const box = el().querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(box.placeholder).toBe('ابحث برقم الأمر أو المورد');
    type(box, ' النور ');
    await wait();
    http.expectNone(isList);
    held = [];
    await wait(320);
    const asked = await answer();
    expect(asked).toHaveLength(4); // the rows, and a count for each list
    expect(asked.every((q) => q['search'] === 'النور')).toBe(true);
    expect(words(el().querySelector('.ams-list__none'))).toContain('لا توجد أوامر بهذا البحث.');

    held = ROWS;
    pageButton('عرض الكل')!.click();
    await wait();
    expect((await answer()).some((q) => 'search' in q)).toBe(false);
    expect(box.value).toBe('');
    expect(shown()).toEqual(['2', '3']);
  });

  it('opened from an item (`?itemId=`) it lists every order of that item, names it, and all orders come back at one press', async () => {
    const asked = await open(KEEPER, { address: '/orders?tab=purchase-orders&itemId=i1' });
    expect(asked.every((q) => q['itemId'] === 'i1')).toBe(true);
    // The item counts its orders of every status, so all of them are listed.
    expect(shown()).toEqual(['1', '2', '3', '4']);
    expect(el().querySelector('.ams-list__pick.is-on')!.textContent).toContain('الكل');
    const chip = el().querySelector('[data-testid="facet-chips"] .ams-chip')!;
    expect(words(chip)).toContain('الصنف');
    expect(words(chip)).toContain('زيت');
    chip.querySelector('button')!.click();
    await wait();
    expect((await answer()).some((q) => 'itemId' in q)).toBe(false);
    expect(el().querySelector('[data-testid="facet-chips"]')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/orders?tab=purchase-orders&list=all');
  });

  describe('«تصفية»', () => {
    const windowOf = (): HTMLElement => document.querySelector<HTMLElement>('[role="dialog"]')!;
    const openFilters = async (): Promise<void> => {
      await open();
      el().querySelector<HTMLButtonElement>('[data-testid="filters-open"]')!.click();
      await wait();
    };
    const choose = async (label: string, value: string): Promise<void> => {
      const select = control(label, windowOf()) as unknown as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await wait();
    };

    it('narrows the rows and every count by the warehouse, the supplier and the days the order was written on', async () => {
      await openFilters();
      await choose('يُستلم في', 'w2');
      expect((await answer()).map((q) => q['warehouseId'])).toEqual(['w2', 'w2', 'w2', 'w2']);

      type(control('المورد', windowOf()), 'مورد');
      await wait(320);
      windowOf().querySelector('[role="option"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await wait();
      expect((await answer()).map((q) => q['supplierId'])).toEqual(['s1', 's1', 's1', 's1']);

      for (const [label, text] of [['من', '01/12/2026'], ['إلى', '20/12/2026']] as const) {
        const box = control(label, windowOf());
        type(box, text);
        box.dispatchEvent(new Event('change'));
        box.dispatchEvent(new Event('blur'));
        await wait();
      }
      const asked = await answer();
      expect(asked.at(-1)).toMatchObject({ warehouseId: 'w2', supplierId: 's1', from: '2026-12-01', to: '2026-12-20' });
      expect(words(el().querySelector('[data-testid="filters-open"] .ams-list__n'))).toBe('3');
      expect(TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams).toEqual({ warehouseId: 'w2', supplierId: 's1', from: '2026-12-01', to: '2026-12-20', list: 'waiting' });
      expect([...el().querySelectorAll('[data-testid="facet-chips"] .ams-chip')].map(words).join(' ')).toMatch(/مخزن الملابس.*مورد الحبوب.*01\/12\/2026 – 20\/12\/2026/);

      [...windowOf().querySelectorAll('button')].find((b) => words(b) === 'مسح التصفية')!.click();
      await wait();
      expect(Object.keys((await answer())[0]).sort()).toEqual(['awaitingReceipt', 'kind', 'page', 'pageSize']);
    });

    it('a shortcut of the calendar sets both days at once', async () => {
      await openFilters();
      windowOf().querySelector<HTMLButtonElement>('ams-date-range button')!.click();
      await wait();
      [...document.querySelectorAll('button')].find((b) => words(b) === 'هذا الشهر')!.click();
      await wait();
      const asked = (await answer()).at(-1)!;
      expect([asked['from']?.slice(-2), !!asked['to']]).toEqual(['01', true]);
    });

    it('is in the address: a link opens the list as it was left', async () => {
      const asked = await open(KEEPER, { address: '/orders?warehouseId=w2&from=2026-12-20&to=2026-12-01&q=PO_&list=drafts' });
      expect(asked.at(-1)).toMatchObject({ kind: 'All', warehouseId: 'w2', search: 'PO_', from: '2026-12-01', to: '2026-12-20' }); // the earlier day first
      expect(shown()).toEqual(['1']);
      expect(el().querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('PO_');
    });

    it('one status is looked for in «الكل», and a ready list picked after it takes the status away', async () => {
      await openFilters();
      await choose('الحالة', 'ClosedShort');
      expect((await answer()).map((q) => [q['status'], q['awaitingReceipt']])).toContainEqual(['ClosedShort', undefined]);
      expect(TestBed.inject(Router).url).toBe('/orders?status=ClosedShort');
      pageButton('تنتظر الاستلام')!.click();
      await wait();
      expect((await answer()).some((q) => q['status'] === 'ClosedShort')).toBe(false);
      expect(words(el().querySelector('[data-testid="filters-open"]'))).toBe('تصفية');
      expect(shown()).toEqual(['2', '3']);
    });
  });

  describe('«أمر شراء جديد»', () => {
    const newWindow = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-testid="purchase-order-new"]');
    const inWindow = (text: string): HTMLButtonElement => [...newWindow()!.querySelectorAll('button')].find((b) => words(b) === text)!;
    const fill = async (): Promise<void> => {
      await open();
      pageButton('أمر شراء جديد')!.click();
      await wait();
      const date = control('مطلوب قبل (اختياري)', newWindow()!);
      type(date, '15/01/2027');
      date.dispatchEvent(new Event('change'));
      date.dispatchEvent(new Event('blur'));
      type(control('إضافة صنف', newWindow()!), 'أرز');
      await wait(320);
      http.expectOne((r) => r.url === '/api/kitchen/lookups/products').flush([{ id: 'p1', nameAr: 'أرز', isActive: true, allowsFractions: true }]);
      await wait();
      newWindow()!.querySelector('[role="option"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await wait();
      http.expectOne('/api/inventory/items/p1/uoms').flush([{ uomId: 'kg', nameAr: 'كجم', factor: 1, source: 'Stock' }]);
      await wait();
      type(control('الكمية', newWindow()!), '5');
      await wait();
    };

    it('writes the store, the date it is needed by and the items, confirms it, and shows it in its window', async () => {
      await fill();
      http.expectNone((r) => r.method !== 'GET'); // nothing is saved before a button is pressed
      inWindow('تأكيد الأمر').click();
      const header = http.expectOne((r) => r.method === 'POST' && r.url === ORDERS);
      expect(header.request.body).toEqual({ warehouseId: 'w1', supplierId: null, notes: null, requestedDeliveryDate: '2027-01-15' });
      header.flush({ id: 'made' });
      await wait();
      http.expectOne(`${ORDERS}/made/lines`).flush({ id: 'l1' });
      await wait();
      http.expectOne(`${ORDERS}/made/send`).flush(null);
      await wait();
      await answer();
      expect(newWindow()).toBeNull();
      expect(TestBed.inject(Router).url).toBe('/orders?open=made');
      http.expectOne(`${ORDERS}/made`);
    });
  });

  it('a row still says the order\'s number and the day it was written, whose store it goes to and where it came from', async () => {
    await open(KEEPER, { rows: [row('2', 'InProgress', { source: 'KitchenLine', createdAtUtc: '2026-12-24T23:30:00Z' })] });
    expect(words(rowOf('2'))).toContain('PO_2 · 25/12/2026');
    expect(words(rowOf('2'))).toContain('المخزن الرئيسي');
    expect(words(rowOf('2'))).toContain('بند إنتاج');
  });

  it('the chosen orders go to one file; who may not export reports is offered the PDF only', async () => {
    await open();
    for (const id of ['2', '3']) rowOf(id).querySelector<HTMLElement>('[role="checkbox"]')!.click();
    await wait();
    expect(words(el())).toContain('2 محدد');
    pageButton('تصدير')!.click();
    await wait();
    expect(pageButton('إكسل')).toBeUndefined();
    pageButton('بي دي إف')!.click();
    expect(http.expectOne({ method: 'POST', url: `${ORDERS}/export` }).request.body).toEqual({ ids: ['2', '3'], format: 'pdf' });
  });
});
