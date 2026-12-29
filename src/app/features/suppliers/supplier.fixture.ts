import { HttpBackend, HttpErrorResponse, HttpHeaders, type HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import type { Provider } from '@angular/core';
import { type Observable, of, throwError } from 'rxjs';
import { RECORD_WINDOW } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import type { SupplierProductItem, SupplierSummary } from '@data/suppliers/models/supplier.model';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

/** The records of the suppliers specs, behind the app's real stores and HTTP client: only the wire is faked. */
type Reply = Observable<HttpResponse<unknown>>;
/** A copy, as the wire gives: a later write never changes what was answered before. */
export const ok = (body: unknown, total?: number): Reply =>
  of(new HttpResponse({ body: structuredClone(body), headers: total === undefined ? new HttpHeaders() : new HttpHeaders({ 'X-Total-Count': String(total) }) }));
export const refuse = (status: number, title: string, detail: string, errors?: Readonly<Record<string, readonly string[]>>): Reply =>
  throwError(() => new HttpErrorResponse({ status, error: { title, status, detail, ...(errors ? { errors } : {}) } }));

const I = 'Inventory';
/** What the seeded roles hold of the suppliers and what a supplier shows (`RoleCatalog.cs`). */
export const STOREKEEPER: readonly string[] = [
  `${I}.Suppliers.View`, `${I}.SupplierProducts.View`, `${I}.Products.View`, `${I}.PurchaseOrders.View`, `${I}.PurchaseOrders.Manage`, `${I}.StockEntries.View`,
  `${I}.StockEntries.Create`, `${I}.Warehouses.View`,
];
export const MANAGER: readonly string[] = [
  ...STOREKEEPER, `${I}.Suppliers.Create`, `${I}.Suppliers.Update`, `${I}.Suppliers.ChangeStatus`, `${I}.SupplierProducts.Link`, `${I}.SupplierProducts.Unlink`,
  `${I}.SupplierProducts.SetPreferred`,
];
/** «مسؤول الكفالات» reads and writes suppliers, and holds nothing of the orders, the items or the stock. */
export const SPONSORSHIPS: readonly string[] = [`${I}.Suppliers.View`, `${I}.Suppliers.Create`, `${I}.Suppliers.Update`, 'Beneficiaries.Sponsorships.View'];

type Row = { -readonly [K in keyof SupplierSummary]: SupplierSummary[K] };
const TYPES = [
  { id: 't-vendor', code: 'Vendor', nameAr: 'مورد', sortOrder: 1, isActive: true, supplierCount: 3, allowedFor: ['PurchaseOrderSupplier'] },
  { id: 't-local', code: 'ST-0006', nameAr: 'مورد محلي', sortOrder: 2, isActive: true, supplierCount: 1, allowedFor: ['PurchaseOrderSupplier'] },
  { id: 't-donor', code: 'DonorIndividual', nameAr: 'متبرع فرد', sortOrder: 3, isActive: true, supplierCount: 1, allowedFor: ['Sponsorship', 'LineSponsor', 'MealRecipient'] },
];
const supplier = (id: string, nameAr: string, over: Partial<Row> = {}): Row => ({
  id, nameAr, supplierType: 'Vendor', supplierTypeId: 't-vendor', supplierTypeNameAr: 'مورد', isSystem: false, phone: null, email: null, address: null, contactPerson: null,
  taxNumber: null, notes: null, isActive: true, catalogueCount: 0, ...over,
});
const order = (id: string, supplierId: string, status: string, over: object = {}) => ({
  id, number: `PO-2026-${id}`, warehouseId: 'w1', warehouseNameAr: 'المخزن الرئيسي', supplierId, supplierNameAr: null, source: 'Manual', status, lineCount: 2, orderedQuantity: 10,
  receivedQuantity: 0, createdAtUtc: '2026-12-01T09:00:00Z', toKitchen: false, createdByEmployeeId: null, requestedDeliveryDate: null, ...over,
});

export function suppliersWorld() {
  const world = {
    /** Two orders of the valley wait, one of the blessing's; the hope is stopped, the last is a donor. */
    suppliers: [
      supplier('valley', 'شركة الوادي للأغذية', { phone: '010 0123-4501', contactPerson: 'حسام فتحي', catalogueCount: 2, email: 'valley@example.org', address: 'شارع النيل', taxNumber: '123-456', notes: 'التوريد صباحًا' }),
      supplier('baraka', 'مؤسسة البركة', { phone: '01001234502', supplierType: 'ST-0006', supplierTypeId: 't-local', supplierTypeNameAr: 'مورد محلي' }),
      supplier('nour', 'مكتبة النور'),
      supplier('amal', 'مؤسسة الأمل', { isActive: false }),
      supplier('donor', 'محمود المتبرع', { phone: '01001234509', supplierType: 'DonorIndividual', supplierTypeId: 't-donor', supplierTypeNameAr: 'متبرع فرد' }),
    ],
    orders: [
      order('0009', 'valley', 'PartiallyReceived', { receivedQuantity: 4, requestedDeliveryDate: '2026-12-20' }),
      order('0008', 'valley', 'InProgress'),
      order('0007', 'valley', 'Received', { receivedQuantity: 10 }),
      order('0006', 'baraka', 'InProgress'),
    ],
    links: [
      { id: 'l1', supplierId: 'valley', productId: 'rice', supplierSku: 'R-1', lastKnownUnitValue: 12.5, isPreferred: false, notes: null, isActive: true },
      { id: 'l2', supplierId: 'valley', productId: 'oil', supplierSku: null, lastKnownUnitValue: null, isPreferred: true, notes: null, isActive: true },
    ] as SupplierProductItem[],
    items: [['rice', 'أرز مصري'], ['oil', 'زيت طعام'], ['sugar', 'سكر']].map(([id, nameAr]) => ({
      id, code: `ITM-${id.toUpperCase()}`, nameAr, itemGroupId: 'food', stockUomId: 'bag', kind: 'Plain', variantOfId: null, isLendable: false, defaultLoanDays: null, description: null,
      isActive: true, variantCount: 0,
    })),
    receipts: [{ id: 'r1', number: 'PR-2026-0004', status: 'Submitted', postingDate: '2026-12-10', targetWarehouseId: 'w1' }],
    calls: [] as HttpRequest<unknown>[],
    /** A reply of the test's own, before the usual one. */
    answer: (() => null) as (req: HttpRequest<unknown>) => Reply | null,
  };
  const paged = (req: HttpRequest<unknown>, rows: readonly unknown[]): Reply => {
    const size = Number(req.params.get('pageSize') ?? rows.length);
    const at = Number(req.params.get('page') ?? 0) * size;
    return ok(rows.slice(at, at + size), rows.length);
  };
  const waits = (o: { readonly status: string }): boolean => o.status === 'InProgress' || o.status === 'PartiallyReceived';
  const digits = (phone: string | null): string => (phone ?? '').replace(/[\s\-.()]/g, '');

  /** `GET /api/suppliers` as the API answers it: «Vendor» is every type the purchase orders take. */
  const listed = (req: HttpRequest<unknown>): Reply => {
    const p = req.params;
    const active = p.get('active');
    const search = p.get('search');
    const vendor = (s: Row): boolean => !!TYPES.find((t) => t.id === s.supplierTypeId)?.allowedFor.includes('PurchaseOrderSupplier');
    return paged(
      req,
      world.suppliers.filter(
        (s) =>
          (active === null ? p.get('includeInactive') === 'true' || s.isActive : String(s.isActive) === active) &&
          (p.get('supplierType') !== 'Vendor' || vendor(s)) &&
          (!search || s.nameAr.includes(search) || (!!digits(search) && digits(s.phone).includes(digits(search)))),
      ),
    );
  };
  const written = (req: HttpRequest<unknown>): Reply => {
    const [, id, what] = /^\/api\/suppliers\/([^/]+)(?:\/(.*))?$/.exec(req.url) ?? [];
    const body = req.body as Partial<Row> & { readonly supplierId?: string; readonly productId?: string; readonly supplierSku?: string | null };
    const row = world.suppliers.find((s) => s.id === id);
    if (row) Object.assign(row, what === 'active' ? { isActive: body.isActive } : body);
    if (req.url === '/api/suppliers') world.suppliers.push(supplier('made', body.nameAr ?? '', body));
    const link = /^\/api\/supplier-products\/([^/]+)/.exec(req.url)?.[1];
    if (link && req.method === 'DELETE') world.links = world.links.filter((l) => l.id !== link);
    if (link && req.method === 'PUT') world.links = world.links.map((l) => ({ ...l, isPreferred: l.isPreferred || l.id === link }));
    if (req.url === '/api/supplier-products') {
      world.links = [...world.links, { id: 'l-new', supplierId: body.supplierId!, productId: body.productId!, supplierSku: body.supplierSku ?? null, lastKnownUnitValue: null, isPreferred: false, notes: null, isActive: true }];
    }
    return ok({ id: 'made' });
  };
  const usual = (req: HttpRequest<unknown>): Reply => {
    if (req.method !== 'GET') return written(req);
    const p = req.params;
    switch (req.url) {
      case '/api/suppliers':
        return listed(req);
      case '/api/suppliers/types':
        return ok(TYPES);
      case '/api/inventory/purchase-orders/awaiting-by-supplier': {
        const asked = p.getAll('supplierIds') ?? [];
        return ok(asked.map((supplierId) => ({ supplierId, count: world.orders.filter((o) => o.supplierId === supplierId && waits(o)).length })).filter((r) => r.count > 0));
      }
      case '/api/inventory/purchase-orders':
        return paged(req, world.orders.filter((o) => o.supplierId === p.get('supplierId') && (p.get('awaitingReceipt') !== 'true' || waits(o))));
      case '/api/inventory/purchase-receipts':
        return paged(req, p.get('supplierId') === 'valley' ? world.receipts : []);
      case '/api/inventory/items':
        return ok(world.items);
      case '/api/inventory/warehouses':
        return ok([{ id: 'w1', code: 'W1', nameAr: 'المخزن الرئيسي', isActive: true, isKitchenStore: false }]);
      case '/api/finance/transactions':
        return ok({ items: [], totalCount: 0, page: 1, pageSize: 20 });
    }
    const of = /^\/api\/suppliers\/([^/]+)\/products$/.exec(req.url)?.[1];
    return ok(of ? world.links.filter((l) => l.supplierId === of) : [], 0);
  };

  return Object.assign(world, {
    /** The calls to one address, as `GET /api/…`. */
    asked: (call: string): HttpRequest<unknown>[] => world.calls.filter((c) => `${c.method} ${c.url}` === call),
    sent: (): string[] => world.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url} ${JSON.stringify(c.body)}`),
    providers: (held: readonly string[]): Provider[] =>
      [
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle: (req: HttpRequest<unknown>) => (world.calls.push(req), world.answer(req) ?? usual(req)) } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: RECORD_WINDOW, useValue: { open: () => undefined } },
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (all: readonly string[]) => all.some((p) => held.includes(p)), employeeId: () => null } },
      ] as Provider[],
  });
}
export type SuppliersWorld = ReturnType<typeof suppliersWorld>;

/** jsdom has no `matchMedia`; `phone` answers as a phone does. A spec calls it again after itself: the files of one worker share the window. */
export function screen(phone = false): void {
  window.matchMedia = ((q: string) => ({ matches: phone, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
}

/** The page as a person reads it: one space between words, and none of the marks that keep a date left to right. */
export const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
