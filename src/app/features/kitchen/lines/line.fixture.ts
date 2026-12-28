import { HttpBackend, HttpErrorResponse, type HttpParams, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import type { EnvironmentProviders, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { defer, of, type Subject, switchMap, take, throwError } from 'rxjs';
import { PURCHASE_ORDER_WINDOW, type PurchaseOrderWindowOptions } from '@core/kitchen/purchase-order-window';
import { PermissionService } from '@core/permissions/permission.service';
import type { LineCardCost, LineOtherCost, ProductionExtraSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { KitchenLineWindow } from './line-window';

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
  'Kitchen.Stock.View',
  'Kitchen.MealDistributions.View',
  'Kitchen.MealDistributions.Create',
  'Kitchen.MealDistributions.Confirm',
];
export const MANAGER = [...COOK, 'Kitchen.Production.Cancel', 'Kitchen.Production.Delete', 'Kitchen.Costing.View', 'Kitchen.Costing.Manage', 'Kitchen.Extras.View', 'Kitchen.Extras.Create', 'Kitchen.Extras.Cancel'];

export interface LineWorld {
  status: string;
  /** As the API lists them: the newest request first. */
  orders: { id: string; number: string | null; status: string; requestStatus?: string; submittedAtUtc?: string; lines?: { itemId?: string; purchaseQty: number }[] }[];
  /** What any of `orders` answers when it is read, over the fixture's own. */
  order: Record<string, unknown>;
  /** The draft purchase orders a purchase can be added to. */
  drafts: Record<string, unknown>[];
  /** What the line holds now. The card of a produced line is frozen, so there it goes on saying 2. */
  retained: number;
  /** What was returned to the warehouse, of «أرز» if it names no item; `retained` is what is left after it. */
  returns: { id: string; qty: number; itemId?: string; atUtc?: string }[];
  toBuy: number;
  /** The line's batch now. The frozen card goes on saying that all 50 meals are there. */
  batch: { remaining: number; inWarehouse: number } | null;
  otherBatches: { id: string; remaining: number; useByUtc: string }[];
  /** The greatest number of servings the materials allow. */
  max: number;
  sponsorSupplierId: string | null;
  extras: readonly ProductionExtraSummary[];
  costs: readonly LineOtherCost[];
  /** What the card's cost says besides its usual figures. */
  cost: Partial<LineCardCost>;
  runCount: number;
  held: readonly string[];
  /** `METHOD url` → the server's sentence it refuses with. */
  refuse: Record<string, string>;
  /** `METHOD url` → the error code of that refusal (`Kitchen.Refused` when none is named). */
  codes: Record<string, string>;
  /** `METHOD url` → the status its answer is lost with: 0, or a proxy's own. Whether the API did it is what the world says next. */
  lose: Record<string, number>;
  /** `METHOD url` → what a write answers (nothing named answers `{}`). */
  reply: Record<string, unknown>;
  /** `url` → what a read answers, over the fixture's own. */
  read: Record<string, (params: HttpParams) => unknown>;
  /** `METHOD url` → its answer waits for this. */
  hold: Record<string, Subject<void>>;
  /** The items the reference store knows, by id. */
  items: ReadonlyMap<string, { readonly id: string; readonly unitNameAr: string }>;
  /** Every write, and the reads, in order. */
  calls: { readonly method: string; readonly url: string; readonly body: unknown }[];
  /** The one-time number of each write, in order; null when it carried none. */
  numbers: { readonly call: string; readonly number: string | null }[];
  /** The purchase orders opened in their window. */
  opened: { readonly id: string; readonly options?: PurchaseOrderWindowOptions }[];
}

export const newWorld = (over: Partial<LineWorld> = {}): LineWorld => ({
  status: 'Ready',
  orders: [],
  order: {},
  drafts: [],
  retained: 0,
  returns: [],
  toBuy: 0,
  batch: null,
  otherBatches: [],
  max: 60,
  sponsorSupplierId: null,
  extras: [],
  costs: [],
  cost: {},
  runCount: 0,
  held: MANAGER,
  refuse: {},
  codes: {},
  lose: {},
  reply: {},
  read: {},
  hold: {},
  items: new Map(),
  calls: [],
  numbers: [],
  opened: [],
  ...over,
});

const LINE = '/api/kitchen/production-lines/l1';
/** A second line that differs only in its id. */
const OTHER = '/api/kitchen/production-lines/l2';

function line(w: LineWorld, id = 'l1') {
  return {
    id, number: 'KPO_0001', mealId: 'm1', mealNameAr: 'أرز بالدجاج', recipeVersionId: 'v1', recipeVersionCode: 'R1', sponsorSupplierId: w.sponsorSupplierId,
    plannedServings: 50, producedServings: w.runCount ? 50 : 0, openServings: w.runCount ? 0 : 50, plannedDate: '2026-12-25', status: w.status, closedReason: null, estReadyDate: null,
    approvedAtUtc: null, runCount: w.runCount, nameAr: null, displayNameAr: 'غداء الجمعة', warehouseId: 'w1', warehouseNameAr: 'مخزن المطبخ', notes: 'بلا ملح',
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

function movement(kind: string, qty: number, over: object = {}) {
  return { id: kind, itemId: 'i1', kind, qty, value: null, invDocumentId: null, invDocumentNumber: null, sourceType: null, sourceId: null, atUtc: '2026-12-24T09:00:00Z', ...over };
}
/** Everything that came in, and what went out again: the sum is what the line still holds. */
function movements(w: LineWorld) {
  if (!w.retained && !w.returns.length) return [];
  const back = w.returns.filter((r) => (r.itemId ?? 'i1') === 'i1').reduce((sum, r) => sum + r.qty, 0);
  return [movement('Received', w.retained + 1 + back), movement('Released', 1), ...w.returns.map((r) => movement('Released', r.qty, r))];
}

function answer(w: LineWorld, req: HttpRequest<unknown>): unknown {
  const order = w.orders.find((o) => req.url === `/api/inventory/purchase-orders/${o.id}`);
  if (order) return { id: order.id, number: order.number, status: order.status, supplierId: 's2', supplierNameAr: 'شركة الوادي', source: 'KitchenLine', kitchenRaised: true, toKitchen: true, kitchenLineId: 'l1', requestedDeliveryDate: null, lines: [orderLine()], ...w.order };
  const money = w.held.includes('Kitchen.Costing.View');
  // Every line lacks the same: `l1`, and any other a purchase for several lines names.
  const lineId = /^\/api\/kitchen\/production-lines\/([^/]+)\/materials$/.exec(req.url)?.[1];
  if (lineId) return { lineId, number: 'KPO_0001', approved: true, totalValue: null, items: [{ itemId: 'i1', itemNameAr: 'أرز', needed: 5, fromStore: 0, fromWarehouse: 0, consumed: 0, onOrder: w.orders.length ? 3 : 0, toBuy: w.toBuy, unitPrice: money ? 30 : null, value: null }] };
  const run = { id: 'r1', number: 'KRN_0001', runDate: '2026-12-25', startAtUtc: '2026-12-25T08:00:00Z', endAtUtc: '2026-12-25T10:00:00Z', servings: 50, cost: money ? 900 : null, wasteCost: null, employeeId: null };
  const at = '2026-12-24T09:00:00Z';
  const shown = req.url.startsWith(OTHER) ? 'l2' : 'l1';
  switch (req.url.replace(OTHER, LINE)) {
    case '/api/kitchen/production-lines':
      return [line(w)];
    case '/api/kitchen/production-lines/facets':
      return { total: 1, facets: { status: { [w.status]: 1 } } };
    case '/api/kitchen/production-lines/leftovers':
      return w.retained
        ? [{ lineId: 'l1', number: 'KPO_0001', nameAr: 'غداء الجمعة', warehouseId: 'w1', warehouseNameAr: 'مخزن المطبخ', plannedDate: '2026-12-25', closedAtUtc: null, items: [{ itemId: 'i1', itemNameAr: 'أرز', stockUomNameAr: 'كجم', qty: w.retained }] }]
        : [];
    case LINE:
      return {
        line: line(w, shown), ingredients: [], history: [],
        movements: movements(w),
        materialRequests: w.orders.map((o) => ({ id: `q-${o.id}`, number: 'KMR_1', status: o.requestStatus ?? 'Submitted', transferDocumentId: null, neededBy: '2026-12-25', purchaseOrderId: o.id, purchaseOrderNumber: o.number, purchaseOrderStatus: o.status, submittedAtUtc: o.submittedAtUtc ?? null, lines: (o.lines ?? []).map((l) => ({ itemId: 'i1', ...l })) })),
      };
    case `${LINE}/card`:
      return {
        line: line(w, shown), plannedServings: 50, producedServings: w.runCount ? 50 : 0, openServings: 0, overPlan: 0, runCount: w.runCount, firstRunAtUtc: null, lastRunAtUtc: null, productionHours: 2,
        materials: [material(w, w.status === 'Produced' ? { retained: 2 } : {}), material(w, { itemId: 'i2', itemNameAr: 'بهارات', isExtra: true, retained: 0 })], oneServing: [], supply: [], frozen: false, frozenAtUtc: null,
        cost: { totalPerServing: money ? 18.5 : null, perServingEstimated: !w.runCount, totalCost: money ? 925 : null, estTotalPerServing: money ? 18.5 : null, parts: [], ...w.cost },
        runs: w.runCount ? [run] : [],
        batches: w.batch ? [{ id: 'b1', number: 'KMB_0001', produced: 50, useByUtc: at, remaining: 50, inWarehouse: 0 }] : [],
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
    case '/api/kitchen/lookups/products':
      return [{ id: 'i3', sku: 'X', nameAr: 'ملح', unitNameAr: 'كجم', allowsFractions: true, isActive: true, stockUomId: 'kg', isTemplate: false }];
    case '/api/kitchen/meal-batches':
      return [...w.otherBatches, ...(w.batch ? [{ id: 'b1', useByUtc: at, ...w.batch }] : [])].map((b) => ({ number: 'KMB_0001', mealId: 'm1', produced: 50, inWarehouse: 0, ...b }));
    case `${LINE}/run-preview`: {
      const servings = Number(req.params.get('servings') ?? 50);
      const item = { retained: 0, shared: 0, rate: 0 };
      return {
        lineId: 'l1', servings, openServings: 50, maxProducible: w.max,
        items: [
          { ...item, itemId: 'i1', itemNameAr: 'أرز', perServing: 0.1, planned: servings / 10, available: 8, isExtra: false },
          { ...item, itemId: 'i2', itemNameAr: 'بهارات', perServing: 0.01, planned: servings / 100, available: 1, isExtra: true },
        ],
      };
    }
    case '/api/kitchen/production-runs/r1':
      return { ...run, lineId: 'l1', lineNumber: 'KPO_0001', hours: 2, costPerServing: money ? 18 : null, batchId: 'b1', batchNumber: 'KMB_0001', siDocumentNumber: 'SI_1', saDocumentNumber: null, notes: null, lines: [{ itemId: 'i1', itemNameAr: 'أرز', planned: 5, consumed: 5, wasted: 0, rate: null, fromShared: 0, varianceReason: null }] };
    case `${LINE}/delete-preview`:
      return { entity: 'line', id: 'l1', number: 'KPO_0001', token: 't', rowCount: 1, rows: [{ table: 'MaterialRequests', count: 2 }], invDocs: [], servingsRestored: 0, recalculated: [], blockers: [], notes: [] };
    case '/api/kitchen/extras':
      return w.extras;
    case `${LINE}/other-costs`:
      return w.costs;
    case '/api/kitchen/other-cost-names':
      return ['عمالة', 'غاز'];
    case '/api/kitchen/extras/preview':
      return { lineId: 'l1', itemId: 'i3', quantity: 2, unitValue: 15, value: 30, estCost: 900, estPerServing: 18, newPerServing: 18.6 };
    case '/api/kitchen/meals/m1':
      return { versions: [{ id: 'v1', code: 'R1', mode: 'PerServing', isCurrent: true }] };
    default:
      return [];
  }
}

/** Writes down a request as it reaches the API. */
export function record(w: LineWorld, req: HttpRequest<unknown>): void {
  w.calls.push({ method: req.method, url: req.url, body: req.body });
  if (req.method !== 'GET') w.numbers.push({ call: `${req.method} ${req.url}`, number: req.headers.get('Idempotency-Key') });
}

export function lineProviders(w: LineWorld): (Provider | EnvironmentProviders)[] {
  const suppliers = new Map([['s1', { id: 's1', nameAr: 'محسن كريم' }]]);
  return [
    provideHttpClient(),
    {
      provide: HttpBackend,
      useValue: {
        handle: (req: HttpRequest<unknown>) => {
          record(w, req);
          const key = `${req.method} ${req.url}`;
          const answered = defer(() => {
            if (key in w.lose) return throwError(() => new HttpErrorResponse({ status: w.lose[key] }));
            const detail = w.refuse[key];
            if (detail) return throwError(() => new HttpErrorResponse({ status: 409, error: { title: w.codes[key] ?? 'Kitchen.Refused', status: 409, detail } }));
            return of(new HttpResponse({ body: req.method === 'GET' ? (w.read[req.url]?.(req.params) ?? answer(w, req)) : (w.reply[key] ?? {}) }));
          });
          return w.hold[key]?.pipe(take(1), switchMap(() => answered)) ?? answered;
        },
      },
    },
    { provide: PermissionService, useValue: { has: (p: string) => w.held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => w.held.includes(p)), employeeId: () => null } },
    {
      provide: ReferenceStore,
      useValue: {
        meals: () => new Map(), activeMeals: () => new Map(), suppliers: () => suppliers, employeeNames: () => new Map(), items: () => w.items, units: () => new Map([['kg', { id: 'kg', nameAr: 'كجم', allowsFractions: true }]]),
        resolveSuppliers: () => undefined, resolveEmployeeNames: () => undefined, resolveItems: () => undefined, searchSuppliers: () => Promise.resolve([]),
      },
    },
    { provide: PURCHASE_ORDER_WINDOW, useValue: { open: (id: string, options?: PurchaseOrderWindowOptions) => w.opened.push({ id, options }) } },
    { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
  ];
}

export const writes = (w: LineWorld) => w.calls.filter((c) => c.method !== 'GET');

const words = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? null;

/** The line's window over a faked API, for the specs of one step: the item rows, the main button, what is said and sent. */
export async function openLine(world: Partial<LineWorld>, inputs: Record<string, unknown> = {}) {
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  const w = newWorld(world);
  TestBed.configureTestingModule({ providers: [provideRouter([]), ...lineProviders(w)] });
  const fixture = TestBed.createComponent(KitchenLineWindow);
  const el = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const byId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const click = async (id: string) => {
    byId(id)!.querySelector('button')!.click();
    await settle();
  };
  const field = (label: string, item?: string) => {
    const scope = item ? el.querySelector(`[role="group"][aria-label="${item}"]`)! : byId('line-step')!;
    const named = [...scope.querySelectorAll('label')].find((l) => words(l) === label);
    return named ? scope.querySelector<HTMLInputElement>(`#${named.getAttribute('for')}`) : null;
  };
  fixture.componentRef.setInput('lineId', 'l1');
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  await settle();
  return {
    w,
    el,
    settle,
    destroy: () => fixture.destroy(),
    byId,
    click,
    field,
    said: (id: string) => words(byId(id)),
    step: () => byId('line-step')!.getAttribute('data-step'),
    main: () => words(byId('line-main')),
    items: () => [...byId('line-step')!.querySelectorAll('[role="group"]')].map((g) => g.getAttribute('aria-label')),
    dialogs: () => el.querySelectorAll('[role="dialog"]').length,
    /** Moves the window to another line (`null` closes it). */
    show: async (lineId: string | null) => {
      fixture.componentRef.setInput('lineId', lineId);
      await settle();
    },
    set: async (input: string, value: unknown) => {
      fixture.componentRef.setInput(input, value);
      await settle();
    },
    /** What is said about a field that was refused. */
    refusal: (label: string, item?: string) => {
      const input = field(label, item)!;
      return input.getAttribute('aria-invalid') ? words(input.closest('.ams-fgroup')!.querySelector('[data-field-error]')) : null;
    },
    type: async (label: string, value: string, item?: string) => {
      const input = field(label, item)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await settle();
    },
  };
}
