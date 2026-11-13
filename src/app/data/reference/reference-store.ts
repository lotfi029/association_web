import { categoryRows } from '@util/category-tree';
import { Injectable, computed, inject, signal, untracked } from '@angular/core';
import { firstValueFrom, forkJoin, map, of, type Observable } from 'rxjs';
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
  KitchenSummary,
  MealSummary,
  ProductSummary,
  SupplierSummary,
  UnitOfMeasureSummary,
  WarehouseSummary,
} from './models/master-data.model';
import type {
  BeneficiaryLookupItem,
  EmployeeLookupItem,
  ProductLookupItem,
  ReferenceBatch,
  SupplierLookupItem,
  WarehouseLookupItem,
} from './models/reference.model';
import { ActiveSeasonStore } from './active-season.store';
import { FinanceNamesStore } from './finance-names.store';
import { FundScopeStore } from './fund-scope.store';
import { SessionResets } from '@core/auth/session-resets';
import { MealBatchCache } from './meal-batch-cache';
import { MasterDataApiService } from './services/master-data-api.service';
import { ReferenceLookupsApiService } from './services/reference-lookups-api.service';

/** INV3-W0: the V3 API has no batch read; kept as a constant so the dead branch below stays typed until W1 removes it. */
const INV3_NO_BATCHES = true;

/** The cross-module normalized shape every consumer reads, regardless of which HTTP source fed
 * it (a product looks the same to an `ams-entity-picker` whether it came from
 * `/api/inventory/products` or `/api/kitchen/lookups/products`). */
export interface ReferenceProduct {
  readonly id: string;
  readonly nameAr: string;
  readonly unitNameAr: string;
  readonly allowsFractions: boolean;
  readonly isActive: boolean;
  /** UOM: the item's default unit id (null = none yet); known from the whole product list only. */
  readonly unitOfMeasureId?: string | null;
  /** LR: known only from the whole product list (`Inventory.Products.View`); a lookup-resolved product reads false. */
  readonly isLendable?: boolean;
  /** INV2-S8: known only from the whole product list (`Inventory.Products.View`); a lookup-resolved product leaves it
   * undefined (unknown). */
  readonly isBatchTracked?: boolean;
}

