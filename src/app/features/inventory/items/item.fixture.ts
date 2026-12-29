import { HttpBackend, HttpErrorResponse, HttpHeaders, type HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import type { Provider } from '@angular/core';
import { type Observable, of, throwError } from 'rxjs';
import { PURCHASE_ORDER_WINDOW, type PurchaseOfShortagesOptions, type PurchaseShortage } from '@core/kitchen/purchase-order-window';
import { PermissionService } from '@core/permissions/permission.service';
import type { SupplierProductItem } from '@data/suppliers/models/supplier.model';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

/** The records of the items specs, behind the app's real stores and HTTP client: only the wire is faked. */
type Reply = Observable<HttpResponse<unknown>>;
export const ok = (body: unknown, total?: number): Reply =>
  of(new HttpResponse({ body, headers: total === undefined ? new HttpHeaders() : new HttpHeaders({ 'X-Total-Count': String(total) }) }));
/** `errors`: what the server's own check of the request says, by the name of its field. */
export const refuse = (status: number, title: string, detail: string, errors?: Readonly<Record<string, readonly string[]>>): Reply =>
  throwError(() => new HttpErrorResponse({ status, error: { title, status, detail, ...(errors ? { errors } : {}) } }));

const I = 'Inventory';
export const VIEW = `${I}.Products.View`;
/** What the seeded roles hold of the items and what an item shows (`RoleCatalog.cs`). */
export const STOREKEEPER: readonly string[] = [
  VIEW, `${I}.Stock.View`, `${I}.Transactions.View`, `${I}.SupplierProducts.View`, `${I}.Suppliers.View`, `${I}.Lending.View`, `${I}.Lending.Manage`,
  `${I}.StockEntries.View`, `${I}.PurchaseOrders.View`, `${I}.PurchaseOrders.Manage`, `${I}.Units.View`, `${I}.Categories.View`, `${I}.Warehouses.View`,
];
export const MANAGER: readonly string[] = [
  ...STOREKEEPER, `${I}.Reports.View`, `${I}.Products.Create`, `${I}.Products.Update`, `${I}.Products.ChangeStatus`, `${I}.Products.SetStockLevel`,
  `${I}.SupplierProducts.Link`, `${I}.SupplierProducts.Unlink`, `${I}.SupplierProducts.SetPreferred`, `${I}.StockCounts.View`, `${I}.OpeningBalances.View`,
];

export interface FakeItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly itemGroupId: string;
  readonly stockUomId: string;
  readonly kind: 'Plain' | 'Template' | 'Variant';
  readonly variantOfId: string | null;
  readonly isLendable: boolean;
  readonly defaultLoanDays: number | null;
  readonly description: string | null;
  isActive: boolean;
  readonly variantCount: number;
}
const item = (id: string, nameAr: string, over: Partial<FakeItem> = {}): FakeItem => ({
  id, code: `ITM-${id.toUpperCase()}`, nameAr, itemGroupId: 'food', stockUomId: 'bag', kind: 'Plain', variantOfId: null, isLendable: false, defaultLoanDays: null,
  description: null, isActive: true, variantCount: 0, ...over,
});
/** One warehouse's shortage, as the low-stock report sends it. */
const low = (i: FakeItem, warehouseId: string, warehouseNameAr: string, qty: number, minQty: number, onOrder = 0) => ({
  itemId: i.id, itemCode: i.code, itemNameAr: i.nameAr, warehouseId, warehouseNameAr, qty, minQty, shortfall: minQty - qty, templateId: i.variantOfId, onOrder,
});
const balance = (id: string, nameAr: string, qty: number, value: number | null = qty * 10, unit = 'شيكارة', unitId = unit === 'قطعة' ? 'pc' : 'bag') => ({
  id, code: null, nameAr, qty, value, rate: value === null ? null : 10, minQty: null, belowMinimum: false, stockUomId: unitId, stockUomNameAr: unit,
});
const level = (warehouseId: string, warehouseNameAr: string, onHand: number, minimum: number | null, over: object = {}) => ({
  warehouseId, warehouseCode: warehouseId, warehouseNameAr, isKitchenStore: false, onHand, reserved: 0, inTransit: 0, onOrder: 0, minimum, projected: onHand,
  belowMinimum: minimum !== null && onHand < minimum, uomId: 'bag', uomNameAr: 'شيكارة', ...over,
});

