import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import type { EnvironmentProviders, Provider } from '@angular/core';
import { of, throwError } from 'rxjs';
import { PURCHASE_ORDER_WINDOW, type PurchaseOrderWindowOptions } from '@core/kitchen/purchase-order-window';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

/** For the specs of the line's window and page: one line behind a faked API. Only the wire is faked. */

const VIEW = 'Kitchen.Production.View';
/** What the seeded Cook role holds of what the line asks about. */
export const COOK = [
  VIEW,
  'Kitchen.Production.Create',
  'Kitchen.Production.Produce',
  'Kitchen.MaterialRequests.Submit',
  'Kitchen.Purchases.Receive',
  'Kitchen.Meals.View',
  'Kitchen.MealDistributions.View',
  'Kitchen.MealDistributions.Create',
  'Kitchen.MealDistributions.Confirm',
];
export const MANAGER = [...COOK, 'Kitchen.Production.Cancel', 'Kitchen.Production.Delete', 'Kitchen.Costing.View', 'Kitchen.Costing.Manage', 'Kitchen.Extras.View', 'Kitchen.Extras.Create', 'Kitchen.Extras.Cancel'];

export interface LineWorld {
  status: string;
  orders: { id: string; number: string | null; status: string; requestStatus?: string }[];
  /** What any of `orders` answers when it is read, over the fixture's own. */
  order: Record<string, unknown>;
  /** The draft purchase orders a purchase can be added to. */
  drafts: Record<string, unknown>[];
  retained: number;
  toBuy: number;
  batch: { remaining: number; inWarehouse: number } | null;
  sponsorSupplierId: string | null;
  runCount: number;
  held: readonly string[];
  /** `METHOD url` → the server's sentence it refuses with. */
  refuse: Record<string, string>;
  /** `METHOD url` → what a write answers (nothing named answers `{}`). */
  reply: Record<string, unknown>;
  /** Every write, and the reads, in order. */
  calls: { readonly method: string; readonly url: string; readonly body: unknown }[];
  /** The purchase orders opened in their window. */
  opened: { readonly id: string; readonly options?: PurchaseOrderWindowOptions }[];
}

export const newWorld = (over: Partial<LineWorld> = {}): LineWorld => ({
  status: 'Ready',
  orders: [],
  order: {},
  drafts: [],
  retained: 0,
  toBuy: 0,
  batch: null,
  sponsorSupplierId: null,
  runCount: 0,
  held: MANAGER,
  refuse: {},
  reply: {},
  calls: [],
  opened: [],
  ...over,
});

const LINE = '/api/kitchen/production-lines/l1';

function line(w: LineWorld) {
  return {
    id: 'l1', number: 'KPO_0001', mealId: 'm1', mealNameAr: 'أرز بالدجاج', recipeVersionId: 'v1', recipeVersionCode: 'R1', sponsorSupplierId: w.sponsorSupplierId,
    plannedServings: 50, producedServings: w.runCount ? 50 : 0, openServings: w.runCount ? 0 : 50, plannedDate: '2026-12-25', status: w.status, closedReason: null, estReadyDate: null,
    approvedAtUtc: null, runCount: w.runCount, nameAr: null, displayNameAr: 'غداء الجمعة', fundId: 'f1', fundNameAr: 'صندوق المطبخ', warehouseId: 'w1', warehouseNameAr: 'مخزن المطبخ', notes: 'بلا ملح',
  };
}

function material(w: LineWorld, over: object) {
  return {
    itemId: 'i1', itemNameAr: 'أرز', unitNameAr: 'كجم', status: 'Enough', plannedPerServing: 0.1, plannedTotal: 5, received: 5, fromShared: 0, returned: 0, netIssued: 5, consumed: 0,
    wasted: 0, released: 0, retained: w.retained, actualPerServing: 0, consumedValue: 12, wastedValue: null, isExtra: false, ...over,
  };
}

export const orderLine = (over: object = {}) => ({
  id: 'pl1', productId: 'i1', productNameAr: 'أرز', quantity: 5, receivedQuantity: 0, notes: null, estimatedUnitCost: 30, uomId: 'kg', conversionFactor: 1, ...over,
});

