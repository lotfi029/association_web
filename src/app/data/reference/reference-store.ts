import { categoryRows } from '@util/category-tree';
import { Injectable, computed, inject, signal, untracked } from '@angular/core';
import { firstValueFrom, forkJoin, of, type Observable } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import {
  BeneficiariesPermissions,
  FinancePermissions,
  InventoryPermissions,
  KitchenPermissions,
  SuppliersPermissions,
} from '@core/permissions/permissions';
import type {
  BeneficiarySummary,
  CategorySummary,
  ItemSummary,
  MealSummary,
  SupplierSummary,
  UnitOfMeasureSummary,
  WarehouseSummary,
} from './models/master-data.model';
import type {
  BeneficiaryLookupItem,
  EmployeeLookupItem,
  ProductLookupItem,
  SupplierLookupItem,
  WarehouseLookupItem,
} from './models/reference.model';
import { FinanceNamesStore } from './finance-names.store';
import { FundScopeStore } from './fund-scope.store';
import { SessionResets } from '@core/auth/session-resets';
import { MealBatchCache } from './meal-batch-cache';
import { MasterDataApiService } from './services/master-data-api.service';
import { ReferenceLookupsApiService } from './services/reference-lookups-api.service';

/** INV3-W1: an item as every screen reads it, whichever source fed it (`/api/inventory/items` for `Products.View`, else
 * the kitchen lookup `/api/kitchen/lookups/products`). An item has ONE stock unit (C6); a document line may use another
 * unit only through a conversion (`/items/{id}/uoms`). */
export interface ReferenceItem {
  readonly id: string;
  /** The item code (`ITM-00001` when generated); '' from the kitchen lookup. */
  readonly code: string;
  readonly nameAr: string;
  /** The stock unit's name and fraction rule. */
  readonly unitNameAr: string;
  readonly allowsFractions: boolean;
  readonly isActive: boolean;
  /** The stock unit id (V3: the item's only stock unit). Known from the whole item list only. */
  readonly stockUomId?: string | null;
  /** @deprecated INV3: the stock unit, under its INV2 name — read `stockUomId`. Kept while the INV2 screens remain (W2/W3). */
  readonly unitOfMeasureId?: string | null;
  /** Plain, Template or Variant; known from the whole item list only. Pickers offer Plain and Variant (D4). */
  readonly kind?: 'Plain' | 'Template' | 'Variant';
  readonly variantOfId?: string | null;
  readonly groupId?: string | null;
  /** LR: known only from the whole item list (`Inventory.Products.View`); a lookup-resolved item reads false. */
  readonly isLendable?: boolean;
  /** @deprecated INV3: there are no batches; always undefined. Removed with the INV2 screens (W2/W3). */
  readonly isBatchTracked?: boolean;
}

export interface ReferenceWarehouse {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
  /** INV2-S8: a kitchen store (named like any warehouse, kept out of `activeWarehouses`' pickers). */
  readonly isKitchenStore?: boolean;
  /** D2: a transfer into it waits «في الطريق» until received (known from the whole warehouse list only). */
  readonly requireReceiving?: boolean;
}

export interface ReferenceKitchen {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

export interface ReferenceBeneficiary {
  readonly id: string;
  readonly number: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
  /** FC A1: the family is «موقوفة» (allowed; the picker warns). */
  readonly isSuspended?: boolean;
}

export interface ReferenceEmployee {
  readonly id: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
}

/** A load-once, index-by-id cache for a small master list — the branch of each entity's source
 * used when the caller holds that entity's own real `*.View` permission. `ensureLoaded()` is
 * idempotent and safe to call from a template/computed; `invalidate()` is the hook every future
 * master-data write (M1+) calls so the next read is fresh. */
class WholeListCache<TRaw, TNormalized> {
  private readonly _rows = signal<readonly TRaw[] | null>(null);
  private inFlight: Promise<void> | null = null;
  private lastError: unknown;
  /** WEB-5: bumped by `invalidate()` so a load that started before it never writes the previous session's rows. */
  private generation = 0;

  constructor(
    private readonly load: () => Observable<readonly TRaw[]>,
    private readonly idOf: (row: TRaw) => string,
    private readonly normalize: (row: TRaw) => TNormalized,
  ) {}

  readonly byId = computed<ReadonlyMap<string, TNormalized>>(() => {
    const rows = this._rows();
    if (!rows) return new Map();
    return new Map(rows.map((row) => [this.idOf(row), this.normalize(row)]));
  });