export function itemsWorld() {
  // Rice is under its level in two warehouses, oil in none; one of the chair's two variants is; the drill is stopped.
  const rice = item('rice', 'أرز مصري');
  const oil = item('oil', 'زيت طعام');
  const chair = item('chair', 'كرسي متحرك', { kind: 'Template', itemGroupId: 'aids', stockUomId: 'pc', isLendable: true, defaultLoanDays: 90, variantCount: 2 });
  const large = item('large', 'كرسي متحرك كبير', { kind: 'Variant', variantOfId: 'chair', itemGroupId: 'aids', stockUomId: 'pc', isLendable: true, defaultLoanDays: 90 });
  const small = item('small', 'كرسي متحرك صغير', { kind: 'Variant', variantOfId: 'chair', itemGroupId: 'aids', stockUomId: 'pc', isLendable: true, defaultLoanDays: 90 });
  const drill = item('drill', 'مثقاب كهربائي', { isActive: false });
  const world = {
    items: [rice, oil, chair, large, small, drill],
    low: [low(rice, 'w1', 'المخزن الرئيسي', 5, 12, 3), low(rice, 'w2', 'مخزن الفرع', 0, 4), low(large, 'w1', 'المخزن الرئيسي', 1, 3)],
    /** By `groupBy`: the list asks by template, the variants by item, an item's page by warehouse. */
    balances: {
      template: [balance('rice', 'أرز مصري', 5), balance('chair', 'كرسي متحرك', 7, 700, 'قطعة')],
      item: [balance('large', 'كرسي متحرك كبير', 1, 100, 'قطعة'), balance('small', 'كرسي متحرك صغير', 6, 600, 'قطعة')],
      warehouse: [balance('w1', 'المخزن الرئيسي', 5, 50)],
    } as Record<string, ReturnType<typeof balance>[]>,
    levels: {
      rice: [level('w1', 'المخزن الرئيسي', 5, 12, { onOrder: 3 }), level('w2', 'مخزن الفرع', 0, 4)],
      oil: [level('w1', 'المخزن الرئيسي', 50, 10)],
      chair: [level('w1', 'المخزن الرئيسي', 7, 3, { uomId: 'pc', uomNameAr: 'قطعة' })],
      large: [level('w1', 'المخزن الرئيسي', 1, 3, { uomId: 'pc', uomNameAr: 'قطعة' })],
    } as Record<string, ReturnType<typeof level>[]>,
    ledger: [
      { id: 'm2', postingDate: '2026-12-20', voucherType: 'StockIssue', voucherTypeAr: 'صرف', voucherId: 'doc2', voucherNo: 'SI-2026-0009', itemId: 'rice', itemCode: 'ITM-RICE', itemNameAr: 'أرز مصري', warehouseId: 'w1', warehouseNameAr: 'المخزن الرئيسي', qty: -7, incomingRate: 0, valuationRate: 10, valueDifference: -70, qtyAfter: 5, valueAfter: 50, isReversal: false },
      { id: 'm1', postingDate: '2026-12-01', voucherType: 'OpeningBalance', voucherTypeAr: 'رصيد أول المدة', voucherId: 'doc1', voucherNo: 'OB-2026-0001', itemId: 'rice', itemCode: 'ITM-RICE', itemNameAr: 'أرز مصري', warehouseId: 'w1', warehouseNameAr: 'المخزن الرئيسي', qty: 12, incomingRate: 10, valuationRate: 10, valueDifference: 120, qtyAfter: 12, valueAfter: 120, isReversal: false },
    ],
    connections: [
      ['OpeningBalance', 1], ['PurchaseReceipt', 0], ['StockIssue', 4], ['StockTransfer', 0], ['StockAdjustment', 2], ['PurchaseOrder', 3], ['LendableUnit', 5], ['Variant', 0], ['ReorderLevel', 2],
    ].map(([kind, count]) => ({ kind, count })),
    links: [
      { id: 'l1', supplierId: 's1', productId: 'rice', supplierSku: 'R-1', lastKnownUnitValue: 12.5, isPreferred: false, notes: null, isActive: true },
      { id: 'l2', supplierId: 's2', productId: 'rice', supplierSku: null, lastKnownUnitValue: null, isPreferred: true, notes: null, isActive: true },
    ] as SupplierProductItem[],
    /** The attributes of the setup; two of them name a unit of measure. */
    attributes: [
      { id: 'size', nameAr: 'المقاس', isActive: true, isUnit: false, values: [{ id: 'v-l', value: 'كبير', code: 'L', sortOrder: 1, isActive: true }, { id: 'v-m', value: 'وسط', code: 'M', sortOrder: 2, isActive: true }] },
      { id: 'brand', nameAr: 'الماركة', isActive: true, isUnit: false, values: [] },
      { id: 'pack', nameAr: 'العبوة', isActive: true, isUnit: true, values: [] },
      { id: 'weight', nameAr: 'الوزن', isActive: true, isUnit: true, values: [] },
    ],
    warehouses: [
      { id: 'w1', code: 'W1', nameAr: 'المخزن الرئيسي', isActive: true, isKitchenStore: false, canOperate: true },
      { id: 'w2', code: 'W2', nameAr: 'مخزن الفرع', isActive: true, isKitchenStore: false, canOperate: true },
    ],
    /** The attributes each item has. */
    attributesOf: { chair: [{ attributeId: 'size', nameAr: 'المقاس', sortOrder: 1, inUse: true }] } as Record<string, { attributeId: string; nameAr: string; sortOrder: number; inUse: boolean }[]>,
    /** The units each item has beside its stock unit. */
    unitsOf: {} as Record<string, { uomId: string; nameAr: string; factor: number; source: string }[]>,
    /** Stock moved for the item that is read, so its stock unit is settled. */
    uomLocked: true,
    calls: [] as HttpRequest<unknown>[],
    /** The purchase orders opened in their own window. */
    opened: [] as string[],
    /** The orders «شراء» opened: each shortage it was filled with, and the warehouse it starts with when one was named. */
    bought: [] as { readonly rows: readonly string[]; readonly at?: string }[],
    /** A reply of the test's own, before the usual one. */
    answer: (() => null) as (req: HttpRequest<unknown>) => Reply | null,
  };

  const underLevel = (i: FakeItem): boolean => i.isActive && world.low.some((r) => r.itemId === i.id || (r.templateId === i.id && world.items.find((v) => v.id === r.itemId)?.isActive));
  /** `GET /items` as the API answers it. */
  const listed = (req: HttpRequest<unknown>): Reply => {
    const p = req.params;
    const search = p.get('search');
    const says = (i: FakeItem): boolean => !search || i.nameAr.includes(search) || i.code.includes(search);
    const kind = p.get('kind')?.toLowerCase();
    const active = p.get('active');
    const rows = world.items.filter(
      (i) =>
        (active === null ? p.get('includeInactive') === 'true' || i.isActive : String(i.isActive) === active) &&
        (!kind || (kind === 'main' ? i.kind !== 'Variant' : i.kind.toLowerCase() === kind)) &&
        (!p.get('templateId') || i.variantOfId === p.get('templateId')) &&
        (!p.get('groupId') || i.itemGroupId === p.get('groupId')) &&
        (!p.get('lendable') || String(i.isLendable) === p.get('lendable')) &&
        (p.get('belowMinimum') !== 'true' || underLevel(i)) &&
        (says(i) || (kind === 'main' && world.items.some((v) => v.variantOfId === i.id && says(v)))),
    );
    const size = Number(p.get('pageSize') ?? rows.length);
    const at = Number(p.get('page') ?? 0) * size;
    return ok(rows.slice(at, at + size), rows.length);
  };
  const detail = (id: string): Reply => {
    const it = world.items.find((i) => i.id === id);
    if (!it) return refuse(404, 'Product.NotFound', 'الصنف غير موجود.');
    return ok({ item: it, templateAttributes: world.attributesOf[id] ?? [], variantValues: [], uoms: [{ uomId: it.stockUomId, nameAr: 'شيكارة', factor: 1, source: 'Stock' }, ...(world.unitsOf[id] ?? [])], variantCount: it.variantCount, uomLocked: world.uomLocked, lendableLocked: true });
  };
  const usual = (req: HttpRequest<unknown>): Reply => {
    const path = req.url;
    const one = /^\/api\/inventory\/items\/([^/]+)(?:\/(.*))?$/.exec(path);
    if (req.method !== 'GET') {
      if (one && path.endsWith('/active')) world.items.find((i) => i.id === one[1])!.isActive = (req.body as { isActive: boolean }).isActive;
      return ok({ id: 'made' });
    }
    if (path === '/api/inventory/items') return listed(req);
    if (one && !one[2]) return detail(one[1]);
    if (one) {
      const asked = one[2];
      if (asked === 'stock-levels') return ok(world.levels[one[1]] ?? []);
      if (asked === 'connections') return ok(world.connections);
      if (asked === 'reorder-levels') return ok([{ warehouseId: 'w1', minQty: 12 }]);
      if (asked === 'uoms') return ok([{ uomId: 'bag', nameAr: 'شيكارة', factor: 1, source: 'Stock' }]);
      if (asked === 'lending/overview') return refuse(404, 'Product.NotFound', 'الصنف غير موجود.');
      return ok([], 0);
    }
    if (path.endsWith('/reports/low-stock')) {
      const ids = req.params.getAll('itemIds');
      const rows = world.low.filter((r) => !ids || ids.includes(r.itemId) || (r.templateId !== null && ids.includes(r.templateId)));
      return ok(rows, rows.length);
    }
    if (path.endsWith('/reports/stock-balance')) {
      const rows = world.balances[req.params.get('groupBy') ?? 'item'] ?? [];
      return ok({ asOf: '2026-12-29', groupBy: req.params.get('groupBy'), totalValue: rows.reduce((n, r) => n + (r.value ?? 0), 0), totalCount: rows.length, rows });
    }
    if (path.endsWith('/reports/stock-ledger')) return ok({ openingQty: null, openingValue: null, totalCount: world.ledger.length, rows: world.ledger }, world.ledger.length);
    if (path.startsWith('/api/supplier-products/by-product/')) return ok(world.links);
    if (path === '/api/suppliers') return ok([['s1', 'شركة النور'], ['s2', 'مؤسسة الأمل'], ['s3', 'التوحيد للتجارة']].map(([id, nameAr]) => ({ id, nameAr, supplierType: 'Vendor', isActive: true })));
    if (path === '/api/inventory/warehouses/mine') return ok({ hasAll: true, canOperateAll: true, warehouses: world.warehouses });
    if (path === '/api/inventory/item-attributes') return ok(world.attributes);
    if (path === '/api/inventory/warehouses') return ok(world.warehouses);
    if (path === '/api/inventory/uoms') return ok([['bag', 'شيكارة'], ['pc', 'قطعة'], ['kg', 'كجم'], ['sack', 'جوال قديم']].map(([id, nameAr]) => ({ id, nameAr, symbol: id, allowsFractions: id === 'kg', isActive: id !== 'sack' })));
    if (path === '/api/inventory/item-groups') return ok([['food', 'مواد غذائية'], ['aids', 'أجهزة تعويضية'], ['old', 'قسم قديم']].map(([id, nameAr]) => ({ id, nameAr, parentId: null, isActive: id !== 'old', level: 1, pathAr: nameAr })));
    return ok([], 0);
  };
  const handle = (req: HttpRequest<unknown>): Reply => {
    world.calls.push(req);
    return world.answer(req) ?? usual(req);
  };

  return Object.assign(world, {
    /** The calls to one address, as `GET /api/…`. */
    asked: (call: string): HttpRequest<unknown>[] => world.calls.filter((c) => `${c.method} ${c.url}` === call),
    sent: (): string[] => world.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url} ${JSON.stringify(c.body)}`),
    providers: (held: readonly string[]): Provider[] =>
      [
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: PURCHASE_ORDER_WINDOW, useValue: {
            open: (id: string) => world.opened.push(id),
            buy: (rows: readonly PurchaseShortage[], { warehouseId }: PurchaseOfShortagesOptions) =>
              world.bought.push({ rows: rows.map((r) => `${r.itemNameAr} · ${r.warehouseId}`), ...(warehouseId ? { at: warehouseId } : {}) }),
          },
        },
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (all: readonly string[]) => all.some((p) => held.includes(p)), employeeId: () => null } },
      ] as Provider[],
  });
}
export type ItemsWorld = ReturnType<typeof itemsWorld>;

/** jsdom has no `matchMedia`; `phone` answers as a phone does. A spec calls it again after itself: the files of one worker share the window. */
export function screen(phone = false): void {
  window.matchMedia = ((q: string) => ({ matches: phone, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
}

/** The page as a person reads it: one space between words, and none of the marks that keep a date left to right. */
export const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
