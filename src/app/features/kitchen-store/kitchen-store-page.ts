import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { InventorySettingsApiService } from '@data/inventory/inventory-settings-api.service';
import { INVENTORY_SETTING_KEYS, type KitchenStoreManagedFrom } from '@data/inventory/models/inventory.model';
import type { OpenKitchenRequestItem } from '@data/inventory/models/kitchen-request.model';
import type { KitchenStoreOverview, KitchenStoreOverviewItem } from '@data/inventory/models/kitchen-store.model';
import { ScopeStore } from '@data/reference/scope.store';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { PurchaseOrderDrawer } from './drawers/purchase-order-drawer';
import { StoreAdjustmentDrawer } from './drawers/store-adjustment-drawer';
import { StoreIssueDrawer } from './drawers/store-issue-drawer';
import { StoreReceiptDrawer } from './drawers/store-receipt-drawer';
import { StoreDocOpen, StoreSection, StoreSide } from './store-section';

type Drawer =
  | { readonly kind: 'receipt'; readonly store: KitchenStoreOverviewItem; readonly id: string | null }
  | { readonly kind: 'issue'; readonly store: KitchenStoreOverviewItem; readonly request: OpenKitchenRequestItem | null; readonly id: string | null }
  | { readonly kind: 'adjustment'; readonly store: KitchenStoreOverviewItem; readonly id: string | null }
  | { readonly kind: 'purchase'; readonly store: KitchenStoreOverviewItem; readonly id: string | null };

const MODES: readonly KitchenStoreManagedFrom[] = ['Kitchen', 'Inventory', 'Both'];

/**
 * W4 (KS-W1 W2/W3/W4, prototype v3.5 `vKStoreCtx` + `kmfSwitch`) — the kitchen-store dashboard, built once and mounted
 * twice from `app.routes.ts` by route `data.context`: Inventory «مخازن المطابخ» (`/inventory/kitchen-stores`, every
 * store in scope, a kitchen filter) and Kitchen «مخزن المطبخ» (`/kitchen/store`, the header kitchen's stores).
 * `GET /api/inventory/kitchen-stores/overview` (S9) gives the stores, their six counts and this caller's
 * `canOperateFrom…` flags; the managed-from card switches `Inventory.KitchenStoreManagedFrom` for a `Settings.Update`
 * holder (the server enforces it; the web only hides buttons). The receipt / issue / count drawers live in this feature
 * (the inventory screens list main warehouses only, KS-A1 S3) and call the same `/api/inventory/*` endpoints.
 */
@Component({
  selector: 'app-kitchen-store-page',
  imports: [AmsButton, AmsCard, AmsField, AmsPill, PurchaseOrderDrawer, StoreAdjustmentDrawer, StoreIssueDrawer, StoreReceiptDrawer, StoreSection],
  templateUrl: './kitchen-store-page.html',
  styleUrl: './kitchen-store-page.scss',
})
export class KitchenStorePage {
  private readonly route = inject(ActivatedRoute);
  private readonly settingsApi = inject(InventorySettingsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly scopeStore = inject(ScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly enumLabel = enumLabel;
  protected readonly modes = MODES;

  protected readonly side = toSignal(this.route.data.pipe(map((d) => (d['context'] as StoreSide) ?? 'kitchen')), {
    initialValue: 'kitchen' as StoreSide,
  });

  /** Inventory: the page's own kitchen filter; Kitchen: the header scope's kitchen (null = all in scope). */
  protected readonly filterKitchenId = signal('');
  protected readonly kitchenId = computed(() => (this.side() === 'kitchen' ? this.scopeStore.selectedKitchenId() : this.filterKitchenId() || null));

  protected readonly version = signal(0);
  protected readonly overview = httpResource<KitchenStoreOverview>(() => {
    this.version();
    const id = this.kitchenId();
    return id ? `/api/inventory/kitchen-stores/overview?kitchenId=${id}` : '/api/inventory/kitchen-stores/overview';
  });
  protected readonly stores = computed(() => (this.overview.value()?.stores ?? []).filter((s) => s.isActive));

  /** The inventory filter's kitchens: those with a store in the unfiltered overview. */
  private readonly allStores = httpResource<KitchenStoreOverview>(() => (this.side() === 'inventory' ? '/api/inventory/kitchen-stores/overview' : undefined));
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => {
    const seen = new Map<string, string>();
    for (const s of this.allStores.value()?.stores ?? []) if (s.isActive) seen.set(s.kitchenId, s.kitchenNameAr ?? '—');
    return [{ value: '', label: 'كل المطابخ' }, ...[...seen].map(([value, label]) => ({ value, label }))];
  });

  // ─── managed-from ─────────────────────────────────────────────────────────────────────────
  protected readonly canEditMode = computed(() => this.permissions.has(SettingsPermissions.Update));
  protected readonly savingMode = signal(false);
  protected readonly modeError = signal<string | null>(null);

  protected async setMode(mode: KitchenStoreManagedFrom): Promise<void> {
    if (mode === this.overview.value()?.managedFrom) return;
    this.savingMode.set(true);
    this.modeError.set(null);
    try {
      await firstValueFrom(this.settingsApi.update(INVENTORY_SETTING_KEYS.KitchenStoreManagedFrom, mode));
      this.toast.show(`مخزن المطبخ يُدار الآن من ${enumLabel('managedFrom', mode)} — الخادم يرفض العمليات من الوحدة الأخرى.`, 'success');
      this.refresh();
    } catch (error: unknown) {
      this.modeError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingMode.set(false);
    }
  }

  // ─── drawers ──────────────────────────────────────────────────────────────────────────────
  protected readonly drawer = signal<Drawer | null>(null);

  protected canOperate(store: KitchenStoreOverviewItem): boolean {
    return this.side() === 'kitchen' ? store.canOperateFromKitchen : store.canOperateFromInventory;
  }

  protected openReceipt(store: KitchenStoreOverviewItem): void {
    this.drawer.set({ kind: 'receipt', store, id: null });
  }

  protected openPurchase(store: KitchenStoreOverviewItem): void {
    this.drawer.set({ kind: 'purchase', store, id: null });
  }

  protected readonly purchaseDrawer = computed(() => {
    const d = this.drawer();
    return d?.kind === 'purchase' ? d : null;
  });

  protected onPurchaseCreated(id: string): void {
    const d = this.purchaseDrawer();
    if (d) this.drawer.set({ ...d, id });
  }

  protected openCount(store: KitchenStoreOverviewItem): void {
    this.drawer.set({ kind: 'adjustment', store, id: null });
  }

  protected openIssue(event: { readonly store: KitchenStoreOverviewItem; readonly request: OpenKitchenRequestItem }): void {
    this.drawer.set({ kind: 'issue', store: event.store, request: event.request, id: null });
  }

  protected openDoc(store: KitchenStoreOverviewItem, doc: StoreDocOpen): void {
    this.drawer.set(doc.kind === 'issue' ? { kind: 'issue', store, request: null, id: doc.id } : { kind: doc.kind, store, id: doc.id });
  }

  protected refresh(): void {
    this.version.update((v) => v + 1);
  }

  protected readonly receiptDrawer = computed(() => {
    const d = this.drawer();
    return d?.kind === 'receipt' ? d : null;
  });
  protected readonly issueDrawer = computed(() => {
    const d = this.drawer();
    return d?.kind === 'issue' ? d : null;
  });
  protected readonly adjustmentDrawer = computed(() => {
    const d = this.drawer();
    return d?.kind === 'adjustment' ? d : null;
  });
}