  readonly raw = computed(() => this._rows() ?? []);

  /** Waits for the list, asking again if it failed before; rejects with the error when it still does not come. */
  async arrive(): Promise<void> {
    this.ensureLoaded();
    await this.inFlight;
    if (this._rows() === null) throw this.lastError;
  }

  /** M9 F17: a failed load leaves `_rows` at `null` (unloaded), not `[]` — matching `ScopeStore`'s
   * own already-correct behavior. Caching a failure as a permanent empty list meant a transient
   * network error poisoned this cache for the rest of the session, with no way to retry short of a
   * full reload; leaving it unloaded means the next `ensureLoaded()` call (e.g. the next time a
   * page that needs this list mounts) genuinely retries. */
  ensureLoaded(): void {
    if (this._rows() !== null || this.inFlight) return;
    const generation = this.generation;
    this.inFlight = firstValueFrom(this.load())
      .then((rows) => {
        if (generation === this.generation) this._rows.set(rows);
      })
      .catch((error: unknown) => {
        this.lastError = error; // _rows stays unset so the next call retries
      })
      .finally(() => {
        if (generation === this.generation) this.inFlight = null;
      });
  }

  invalidate(): void {
    this.generation++;
    this._rows.set(null);
    this.inFlight = null;
  }
}

/** A debounced (~50ms), id-batching resolve cache — for entities addressed by id across many
 * documents (an issue's `IssuedByEmployeeId`, a distribution line's `ProductId`) where fetching
 * the whole list up front would be wasteful or impossible (no whole-list route the caller is
 * allowed to call). Multiple `request(ids)` calls issued within the debounce window merge into one
 * HTTP call, per the M0 brief's own "50 ms batch `resolve*(ids)` loader" requirement. */
/** Ids per `?ids=` request. The API accepts 200 (`reference-lookups-api.service.ts`'s `MAX_LOOKUP_IDS`), but 200 GUIDs
 * make an ~8.2 KB query string — past Kestrel's 8 KB request line, answered 414 before the endpoint runs (D6: seen once
 * the dev data held > 200 suppliers). 150 ids ≈ 6.2 KB leaves room for the path and the other parameters. `BatchIdCache`
 * chunks *before* calling `fetchByIds`, so a single call never carries more than this many ids. */
const BATCH_CHUNK_SIZE = 150;

class BatchIdCache<TRaw, TNormalized> {
  private readonly _resolved = signal<ReadonlyMap<string, TNormalized>>(new Map());
  private readonly pending = new Set<string>();
  /** W3 (web chain): ids a fetch came back without — never asked again until `invalidate()`. Without it an id the
   * server doesn't return (a kitchen store missing from a Main-only lookup) looped: each flush wrote `resolved`, the
   * caller's effect re-ran, the id was still unknown, and it was fetched again (161 calls in 10 s on a delivery). */
  private readonly missing = new Set<string>();
  private readonly inFlight = new Set<Promise<void>>();
  private lastError: unknown;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;

  constructor(
    private readonly fetchByIds: (ids: readonly string[]) => Observable<readonly TRaw[]>,
    private readonly idOf: (row: TRaw) => string,
    private readonly normalize: (row: TRaw) => TNormalized,
    private readonly debounceMs = 50,
  ) {}

  readonly resolved = this._resolved.asReadonly();

  /** Schedules `ids` for resolution; ids already resolved or already pending are skipped. Safe to
   * call repeatedly (e.g. once per rendered row) — it only ever grows the pending set until the
   * debounce timer flushes it. */
  request(ids: readonly string[]): void {
    // untracked: a caller's effect must not come to depend on `resolved` just by asking (see `missing`).
    const known = untracked(this._resolved);
    let changed = false;
    for (const id of ids) {
      if (!id || known.has(id) || this.pending.has(id) || this.missing.has(id)) continue;
      this.pending.add(id);
      changed = true;
    }
    if (!changed) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.debounceMs);
  }

