import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import type { KitchenStoreManagedFrom } from '@data/inventory/models/inventory.model';
import type { OpenKitchenRequestItem, OpenKitchenRequestPage } from '@data/inventory/models/kitchen-request.model';
import type { KitchenStoreOverviewItem } from '@data/inventory/models/kitchen-store.model';
import type { StockCountPage } from '@data/inventory/models/stock-count.model';
import type { StockEntryPage } from '@data/inventory/models/stock-entry.model';
import { StockApiService } from '@data/inventory/stock-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPill } from '@ui/pill/pill';
import { PillVariant } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource, safeResource } from '@util/safe-resource';

export type StoreSide = 'kitchen' | 'inventory';

/** INV2-S8: a store document is a stock entry or a count; each opens its own page. */
interface StoreDocRow {
  readonly key: string;
  readonly link: readonly string[];
  readonly kindLabel: string;
  readonly number: string;
  readonly date: string | null;
  readonly status: string;
  readonly statusLabel: string;
  readonly variant: PillVariant;
}

const DOC_VARIANT: Readonly<Record<string, PillVariant>> = { Draft: 'archived', Submitted: 'success', InTransit: 'warning', Cancelled: 'danger' };

/**
 * W4 (KS-W1 W2/W3, prototype v3.5 `vKStoreCtx` per-store block): one kitchen store — its six metrics (S9), the
 * managed-from banner when this side may not operate it, the actions (استلام في المخزن / جرد), the balances, the
 * kitchen's open material requests with «صرف من المخزن», and the store's recent documents. Every read is the inventory
 * endpoint the server opens to `Kitchen.Store.View` for a store in the caller's kitchen scope (KS-A1 S8); each is only
 * attempted with the permission its endpoint takes. INV2-S8: receive / issue open the stock entry form with this store
 * (`/inventory/stock-entries/new?…&warehouseId=`), «جرد» the count page, and the documents are the store's stock
 * entries and counts (each opens its own page) — the old receipt / issue / adjustment drawers are gone.
 */
