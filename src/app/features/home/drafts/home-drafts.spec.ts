import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { HomeDrafts } from './home-drafts';

const ME = 'me';
const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();

const URLS = {
  documents: '/api/inventory/documents',
  transactions: '/api/finance/transactions',
  entries: '/api/finance/entries',
  lines: '/api/kitchen/production-lines',
} as const;
type Kind = keyof typeof URLS;
const VIEWS: Readonly<Record<Kind, string>> = {
  documents: 'Inventory.StockEntries.View',
  transactions: 'Finance.Transactions.View',
  entries: 'Finance.Entries.View',
  lines: 'Kitchen.Production.View',
};

const doc = (over: object = {}) => ({
  id: 'd1', number: 'SI-2026-0001', docType: 'StockIssue', status: 'Draft', postingDate: '2026-12-01', sourceWarehouseId: 'w1', targetWarehouseId: null,
  supplierId: null, issueTo: 'Internal', familyId: null, isReturn: false, receiptKind: null, reason: 'نظافة المقر', createdByEmployeeId: ME, createdAtUtc: '2026-12-20T09:00:00Z', ...over,
});

const transaction = (over: object = {}) => ({
  id: 't1', number: 'EXP-2026-0007', type: 'Expense', status: 'Draft', date: '2026-12-02', notes: 'كهرباء المقر', counterpartyNameAr: null,
  isSystemGenerated: false, createdBy: ME, createdAtUtc: '2026-12-21T09:00:00Z', ...over,
});
const entry = (over: object = {}) => ({
  id: 'e1', number: 'ENT-2026-0003', template: 'Bill', status: 'Draft', date: '2026-12-22', description: 'فاتورة صيانة', isSystemGenerated: false, createdBy: ME, ...over,
});
const line = (over: object = {}) => ({
  id: 'l1', number: 'PL-2026-0009', status: 'Draft', plannedDate: '2026-12-23', displayNameAr: null, nameAr: null, mealNameAr: 'أرز بالدجاج', createdByEmployeeId: ME, ...over,
});