  /** Asks for `ids` at once and waits; rejects with the error when some failed (not for ids the server does not know). */
  async arrive(ids: readonly string[]): Promise<void> {
    this.request(ids);
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.flush();
    }
    await Promise.all(this.inFlight);
    if (ids.some((id) => id && !this._resolved().has(id) && !this.missing.has(id))) throw this.lastError;
  }

  /** M0.1-5: splits `ids` into ≤150-id chunks (D6: was 200 — see `BATCH_CHUNK_SIZE`) and runs them in parallel with `forkJoin` — a single
   * `fetchByIds(ids)` call used to silently rely on `idsParams`' own `.slice(0, 200)`, so a batch
   * past 200 (450 ids -> 3 chunks of 200/200/50) would drop everything beyond the 200th with no
   * error and no way for the caller to notice. */
  private flush(): void {
    this.timer = null;
    const ids = [...this.pending];
    this.pending.clear();
    if (ids.length === 0) return;
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += BATCH_CHUNK_SIZE) {
      chunks.push(ids.slice(i, i + BATCH_CHUNK_SIZE));
    }
    const generation = this.generation;
    const load = firstValueFrom(forkJoin(chunks.map((chunk) => this.fetchByIds(chunk))))
      .then((chunkResults) => {
        if (generation !== this.generation) return; // WEB-5: invalidated (sign-out) while in flight
        this._resolved.update((current) => {
          const next = new Map(current);
          for (const rows of chunkResults) {
            for (const row of rows) next.set(this.idOf(row), this.normalize(row));
          }
          for (const id of ids) if (!next.has(id)) this.missing.add(id);
          return next;
        });
      })
      .catch((error: unknown) => {
        this.lastError = error;
        // Leave the ids unresolved — the caller falls back to showing the raw id. Not fatal.
      })
      .finally(() => this.inFlight.delete(load));
    this.inFlight.add(load);
  }

  invalidate(): void {
    this.generation++;
    this._resolved.set(new Map());
    this.pending.clear();
    this.missing.clear();
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** W0 (R1): a supplier as every screen reads it, from either source (the full `/api/suppliers` list or the slim
 * `/api/suppliers/lookup`). */
export interface ReferenceSupplier {
  readonly id: string;
  readonly nameAr: string;
  readonly supplierType: string;
  readonly isActive: boolean;
}

/** The ids whose names a caller needs, by what they are. */
export interface NameIds {
  readonly items: readonly string[];
  readonly warehouses: readonly string[];
  readonly suppliers: readonly string[];
  readonly beneficiaries: readonly string[];
  readonly employees: readonly string[];
  /** Units of measure, for a caller that prints quantities. */
  readonly units?: readonly string[];
}

/** The permissions `GET /api/suppliers/lookup` accepts (`SupplierEndpoints.cs`, `RequireAnyPermission`). */
const SUPPLIER_LOOKUP_PERMISSIONS = [
  SuppliersPermissions.Suppliers.View,
  KitchenPermissions.Store.View,
  KitchenPermissions.Production.Create,
  KitchenPermissions.MealDistributions.Create,
  KitchenPermissions.MealDistributions.View,
  FinancePermissions.Transactions.Create,
  BeneficiariesPermissions.Sponsorships.View,
] as const;

/** What names a warehouse: the whole list, or `GET /api/kitchen/lookups/warehouses` (`kitchen-lookups-api.service.ts`). */
const WAREHOUSE_NAME_PERMISSIONS = [
  InventoryPermissions.Warehouses.View,
  KitchenPermissions.Production.View,
  KitchenPermissions.Meals.View,
  KitchenPermissions.Stock.View,
  KitchenPermissions.Settings.View,
] as const;

/** What names a family: the whole list, or `GET /api/kitchen/lookups/beneficiaries`. */
const BENEFICIARY_NAME_PERMISSIONS = [BeneficiariesPermissions.Beneficiaries.View, KitchenPermissions.MealDistributions.View] as const;

/**
 * M0. Signal caches for the reference data every module screen needs to resolve an id into a
 * display name — items, units, item groups, warehouses, kitchens, meals, suppliers,
 * beneficiaries and employee names — each picking its HTTP source by the current user's own
 * permissions (`docs/WEB-MODULES-PLAN.md` §3.1): a user with the entity's real `*.View` permission
 * reads the full master list; a Kitchen-only user (no Inventory/HR permissions at all) falls back
 * to the narrower B1 lookup endpoints built for exactly that gap (plan §2, gap G1/G2).
 *
 * No module screen calls into this yet — HR/Identity is untouched, and Inventory/Suppliers/
 * Beneficiaries/Kitchen screens don't exist until M1-M8 — so every cache here is mechanism only,
 * proven by construction (verbatim endpoint sources, real permission strings) rather than by a
 * live consumer. `invalidateAll()` exists for the same reason: the hook M1's first product-write
 * screen calls, not exercised by anything in M0 itself.
 */
@Injectable({ providedIn: 'root' })
export class ReferenceStore {
  private readonly permissions = inject(PermissionService);
  /** W8: the header fund pick and the finance names — reset with everything else below. */
  private readonly fundScope = inject(FundScopeStore);
  private readonly financeNames = inject(FinanceNamesStore);
  private readonly masterData = inject(MasterDataApiService);
  private readonly lookups = inject(ReferenceLookupsApiService);
  private readonly mealBatchCache = inject(MealBatchCache);
  private readonly sessionResets = inject(SessionResets);

  // ─── Categories / units — single source (Inventory.*.View); no Kitchen-side lookup exists for
  // either, so a Kitchen-only caller simply gets an empty cache (nothing in M0 needs them yet). ──

  // M0.1-4: every whole-list cache below loads with `includeInactive: true` (the API defaults to
  // `false`, which used to hide deactivated rows entirely — even from `resolve*`/`byId` lookups
  // that just need a name for an id already on a document). Screens that must not *offer* an
  // inactive row (pickers) use the `activeX()` computed filters further down instead of the raw map.

  private readonly categoriesCache = new WholeListCache<CategorySummary, CategorySummary>(
    () =>
      this.permissions.has(InventoryPermissions.Categories.View) ? this.masterData.categories(true) : emptyOf<CategorySummary>(),
    (row) => row.id,
    (row) => row,
  );

  private readonly unitsCache = new WholeListCache<UnitOfMeasureSummary, UnitOfMeasureSummary>(
    () =>
      // UOM: a movement or count line chooses its unit, so the unit list opens to whoever writes those.
      this.permissions.hasAny([
        InventoryPermissions.Units.View,
        InventoryPermissions.StockEntries.View,
        InventoryPermissions.StockCounts.View,
        // KW: recipe ingredients name their unit (the API admits Kitchen.Meals.View on this list; never Store.View).
        KitchenPermissions.Meals.View,
      ])
        ? this.masterData.unitsOfMeasure(true)
        : emptyOf<UnitOfMeasureSummary>(),
    (row) => row.id,
    (row) => row,
  );

  private readonly warehousesWholeCache = new WholeListCache<WarehouseSummary, ReferenceWarehouse>(
    () =>
      this.permissions.has(InventoryPermissions.Warehouses.View) ? this.masterData.warehouses(true, 'All') : emptyOf<WarehouseSummary>(),
    (row) => row.id,
    (row) => ({
      id: row.id,
      code: row.code,
      nameAr: row.nameAr,
      isActive: row.isActive,
      isKitchenStore: row.isKitchenStore ?? false,
      requireReceiving: row.requireReceiving ?? false,
    }),
  );

  private readonly kitchenWarehousesBatch = new BatchIdCache<WarehouseLookupItem, ReferenceWarehouse>(
    // W3: Main warehouses and kitchen stores (a delivery or issue from a kitchen's own store names it too).
    () => this.lookups.kitchenWarehouses('All'),
    (row) => row.id,
    (row) => ({ id: row.id, code: row.code, nameAr: row.nameAr, isActive: row.isActive }),
  );

  private readonly mealsCache = new WholeListCache<MealSummary, MealSummary>(
    () => (this.permissions.has(KitchenPermissions.Meals.View) ? this.masterData.meals(true) : emptyOf<MealSummary>()),
    (row) => row.id,
    (row) => row,
  );

  private readonly suppliersCache = new WholeListCache<SupplierSummary, ReferenceSupplier>(
    () =>
      this.permissions.has(SuppliersPermissions.Suppliers.View) ? this.masterData.suppliers(true) : emptyOf<SupplierSummary>(),
    (row) => row.id,
    (row) => ({ id: row.id, nameAr: row.nameAr, supplierType: row.supplierType, isActive: row.isActive }),
  );

  /** W0 (R1): Kitchen and Finance roles don't hold `Suppliers.View` (FIX-3 C8: 403 on `/api/suppliers`), so every
   * sponsor, donor or payee id they see resolves through `/api/suppliers/lookup?ids=` (chunked ≤ 150). */
  private readonly suppliersLookupBatch = new BatchIdCache<SupplierLookupItem, ReferenceSupplier>(
    (ids) => this.lookups.supplierLookup({ ids, activeOnly: false }),
    (row) => row.id,
    (row) => ({ id: row.id, nameAr: row.nameAr, supplierType: row.supplierType, isActive: row.isActive }),
  );

  // ─── Products / beneficiaries / employees — two sources apiece, picked by permission. ─────────

  private readonly itemsWholeCache = new WholeListCache<ItemSummary, ItemSummary>(
    () => (this.permissions.has(InventoryPermissions.Products.View) ? this.masterData.items(true) : emptyOf<ItemSummary>()),
    (row) => row.id,
    (row) => row,
  );

  /** INV3-W AF-2: an item created after the whole list loaded (or by another user) resolves through `/items?ids=`. */
  private readonly itemsMissBatch = new BatchIdCache<ItemSummary, ItemSummary>(
    (ids) => this.masterData.itemsByIds(ids),
    (row) => row.id,
    (row) => row,
  );

  private readonly kitchenProductsBatch = new BatchIdCache<ProductLookupItem, ReferenceItem>(
    (ids) => this.lookups.kitchenProducts({ ids }),
    (row) => row.id,
    (row) => ({ id: row.id, code: row.sku, nameAr: row.nameAr, unitNameAr: row.unitNameAr, allowsFractions: row.allowsFractions, isActive: row.isActive }),
  );

  private readonly beneficiariesWholeCache = new WholeListCache<BeneficiarySummary, ReferenceBeneficiary>(
    () =>
      this.permissions.has(BeneficiariesPermissions.Beneficiaries.View)
        ? this.masterData.beneficiaries(true)
        : emptyOf<BeneficiarySummary>(),
    (row) => row.id,
    (row) => ({ id: row.id, number: row.familyNumber, fullNameAr: row.nameAr, isActive: row.isActive, isSuspended: row.status === 'Suspended' }),
  );

  private readonly kitchenBeneficiariesBatch = new BatchIdCache<BeneficiaryLookupItem, ReferenceBeneficiary>(
    (ids) => this.lookups.kitchenBeneficiaries({ ids }),
    (row) => row.id,
    (row) => ({ id: row.id, number: row.number, fullNameAr: row.fullNameAr, isActive: row.isActive }),
  );

  /** Employee-name resolution has no "whole list" branch at all (`GET /api/employees` is paged
   * and gated on `HR.Employees.View`, which most Inventory/Kitchen roles never hold — B1's whole
   * reason for existing, per plan gap G2). Both branches here are batch lookups; which one fires
   * depends on which permission the caller holds. */
  private readonly inventoryEmployeeNamesBatch = new BatchIdCache<EmployeeLookupItem, ReferenceEmployee>(
    (ids) => this.lookups.inventoryEmployeeNames(ids),
    (row) => row.id,
    normalizeEmployee,
  );

  private readonly kitchenEmployeeNamesBatch = new BatchIdCache<EmployeeLookupItem, ReferenceEmployee>(
    (ids) => this.lookups.kitchenEmployeeNames(ids),
    (row) => row.id,
    normalizeEmployee,
  );

  // ─── Public reactive reads ──────────────────────────────────────────────────────────────────

  readonly categories = computed(() => {
    this.categoriesCache.ensureLoaded();
    return this.categoriesCache.byId();
  });

  readonly units = computed(() => {
    this.unitsCache.ensureLoaded();
    return this.unitsCache.byId();
  });

  readonly meals = computed(() => {
    this.mealsCache.ensureLoaded();
    return this.mealsCache.byId();
  });

  /** W0 (R1): the whole list for `Suppliers.View` holders; otherwise whatever `resolveSuppliers()` has fetched
   * through the lookup so far. */
  readonly suppliers = computed<ReadonlyMap<string, ReferenceSupplier>>(() => {
    if (this.permissions.has(SuppliersPermissions.Suppliers.View)) {
      this.suppliersCache.ensureLoaded();
      return this.suppliersCache.byId();
    }
    return this.suppliersLookupBatch.resolved();
  });

  /** W0 (R1): true when the caller may use `GET /api/suppliers/lookup` at all (the picker's gate). */
  readonly canLookupSuppliers = computed(() => SUPPLIER_LOOKUP_PERMISSIONS.some((p) => this.permissions.has(p)));

  /** The caller has a source for a warehouse's name, and for a family's: the whole list or the lookup by id. */
  readonly canNameWarehouses = computed(() => WAREHOUSE_NAME_PERMISSIONS.some((p) => this.permissions.has(p)));
  readonly canNameBeneficiaries = computed(() => BENEFICIARY_NAME_PERMISSIONS.some((p) => this.permissions.has(p)));

  /** Merges the Inventory whole-list branch (if the caller holds `Inventory.Warehouses.View`)
   * with whatever the Kitchen batch branch has resolved so far — a caller with neither
   * permission simply resolves nothing, which is correct (nobody without one of those two
   * permissions has any business identifying a warehouse by id). */
  readonly warehouses = computed<ReadonlyMap<string, ReferenceWarehouse>>(() => {
    if (this.permissions.has(InventoryPermissions.Warehouses.View)) {
      this.warehousesWholeCache.ensureLoaded();
      return this.warehousesWholeCache.byId();
    }
    return this.kitchenWarehousesBatch.resolved();
  });

  /** INV3-W1: every item by id (inactive and templates included - R1, a name never filters). The whole list for
   * `Products.View`, plus what `resolveItems` fetched since; the kitchen lookup otherwise. */
  readonly items = computed<ReadonlyMap<string, ReferenceItem>>(() => {
    if (this.permissions.has(InventoryPermissions.Products.View)) {
      this.itemsWholeCache.ensureLoaded();
      this.unitsCache.ensureLoaded();
      const units = this.unitsCache.byId();
      const normalized = new Map<string, ReferenceItem>();
      const add = (row: ItemSummary) => {
        const unit = units.get(row.stockUomId);
        normalized.set(row.id, {
          id: row.id,
          code: row.code,
          nameAr: row.nameAr,
          unitNameAr: unit?.nameAr ?? '',
          allowsFractions: unit?.allowsFractions ?? false,
          isActive: row.isActive,
          stockUomId: row.stockUomId,
          unitOfMeasureId: row.stockUomId,
          kind: row.kind,
          variantOfId: row.variantOfId,
          groupId: row.itemGroupId,
          isLendable: row.isLendable,
        });
      };
      for (const row of this.itemsWholeCache.raw()) add(row);
      for (const row of this.itemsMissBatch.resolved().values()) if (!normalized.has(row.id)) add(row);
      return normalized;
    }
    return this.kitchenProductsBatch.resolved();
  });

  readonly beneficiaries = computed<ReadonlyMap<string, ReferenceBeneficiary>>(() => {
    if (this.permissions.has(BeneficiariesPermissions.Beneficiaries.View)) {
      this.beneficiariesWholeCache.ensureLoaded();
      return this.beneficiariesWholeCache.byId();
    }
    return this.kitchenBeneficiariesBatch.resolved();
  });

  // ─── `activeX()` — the same maps filtered to `isActive`, for pickers that must not *offer* a
  // deactivated row (a resolved id still reads its name from the unfiltered map above, so a
  // deactivated product on an old document still shows its name — only the picker excludes it). ──

  readonly activeCategories = computed(() => onlyActive(this.categories()));
  /** CAT: the one option list for every category picker — active categories in tree order, labelled by their full
   * path («أغذية / حبوب / أرز»), so two sub-categories with the same name are never confused. */
  readonly categoryOptions = computed<readonly { readonly value: string; readonly label: string }[]>(() =>
    categoryRows([...this.activeCategories().values()]).map((r) => ({ value: r.category.id, label: r.category.pathAr || r.pathAr })),
  );
  /** CAT: a category's full path for display; «—» while the list loads (R1: never the id). */
  categoryPath(id: string | null | undefined): string {
    const c = id ? this.categories().get(id) : undefined;
    return c ? c.pathAr || c.nameAr : '—';
  }
  readonly activeUnits = computed(() => onlyActive(this.units()));
  readonly activeMeals = computed(() => onlyActive(this.meals()));
  readonly activeSuppliers = computed(() => onlyActive(this.suppliers()));
  /** The active main warehouses (pickers). INV2-S8: `warehouses()` also names the kitchen stores (a kitchen return's or a
   * kitchen-store entry's warehouse), which the pickers that listed main warehouses only keep leaving out. */
  readonly activeWarehouses = computed(() => new Map([...onlyActive(this.warehouses())].filter(([, w]) => !w.isKitchenStore)));
  /** The items a picker may offer: active, never a template (D4 - a template is never stocked). */
  readonly activeItems = computed(() => new Map([...onlyActive(this.items())].filter(([, i]) => i.kind !== 'Template')));
  readonly activeBeneficiaries = computed(() => onlyActive(this.beneficiaries()));

  /** Employee id -> name, merged across whichever of the two batch lookups this caller can use.
   * A caller with neither `Inventory.Warehouses.View` nor `Kitchen.Production.View` (e.g. plain HR)
   * resolves nothing here — HR already has its own employee list and drawer, unaffected by M0. */
  readonly employeeNames = computed<ReadonlyMap<string, ReferenceEmployee>>(() => {
    const merged = new Map<string, ReferenceEmployee>();
    for (const [id, row] of this.inventoryEmployeeNamesBatch.resolved()) merged.set(id, row);
    for (const [id, row] of this.kitchenEmployeeNamesBatch.resolved()) merged.set(id, row);
    return merged;
  });

  // ─── resolve*(ids) batch loaders — schedule a debounced fetch; read the result back off the
  // matching signal above once it lands. ─────────────────────────────────────────────────────

  /** R1: names for item ids on a page. `Products.View`: only ids the whole list doesn't have yet (AF-2 `?ids=`, chunked ≤
   * 150); otherwise the kitchen lookup. */
  resolveItems(ids: readonly string[]): void {
    if (!this.permissions.has(InventoryPermissions.Products.View)) {
      this.kitchenProductsBatch.request(ids);
      return;
    }
    const loaded = untracked(this.itemsWholeCache.raw);
    if (loaded.length === 0) return; // the whole list is still loading - it will name them
    const known = new Set(loaded.map((r) => r.id));
    this.itemsMissBatch.request(ids.filter((id) => id && !known.has(id)));
  }

  /** A no-op for `Beneficiaries.View` (the whole list has every id) and for a caller the lookup would refuse. */
  resolveBeneficiaries(ids: readonly string[]): void {
    if (this.permissions.has(BeneficiariesPermissions.Beneficiaries.View) || !this.canNameBeneficiaries()) return;
    this.kitchenBeneficiariesBatch.request(ids);
  }

  /** As `resolveBeneficiaries`, for warehouses. */
  resolveWarehouses(ids: readonly string[]): void {
    if (this.permissions.has(InventoryPermissions.Warehouses.View) || !this.canNameWarehouses()) return;
    this.kitchenWarehousesBatch.request(ids);
  }

  /** W0 (R1): resolves supplier names for a caller without `Suppliers.View` (a no-op for one who has it — the
   * whole list already covers every id — and for one who can't use the lookup either). */
  resolveSuppliers(ids: readonly string[]): void {
    if (this.permissions.has(SuppliersPermissions.Suppliers.View) || !this.canLookupSuppliers()) return;
    this.suppliersLookupBatch.request(ids);
  }

  /** W0 (R1): the `SupplierLookupPicker`'s search — active suppliers matching `search`, optionally one `type`
   * (`Donor`, `Vendor` or a supplier type) or the types one `feature` takes. Returns [] for a caller who can't use the lookup (never a 403). */
  searchSuppliers = (query: { readonly search: string; readonly type?: string; readonly feature?: string; readonly activeOnly?: boolean }): Promise<
    readonly ReferenceSupplier[]
  > => {
    if (!this.canLookupSuppliers()) return Promise.resolve([]);
    return firstValueFrom(
      this.lookups.supplierLookup({ search: query.search || undefined, type: query.type, feature: query.feature, activeOnly: query.activeOnly ?? true }),
    ).then((rows) => rows.map((row) => ({ id: row.id, nameAr: row.nameAr, supplierType: row.supplierType, isActive: row.isActive })));
  };

  resolveEmployeeNames(ids: readonly string[]): void {
    if (this.permissions.has(InventoryPermissions.Warehouses.View)) {
      this.inventoryEmployeeNamesBatch.request(ids);
    } else if (this.permissions.has(KitchenPermissions.Production.View)) {
      this.kitchenEmployeeNamesBatch.request(ids);
    }
  }

  /** The names of these ids, all at once, for a caller that cannot show them later (a report about to print rows it never
   * showed). Rejects when a lookup fails; an id the server does not know, or this user has no source for, is no failure. */
  async loadNames(ids: NameIds): Promise<void> {
    const has = (permission: string) => this.permissions.has(permission);
    const load: { readonly [K in keyof NameIds]-?: (wanted: readonly string[]) => Promise<void> | undefined } = {
      items: (wanted) => (has(InventoryPermissions.Products.View) ? this.loadItems(wanted) : this.kitchenProductsBatch.arrive(wanted)),
      warehouses: (wanted) =>
        has(InventoryPermissions.Warehouses.View) ? this.warehousesWholeCache.arrive() : this.kitchenWarehousesBatch.arrive(wanted),
      suppliers: (wanted) => {
        if (has(SuppliersPermissions.Suppliers.View)) return this.suppliersCache.arrive();
        return this.canLookupSuppliers() ? this.suppliersLookupBatch.arrive(wanted) : undefined;
      },
      beneficiaries: (wanted) =>
        has(BeneficiariesPermissions.Beneficiaries.View) ? this.beneficiariesWholeCache.arrive() : this.kitchenBeneficiariesBatch.arrive(wanted),
      employees: (wanted) => {
        if (has(InventoryPermissions.Warehouses.View)) return this.inventoryEmployeeNamesBatch.arrive(wanted);
        return has(KitchenPermissions.Production.View) ? this.kitchenEmployeeNamesBatch.arrive(wanted) : undefined;
      },
      units: () => this.unitsCache.arrive(),
    };
    const kinds = Object.keys(load) as (keyof NameIds)[];
    await Promise.all(
      kinds.map((kind) => {
        const wanted = (ids[kind] ?? []).filter(Boolean);
        return wanted.length > 0 ? load[kind](wanted) : undefined;
      }),
    );
  }

  private async loadItems(ids: readonly string[]): Promise<void> {
    await this.itemsWholeCache.arrive();
    const known = this.itemsWholeCache.byId();
    await this.itemsMissBatch.arrive(ids.filter((id) => !known.has(id)));
  }

  /** Called after a confirmed master-data write (so the next read is fresh) and on every session change — sign-out
   * (`shell.ts`), login, change-password, the departments self-sign-out. WEB-5 / LW-3: it also resets the root stores
   * that would otherwise carry the previous user's data into the next session (loan setup, category kinds, loan
   * readiness); every cache drops a load still in flight for the previous session. */
  /** RVF: after a unit write - only the units list reloads (invalidateAll reset every session store and blanked the names
   *  a form had resolved, mid-form). */
  invalidateUnits(): void {
    this.unitsCache.invalidate();
  }

  /** RVF: after a category write - only the category tree reloads. */
  invalidateCategories(): void {
    this.categoriesCache.invalidate();
  }

  /** RVF: after an item write - only the item list and its lookups reload. */
  invalidateItems(): void {
    this.itemsWholeCache.invalidate();
    this.itemsMissBatch.invalidate();
    this.kitchenProductsBatch.invalidate();
  }

  invalidateAll(): void {
    this.sessionResets.resetAll();
    this.fundScope.reset();
    this.financeNames.reset();
    this.categoriesCache.invalidate();
    this.unitsCache.invalidate();
    this.warehousesWholeCache.invalidate();
    this.kitchenWarehousesBatch.invalidate();
    this.mealsCache.invalidate();
    this.suppliersCache.invalidate();
    this.suppliersLookupBatch.invalidate();
    this.mealBatchCache.clear();
    this.itemsWholeCache.invalidate();
    this.itemsMissBatch.invalidate();
    this.kitchenProductsBatch.invalidate();
    this.beneficiariesWholeCache.invalidate();
    this.kitchenBeneficiariesBatch.invalidate();
    this.inventoryEmployeeNamesBatch.invalidate();
    this.kitchenEmployeeNamesBatch.invalidate();
  }
}

function normalizeEmployee(row: EmployeeLookupItem): ReferenceEmployee {
  return { id: row.id, employeeNumber: row.employeeNumber, fullNameAr: row.fullNameAr, isActive: row.isActive };
}

/** A caller with neither branch's permission gets a cache that resolves to nothing, rather than
 * an HTTP call that would 403. */
function emptyOf<T>(): Observable<readonly T[]> {
  return of([] as readonly T[]);
}

function onlyActive<T extends { readonly isActive: boolean }>(map: ReadonlyMap<string, T>): ReadonlyMap<string, T> {
  const result = new Map<string, T>();
  for (const [id, row] of map) {
    if (row.isActive) result.set(id, row);
  }
  return result;
}