@Component({
  selector: 'app-store-section',
  imports: [AmsButton, AmsCard, AmsMetric, AmsPill, RouterLink],
  templateUrl: './store-section.html',
  styleUrl: './store-section.scss',
})
export class StoreSection {
  private readonly permissions = inject(PermissionService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly number = number;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly docStatusPill = docStatusPill;

  readonly store = input.required<KitchenStoreOverviewItem>();
  readonly side = input.required<StoreSide>();
  readonly managedFrom = input.required<KitchenStoreManagedFrom>();
  /** Bumped by the page after a document changes, so the lists reload. */
  readonly version = input(0);
  /** W5: «أمر شراء» — a manual PO for this store. */
  readonly purchase = output<KitchenStoreOverviewItem>();

  private readonly storeView = computed(() => this.permissions.has(KitchenPermissions.Store.View));
  private can(inventoryPermission: string): boolean {
    const s = this.store();
    return this.side() === 'kitchen' ? s.canOperateFromKitchen : s.canOperateFromInventory && this.permissions.has(inventoryPermission);
  }
  protected readonly canReceive = computed(() => this.can(InventoryPermissions.StockEntries.Create));
  protected readonly canCount = computed(() => this.can(InventoryPermissions.StockCounts.Create));
  protected readonly canIssue = computed(() => this.can(InventoryPermissions.StockEntries.Create));

  /** The form's / count page's links for this store. */
  protected readonly receiveQuery = computed(() => ({ type: 'Receipt', purpose: 'Donation', warehouseId: this.store().warehouseId }));
  protected readonly countQuery = computed(() => ({ warehouseId: this.store().warehouseId }));
  protected issueQuery(r: OpenKitchenRequestItem): Record<string, string> {
    return { type: 'Issue', purpose: 'Kitchen', requestId: r.id, kitchenId: r.kitchenId, warehouseId: this.store().warehouseId };
  }
  protected readonly canPurchase = computed(() => this.can(InventoryPermissions.PurchaseOrders.Manage));
  protected readonly canAny = computed(() => this.canReceive() || this.canCount() || this.canIssue() || this.canPurchase());

  /** prototype `storeDenied`: why this side can't operate the store. */
  protected readonly denied = computed(() => {
    if (this.canAny()) return '';
    const mode = this.managedFrom();
    if (this.side() === 'kitchen' && mode === 'Inventory') return 'يُدار مخزن المطبخ من وحدة المخازن — العرض فقط.';
    if (this.side() === 'inventory' && mode === 'Kitchen') return 'يُدار مخزن المطبخ من وحدة المطبخ حاليًا — العمليات لمدير المطبخ، والعرض فقط هنا.';
    return 'ليست لديك صلاحية تشغيل هذا المخزن — العرض فقط.';
  });

  private readonly any = (...perms: string[]) => this.storeView() || perms.some((p) => this.permissions.has(p));

  private readonly stockApi = inject(StockApiService);
  /** WEBF-3: every stock row of the store (`listAll`), not the first 200. */
  protected readonly stock = safeResource({
    params: () => {
      const version = this.version();
      return this.any(InventoryPermissions.Stock.View) ? { warehouseId: this.store().warehouseId, version } : undefined;
    },
    loader: ({ params }) => this.stockApi.listAll(params.warehouseId),
  });
  protected readonly stockRows = computed(() =>
    [...(this.stock.hasValue() ? this.stock.value().items : [])]
      .filter((r) => r.quantity > 0)
      .sort((a, b) => this.expiryOf(a.batchId).localeCompare(this.expiryOf(b.batchId))),
  );

  protected readonly requests = safeHttpResource<OpenKitchenRequestPage>(() => {
    this.version();
    return this.any(InventoryPermissions.StockEntries.View) ? `/api/inventory/kitchen-requests?kitchenId=${this.store().kitchenId}&page=0&pageSize=50` : undefined;
  });

  private readonly entries = safeHttpResource<StockEntryPage>(() => {
    this.version();
    return this.any(InventoryPermissions.StockEntries.View)
      ? { url: '/api/inventory/stock-entries', params: { warehouseId: this.store().warehouseId, page: '1', pageSize: '12' } }
      : undefined;
  });
  private readonly counts = safeHttpResource<StockCountPage>(() => {
    this.version();
    return this.any(InventoryPermissions.StockCounts.View)
      ? { url: '/api/inventory/stock-counts', params: { warehouseId: this.store().warehouseId, page: '1', pageSize: '6' } }
      : undefined;
  });

  /** The store's documents, Drafts first, then newest dates — at most 12. */
  protected readonly docs = computed<readonly StoreDocRow[]>(() => {
    const rows: StoreDocRow[] = [
      ...(this.entries.hasValue() ? this.entries.value().items : []).map((e) => ({
        key: `e${e.id}`,
        link: ['/inventory/stock-entries', e.id],
        kindLabel: `${enumLabel('stockEntryType', e.entryType)} · ${enumLabel('stockEntryPurpose', e.purpose)}`,
        number: e.number,
        date: e.postingDate,
        status: e.status,
        statusLabel: enumLabel('stockEntryStatus', e.status),
        variant: DOC_VARIANT[e.status] ?? 'neutral',
      })),
      ...(this.counts.hasValue() ? this.counts.value().items : []).map((c) => ({
        key: `c${c.id}`,
        link: ['/inventory/stock-counts', c.id],
        kindLabel: c.isOpening ? 'رصيد افتتاحي' : 'جرد',
        number: c.number,
        date: c.countDate,
        status: c.status,
        statusLabel: enumLabel('stockCountStatus', c.status),
        variant: DOC_VARIANT[c.status] ?? 'neutral',
      })),
    ];
    return rows
      .sort((a, b) => Number(b.status === 'Draft') - Number(a.status === 'Draft') || (b.date ?? '').localeCompare(a.date ?? '') || b.number.localeCompare(a.number))
      .slice(0, 12);
  });

  constructor() {
    useResolvedNames(
      computed(() => [
        ...new Set([...this.stockRows().map((r) => r.productId), ...(this.requests.value()?.items ?? []).flatMap((r) => r.lines.map((l) => l.productId))]),
      ]),
      'product',
    );
  }

  protected expiryOf(batchId: string): string {
    return this.referenceStore.batchesOf(this.store().warehouseId).get(batchId)?.expiryDate ?? '9999-12-31';
  }

  protected expiryText(batchId: string): string {
    const e = this.referenceStore.batchesOf(this.store().warehouseId).get(batchId)?.expiryDate;
    return e ? formatDateOnly(e) : '—';
  }

  protected productName(id: string): string {
    return this.referenceStore.products().get(id)?.nameAr ?? '—';
  }

  protected remainingText(r: OpenKitchenRequestItem): string {
    return r.lines
      .filter((l) => l.requestedQty > l.issuedQty)
      .map((l) => `${this.productName(l.productId)} ${number(Math.round((l.requestedQty - l.issuedQty) * 1000) / 1000)}`)
      .join('، ');
  }
}
