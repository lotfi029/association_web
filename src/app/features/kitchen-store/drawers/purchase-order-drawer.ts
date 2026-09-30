import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatInstantCairo, todayCairo } from '@core/date/date';
import { hasCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import type { KitchenStoreOverview } from '@data/inventory/models/kitchen-store.model';
import type { PurchaseOrderDetail, PurchaseOrderLineDetail } from '@data/inventory/models/purchase-order.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { ReceiptsApiService } from '@data/inventory/receipts-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { SupplierProductsApiService } from '@data/suppliers/supplier-products-api.service';
import { enumLabel } from '@util/enum-labels';
import { quantityError, quantityRules } from '@util/quantity';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEntityPicker } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import type { StoreSide } from '../store-section';
import { StoreProductOption, StoreProductSearch } from './store-product-search';

/** A store the new PO can be for. */
export interface PoStoreOption {
  readonly id: string;
  readonly nameAr: string;
}

/**
 * W5 (KS-W2 W8, prototype v3.5 `pur` drawer) — one purchase order, from either module. New (`poId` null): store,
 * supplier (optional until sending), notes → Draft. Draft: header edit (supplier picker, the catalogue's preferred
 * suppliers for these products first when the caller may read the catalogue), lines add / edit / remove, «إرسال
 * للمورد», «إلغاء» with a reason. Sent / PartiallyReceived: «#استلام الآن» per line and «استلام في المخزن» — one
 * confirmed receipt against the PO (`purchaseOrderId`) — «إغلاق بما استُلم» from PartiallyReceived (FIX-1 A1:
 * ClosedShort «أُغلق بالمستلم»), «إلغاء» while nothing was received. «طباعة التقرير» prints the A4 order.
 * Estimates (SE-A3 `estimatedUnitCost`) show only when non-null. Every error arrives through `ErrorDisplay`
 * (`PurchaseOrder.SupplierRequired`, `.HasReceipts`, `.HasDraftReceipts`, `.NotPartiallyReceived`, `Receipt.PurchaseOrderMismatch`).
 * FU-1 (W-4): `.HasDraftReceipts` (close-short while a Draft receipt waits) also lists that PO's Draft receipts — links to
 * `/inventory/receipts?open=` for `Inventory.Receipts.View`, the plain numbers otherwise (the kitchen-store receipt drawer
 * has no `?open=`). The receipts list has no `purchaseOrderId` filter: store + supplier + Draft, then this PO's rows.
 */
@Component({
  selector: 'app-purchase-order-drawer',
  imports: [AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsPrintPage, AmsReasonDialog, AmsStatusFlow, AmsSupplierLookupPicker, RouterLink],
  templateUrl: './purchase-order-drawer.html',
  styleUrl: './store-drawers.scss',
})
export class PurchaseOrderDrawer {
  private readonly api = inject(PurchaseOrdersApiService);
  private readonly receiptsApi = inject(ReceiptsApiService);
  private readonly catalogApi = inject(SupplierProductsApiService);
  private readonly productSearch = inject(StoreProductSearch);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly scopeStore = inject(ScopeStore);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly number = number;
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly docStatusPill = docStatusPill;
  protected readonly formatInstantCairo = formatInstantCairo;

  readonly open = input(false);
  readonly poId = input<string | null>(null);
  readonly side = input<StoreSide>('kitchen');
  /** The kitchen-store overview (the stores' names and this caller's `canOperateFrom…` flags). */
  readonly overview = input<KitchenStoreOverview | null>(null);
  /** New PO: the stores it may be for, and the preselected one. */
  readonly storeOptions = input<readonly PoStoreOption[]>([]);
  readonly initialStoreId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();
  /** The new PO's id, once created (the page puts it in `?open=`). */
  readonly created = output<string>();

  private readonly createdId = signal<string | null>(null);
  protected readonly currentId = computed(() => this.poId() ?? this.createdId());
  protected readonly detail = httpResource<PurchaseOrderDetail>(() => {
    const id = this.currentId();
    return this.open() && id ? `/api/inventory/purchase-orders/${id}` : undefined;
  });