export interface ReferenceWarehouse {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
  /** INV2-S8: a kitchen store (named like any warehouse, kept out of `activeWarehouses`' pickers). */
  readonly isKitchenStore?: boolean;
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
      .catch(() => {
        /* leave _rows unset so the next call retries */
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
    firstValueFrom(forkJoin(chunks.map((chunk) => this.fetchByIds(chunk))))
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
      .catch(() => {
        // Leave the ids unresolved — the caller falls back to showing the raw id. Not fatal.
      });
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

/** The permissions `GET /api/suppliers/lookup` accepts (`SupplierEndpoints.cs`, `RequireAnyPermission`). */
const SUPPLIER_LOOKUP_PERMISSIONS = [
  SuppliersPermissions.Suppliers.View,
  KitchenPermissions.Store.View,
  FinancePermissions.Transactions.Create,
  FinancePermissions.Sponsorships.View,
] as const;

/**
 * M0. Signal caches for the reference data every module screen needs to resolve an id into a
 * display name — products, units, categories, warehouses, kitchens, meals, suppliers,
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
  private readonly activeSeasons = inject(ActiveSeasonStore);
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
        KitchenPermissions.Store.View,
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
    (row) => ({ id: row.id, code: row.code, nameAr: row.nameAr, isActive: row.isActive, isKitchenStore: row.isKitchenStore ?? false }),
  );

  private readonly kitchenWarehousesBatch = new BatchIdCache<WarehouseLookupItem, ReferenceWarehouse>(
    // W3: Main warehouses and kitchen stores (a delivery or issue from a kitchen's own store names it too).
    () => forkJoin([this.lookups.kitchenWarehouses(), this.lookups.kitchenWarehouses('Kitchen')]).pipe(map(([main, stores]) => [...main, ...stores])),
    (row) => row.id,
    (row) => ({ id: row.id, code: row.code, nameAr: row.nameAr, isActive: row.isActive }),
  );

  private readonly kitchensWholeCache = new WholeListCache<KitchenSummary, ReferenceKitchen>(
    () => (this.permissions.has(KitchenPermissions.Kitchens.View) ? this.masterData.kitchens(true) : emptyOf<KitchenSummary>()),
    (row) => row.id,
    (row) => ({ id: row.id, nameAr: row.nameAr, isActive: row.isActive }),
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

  private readonly productsWholeCache = new WholeListCache<ProductSummary, ProductSummary>(
    () => (this.permissions.has(InventoryPermissions.Products.View) ? this.masterData.products(true) : emptyOf<ProductSummary>()),
    (row) => row.id,
    (row) => row,
  );

  private readonly kitchenProductsBatch = new BatchIdCache<ProductLookupItem, ReferenceProduct>(
    (ids) => this.lookups.kitchenProducts({ ids }),
    (row) => row.id,
    (row) => ({ id: row.id, nameAr: row.nameAr, unitNameAr: row.unitNameAr, allowsFractions: row.allowsFractions, isActive: row.isActive }),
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

  // ─── W1 (M9.5 G7): batches, per warehouse, every page ──────────────────────────────────────
  /** `warehouseId` ('' = every warehouse in scope) → its batches, loaded page by page (200 each) until `totalCount`, so a
   * batch past the first 200 still resolves. Needs `Inventory.Batches.View` or `Kitchen.Store.View`. */
  private readonly _batchesByWarehouse = signal<ReadonlyMap<string, ReadonlyMap<string, ReferenceBatch>>>(new Map());
  private readonly batchLoads = new Map<string, Promise<void>>();

  /** The batches of `warehouseId` (null = all in scope), by batch id; empty until loaded (the call starts here). */
  batchesOf(warehouseId: string | null): ReadonlyMap<string, ReferenceBatch> {
    const key = warehouseId ?? '';
    const loaded = this._batchesByWarehouse().get(key);
    if (!loaded) void this.loadBatches(key);
    return loaded ?? new Map();
  }

  /** The label of a batch: its number, «بدون دفعة» for an untracked product, «—» while unknown. */
  batchLabel(warehouseId: string | null, batchId: string | null | undefined): string {
    if (!batchId) return '—';
    const batch = this.batchesOf(warehouseId).get(batchId) ?? this._batchesByWarehouse().get('')?.get(batchId);
    if (!batch) {
      this.reloadBatchesFor(warehouseId ?? '', batchId);
      return '—';
    }
    return batch.batchNumber === '(none)' ? 'بدون دفعة' : batch.batchNumber;
  }

  /** A batch received after the warehouse's batches were loaded: reload that warehouse once per unknown id. */
  private readonly batchMisses = new Set<string>();
  private reloadBatchesFor(key: string, batchId: string): void {
    if (!this._batchesByWarehouse().has(key) || this.batchMisses.has(batchId)) return;
    this.batchMisses.add(batchId);
    this.batchLoads.delete(key);
    void this.loadBatches(key);
  }

  private loadBatches(key: string): Promise<void> {
    const running = this.batchLoads.get(key);
    if (running) return running;
    // INV3-W0: API V3 has no batches (`/api/inventory/batches` is removed, `Inventory.Batches.*` left the catalog), so the
    // cache never loads; W1 deletes it with `batchLabel`/`batchesOf`.
    if (INV3_NO_BATCHES) return Promise.resolve();
    const load = (async () => {
      const rows = new Map<string, ReferenceBatch>();
      for (let page = 0; ; page++) {
        const result = await firstValueFrom(this.masterData.batchesPage(key || null, page, 200));
        for (const row of result.items) rows.set(row.batchId, row);
        if (result.items.length < 200 || rows.size >= result.totalCount) break;
      }
      const next = new Map(this._batchesByWarehouse());
      next.set(key, rows);
      this._batchesByWarehouse.set(next);
    })().catch(() => undefined);
    this.batchLoads.set(key, load);
    return load;
  }

  /** W0 (R1): true when the caller may use `GET /api/suppliers/lookup` at all (the picker's gate). */
  readonly canLookupSuppliers = computed(() => SUPPLIER_LOOKUP_PERMISSIONS.some((p) => this.permissions.has(p)));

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

  readonly kitchens = computed(() => {
    this.kitchensWholeCache.ensureLoaded();
    return this.kitchensWholeCache.byId();
  });

  readonly products = computed<ReadonlyMap<string, ReferenceProduct>>(() => {
    if (this.permissions.has(InventoryPermissions.Products.View)) {
      this.productsWholeCache.ensureLoaded();
      this.unitsCache.ensureLoaded();
      const units = this.unitsCache.byId();
      const normalized = new Map<string, ReferenceProduct>();
      for (const row of this.productsWholeCache.raw()) {
        const unit = row.unitOfMeasureId ? units.get(row.unitOfMeasureId) : undefined;
        normalized.set(row.id, {
          id: row.id,
          unitOfMeasureId: row.unitOfMeasureId,
          nameAr: row.nameAr,
          unitNameAr: unit?.nameAr ?? '',
          allowsFractions: unit?.allowsFractions ?? false,
          isActive: row.isActive,
          isLendable: row.isLendable ?? false,
          isBatchTracked: row.isBatchTracked,
        });
      }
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
  readonly activeKitchens = computed(() => onlyActive(this.kitchens()));
  readonly activeProducts = computed(() => onlyActive(this.products()));
  readonly activeBeneficiaries = computed(() => onlyActive(this.beneficiaries()));

  /** Employee id -> name, merged across whichever of the two batch lookups this caller can use.
   * A caller with neither `Inventory.Warehouses.View` nor `Kitchen.Kitchens.View` (e.g. plain HR)
   * resolves nothing here — HR already has its own employee list and drawer, unaffected by M0. */
  readonly employeeNames = computed<ReadonlyMap<string, ReferenceEmployee>>(() => {
    const merged = new Map<string, ReferenceEmployee>();
    for (const [id, row] of this.inventoryEmployeeNamesBatch.resolved()) merged.set(id, row);
    for (const [id, row] of this.kitchenEmployeeNamesBatch.resolved()) merged.set(id, row);
    return merged;
  });

  // ─── resolve*(ids) batch loaders — schedule a debounced fetch; read the result back off the
  // matching signal above once it lands. ─────────────────────────────────────────────────────

  resolveProducts(ids: readonly string[]): void {
    if (!this.permissions.has(InventoryPermissions.Products.View)) this.kitchenProductsBatch.request(ids);
  }

  resolveBeneficiaries(ids: readonly string[]): void {
    if (!this.permissions.has(BeneficiariesPermissions.Beneficiaries.View)) this.kitchenBeneficiariesBatch.request(ids);
  }

  resolveWarehouses(ids: readonly string[]): void {
    if (!this.permissions.has(InventoryPermissions.Warehouses.View)) this.kitchenWarehousesBatch.request(ids);
  }

  /** W0 (R1): resolves supplier names for a caller without `Suppliers.View` (a no-op for one who has it — the
   * whole list already covers every id — and for one who can't use the lookup either). */
  resolveSuppliers(ids: readonly string[]): void {
    if (this.permissions.has(SuppliersPermissions.Suppliers.View) || !this.canLookupSuppliers()) return;
    this.suppliersLookupBatch.request(ids);
  }

  /** W0 (R1): the `SupplierLookupPicker`'s search — active suppliers matching `search`, optionally one `type`
   * (`Donor`, `Vendor` or a supplier type). Returns [] for a caller who can't use the lookup (never a 403). */
  searchSuppliers = (query: { readonly search: string; readonly type?: string; readonly activeOnly?: boolean }): Promise<
    readonly ReferenceSupplier[]
  > => {
    if (!this.canLookupSuppliers()) return Promise.resolve([]);
    return firstValueFrom(
      this.lookups.supplierLookup({ search: query.search || undefined, type: query.type, activeOnly: query.activeOnly ?? true }),
    ).then((rows) => rows.map((row) => ({ id: row.id, nameAr: row.nameAr, supplierType: row.supplierType, isActive: row.isActive })));
  };

  resolveEmployeeNames(ids: readonly string[]): void {
    if (this.permissions.has(InventoryPermissions.Warehouses.View)) {
      this.inventoryEmployeeNamesBatch.request(ids);
    } else if (this.permissions.has(KitchenPermissions.Kitchens.View)) {
      this.kitchenEmployeeNamesBatch.request(ids);
    }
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

  /** RVF: after a product write - only the product list and its lookup reload. */
  invalidateProducts(): void {
    this.productsWholeCache.invalidate();
    this.kitchenProductsBatch.invalidate();
  }

  invalidateAll(): void {
    this.sessionResets.resetAll();
    this.activeSeasons.reset();
    this.fundScope.reset();
    this.financeNames.reset();
    this.categoriesCache.invalidate();
    this.unitsCache.invalidate();
    this.warehousesWholeCache.invalidate();
    this.kitchenWarehousesBatch.invalidate();
    this.kitchensWholeCache.invalidate();
    this.mealsCache.invalidate();
    this.suppliersCache.invalidate();
    this.suppliersLookupBatch.invalidate();
    this.mealBatchCache.clear();
    this._batchesByWarehouse.set(new Map());
    this.batchLoads.clear();
    this.batchMisses.clear();
    this.productsWholeCache.invalidate();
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
