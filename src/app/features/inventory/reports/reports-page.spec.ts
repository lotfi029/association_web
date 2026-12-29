import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { delay } from 'rxjs/operators';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORD_WINDOW, RecordRef } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { shown } from '@util/shown.fixture';
import { INVENTORY_REPORTS } from './report-registry';
import { InventoryReportsPage } from './reports-page';

type Reply = Observable<HttpResponse<unknown>>;
const ok = (body: unknown, total: number): Reply => of(new HttpResponse({ body, headers: new HttpHeaders({ 'X-Total-Count': String(total) }) }));

/** The page over its registry, through the real router and HTTP client; only the wire is faked. */
describe('InventoryReportsPage', () => {
  let answer: (req: HttpRequest<unknown>) => Reply | null;
  let calls: HttpRequest<unknown>[];
  let denied: readonly string[];
  /** The one or few permissions the person holds; null: all but `denied`. */
  let only: readonly string[] | null;
  let opened: RecordRef[];
  let print: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    answer = () => null;
    calls = [];
    denied = [];
    only = null;
    opened = [];
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const handle = (req: HttpRequest<unknown>): Reply => {
      calls.push(req);
      if (req.url === '/api/inventory/warehouses/mine') return of(new HttpResponse({ body: { hasAll: false, canOperateAll: false, warehouses: [] } }));
      return answer(req) ?? NEVER;
    };
    const has = (p: string) => (only ? only.includes(p) : !denied.includes(p));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'reports', component: InventoryReportsPage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: RECORD_WINDOW, useValue: { open: (ref: RecordRef) => opened.push(ref) } },
        { provide: PermissionService, useValue: { has, hasAny: (list: readonly string[]) => list.some(has), employeeId: () => null } },
      ],
    });
  });
  afterEach(() => print.mockRestore());

  const open = async (query: string) => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/reports?m=inventory&${query}`, InventoryReportsPage);
    const el = harness.routeNativeElement!;
    const settle = async () => {
      await new Promise((r) => setTimeout(r, 5));
      harness.detectChanges();
    };
    await settle();
    const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
    return { harness, el, settle, button };
  };
  const address = () => TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams;

  it.each([
    ['issues-by-family', 'Inventory.Stock.View'],
    ['receipts-by-supplier', 'Inventory.Transactions.View'],
    ['stock-ledger', 'Inventory.Stock.View'],
    ['stock-balance', 'Inventory.Transactions.View'],
    ['lendings', 'Inventory.Stock.View'],
  ])('ticket 234: %s is refused in words to a holder of %s only, and nothing is asked for', async (report, held) => {
    only = [held];
    const { el } = await open(`r=${report}`);
    expect(el.textContent).toContain('هذا التقرير لمن يملك صلاحية عرضه.');
    expect(el.querySelector('[data-filter]')).toBeNull();
    expect(calls.map((c) => c.url)).toEqual([]);
  });

  it.each([
    ['stock-balance', 'Inventory.Stock.View', '/api/inventory/reports/stock-balance'],
    ['low-stock', 'Inventory.Stock.View', '/api/inventory/reports/low-stock'],
    ['stock-ledger', 'Inventory.Transactions.View', '/api/inventory/reports/stock-ledger'],
  ])('ticket 234: %s runs for a holder of %s only', async (report, held, url) => {
    only = [held];
    const { el } = await open(`r=${report}&pageSize=20`);
    expect(calls.map((c) => c.url)).toContain(url);
    expect(el.textContent).not.toContain('لمن يملك صلاحية عرضه');
  });

  describe('ticket 249: a reader the API sends no values to', () => {
    const titles = (el: HTMLElement) => [...el.querySelectorAll('thead th')].map((th) => th.textContent!.replace(/[↕↑↓]/, '').trim());
    const tiles = (el: HTMLElement) => el.querySelector('.rshell__metrics')?.textContent ?? '';
    const balance = (value: number | null) => ({ rows: [{ id: 'i1', code: null, nameAr: 'عدس', qty: 5, value, rate: value, minQty: null, belowMinimum: false }], totalCount: 1, totalValue: value });
    const move = { id: 'm1', postingDate: '2026-12-01', voucherNo: 'K-1', voucherType: 'KitchenUse', voucherTypeAr: 'استهلاك', itemNameAr: 'عدس', warehouseNameAr: 'مخزن', qty: 2, qtyAfter: 7 };
    const ledger = (value: number | null) => ({ rows: [{ ...move, incomingRate: value, valuationRate: value, valueDifference: value, valueAfter: value }], totalCount: 1, openingQty: 5, openingValue: value });
    const send = (value: number | null) => (req: HttpRequest<unknown>) => {
      if (req.url.endsWith('/stock-balance')) return ok(balance(value), 1);
      if (req.url.endsWith('/stock-ledger')) return ok(ledger(value), 1);
      if (req.url === '/api/inventory/retirement-requests') return ok([{ number: 'RTR-1', warehouseId: 'w1', reasonAr: 'تالف', disposalMethodAr: null, lines: 1, totalValue: value, requestedAtUtc: '2026-12-01T08:00:00Z', status: 'Pending', statusAr: 'قيد الانتظار' }], 1);
      return null;
    };

    const HELD = ['Inventory.Stock.View', 'Inventory.Transactions.View', 'Inventory.Lending.View', 'Inventory.Reports.Export'];
    const REPORTS: readonly (readonly [string, readonly string[], readonly string[]])[] = [
      ['stock-balance', ['الاسم', 'الرصيد', 'الوحدة', 'حد الطلب', 'تحت الحد'], ['متوسط التكلفة', 'القيمة']],
      ['stock-ledger', ['الحركة', 'التاريخ', 'الصنف', 'المخزن', 'الكمية', 'الرصيد بعدها'], ['التكلفة', 'تغير القيمة', 'القيمة بعدها']],
      ['retirements', ['المخزن', 'السبب', 'التصرف', 'البنود', 'تاريخ الطلب', 'الحالة'], ['القيمة']],
    ];

    it.each(REPORTS)('%s has its other columns and no column or figure of value', async (report, others) => {
      answer = send(null);
      only = HELD;
      const { el, settle } = await open(`r=${report}&pageSize=20&f.from=2026-12-01`);
      await settle();
      expect(titles(el)).toEqual(others);
      expect(tiles(el)).not.toContain('القيمة');
    });

    it.each(REPORTS)('%s keeps them for who holds Inventory.Reports.View', async (report, others, priced) => {
      answer = send(40);
      only = [...HELD, 'Inventory.Reports.View'];
      const { el, settle } = await open(`r=${report}&pageSize=20&f.from=2026-12-01`);
      await settle();
      expect(titles(el)).toHaveLength(others.length + priced.length);
      expect(titles(el).filter((title) => !others.includes(title))).toEqual(priced);
      expect(el.querySelector('tbody')!.textContent).toContain('40.00 ج.م.');
    });

    it('a saved address that sorts by a value is not sent on', async () => {
      answer = send(null);
      only = ['Inventory.Stock.View'];
      await open('r=stock-balance&pageSize=20&sort=value');
      expect(calls.filter((c) => c.url.endsWith('/stock-balance')).map((c) => c.params.get('sort'))).toEqual([null]);
    });
  });

  it('every report opens with exactly its own filters in the row, required first', async () => {
    const { harness, el, settle } = await open('r=stock-balance');
    for (const report of INVENTORY_REPORTS) {
      await harness.navigateByUrl(`/reports?m=inventory&r=${report.key}`);
      await settle();
      const wanted = [...report.filters.filter((f) => f.required), ...report.filters.filter((f) => !f.required)];
      const shown = [...el.querySelectorAll('[data-filter]')];
      expect(shown.map((f) => f.getAttribute('data-filter')), report.key).toEqual(wanted.map((f) => f.param));
      expect(shown.map((f) => f.querySelector('label')!.textContent!.trim()), report.key).toEqual(wanted.map((f) => f.label));
    }
  });

  it('a tick is written to the address and sent, from page 1; clearing the filters takes it back', async () => {
    answer = (req) => (req.url.endsWith('/stock-balance') ? of(new HttpResponse({ body: { rows: [], totalCount: 0, totalValue: 0 } })) : null);
    const { el, settle, button } = await open('r=stock-balance&page=3');
    el.querySelector<HTMLInputElement>('[data-filter="belowMinimum"] input')!.click();
    await settle();
    expect(address()).toEqual({ m: 'inventory', r: 'stock-balance', 'f.belowMinimum': 'true' });
    expect(calls.at(-1)!.params.get('belowMinimum')).toBe('true');
    expect(el.querySelector('[data-testid="report-no-match"]')).not.toBeNull();
    button('مسح التصفية').click();
    await settle();
    expect(address()).toEqual({ m: 'inventory', r: 'stock-balance' });
    expect(el.querySelector('[data-testid="report-no-match"]')).toBeNull();
  });

  describe('rows per page', () => {
    const ledger = (total: number) => (req: HttpRequest<unknown>) => {
      if (!req.url.endsWith('/low-stock')) return null;
      const [page, size] = [Number(req.params.get('page')), Number(req.params.get('pageSize'))];
      const all = Array.from({ length: total }, (_, i) => ({ itemId: `i${i}`, itemCode: null, itemNameAr: `صنف ${i + 1}`, warehouseNameAr: 'مخزن', qty: 1, minQty: 2, shortfall: 1 }));
      return ok(all.slice(page * size, page * size + size), total);
    };
    const asked = () => calls.filter((c) => c.url.endsWith('/low-stock')).map((c) => `${c.params.get('page')}/${c.params.get('pageSize')}`);
    const line = (el: HTMLElement) => el.querySelector('[data-testid="list-pager"] [role="status"]')?.textContent;

    it('opens with the rows the window holds, asked for once; a pick and a page are in the address', async () => {
      answer = ledger(130);
      const { el, settle, button } = await open('r=low-stock');
      await settle();
      const held = el.querySelectorAll('tbody tr').length;
      expect(held).toBeGreaterThanOrEqual(5);
      expect(asked()).toEqual([`0/${held}`]);
      expect(line(el)).toBe(`يظهر 1 إلى ${held} من 130`);
      expect(button('السابق').disabled).toBe(true);
      expect(address()).toEqual({ m: 'inventory', r: 'low-stock' });

      button('100').click();
      await settle();
      await settle();
      expect(address()).toMatchObject({ pageSize: '100' });
      button('التالي').click();
      await settle();
      await settle();
      expect(address()).toMatchObject({ page: '2', pageSize: '100' });
      expect(line(el)).toBe('يظهر 101 إلى 130 من 130');
      expect(button('التالي').disabled).toBe(true);
      expect(asked().slice(1)).toEqual(['0/100', '1/100']);
    });

    it('offers 500, but 200 where the endpoint refuses more, also for an address that names more', async () => {
      answer = (req) => ledger(130)(req) ?? ok([{ number: '1', openUnitCount: 1, unitCount: 1, daysOut: null }], 1);
      const { harness, el, settle } = await open('r=lending-by-donor');
      const largest = async (r: string) => {
        await harness.navigateByUrl(`/reports?m=inventory&r=${r}&pageSize=900`);
        await settle();
        await settle();
        return [...el.querySelectorAll('[data-testid="list-pager"] [role="group"] button')].at(-1)!.textContent!.trim();
      };
      expect(await largest('low-stock')).toBe('500');
      expect(await largest('lendings')).toBe('200');
      expect(await largest('retirements')).toBe('200');
      const sent = calls.filter((c) => ['/api/inventory/lendings', '/api/inventory/retirement-requests'].includes(c.url));
      expect(sent.map((c) => c.params.get('pageSize'))).toEqual(['200', '200']);
    });

    it('a report that does not page shows every row and no rows-per-page control', async () => {
      answer = (req) => (req.url.endsWith('/utilisation') ? of(new HttpResponse({ body: Array.from({ length: 130 }, () => ({ productNameAr: 'سرير' })) })) : null);
      const { el, settle } = await open('r=lending-utilisation');
      await settle();
      expect(el.querySelectorAll('tbody tr').length).toBe(130);
      expect(el.querySelector('[data-testid="list-pager"]')).toBeNull();
    });
  });

  it('ticket 250: calls the level «حد الطلب» everywhere, in the list of the reports and in each report', () => {
    const said = INVENTORY_REPORTS.flatMap((r) => [r.label, r.description, ...r.columns.map((c) => c.label), ...r.filters.map((f) => f.label)]);
    expect(said.filter((words) => words.includes('الحد الأدنى'))).toEqual([]);
    expect(said).toContain('أصناف تحت حد الطلب');
  });

  describe('the columns', () => {
    const titles = (el: HTMLElement) => [...el.querySelectorAll('th')].map((h) => h.textContent!.replace(/[↕↑↓]/, '').trim());
    const first = (el: HTMLElement) => [...el.querySelectorAll('tbody td:first-child')].map((c) => c.textContent!.trim());
    const body = (rows: unknown) => of(new HttpResponse({ body: rows }));

    it('a report that is not paged sorts by any title, and says so in the address', async () => {
      const donors = [{ supplierNameAr: 'ب', units: 9 }, { supplierNameAr: 'أ', units: 100 }, { supplierNameAr: null, units: 20 }];
      answer = (req) => (req.url.endsWith('/by-donor') ? body(donors) : null);
      const { el, settle } = await open('r=lending-by-donor');
      await settle();
      const press = async (label: string) => {
        [...el.querySelectorAll<HTMLElement>('th .ams-sort')].find((b) => b.textContent!.includes(label))!.click();
        await settle();
      };
      await press('الأجهزة');
      expect(first(el)).toEqual(['ب', 'غير منسوب', 'أ']);
      expect(address()).toEqual({ m: 'inventory', r: 'lending-by-donor', sort: 'units' });
      await press('الأجهزة');
      expect(first(el)).toEqual(['أ', 'غير منسوب', 'ب']);
      expect(address()['sort']).toBe('-units');
      expect(calls.filter((c) => c.url.endsWith('/by-donor')).length).toBe(1);
    });

    /** The titles that can be pressed. */
    const sorting = (el: HTMLElement) => [...el.querySelectorAll('th .ams-sort')].map((b) => b.textContent!.replace(/[↕↑↓]/, '').trim());

    it('a paged report asks the server for the order of a pressed title, from page 1, and shows the rows as they come', async () => {
      // The figures are not in order: rows sorted again here would show.
      const served: Record<string, readonly string[]> = { '': ['عدس', 'أرز', 'سكر'], qty: ['سكر', 'عدس', 'أرز'], '-qty': ['أرز', 'سكر', 'عدس'] };
      const qty: Record<string, number> = { عدس: 9, أرز: 1, سكر: 5 };
      answer = (req) =>
        req.url.endsWith('/low-stock')
          ? ok(served[req.params.get('sort') ?? ''].map((itemNameAr) => ({ itemCode: null, itemNameAr, warehouseNameAr: 'مخزن', qty: qty[itemNameAr], minQty: 10, shortfall: 1 })), 60)
          : null;
      const { el, settle } = await open('r=low-stock&page=2&pageSize=20');
      await settle();
      expect(sorting(el)).toEqual(['الصنف', 'المخزن', 'الرصيد', 'حد الطلب', 'العجز', 'الحالة']);
      expect(first(el)).toEqual(served['']);
      const press = async () => {
        [...el.querySelectorAll<HTMLElement>('th .ams-sort')].find((b) => b.textContent!.includes('الرصيد'))!.click();
        await settle();
        await settle();
      };
      await press();
      expect(address()).toEqual({ m: 'inventory', r: 'low-stock', pageSize: '20', sort: 'qty' });
      expect(first(el)).toEqual(served['qty']);
      await press();
      expect(address()['sort']).toBe('-qty');
      expect(first(el)).toEqual(served['-qty']);
      const asked = calls.filter((c) => c.url.endsWith('/low-stock')).map((c) => `${c.params.get('page')} ${c.params.get('sort')}`);
      expect(asked).toEqual(['1 null', '0 qty', '0 -qty']);
    });

    it('the ledger sorts by its date only: each row carries the balance after it', async () => {
      const row = { postingDate: '2026-12-01', voucherNo: 'PR-7', voucherType: 'KitchenUse', voucherTypeAr: 'استهلاك', itemNameAr: 'عدس', warehouseNameAr: 'مخزن', qty: 1 };
      answer = (req) => (req.url.endsWith('/stock-ledger') ? body({ rows: [row], totalCount: 1, openingQty: null, openingValue: null }) : null);
      const { harness, el, settle } = await open('r=stock-ledger&sort=-date');
      await settle();
      expect(sorting(el)).toEqual(['التاريخ']);
      await harness.navigateByUrl('/reports?m=inventory&r=stock-ledger&sort=qty');
      await settle();
      expect(calls.filter((c) => c.url.endsWith('/stock-ledger')).map((c) => c.params.get('sort'))).toEqual(['-date', null]);
    });

    it('the family of a lending sorts for who may read the families; for another its title is plain and its sort is not sent', async () => {
      answer = (req) => (req.url === '/api/inventory/lendings' ? ok([{ number: 'ع-1', familyId: 'f1', periodTypeAr: 'شهر', statusAr: 'مفتوحة', openUnitCount: 1, unitCount: 1, daysOut: 3 }], 1) : ok([], 0));
      const sent = () => calls.filter((c) => c.url === '/api/inventory/lendings').map((c) => c.params.get('sort'));
      denied = [BeneficiariesPermissions.Beneficiaries.View];
      const { harness, el, settle } = await open('r=lendings&sort=family');
      await settle();
      expect(titles(el)).toContain('المستفيد');
      expect(sorting(el)).toEqual(['تاريخ الإعارة', 'المدة', 'الإرجاع المتوقع', 'الانتهاء الفعلي', 'الأيام', 'الأجهزة', 'الحالة']);
      expect(sent()).toEqual([null]);
      denied = [];
      await harness.navigateByUrl('/reports?m=inventory&r=retirements');
      await harness.navigateByUrl('/reports?m=inventory&r=lendings&sort=family');
      await settle();
      await settle();
      expect(sorting(el)[0]).toBe('المستفيد');
      expect(sent().at(-1)).toBe('family');
    });

    it('low stock says in a pill whether the item ran out or is only under its minimum', async () => {
      const row = { itemCode: null, itemNameAr: 'عدس', warehouseNameAr: 'مخزن', qty: 1, minQty: 2, shortfall: 1 };
      answer = (req) => (req.url.endsWith('/low-stock') ? ok([row, { ...row, qty: 0 }, { ...row, qty: -1 }], 3) : null);
      const { el, settle } = await open('r=low-stock');
      await settle();
      const pills = [...el.querySelectorAll('tbody tr .ams-pill')].map((p) => [p.textContent!.trim(), p.classList.contains('ams-pill--danger')]);
      expect(pills).toEqual([['تحت الحد', false], ['نفد', true], ['نفد', true]]);
    });

    it('the ledger starts with the movement, its number under it; a stock document opens, another movement does not', async () => {
      const row = { postingDate: '2026-12-01', voucherId: 'v1', voucherNo: 'PR-7', voucherType: 'PurchaseReceipt', voucherTypeAr: 'استلام', itemCode: 'A-1', itemNameAr: 'عدس', warehouseNameAr: 'مخزن', qty: 1, isReversal: false };
      const rows = [row, { ...row, voucherId: 'v2', voucherNo: 'K-1', voucherType: 'KitchenUse', voucherTypeAr: 'استهلاك مطبخ' }];
      answer = (req) => (req.url.endsWith('/stock-ledger') ? body({ rows, totalCount: 2, openingQty: null, openingValue: null }) : null);
      const { el, settle } = await open('r=stock-ledger');
      await settle();
      expect(titles(el).slice(0, 3)).toEqual(['الحركة', 'التاريخ', 'الصنف']);
      const [doc, other] = el.querySelectorAll('tbody tr');
      expect(doc.querySelector('td .ams-name__code')!.textContent).toBe('PR-7');
      doc.querySelector<HTMLElement>('td .ams-name .ams-opener')!.click();
      expect(opened).toEqual([{ kind: 'document', id: 'v1', tab: 'pr' }]);
      expect(other.querySelector('button')).toBeNull();
    });

    it('a name is plain text for a caller who may not open its record', async () => {
      const rows = [{ supplierId: 's1', supplierNameAr: 'مورد', kind: 'Purchase', kindAr: 'شراء', documents: 1, qty: 1, value: 1 }];
      answer = (req) => (req.url.endsWith('/receipts-by-supplier') ? ok(rows, 1) : null);
      const { el, settle, harness } = await open('r=receipts-by-supplier');
      await settle();
      el.querySelector<HTMLElement>('tbody .ams-name .ams-opener')!.click();
      expect(opened).toEqual([{ kind: 'supplier', id: 's1' }]);
      denied = [SuppliersPermissions.Suppliers.View];
      await harness.navigateByUrl('/reports?m=inventory&r=low-stock');
      await harness.navigateByUrl('/reports?m=inventory&r=receipts-by-supplier');
      await settle();
      await settle();
      expect(first(el)).toEqual(['مورد']);
      expect(el.querySelector('tbody button')).toBeNull();
    });

    it('a lending has its number under the name and its state in a pill; the exported file keeps its own number column', async () => {
      const lending = { number: 'ع-1', familyId: 'f1', periodTypeAr: 'شهر', status: 'Active', statusAr: 'مفتوحة', isOverdue: true, openUnitCount: 1, unitCount: 1, daysOut: 3 };
      answer = (req) => (req.url === '/api/inventory/lendings' ? ok(Number(req.params.get('page')) ? [] : [lending], 1) : ok([], 0));
      const { el, settle, button } = await open('r=lendings');
      await settle();
      expect(titles(el).slice(0, 2)).toEqual(['المستفيد', 'تاريخ الإعارة']);
      expect(el.querySelector('tbody .ams-name__code')!.textContent).toBe('ع-1');
      expect(el.querySelector('tbody ams-pill .ams-pill--danger')!.textContent!.trim()).toBe('مفتوحة · متأخرة');
      const files: Blob[] = [];
      const real = [URL.createObjectURL, URL.revokeObjectURL] as const;
      URL.createObjectURL = (b: Blob | MediaSource) => (files.push(b as Blob), 'blob:x');
      URL.revokeObjectURL = () => undefined;
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
      try {
        button('تصدير CSV').click();
        await vi.waitFor(() => expect(files.length).toBe(1));
        const [head, line] = (await files[0].text()).replace(/^\uFEFF/, '').split(/\r?\n/);
        expect(head.replaceAll('"', '').split(',').slice(0, 3)).toEqual(['رقم الإعارة', 'المستفيد', 'تاريخ الإعارة']);
        expect(line.replaceAll('"', '').split(',')[0]).toBe('ع-1');
      } finally {
        click.mockRestore();
        [URL.createObjectURL, URL.revokeObjectURL] = real;
      }
    });
  });

  describe('a sorted report on paper and in a file', () => {
    const real = [URL.createObjectURL, URL.revokeObjectURL] as const;
    let files: Blob[];
    let click: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      files = [];
      URL.createObjectURL = (b: Blob | MediaSource) => (files.push(b as Blob), 'blob:x');
      URL.revokeObjectURL = () => undefined;
      click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    });
    afterEach(() => {
      click.mockRestore();
      [URL.createObjectURL, URL.revokeObjectURL] = real;
    });
    /** `total` rows, each good for the three reports below; a file for a `format`. */
    const report = (url: string, total: number) => (req: HttpRequest<unknown>): Reply => {
      if (req.url === '/api/exports/xlsx' || req.params.has('format')) return of(new HttpResponse({ body: new Blob(['x']) }));
      if (req.url !== url) return ok([], 0);
      const [page, size] = [Number(req.params.get('page')), Number(req.params.get('pageSize'))];
      const all = Array.from({ length: total }, (_, i) => ({ number: `ع-${i + 1}`, itemNameAr: 'عدس', warehouseNameAr: 'مخزن', qty: 1, minQty: 2, shortfall: 1, reasonAr: 'تلف', statusAr: 'مفتوحة', daysOut: null, lines: 1, totalValue: 1 }));
      return ok(all.slice(page * size, page * size + size), total);
    };

    // The first file is the server's own; the two others are built here from the pages.
    it.each([
      ['low-stock', '/api/inventory/reports/low-stock', '-shortfall'],
      ['lendings', '/api/inventory/lendings', '-lentOn'],
      ['retirements', '/api/inventory/retirement-requests', 'value'],
    ])('%s: the CSV, the Excel sheet and the paper ask for the sort of the screen', async (key, url, sort) => {
      answer = report(url, 25);
      const { settle, button } = await open(`r=${key}&sort=${sort}`);
      await settle();
      const sorts = async (action: string, done: () => void) => {
        const before = calls.length;
        button(action).click();
        await vi.waitFor(done);
        await settle();
        return [...new Set(calls.slice(before).filter((c) => c.url === url).map((c) => c.params.get('sort')))];
      };
      expect(await sorts('تصدير CSV', () => expect(files.length).toBe(1))).toEqual([sort]);
      expect(await sorts('تصدير Excel', () => expect(files.length).toBe(2))).toEqual([sort]);
      expect(await sorts('طباعة', () => expect(print).toHaveBeenCalled())).toEqual([sort]);
    });

    it('a title pressed while a file is built from the pages does not mix two orders in it', async () => {
      const lendings = report('/api/inventory/lendings', 250);
      const exported = () => calls.filter((c) => c.url === '/api/inventory/lendings' && c.params.get('pageSize') === '200');
      answer = (req) => (req.params.get('pageSize') === '200' ? lendings(req)!.pipe(delay(40)) : lendings(req));
      const { el, settle, button } = await open('r=lendings&sort=lentOn');
      await settle();
      button('تصدير CSV').click();
      await vi.waitFor(() => expect(exported().length).toBe(1));
      [...el.querySelectorAll<HTMLElement>('th .ams-sort')].find((b) => b.textContent!.includes('تاريخ الإعارة'))!.click();
      await settle();
      expect(address()['sort']).toBe('-lentOn');
      await vi.waitFor(() => expect(files.length).toBe(1));
      expect(exported().map((c) => `${c.params.get('page')} ${c.params.get('sort')}`)).toEqual(['0 lentOn', '1 lentOn']);
    });
  });

  it('prints every row with its name, though the names of the other pages were never asked for', async () => {
    denied = [BeneficiariesPermissions.Beneficiaries.View];
    const total = 230;
    answer = (req) => {
      if (req.url === '/api/inventory/lendings') {
        const [page, size] = [Number(req.params.get('page')), Number(req.params.get('pageSize'))];
        const all = Array.from({ length: total }, (_, i) => ({ number: `ع-${i + 1}`, familyId: `guid-${i + 1}`, periodTypeAr: 'شهر', statusAr: 'مفتوحة', openUnitCount: 1, unitCount: 1, daysOut: null }));
        return ok(all.slice(page * size, page * size + size), total);
      }
      if (req.url.includes('beneficiaries')) {
        const ids = req.params.getAll('ids') ?? [];
        return ok(ids.map((id) => ({ id, number: id, fullNameAr: `أسرة ${id.slice(5)}`, isActive: true })), ids.length).pipe(delay(30));
      }
      return ok([], 0); // the other reference lists
    };
    const { el, button } = await open('r=lendings');
    await shown(el, () => button('طباعة')?.disabled === false);
    // Awaited itself: drawing this many rows takes longer than `vi.waitFor` allows on a busy machine.
    const printed = new Promise<string[]>((resolve) => {
      print.mockImplementation(() => resolve([...el.querySelectorAll('tbody tr td:first-child .ams-name__text')].map((c) => c.textContent!.trim())));
    });
    button('طباعة').click();
    expect(await printed).toEqual(Array.from({ length: total }, (_, i) => `أسرة ${i + 1}`));
    const pages = calls.filter((c) => c.url === '/api/inventory/lendings' && c.params.get('pageSize') === '200');
    expect(pages.map((c) => c.params.get('page'))).toEqual(['0', '1']);
  });

  describe('names that do not come while a print is prepared', () => {
    const busy = () => throwError(() => new HttpErrorResponse({ status: 503, error: { title: 'Lookups.Busy', status: 503, detail: 'الأسماء غير متاحة الآن.' } }));
    /** 25 lendings of 25 families; `names` answers their lookup. */
    const lendings = (names: (req: HttpRequest<unknown>) => Reply) => (req: HttpRequest<unknown>) => {
      if (req.url === '/api/inventory/lendings') {
        const [page, size] = [Number(req.params.get('page')), Number(req.params.get('pageSize'))];
        const all = Array.from({ length: 25 }, (_, i) => ({ number: `ع-${i + 1}`, familyId: `guid-${i + 1}`, periodTypeAr: 'شهر', statusAr: 'مفتوحة', openUnitCount: 1, unitCount: 1, daysOut: null }));
        return ok(all.slice(page * size, page * size + size), 25);
      }
      return req.url.includes('beneficiaries') || req.url === '/api/families' ? names(req) : ok([], 0);
    };
    const family = (id: string) => ({ id, number: id, fullNameAr: `أسرة ${id.slice(5)}`, isActive: true, familyNumber: id, nameAr: `أسرة ${id.slice(5)}`, status: 'Active' });

    it('a failed lookup shows the server\'s message and prints nothing', async () => {
      denied = [BeneficiariesPermissions.Beneficiaries.View];
      answer = lendings(busy);
      const { el, settle, button } = await open('r=lendings');
      button('طباعة').click();
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('[data-testid="report-print-error"]')!.textContent).toBe('الأسماء غير متاحة الآن.');
      });
      expect(print).not.toHaveBeenCalled();
    });

    it('a whole list that failed on screen is asked for again: names on paper once it answers, else no paper', async () => {
      let reply: () => Reply = busy;
      answer = lendings(() => reply());
      const { el, settle, button } = await open('r=lendings');
      button('طباعة').click();
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('[data-testid="report-print-error"]')).not.toBeNull();
      });
      expect(print).not.toHaveBeenCalled();
      reply = () => ok(Array.from({ length: 25 }, (_, i) => family(`guid-${i + 1}`)), 25);
      let last = '';
      print.mockImplementation(() => void (last = el.querySelector('tbody tr:last-child .ams-name__text')!.textContent!.trim()));
      button('طباعة').click();
      await vi.waitFor(async () => {
        await settle();
        expect(print).toHaveBeenCalled();
      });
      expect(last).toBe('أسرة 25');
    });

    it('an id the server does not know prints as «—»', async () => {
      denied = [BeneficiariesPermissions.Beneficiaries.View];
      answer = lendings((req) => ok((req.params.getAll('ids') ?? []).filter((id) => id !== 'guid-25').map(family), 0));
      const { el, settle, button } = await open('r=lendings');
      let onPaper: string[] = [];
      print.mockImplementation(() => void (onPaper = [...el.querySelectorAll('tbody tr td:first-child .ams-name__text')].map((c) => c.textContent!.trim())));
      button('طباعة').click();
      await vi.waitFor(async () => {
        await settle();
        expect(print).toHaveBeenCalled();
      });
      expect(onPaper.slice(-2)).toEqual(['أسرة 24', '—']);
    });
  });
});