  /** May this caller write to the PO's store from this side? (kitchen store: the overview flag; main: keeper + Manage). */
  protected readonly canManage = computed(() => {
    const warehouseId = this.detail.value()?.warehouseId ?? this.newStoreId();
    if (!warehouseId) return false;
    const store = this.overview()?.stores.find((s) => s.warehouseId === warehouseId);
    if (store) return this.side() === 'kitchen' ? store.canOperateFromKitchen : store.canOperateFromInventory && this.permissions.has(InventoryPermissions.PurchaseOrders.Manage);
    return this.side() === 'inventory' && this.permissions.has(InventoryPermissions.PurchaseOrders.Manage) && this.scopeStore.canOperateWarehouse(warehouseId);
  });
  protected readonly readOnlyNote = computed(() => {
    if (this.canManage() || !this.detail.value()) return '';
    const mode = this.overview()?.managedFrom;
    if (this.side() === 'kitchen' && mode === 'Inventory') return 'يُدار مخزن المطبخ من وحدة المخازن حاليًا — العمليات لأمين المخزن.';
    if (this.side() === 'inventory' && mode === 'Kitchen') return 'يُدار مخزن المطبخ من وحدة المطبخ حاليًا — العمليات لمدير المطبخ.';
    return '';
  });

  protected readonly storeName = computed(() => {
    const d = this.detail.value();
    if (!d) return '';
    return d.warehouseNameAr ?? this.overview()?.stores.find((s) => s.warehouseId === d.warehouseId)?.nameAr ?? '—';
  });
  protected readonly kitchenName = computed(() => {
    const d = this.detail.value();
    const id = d?.kitchenId ?? d?.sourceKitchenId;
    if (!id) return '—';
    return this.overview()?.stores.find((s) => s.kitchenId === id)?.kitchenNameAr ?? this.referenceStore.kitchens().get(id)?.nameAr ?? '—';
  });
  protected readonly sourceText = computed(() => {
    const d = this.detail.value();
    if (!d) return '';
    const meal = d.sourceMealId ? this.referenceStore.meals().get(d.sourceMealId)?.nameAr : null;
    return enumLabel('purchaseOrderSource', d.source) + (meal && d.servings ? ` — ${meal} × ${d.servings} حصة` : '');
  });
  protected readonly hasEstimates = computed(() => (this.detail.value()?.lines ?? []).some((l) => l.estimatedUnitCost != null));
  protected readonly isOpen = computed(() => ['Sent', 'PartiallyReceived'].includes(this.detail.value()?.status ?? ''));

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** FU-1 (W-4): this PO's Draft receipts, after an action was refused with `PurchaseOrder.HasDraftReceipts`. */
  protected readonly draftReceipts = signal<readonly { readonly id: string; readonly number: string }[]>([]);
  protected readonly canOpenReceipts = computed(() => this.permissions.has(InventoryPermissions.Receipts.View));

  constructor() {
    useResolvedNames(
      computed(() => {
        const d = this.detail.value();
        return [...(d?.supplierId ? [d.supplierId] : []), ...this.preferred().map((p) => p.supplierId)];
      }),
      'supplier',
    );
    effect(() => {
      if (!this.open()) {
        this.createdId.set(null);
        this.error.set(null);
        this.draftReceipts.set([]);
        this.newStoreId.set(null);
        this.newSupplierId.set(null);
        this.newNotes.set('');
        this.receiveNow.set(new Map());
        this.editingHeader.set(false);
      } else if (!this.poId() && !this.newStoreId()) {
        this.newStoreId.set(this.initialStoreId() ?? this.storeOptions()[0]?.id ?? null);
      }
    });
  }

