import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import type { MyKitchenScope, MyWarehouseScope, ScopeItem } from './models/reference.model';
import { ReferenceLookupsApiService } from './services/reference-lookups-api.service';

/** Per-logged-in-user, same idea as `core/auth/sign-out-notice.ts`'s own `localStorage` use but
 * keyed per employee (`PermissionService.employeeId()`, the token's `sub` claim) rather than
 * global — two different people signing in on the same browser must not inherit each other's last
 * warehouse/kitchen pick. No existing per-user-keyed `localStorage` precedent was found elsewhere
 * in `core/auth` to reuse verbatim (`ams.sidebar.collapsed`/`ams.theme` are both global, and
 * `sign-out-notice`'s key is a one-shot flag, not a per-user preference) — this is the first one,
 * and the convention it establishes is `<prefix><employeeId>`. */
const WAREHOUSE_KEY_PREFIX = 'ams.scope.warehouse.';
const KITCHEN_KEY_PREFIX = 'ams.scope.kitchen.';
/** The sentinel written to `localStorage` for "all warehouses/kitchens" — distinct from "nothing
 * stored yet" (`getItem` returning `null`), which falls through to the default below instead. */
const ALL_SENTINEL = 'all';

const EMPTY_WAREHOUSE_SCOPE: MyWarehouseScope = { hasAll: false, canOperateAll: false, warehouses: [] };
const EMPTY_KITCHEN_SCOPE: MyKitchenScope = { hasAll: false, canOperateAll: false, kitchens: [] };

/**
 * M0. `GET /api/inventory/warehouses/mine` / `GET /api/kitchens/mine` (B1, any authenticated
 * caller — no permission gate, unlike every other reference endpoint) plus the signal store the
 * shell's header scope selectors read from and write into. `null` as a selected id means "all
 * warehouses/kitchens" (only offered when `hasAll` is true); a real id means one specific
 * warehouse/kitchen, exactly as the prototype's own `curW`/`curK` ('all' vs a real id) work.
 *
 * `layout` is allowed to import this file specifically (and nothing else outside
 * `data/reference`) per the M0 ESLint carve-out — the shell owns the module switcher and the two
 * scope `<select>`s, so it is the one `layout` file with a legitimate reason to reach into `data`.
 */
@Injectable({ providedIn: 'root' })
export class ScopeStore {
  private readonly lookups = inject(ReferenceLookupsApiService);
  private readonly permissions = inject(PermissionService);

  private readonly _warehouseScope = signal<MyWarehouseScope | null>(null);
  private readonly _kitchenScope = signal<MyKitchenScope | null>(null);
  private readonly _selectedWarehouseId = signal<string | null>(null);
  private readonly _selectedKitchenId = signal<string | null>(null);
  private readonly _warehouseScopeError = signal(false);
  private readonly _kitchenScopeError = signal(false);

  private warehouseLoadInFlight: Promise<void> | null = null;
  private kitchenLoadInFlight: Promise<void> | null = null;

  readonly warehouseScope = computed(() => this._warehouseScope() ?? EMPTY_WAREHOUSE_SCOPE);
  readonly kitchenScope = computed(() => this._kitchenScope() ?? EMPTY_KITCHEN_SCOPE);
  readonly warehouseScopeLoaded = computed(() => this._warehouseScope() !== null);
  readonly kitchenScopeLoaded = computed(() => this._kitchenScope() !== null);
  /** M0.1-2: true after `ensureWarehouseScopeLoaded()`'s request fails, cleared as soon as it's
   * called again — the header selector shows this as a "تعذّر تحميل النطاق — إعادة المحاولة" link
   * that just re-calls `ensureWarehouseScopeLoaded()`, since leaving the scope unloaded (rather
   * than caching the empty fallback) already makes that call retry for real. */
  readonly warehouseScopeError = this._warehouseScopeError.asReadonly();
  readonly kitchenScopeError = this._kitchenScopeError.asReadonly();

  /** `null` = "all warehouses". */
  readonly selectedWarehouseId = this._selectedWarehouseId.asReadonly();
  /** `null` = "all kitchens". */
  readonly selectedKitchenId = this._selectedKitchenId.asReadonly();

