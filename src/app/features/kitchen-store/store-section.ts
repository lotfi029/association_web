import { httpResource } from '@angular/common/http';
import { Component, computed, inject, input, output, resource } from '@angular/core';
import { formatDateOnly } from '@core/date/date';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import type { AdjustmentSummary } from '@data/inventory/models/adjustment.model';
import type { KitchenStoreManagedFrom } from '@data/inventory/models/inventory.model';
import type { KitchenIssueSummary } from '@data/inventory/models/kitchen-issue.model';
import type { OpenKitchenRequestItem, OpenKitchenRequestPage } from '@data/inventory/models/kitchen-request.model';
import type { KitchenStoreOverviewItem } from '@data/inventory/models/kitchen-store.model';
import type { StockReceiptSummary } from '@data/inventory/models/receipt.model';
import { StockApiService } from '@data/inventory/stock-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';

export type StoreSide = 'kitchen' | 'inventory';
export type StoreDocKind = 'receipt' | 'issue' | 'adjustment';

export interface StoreDocOpen {
  readonly kind: StoreDocKind;
  readonly id: string;
}

interface StoreDocRow {
  readonly kind: StoreDocKind;
  readonly id: string;
  readonly number: string;
  readonly date: string | null;
  readonly status: string;
}

const DOC_KIND_LABEL: Record<StoreDocKind, string> = { receipt: 'استلام', issue: 'صرف للمطبخ', adjustment: 'تسوية' };

/**
 * W4 (KS-W1 W2/W3, prototype v3.5 `vKStoreCtx` per-store block): one kitchen store — its six metrics (S9), the
 * managed-from banner when this side may not operate it, the actions (استلام في المخزن / تسوية جرد), the balances, the
 * kitchen's open material requests with «صرف من المخزن», and the store's recent documents. Every read is the inventory
 * endpoint the server opens to `Kitchen.Store.View` for a store in the caller's kitchen scope (KS-A1 S8); each is only
 * attempted with the permission its endpoint takes.
 */
@Component({
  selector: 'app-store-section',
  imports: [AmsButton, AmsCard, AmsMetric, AmsPill],
  templateUrl: './store-section.html',
  styleUrl: './store-section.scss',
})
export class StoreSection {
  private readonly permissions = inject(PermissionService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly number = number;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly docStatusPill = docStatusPill;
  protected readonly docKindLabel = DOC_KIND_LABEL;

  readonly store = input.required<KitchenStoreOverviewItem>();
  readonly side = input.required<StoreSide>();
  readonly managedFrom = input.required<KitchenStoreManagedFrom>();
  /** Bumped by the page after a document changes, so the lists reload. */
  readonly version = input(0);
  readonly receive = output<KitchenStoreOverviewItem>();
  readonly count = output<KitchenStoreOverviewItem>();
  /** W5: «أمر شراء» — a manual PO for this store. */
  readonly purchase = output<KitchenStoreOverviewItem>();
  readonly issue = output<{ readonly store: KitchenStoreOverviewItem; readonly request: OpenKitchenRequestItem }>();
  readonly openDoc = output<StoreDocOpen>();

  private readonly storeView = computed(() => this.permissions.has(KitchenPermissions.Store.View));
  private can(inventoryPermission: string): boolean {
    const s = this.store();
    return this.side() === 'kitchen' ? s.canOperateFromKitchen : s.canOperateFromInventory && this.permissions.has(inventoryPermission);
  }
  protected readonly canReceive = computed(() => this.can(InventoryPermissions.Receipts.Create));
  protected readonly canCount = computed(() => this.can(InventoryPermissions.Adjustments.Create));
  protected readonly canIssue = computed(() => this.can(InventoryPermissions.KitchenIssues.Create));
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
  protected readonly stock = resource({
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

  protected readonly requests = httpResource<OpenKitchenRequestPage>(() => {
    this.version();
    return this.any(InventoryPermissions.KitchenIssues.View) ? `/api/inventory/kitchen-requests?kitchenId=${this.store().kitchenId}&page=0&pageSize=50` : undefined;
  });

  private readonly receipts = httpResource<readonly StockReceiptSummary[]>(() => {
    this.version();
    return this.any(InventoryPermissions.Receipts.View) ? `/api/inventory/receipts?warehouseId=${this.store().warehouseId}` : undefined;
  });
  private readonly issues = httpResource<readonly KitchenIssueSummary[]>(() => {
    this.version();
    return this.any(InventoryPermissions.KitchenIssues.View) ? `/api/inventory/kitchen-issues?warehouseId=${this.store().warehouseId}` : undefined;
  });
  private readonly adjustments = httpResource<readonly AdjustmentSummary[]>(() => {
    this.version();
    return this.any(InventoryPermissions.Adjustments.View) ? `/api/inventory/adjustments?warehouseId=${this.store().warehouseId}` : undefined;
  });

  /** The store's documents, Drafts first, then newest numbers — at most 12. */
  protected readonly docs = computed<readonly StoreDocRow[]>(() => {
    const rows: StoreDocRow[] = [
      ...(this.receipts.value() ?? []).map((r) => ({ kind: 'receipt' as const, id: r.id, number: r.receiptNumber, date: r.receiptDate, status: r.status })),
      ...(this.issues.value() ?? []).map((i) => ({ kind: 'issue' as const, id: i.id, number: i.number, date: null, status: i.status })),
      ...(this.adjustments.value() ?? []).map((a) => ({ kind: 'adjustment' as const, id: a.id, number: a.adjustmentNumber, date: a.adjustmentDate, status: a.status })),
    ];
    return rows
      .sort((a, b) => Number(b.status === 'Draft') - Number(a.status === 'Draft') || b.number.localeCompare(a.number))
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