  // ─── new ──────────────────────────────────────────────────────────────────────────────────
  protected readonly newStoreId = signal<string | null>(null);
  protected readonly newSupplierId = signal<string | null>(null);
  protected readonly newNotes = signal('');
  protected readonly storeFieldOptions = computed<readonly FieldOption[]>(() => this.storeOptions().map((s) => ({ value: s.id, label: s.nameAr })));
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected supplierLabel(id: string | null): string | null {
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? null) : null;
  }

  protected async createPo(): Promise<void> {
    const warehouseId = this.newStoreId();
    if (!warehouseId) {
      this.error.set('اختر المخزن.');
      return;
    }
    await this.run(async () => {
      const { id } = await firstValueFrom(this.api.create({ warehouseId, supplierId: this.newSupplierId(), notes: this.newNotes().trim() || null }));
      this.createdId.set(id);
      this.toast.show('أُنشئ أمر شراء مسودة — أضف الأصناف ثم أرسله للمورد.', 'success');
      this.created.emit(id);
      this.changed.emit();
    });
  }

  // ─── header (Draft) ───────────────────────────────────────────────────────────────────────
  protected readonly editingHeader = signal(false);
  protected readonly headerSupplierId = signal<string | null>(null);
  protected readonly headerNotes = signal('');

  /** The catalogue's links for this PO's products (`Inventory.SupplierProducts.View` only): preferred suppliers first. */
  private readonly catalog = signal<readonly { supplierId: string; preferredFor: number }[]>([]);
  protected readonly preferred = computed(() => this.catalog().filter((c) => c.preferredFor > 0));

  protected async startEditHeader(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    this.headerSupplierId.set(d.supplierId);
    this.headerNotes.set(d.notes ?? '');
    this.editingHeader.set(true);
    if (this.permissions.has(SuppliersPermissions.SupplierProducts.View) && d.lines.length) {
      const counts = new Map<string, number>();
      const results = await Promise.all(d.lines.map((l) => firstValueFrom(this.catalogApi.byProduct(l.productId)).catch(() => [])));
      for (const rows of results) for (const r of rows) if (r.isActive) counts.set(r.supplierId, (counts.get(r.supplierId) ?? 0) + (r.isPreferred ? 1 : 0));
      this.catalog.set([...counts].map(([supplierId, preferredFor]) => ({ supplierId, preferredFor })).sort((a, b) => b.preferredFor - a.preferredFor));
    }
  }

  protected async saveHeader(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.updateHeader(d.id, { warehouseId: d.warehouseId, supplierId: this.headerSupplierId(), notes: this.headerNotes().trim() || null }));
      this.editingHeader.set(false);
      this.detail.reload();
      this.changed.emit();
    });
  }

  // ─── lines (Draft) ────────────────────────────────────────────────────────────────────────
  protected readonly lineProductId = signal<string | null>(null);
  protected readonly lineQty = signal<number | null>(null);
  protected readonly productOptions = signal<readonly StoreProductOption[]>([]);
  protected readonly productSearching = signal(false);
  protected readonly productLabel = computed(() => {
    const id = this.lineProductId();
    return id ? (this.productOptions().find((o) => o.id === id)?.label ?? null) : null;
  });
  private readonly lineAllowsFractions = computed(() => this.productOptions().find((o) => o.id === this.lineProductId())?.allowsFractions ?? true);
  protected readonly lineRules = computed(() => quantityRules(this.lineAllowsFractions()));

  protected async onProductSearch(text: string): Promise<void> {
    this.productSearching.set(true);
    try {
      this.productOptions.set(await this.productSearch.search(text));
    } finally {
      this.productSearching.set(false);
    }
  }

  protected async addLine(): Promise<void> {
    const d = this.detail.value();
    const productId = this.lineProductId();
    if (!d || !productId) {
      this.error.set('اختر الصنف.');
      return;
    }
    const qtyError = quantityError(this.lineQty(), this.lineAllowsFractions());
    if (qtyError) {
      this.error.set(qtyError);
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.addLine(d.id, { productId, quantity: this.lineQty()!, notes: null }));
      this.lineProductId.set(null);
      this.lineQty.set(null);
      this.detail.reload();
      this.changed.emit();
    });
  }

  protected async removeLine(line: PurchaseOrderLineDetail): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.api.removeLine(line.id));
      this.detail.reload();
      this.changed.emit();
    });
  }

  // ─── send / cancel / close short ──────────────────────────────────────────────────────────
  protected async send(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.send(d.id));
      this.toast.show(`أُرسل أمر الشراء ${d.number} للمورد.`, 'success');
      this.detail.reload();
      this.changed.emit();
    });
  }

  private readonly cancelDialog = viewChild.required<AmsReasonDialog>('cancelDialog');
  private readonly closeDialog = viewChild.required<AmsReasonDialog>('closeDialog');

  protected async cancel(): Promise<void> {
    const d = this.detail.value();
    const reason = await this.cancelDialog().request();
    if (!d || reason === null) return;
    await this.run(async () => {
      await firstValueFrom(this.api.cancel(d.id, reason));
      this.toast.show(`أُلغي أمر الشراء ${d.number}.`, 'success');
      this.detail.reload();
      this.changed.emit();
    });
  }

  protected async closeShort(): Promise<void> {
    const d = this.detail.value();
    const reason = await this.closeDialog().request();
    if (!d || reason === null) return;
    await this.run(async () => {
      await firstValueFrom(this.api.closeShort(d.id, reason));
      this.toast.show(`أُغلق أمر الشراء ${d.number} بما استُلم.`, 'success');
      this.detail.reload();
      this.changed.emit();
    });
  }

  // ─── receive against the PO ───────────────────────────────────────────────────────────────
  protected readonly receiveNow = signal<ReadonlyMap<string, number | null>>(new Map());
  protected readonly kinds = httpResource<readonly { id: string; nameAr: string; isActive: boolean }[]>(() =>
    this.open() && this.isOpen() && this.canManage() ? '/api/inventory/lookups/contribution-kinds?includeInactive=false' : undefined,
  );
  protected readonly kindOptions = computed<readonly FieldOption[]>(() =>
    (this.kinds.value() ?? []).filter((k) => k.isActive).map((k) => ({ value: k.id, label: k.nameAr })),
  );
  protected readonly kindId = signal('');

  protected remaining(line: PurchaseOrderLineDetail): number {
    return Math.max(0, Math.round((line.quantity - line.receivedQuantity) * 1000) / 1000);
  }

  protected receiveQty(line: PurchaseOrderLineDetail): number | null {
    const v = this.receiveNow().get(line.id);
    return v === undefined ? this.remaining(line) : v;
  }

  protected setReceiveQty(line: PurchaseOrderLineDetail, value: number | null): void {
    this.receiveNow.update((m) => new Map(m).set(line.id, value));
  }

  protected async receive(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    if (!d.supplierId) {
      this.error.set('حدّد المورد أولًا.');
      return;
    }
    const contributionKindId = this.kindId() || this.kindOptions()[0]?.value;
    if (!contributionKindId) {
      this.error.set('اختر نوع المساهمة.');
      return;
    }
    const lines = d.lines.map((l) => ({ line: l, qty: this.receiveQty(l) ?? 0 })).filter((x) => x.qty > 0);
    if (lines.length === 0) {
      this.error.set('أدخل كمية مستلمة لصنف واحد على الأقل.');
      return;
    }
    await this.run(async () => {
      const { id } = await firstValueFrom(
        this.receiptsApi.create({
          supplierId: d.supplierId!,
          warehouseId: d.warehouseId,
          contributionKindId,
          receiptDate: todayCairo(),
          referenceNumber: d.number,
          notes: null,
          purchaseOrderId: d.id,
        }),
      );
      for (const x of lines) await firstValueFrom(this.receiptsApi.addItem(id, { productId: x.line.productId, quantity: x.qty, batchNumber: null, expiryDate: null, unitValue: null, notes: null }));
      await firstValueFrom(this.receiptsApi.confirm(id));
      const receipt = await firstValueFrom(this.receiptsApi.get(id));
      this.toast.show(`تم الاستلام ${receipt.receiptNumber} مقابل ${d.number} في ${this.storeName()}.`, 'success');
      this.receiveNow.set(new Map());
      this.detail.reload();
      this.referenceStore.invalidateAll();
      this.changed.emit();
    });
  }

  protected print(): void {
    window.print();
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.draftReceipts.set([]);
    try {
      await action();
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
      const d = this.detail.value();
      if (d && hasCode(error, 'PurchaseOrder.HasDraftReceipts')) await this.loadDraftReceipts(d);
      this.detail.reload();
    } finally {
      this.busy.set(false);
    }
  }

  /** The Draft receipts against `d` — the list is gated like its endpoint (`Inventory.Receipts.View` or `Kitchen.Store.View`). */
  private async loadDraftReceipts(d: PurchaseOrderDetail): Promise<void> {
    if (!this.permissions.hasAny([InventoryPermissions.Receipts.View, KitchenPermissions.Store.View])) return;
    try {
      const rows = await firstValueFrom(this.receiptsApi.list({ warehouseId: d.warehouseId, supplierId: d.supplierId ?? undefined, status: 'Draft' }));
      this.draftReceipts.set(rows.filter((r) => r.purchaseOrderId === d.id).map((r) => ({ id: r.id, number: r.receiptNumber })));
    } catch {
      // The refusal's own message above already says what to do.
    }
  }
}