describe('HomeDrafts', () => {
  let fixture: ComponentFixture<HomeDrafts>;
  let http: HttpTestingController;
  let asked: string[];
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const links = (): HTMLAnchorElement[] => [...el().querySelectorAll('a')];
  const settle = async (): Promise<void> => {
    await new Promise((done) => setTimeout(done));
    fixture.detectChanges();
  };

  let namesReadable: boolean;
  beforeEach(() => (namesReadable = true));

  async function show(...kinds: Kind[]): Promise<void> {
    asked = [];
    const held = kinds.map((k) => VIEWS[k]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), employeeId: () => ME } },
        {
          provide: ReferenceStore,
          useValue: {
            suppliers: () => new Map([['s1', { nameAr: 'شركة النور' }]]),
            beneficiaries: () => new Map([['f1', { fullNameAr: 'أسرة أحمد سيد' }]]),
            warehouses: () => new Map([['w1', { nameAr: 'المخزن الرئيسي' }], ['w2', { nameAr: 'مخزن الفرع' }]]),
            canLookupSuppliers: () => namesReadable,
            canNameBeneficiaries: () => namesReadable,
            canNameWarehouses: () => namesReadable,
            resolveSuppliers: (ids: readonly string[]) => asked.push(...ids),
            resolveBeneficiaries: (ids: readonly string[]) => asked.push(...ids),
            resolveWarehouses: (ids: readonly string[]) => asked.push(...ids),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(HomeDrafts);
    fixture.detectChanges();
    await settle();
  }

  const answer = async (kind: Kind, rows: readonly object[], total = rows.length): Promise<void> => {
    const req = http.expectOne((r) => r.url === URLS[kind]);
    expect(req.request.params.get('status')).toBe('Draft');
    if (kind === 'transactions') req.flush({ items: rows, totalCount: total, page: 1, pageSize: 200 });
    else req.flush(rows, { headers: { 'X-Total-Count': String(total) } });
    await settle();
  };

  it('lists my own draft under «أكمل ما بدأته», and nobody else\'s', async () => {
    await show('documents');
    await answer('documents', [doc(), doc({ id: 'd2', number: 'SI-2026-0002', createdByEmployeeId: 'other' })]);
    expect(text(el().querySelector('h2'))).toBe('أكمل ما بدأته');
    expect(links()).toHaveLength(1);
    expect(text(links()[0])).toContain('SI-2026-0001');
    expect(links()[0].getAttribute('href')).toBe('/inventory/documents/d1');
  });

  it('names each kind of document with its number and date, and opens it', async () => {
    await show('documents', 'transactions', 'entries', 'lines');
    await answer('documents', [doc()]);
    expect(text(links()[0])).toBe('صرف لاستخدام داخلي: نظافة المقر SI-2026-0001 · 20/12/2026');
    await answer('transactions', [transaction()]);
    expect(text(links()[0])).toBe('مصروف: كهرباء المقر EXP-2026-0007 · 21/12/2026');
    expect(links()[0].getAttribute('href')).toBe('/finance/transactions?tab=register&open=t1');
    await answer('entries', [entry()]);
    expect(text(links()[0])).toBe('تسوية مالية: فاتورة صيانة ENT-2026-0003 · 22/12/2026');
    expect(links()[0].getAttribute('href')).toBe('/finance/transactions?tab=entries&open=e1');
    await answer('lines', [line()]);
    expect(text(links()[0])).toBe('بند إنتاج: أرز بالدجاج PL-2026-0009 · 23/12/2026');
    expect(links()[0].getAttribute('href')).toBe('/kitchen/lines/l1');
  });

  it('says who or where a stock document is for, and «—» for a name that is not in yet', async () => {
    await show('documents');
    const at = (minute: number) => ({ id: `d${minute}`, reason: null, createdAtUtc: `2026-12-20T09:${60 - minute}:00Z` });
    const expected: readonly [object, string][] = [
      [{ issueTo: 'Family', familyId: 'f1' }, 'صرف إلى أسرة أحمد سيد'],
      [{ issueTo: 'Family', familyId: 'unknown' }, 'صرف إلى —'],
      [{ issueTo: 'Sponsor', supplierId: 's1' }, 'صرف لكفيل: شركة النور'],
      [{ issueTo: 'Kitchen' }, 'صرف للمطبخ'],
      [{ issueTo: 'Family', familyId: 'f1', isReturn: true }, 'مرتجع صرف من أسرة أحمد سيد'],
      [{ docType: 'PurchaseReceipt', receiptKind: 'Purchase', supplierId: 's1' }, 'استلام مشتريات: شركة النور'],
      [{ docType: 'PurchaseReceipt', receiptKind: 'Donation' }, 'استلام تبرع عيني'],
      [{ docType: 'PurchaseReceipt', supplierId: 's1', isReturn: true }, 'مرتجع للمورد: شركة النور'],
      [{ docType: 'StockTransfer', targetWarehouseId: 'w2' }, 'تحويل أصناف إلى مخزن الفرع'],
      [{ docType: 'StockAdjustment', targetWarehouseId: 'w1', reason: 'جرد دوري' }, 'تسوية مخزون: جرد دوري'],
      [{ docType: 'OpeningBalance', targetWarehouseId: 'w1' }, 'رصيد أول المدة: المخزن الرئيسي'],
    ];
    await answer('documents', expected.map(([over], i) => doc({ ...at(i + 1), ...over })));
    el().querySelector('button')?.click();
    await settle();
    expect(links().map((a) => text(a.querySelector('b')))).toEqual(expected.map(([, title]) => title));
  });

  it('leaves out a name the person has no way to read', async () => {
    namesReadable = false;
    await show('documents');
    await answer('documents', [
      doc({ id: 'd3', issueTo: 'Family', familyId: 'x', createdAtUtc: '2026-12-20T09:03:00Z' }),
      doc({ id: 'd2', docType: 'StockTransfer', targetWarehouseId: 'x', createdAtUtc: '2026-12-20T09:02:00Z' }),
      doc({ id: 'd1', docType: 'PurchaseReceipt', supplierId: 'x', createdAtUtc: '2026-12-20T09:01:00Z' }),
    ]);
    expect(links().map((a) => text(a.querySelector('b')))).toEqual(['صرف لأسرة', 'تحويل أصناف', 'استلام مشتريات']);
  });

  it('asks by id for the family and the target warehouse of the drafts on screen', async () => {
    await show('documents');
    await answer('documents', [doc({ id: 'd2', issueTo: 'Family', familyId: 'f9' }), doc({ docType: 'StockTransfer', targetWarehouseId: 'w9' })]);
    expect(new Set(asked)).toEqual(new Set(['f9', 'w9']));
  });

  it('shows the newest three across the kinds, and opens the rest below them', async () => {
    await show('documents', 'transactions', 'entries');
    await answer('documents', [
      doc({ id: 'old', createdAtUtc: '2026-12-01T09:00:00Z' }),
      doc({ id: 'morning', createdAtUtc: '2026-12-22T07:00:00Z' }),
      // Past midnight in Cairo: the 23rd.
      doc({ id: 'night', createdAtUtc: '2026-12-22T22:30:00Z' }),
    ]);
    await answer('transactions', [transaction({ id: 'noon', createdAtUtc: '2026-12-22T10:00:00Z' })]);
    await answer('entries', [entry({ id: 'day', date: '2026-12-22' })]);
    const ids = () => links().map((a) => a.getAttribute('data-draft-id'));
    expect(ids()).toEqual(['night', 'noon', 'morning']);
    const more = el().querySelector('button')!;
    expect(text(more)).toBe('عرض الباقي (2)');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    more.click();
    await settle();
    expect(ids()).toEqual(['night', 'noon', 'morning', 'day', 'old']);
    expect(text(more)).toBe('إخفاء الباقي');
    expect(more.getAttribute('aria-expanded')).toBe('true');
    more.click();
    await settle();
    expect(ids()).toHaveLength(3);
  });

  it('keeps what loaded when a kind fails, says so, and asks again only for that kind', async () => {
    await show('documents', 'transactions');
    http.expectOne((r) => r.url === URLS.documents).flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect(text(el().querySelector('[role="alert"] strong'))).toBe('تعذّر تحميل بعض مسوداتك.');
    await answer('transactions', [transaction()]);
    expect(links()).toHaveLength(1);
    el().querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')!.click();
    await settle();
    http.expectNone((r) => r.url === URLS.transactions);
    await answer('documents', [doc()]);
    expect(links()).toHaveLength(2);
    expect(el().querySelector('[role="alert"]')).toBeNull();
  });

  it('shows what loaded while a slow kind is still on its way', async () => {
    await show('documents', 'lines');
    await answer('lines', [line()]);
    expect(links()).toHaveLength(1);
    http.expectOne((r) => r.url === URLS.documents);
  });

  it('is not there when I have no draft', async () => {
    await show('documents', 'lines');
    expect(text(el())).toBe('');
    await answer('documents', [doc({ createdByEmployeeId: 'other' })]);
    await answer('lines', []);
    expect(text(el())).toBe('');
  });

  it('asks only for the kinds I may open', async () => {
    await show('entries');
    await answer('entries', [entry()]);
    http.verify();
    expect(links()).toHaveLength(1);
  });

  it('leaves out what the system made in my name', async () => {
    await show('transactions', 'entries');
    await answer('transactions', [transaction({ isSystemGenerated: true })]);
    await answer('entries', [entry({ isSystemGenerated: true })]);
    expect(links()).toHaveLength(0);
  });

  it('finds my draft behind a full page of other people\'s', async () => {
    await show('documents');
    await answer('documents', Array.from({ length: 200 }, (_, i) => doc({ id: `o${i}`, createdByEmployeeId: 'other' })), 201);
    await answer('documents', [doc()], 201);
    expect(links().map((a) => a.getAttribute('data-draft-id'))).toEqual(['d1']);
  });

  it('asks for the suppliers of the drafts on screen only', async () => {
    await show('documents');
    await answer('documents', [1, 2, 3, 4].map((n) => doc({ id: `d${n}`, docType: 'PurchaseReceipt', supplierId: `s${n}`, createdAtUtc: `2026-12-2${n}T09:00:00Z` })));
    expect([...new Set(asked)]).toEqual(['s4', 's3', 's2']);
    el().querySelector<HTMLButtonElement>('[data-testid="home-drafts-more"]')!.click();
    await settle();
    expect(asked).toContain('s1');
  });
});