  /** Idempotent — safe to call from the header's `computed` on every render; only issues the HTTP
   * call once (or once again after `invalidateWarehouseScope()`, e.g. after a keeper assignment
   * changes who is in scope — not wired to anything yet since no screen assigns keepers in M0), or
   * after a failed load, since a failure leaves the scope `null` (unloaded) rather than caching an
   * empty fallback — so the header's retry link calling this again genuinely retries.
   *
   * M0.1-2: no more retry-after-delay here (R1 found the real "stamp_mismatch right after
   * login/password-change" cause and fixed it at the source — see `AuthService`/
   * `change-password.ts` — so papering over it here with a blind retry is no longer needed). */
  ensureWarehouseScopeLoaded(): void {
    if (this._warehouseScope() !== null || this.warehouseLoadInFlight) return;
    this._warehouseScopeError.set(false);
    this.warehouseLoadInFlight = firstValueFrom(this.lookups.myWarehouseScope())
      .then((scope) => {
        this._warehouseScope.set(scope);
        this._selectedWarehouseId.set(this.readStoredSelection(WAREHOUSE_KEY_PREFIX, scope.warehouses, scope.hasAll));
      })
      .catch(() => this._warehouseScopeError.set(true))
      .finally(() => {
        this.warehouseLoadInFlight = null;
      });
  }

  ensureKitchenScopeLoaded(): void {
    if (this._kitchenScope() !== null || this.kitchenLoadInFlight) return;
    this._kitchenScopeError.set(false);
    this.kitchenLoadInFlight = firstValueFrom(this.lookups.myKitchenScope())
      .then((scope) => {
        this._kitchenScope.set(scope);
        this._selectedKitchenId.set(this.readStoredSelection(KITCHEN_KEY_PREFIX, scope.kitchens, scope.hasAll));
      })
      .catch(() => this._kitchenScopeError.set(true))
      .finally(() => {
        this.kitchenLoadInFlight = null;
      });
  }

  /** M0.1-6 / W1: `item.canOperate` is a B1.1 field the API doesn't send yet, so the fallback is
   * exact for every case except "can view all, but not operate all" (HasAll && !CanOperateAll) —
   * that one case has no way to tell which listed items are actually operable until B1.1 ships,
   * and is logged as Blocked (B1.1-2) rather than guessed at. Every other case is already exact
   * from today's data: a restricted (non-"all") list holds only kept/staffed items, and
   * Admin/InventoryManager-style roles have `canOperateAll`. */
  canOperateWarehouse(id: string): boolean {
    return this.canOperate(id, this.warehouseScope().warehouses, this.warehouseScope().canOperateAll, this.warehouseScope().hasAll);
  }

  canOperateKitchen(id: string): boolean {
    return this.canOperate(id, this.kitchenScope().kitchens, this.kitchenScope().canOperateAll, this.kitchenScope().hasAll);
  }

  private canOperate(id: string, items: readonly ScopeItem[], canOperateAll: boolean, hasAll: boolean): boolean {
    const item = items.find((candidate) => candidate.id === id);
    return item?.canOperate ?? (canOperateAll || !hasAll);
  }

  /** `id: null` selects "all" — only meaningful when `warehouseScope().hasAll` is true; the
   * header `<select>` is the one place that enforces that, this store just persists whatever it's
   * handed. */
  selectWarehouse(id: string | null): void {
    this._selectedWarehouseId.set(id);
    this.writeStoredSelection(WAREHOUSE_KEY_PREFIX, id);
  }

  selectKitchen(id: string | null): void {
    this._selectedKitchenId.set(id);
    this.writeStoredSelection(KITCHEN_KEY_PREFIX, id);
  }

  invalidateWarehouseScope(): void {
    this._warehouseScope.set(null);
    this.warehouseLoadInFlight = null;
  }

  invalidateKitchenScope(): void {
    this._kitchenScope.set(null);
    this.kitchenLoadInFlight = null;
  }

  /** Restores the signed-in employee's last pick if it is still valid for this scope response
   * (the assigned warehouse/kitchen set can shrink between logins); otherwise defaults to the one
   * scoped item when there is exactly one (the common Storekeeper/Cook case — no picking needed),
   * or "all" when the caller has `hasAll`, or `null` with nothing selectable. */
  private readStoredSelection(prefix: string, items: readonly ScopeItem[], hasAll: boolean): string | null {
    const employeeId = this.permissions.employeeId();
    try {
      const stored = employeeId ? localStorage.getItem(prefix + employeeId) : null;
      if (stored === ALL_SENTINEL && hasAll) return null;
      if (stored && items.some((item) => item.id === stored)) return stored;
    } catch {
      // Private browsing / storage disabled — fall through to the default below.
    }
    if (items.length === 1) return items[0].id;
    return hasAll ? null : (items[0]?.id ?? null);
  }

  private writeStoredSelection(prefix: string, id: string | null): void {
    const employeeId = this.permissions.employeeId();
    if (!employeeId) return;
    try {
      localStorage.setItem(prefix + employeeId, id ?? ALL_SENTINEL);
    } catch {
      // Selection just won't survive a reload. Not fatal.
    }
  }
}
