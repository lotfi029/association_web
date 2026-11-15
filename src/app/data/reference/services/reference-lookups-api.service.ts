import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  BeneficiaryLookupItem,
  EmployeeLookupItem,
  MyKitchenScope,
  MyWarehouseScope,
  ProductLookupItem,
  ReferenceMealBatch,
  SupplierLookupItem,
  WarehouseLookupItem,
} from '../models/reference.model';

/** Ids are capped at 200 per B1's own contract (a 201st id gets a 400) — this client sends
 * whatever it's given and lets the API reject an oversized batch; `reference-store.ts`'s batch
 * loader is what actually keeps requests under the cap in practice. */
const MAX_LOOKUP_IDS = 200;

/**
 * M0. The 9 read-only endpoints the API's companion session ("B1", `accosiation_api` branch
 * `web-support-b1`) adds — one method per endpoint. `web-support-b1` did not exist yet when this
 * file was first drafted against the pinned contract in `docs/WEB-MODULES-PLAN.md` §2; it appeared
 * mid-session and every route/shape here was re-verified live against its actual source and a
 * running instance (see PROGRESS.md's M0 entry) — nothing here is still "pinned but unconfirmed".
 *
 * One thing the pinned contract got wrong and the live re-check caught: `ids` is a `Guid[]`
 * **query-array** parameter (ASP.NET Core minimal API's native array binding), which requires the
 * REPEATED-key form `?ids=<a>&ids=<b>` — confirmed live: a single comma-joined `?ids=<a>,<b>` value
 * gets a flat 400 with no body, `?ids=<a>&ids=<b>` returns 200. `HttpParams.append('ids', id)` per
 * id, not a single joined string, is what actually produces the repeated-key form on the wire.
 *
 * Every route's own `RequirePermission` gate is enforced server-side; nothing here re-checks it —
 * same convention as every other `*ApiService` in this codebase.
 */
@Injectable({ providedIn: 'root' })
export class ReferenceLookupsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Warehouses.AssignKeeper`. */
  warehouseKeeperCandidates(search: string, take = 20) {
    return this.http.get<readonly EmployeeLookupItem[]>('/api/inventory/warehouses/keeper-candidates', {
      params: { search, take },
    });
  }

  /** `Kitchen.Kitchens.AssignStaff`. */
  kitchenStaffCandidates(search: string, take = 20) {
    return this.http.get<readonly EmployeeLookupItem[]>('/api/kitchens/staff-candidates', {
      params: { search, take },
    });
  }

  /** `Inventory.Warehouses.View`. Capped at 200 ids (400 above) — see `MAX_LOOKUP_IDS`. */
  inventoryEmployeeNames(ids: readonly string[]) {
    return this.http.get<readonly EmployeeLookupItem[]>('/api/inventory/lookups/employees', {
      params: idsParams(ids),
    });
  }

  /** `Kitchen.Kitchens.View`. Capped at 200 ids. */
  kitchenEmployeeNames(ids: readonly string[]) {
    return this.http.get<readonly EmployeeLookupItem[]>('/api/kitchen/lookups/employees', {
      params: idsParams(ids),
    });
  }

  /** `Kitchen.Kitchens.View`. `search`/`ids`/`take` are all optional per the live contract — pass
   * whichever the caller has (an entity-picker search, or a batch resolve by id). */
  kitchenProducts(options: { readonly search?: string; readonly ids?: readonly string[]; readonly take?: number }) {
    return this.http.get<readonly ProductLookupItem[]>('/api/kitchen/lookups/products', {
      params: toParams(options),
    });
  }

  /** `Kitchen.Kitchens.View`. No `search`/`ids`/`take` in the live contract — the Kitchen module's
   * own warehouse lookup is a short, unfiltered list. KS-A1 (S2): the API lists Main warehouses by default and the
   * kitchen stores only with `kind=Kitchen` — W3 (web chain) passes the kind, and the store asks for both. */
  kitchenWarehouses(kind?: 'Kitchen') {
    return this.http.get<readonly WarehouseLookupItem[]>('/api/kitchen/lookups/warehouses', kind ? { params: { kind } } : {});
  }

  /** `Kitchen.MealDistributions.View` — the one lookup gated on a different permission than the
   * rest of the Kitchen lookups (D-KIT's beneficiary-picker rule). */
  kitchenBeneficiaries(options: { readonly search?: string; readonly ids?: readonly string[]; readonly take?: number }) {
    return this.http.get<readonly BeneficiaryLookupItem[]>('/api/kitchen/lookups/beneficiaries', {
      params: toParams(options),
    });
  }

  /** W0 (R1). `GET /api/suppliers/lookup` — any of `Inventory.Suppliers.View`, `Kitchen.Store.View`,
   * `Finance.Transactions.Create`, `Finance.Sponsorships.View`. `ids` resolves exactly those (inactive too);
   * otherwise `search` / `activeOnly` (default true). `type`: `Donor` (both donor types), `Vendor`, or one
   * supplier type. At most 200 rows, no paging. */
  supplierLookup(options: {
    readonly search?: string;
    readonly ids?: readonly string[];
    readonly type?: string;
    readonly activeOnly?: boolean;
  }) {
    let params = toParams({ search: options.search, ids: options.ids });
    if (options.type) params = params.set('type', options.type);
    if (options.activeOnly !== undefined) params = params.set('activeOnly', options.activeOnly);
    return this.http.get<readonly SupplierLookupItem[]>('/api/suppliers/lookup', { params });
  }

  /** W1 (G1). `Kitchen.Stock.View`. One meal batch, for `MealBatchCache`. */
  mealBatch(id: string) {
    return this.http.get<ReferenceMealBatch>(`/api/kitchen/meal-batches/${id}`);
  }

  /** Any authenticated caller — no permission gate. Backs the header's warehouse scope selector
   * and the Storekeeper's own `wh` scope in the prototype. */
  myWarehouseScope() {
    return this.http.get<MyWarehouseScope>('/api/inventory/warehouses/mine');
  }

  /** Any authenticated caller — no permission gate. Backs the header's kitchen scope selector. */
  myKitchenScope() {
    return this.http.get<MyKitchenScope>('/api/kitchens/mine');
  }
}

/** Builds the repeated-key `ids=a&ids=b` query form — see the class doc comment for why a single
 * comma-joined value does not work against this API's `Guid[]` query-array binding.
 *
 * M0.1-5: no more silent `.slice(0, MAX_LOOKUP_IDS)` — that used to make ids past the 200th
 * quietly never resolve, with no error anywhere to explain why. Callers with more than 200 ids
 * must chunk *before* calling this (`BatchIdCache.flush()` does exactly that); a call that still
 * arrives here oversized is a real bug in that chunking, so it throws instead of truncating. */
function idsParams(ids: readonly string[]): HttpParams {
  if (ids.length > MAX_LOOKUP_IDS) {
    throw new Error(`idsParams: ${ids.length} ids exceeds the API's ${MAX_LOOKUP_IDS}-id cap per request — chunk before calling.`);
  }
  return ids.reduce((params, id) => params.append('ids', id), new HttpParams());
}

function toParams(options: { readonly search?: string; readonly ids?: readonly string[]; readonly take?: number }): HttpParams {
  let params = options.ids?.length ? idsParams(options.ids) : new HttpParams();
  if (options.search) params = params.set('search', options.search);
  if (options.take) params = params.set('take', options.take);
  return params;
}