function answer(w: LineWorld, req: HttpRequest<unknown>): unknown {
  const order = w.orders.find((o) => req.url === `/api/inventory/purchase-orders/${o.id}`);
  if (order) return { id: order.id, number: order.number, status: order.status, supplierId: 's2', supplierNameAr: 'شركة الوادي', source: 'KitchenLine', kitchenRaised: true, toKitchen: true, kitchenLineId: 'l1', requestedDeliveryDate: null, lines: [orderLine()], ...w.order };
  const money = w.held.includes('Kitchen.Costing.View');
  // Every line lacks the same: `l1`, and any other a purchase for several lines names.
  const lineId = /^\/api\/kitchen\/production-lines\/([^/]+)\/materials$/.exec(req.url)?.[1];
  if (lineId) return { lineId, number: 'KPO_0001', approved: true, totalValue: null, items: [{ itemId: 'i1', itemNameAr: 'أرز', needed: 5, fromStore: 0, fromWarehouse: 0, consumed: 0, onOrder: w.orders.length ? 3 : 0, toBuy: w.toBuy, unitPrice: money ? 30 : null, value: null }] };
  const run = { id: 'r1', number: 'KRN_0001', runDate: '2026-12-25', startAtUtc: '2026-12-25T08:00:00Z', endAtUtc: '2026-12-25T10:00:00Z', servings: 50, cost: money ? 900 : null, wasteCost: null, employeeId: null };
  const at = '2026-12-24T09:00:00Z';
  switch (req.url) {
    case '/api/kitchen/production-lines':
      return [line(w)];
    case '/api/kitchen/production-lines/facets':
      return { total: 1, facets: { status: { [w.status]: 1 } } };
    case LINE:
      return {
        line: line(w), ingredients: [], movements: [], history: [],
        materialRequests: w.orders.map((o) => ({ id: `q-${o.id}`, number: 'KMR_1', status: o.requestStatus ?? 'Submitted', transferDocumentId: null, neededBy: '2026-12-25', purchaseOrderId: o.id, purchaseOrderNumber: o.number, purchaseOrderStatus: o.status, lines: [] })),
      };
    case `${LINE}/card`:
      return {
        line: line(w), plannedServings: 50, producedServings: w.runCount ? 50 : 0, openServings: 0, overPlan: 0, runCount: w.runCount, firstRunAtUtc: null, lastRunAtUtc: null, productionHours: 2,
        materials: [material(w, {}), material(w, { itemId: 'i2', itemNameAr: 'بهارات', isExtra: true, retained: 0 })], oneServing: [], supply: [], frozen: false, frozenAtUtc: null,
        cost: { totalPerServing: money ? 18.5 : null, perServingEstimated: !w.runCount, totalCost: money ? 925 : null, parts: [] },
        runs: w.runCount ? [run] : [],
        batches: w.batch ? [{ id: 'b1', number: 'KMB_0001', produced: 50, useByUtc: at, ...w.batch }] : [],
        timeline: [
          { fromStatus: null, toStatus: 'Draft', note: null, employeeId: null, atUtc: at },
          { fromStatus: 'Draft', toStatus: 'AwaitingPurchase', note: 'approved', employeeId: null, atUtc: at },
          { fromStatus: 'AwaitingPurchase', toStatus: 'AwaitingMaterials', note: null, employeeId: null, atUtc: at },
          { fromStatus: 'AwaitingMaterials', toStatus: 'PartiallyProduced', note: null, employeeId: null, atUtc: at },
        ],
      };
    case '/api/inventory/purchase-orders':
      return w.drafts;
    case '/api/inventory/items/i1/uoms':
      return [{ uomId: 'kg', nameAr: 'كجم', factor: 1, source: 'Stock' }, { uomId: 'bag', nameAr: 'شوال', factor: 25, source: 'Item' }];
    case '/api/kitchen/lookups/funds':
      return [{ id: 'f1', code: 'F1', nameAr: 'صندوق المطبخ', isActive: true }, { id: 'f2', code: 'F2', nameAr: 'صندوق الزكاة', isActive: true }];
    case '/api/kitchen/lookups/products':
      return [{ id: 'i3', sku: 'X', nameAr: 'ملح', unitNameAr: 'كجم', allowsFractions: true, isActive: true, stockUomId: 'kg', isTemplate: false }];
    case '/api/kitchen/production-runs/r1':
      return { ...run, lineId: 'l1', lineNumber: 'KPO_0001', hours: 2, costPerServing: money ? 18 : null, batchId: 'b1', batchNumber: 'KMB_0001', siDocumentNumber: 'SI_1', saDocumentNumber: null, notes: null, lines: [{ itemId: 'i1', itemNameAr: 'أرز', planned: 5, consumed: 5, wasted: 0, rate: null, fromShared: 0, varianceReason: null }] };
    case `${LINE}/delete-preview`:
      return { entity: 'line', id: 'l1', number: 'KPO_0001', token: 't', rowCount: 1, rows: [{ table: 'MaterialRequests', count: 2 }], invDocs: [], servingsRestored: 0, recalculated: [], blockers: [], notes: [] };
    case '/api/kitchen/meals/m1':
      return { versions: [{ id: 'v1', code: 'R1', mode: 'PerServing', isCurrent: true }] };
    default:
      return [];
  }
}

export function lineProviders(w: LineWorld): (Provider | EnvironmentProviders)[] {
  const suppliers = new Map([['s1', { id: 's1', nameAr: 'محسن كريم' }]]);
  return [
    provideHttpClient(),
    {
      provide: HttpBackend,
      useValue: {
        handle: (req: HttpRequest<unknown>) => {
          w.calls.push({ method: req.method, url: req.url, body: req.body });
          const detail = w.refuse[`${req.method} ${req.url}`];
          if (detail) return throwError(() => new HttpErrorResponse({ status: 409, error: { title: 'Kitchen.Refused', status: 409, detail } }));
          return of(new HttpResponse({ body: req.method === 'GET' ? answer(w, req) : (w.reply[`${req.method} ${req.url}`] ?? {}) }));
        },
      },
    },
    { provide: PermissionService, useValue: { has: (p: string) => w.held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => w.held.includes(p)), employeeId: () => null } },
    {
      provide: ReferenceStore,
      useValue: {
        meals: () => new Map(), activeMeals: () => new Map(), suppliers: () => suppliers, employeeNames: () => new Map(), items: () => new Map(), units: () => new Map([['kg', { id: 'kg', nameAr: 'كجم', allowsFractions: true }]]),
        resolveSuppliers: () => undefined, resolveEmployeeNames: () => undefined, resolveItems: () => undefined, searchSuppliers: () => Promise.resolve([]),
      },
    },
    { provide: PURCHASE_ORDER_WINDOW, useValue: { open: (id: string, options?: PurchaseOrderWindowOptions) => w.opened.push({ id, options }) } },
    { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
  ];
}

export const writes = (w: LineWorld) => w.calls.filter((c) => c.method !== 'GET');
