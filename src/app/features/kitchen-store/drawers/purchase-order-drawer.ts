import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { hasCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import {
  FinancePermissions,
  InventoryPermissions,
  KitchenPermissions,
  SuppliersPermissions,
} from '@core/permissions/permissions';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ResolvableUom } from '@data/inventory/models/item.model';
import type {
  PurchaseOrderDetail,
  PurchaseOrderMoney,
  PurchaseOrderLineDetail,
} from '@data/inventory/models/purchase-order.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { SupplierProductsApiService } from '@data/suppliers/supplier-products-api.service';
import { enumLabel } from '@util/enum-labels';
import { quantityError, quantityRules } from '@util/quantity';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { AmsDrawer, type DrawerChip } from '@ui/drawer/drawer';
import { AmsEntityPicker } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsNeedChips } from '@ui/need-chips/need-chips';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsReceiveRows, type ReceiveRow } from '@ui/receive-rows/receive-rows';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { canOpenPurchaseOrderPage, purchaseOrderPageLink } from '../po-page';
import { purchaseOrderSourceLabel, type StoreSide } from '../store-side';
import { storeProductPicker, uomOptions } from './store-product-search';
import { safeHttpResource } from '@util/safe-resource';

/** A store the new PO can be for. */
export interface PoStoreOption {
  readonly id: string;
  readonly nameAr: string;
}

/**
 * W5 (KS-W2 W8, prototype v3.5 `pur` drawer) — one purchase order, from either module. New (`poId` null): store,
 * supplier (optional until sending), notes → Draft. Draft: header edit (supplier picker, the catalogue's preferred
 * suppliers for these products first when the caller may read the catalogue), lines add / edit / remove, «بدء
 * التنفيذ» (PO-6S: Draft → InProgress), «إلغاء» with a reason. InProgress / PartiallyReceived: «استلام في المخزن» — INV2-S8: opens the stock entry form
 * as a Purchase receipt against the PO (`?purchaseOrderId=` fills the remaining lines) — «إغلاق بما استُلم» from PartiallyReceived (FIX-1 A1:
 * ClosedShort «أُغلق بالمستلم»), «إلغاء» while nothing was received. «طباعة التقرير» prints the A4 order.
 * Estimates (SE-A3 `estimatedUnitCost`) show only when non-null. Every error arrives through `ErrorDisplay`
 * (`PurchaseOrder.SupplierRequired`, `.HasReceipts`, `.HasDraftReceipts`, `.NotPartiallyReceived`, `Receipt.PurchaseOrderMismatch`).
 * FU-1 (W-4): `.HasDraftReceipts` (close-short while a Draft receipt waits) also lists that PO's Draft receipts — Draft
 * Receipt stock entries (INV2-S8), each linking to its page. The list has no `purchaseOrderId` filter: store + supplier +
 * Draft, then this PO's rows.
 * association_docs#97: on the kitchen side the window is named by its supplier and every step happens in it: «بدء
 * التنفيذ» in one click, receiving in the order's rows (`ams-receive-rows`), and the actions in its foot. The inventory
 * side is as it was (`purchase-order-drawer.inventory.spec.ts`).
 */
@Component({
  selector: 'app-purchase-order-drawer',
  imports: [
    AmsButton,
    AmsDialog,
    AmsFileDrop,
    AmsDrawer,
    AmsEntityPicker,
    AmsField,
    AmsNeedChips,
    AmsPrintPage,
    AmsReasonDialog,
    AmsReceiveRows,
    AmsStatusFlow,
    AmsSupplierLookupPicker,
    RouterLink,
  ],
  templateUrl: './purchase-order-drawer.html',
  styleUrl: './store-drawers.scss',
})
export class PurchaseOrderDrawer {
  private readonly api = inject(PurchaseOrdersApiService);
  private readonly kitchenApi = inject(KitchenProductionApiService);
  private readonly itemsApi = inject(ItemsApiService);
  private readonly documentsApi = inject(DocumentsApiService);
  private readonly router = inject(Router);
  private readonly catalogApi = inject(SupplierProductsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  /** SFW «فتح كصفحة»: each side opens its own page - the inventory side with the invpo guard, the kitchen side with
   * the kitchen permissions the PO read accepts (`KITCHEN_PO_PAGE_READ`, the same list as the route's guard). */
  protected readonly pageLink = computed(() => {
    const id = this.poId();
    if (!id) return null;
    const side = this.side();
    return canOpenPurchaseOrderPage(side, (p) => this.permissions.has(p)) ? purchaseOrderPageLink(side, id) : null;
  });
  /** The line card is `Kitchen.Production.View` (route guard); without it the number is plain text. */
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  private readonly scopeStore = inject(ScopeStore);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly number = number;
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly docStatusPill = docStatusPill;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly formatDateOnly = formatDateOnly;

  readonly open = input(false);
  readonly poId = input<string | null>(null);
  readonly side = input<StoreSide>('kitchen');
  /** New PO: the stores it may be for, and the preselected one. */
  readonly storeOptions = input<readonly PoStoreOption[]>([]);
  readonly initialStoreId = input<string | null>(null);
  /** What the page behind has to say about this order: a new one that was made only in part. */
  readonly notice = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();
  /** The new PO's id, once created (the page puts it in `?open=`). */
  readonly created = output<string>();

  private readonly createdId = signal<string | null>(null);
  protected readonly currentId = computed(() => this.poId() ?? this.createdId());
  protected readonly detail = safeHttpResource<PurchaseOrderDetail>(() => {
    const id = this.currentId();
    return this.open() && id ? `/api/inventory/purchase-orders/${id}` : undefined;
  });

  /** PO-6S: the Inventory side writes with `PurchaseOrders.Manage` on an operable warehouse; the Kitchen side writes with
   * `Kitchen.Purchases.Manage` on a kitchen warehouse («مخازن المطبخ»): the order says so itself (`toKitchen`), because the
   * home and the order's own page pass no `storeOptions`; a new order picks from them. The API checks
   * the same rule (403 `PurchaseOrder.KitchenWarehouseOnly`). Before PO-6S the Kitchen side was read-only (history). */
  protected readonly canManage = computed(() => {
    const warehouseId = this.detail.value()?.warehouseId ?? this.newStoreId();
    if (!warehouseId) return false;
    if (this.side() === 'kitchen')
      return (
        this.permissions.has(KitchenPermissions.Purchases.Manage) &&
        (this.detail.value()?.toKitchen === true || this.storeOptions().some((o) => o.id === warehouseId))
      );
    return (
      this.permissions.has(InventoryPermissions.PurchaseOrders.Manage) &&
      this.scopeStore.canOperateWarehouse(warehouseId)
    );
  });
  protected readonly readOnlyNote = computed(() => '');

  protected readonly storeName = computed(() => {
    const d = this.detail.value();
    if (!d) return '';
    return d.warehouseNameAr ?? this.referenceStore.warehouses().get(d.warehouseId)?.nameAr ?? '—';
  });
  protected readonly sourceText = computed(() => {
    const d = this.detail.value();
    if (!d) return '';
    return purchaseOrderSourceLabel(d.source);
  });
  /** KV2-K6 (SU-4): a kitchen purchase names its production line and the requested delivery date (the API's
   * `PurchaseOrderDetail` carries both since KV2; the shared inventory model predates them). */
  protected readonly kitchenLine = computed(() => {
    const d = this.detail.value();
    return d?.kitchenLineId ? { id: d.kitchenLineId, number: d.kitchenLineNumber ?? null } : null;
  });
  protected readonly requestedDeliveryDate = computed(
    () => this.detail.value()?.requestedDeliveryDate ?? null,
  );
  protected readonly hasEstimates = computed(() =>
    (this.detail.value()?.lines ?? []).some((l) => l.estimatedUnitCost != null),
  );
  protected readonly isOpen = computed(() =>
    ['InProgress', 'PartiallyReceived'].includes(this.detail.value()?.status ?? ''),
  );

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** FU-1 (W-4): this PO's Draft receipts, after an action was refused with `PurchaseOrder.HasDraftReceipts`. */
  protected readonly draftReceipts = signal<
    readonly { readonly id: string; readonly number: string }[]
  >([]);
  /** INV3-W2b: the V3 purchase receipts are `Inventory.StockEntries.*` only (no `Kitchen.Store.*` alternative, WD3). */
  protected readonly canOpenReceipts = computed(() =>
    this.permissions.has(InventoryPermissions.StockEntries.View),
  );
  /** INV3-W2b: «استلام في المخزن» opens a V3 purchase receipt against this PO (`?purchaseOrderId=` fills the vendor, the
   * warehouse and the remaining lines), gated like creating one (`Inventory.StockEntries.Create`). */
  protected readonly canReceive = computed(
    () =>
      this.isOpen() &&
      this.canManage() &&
      this.permissions.has(InventoryPermissions.StockEntries.Create),
  );

  constructor() {
    useResolvedNames(
      computed(() => {
        const d = this.detail.value();
        return [
          ...(d?.supplierId ? [d.supplierId] : []),
          ...this.preferred().map((p) => p.supplierId),
        ];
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
  protected readonly storeFieldOptions = computed<readonly FieldOption[]>(() =>
    this.storeOptions().map((s) => ({ value: s.id, label: s.nameAr })),
  );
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
      const { id } = await firstValueFrom(
        this.api.create({
          warehouseId,
          supplierId: this.newSupplierId(),
          notes: this.newNotes().trim() || null,
        }),
      );
      this.createdId.set(id);
      this.toast.show('أُنشئ أمر شراء مسودة — أضف الأصناف ثم ابدأ التنفيذ.', 'success');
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
      const results = await Promise.all(
        d.lines.map((l) => firstValueFrom(this.catalogApi.byProduct(l.productId)).catch(() => [])),
      );
      for (const rows of results)
        for (const r of rows)
          if (r.isActive)
            counts.set(r.supplierId, (counts.get(r.supplierId) ?? 0) + (r.isPreferred ? 1 : 0));
      this.catalog.set(
        [...counts]
          .map(([supplierId, preferredFor]) => ({ supplierId, preferredFor }))
          .sort((a, b) => b.preferredFor - a.preferredFor),
      );
    }
  }

  protected async saveHeader(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(
        this.api.updateHeader(d.id, {
          warehouseId: d.warehouseId,
          supplierId: this.headerSupplierId(),
          notes: this.headerNotes().trim() || null,
        }),
      );
      this.editingHeader.set(false);
      this.detail.reload();
      this.changed.emit();
    });
  }

  // ─── lines (Draft) ────────────────────────────────────────────────────────────────────────
  protected readonly lineProductId = signal<string | null>(null);
  protected readonly lineQty = signal<number | null>(null);
  /** INV3-W5 (AF-9): the line's unit - the item's stock unit, an item unit or a conversion; its factor freezes on the line. */
  protected readonly lineUomId = signal<string | null>(null);
  protected readonly lineUoms = signal<readonly ResolvableUom[]>([]);
  protected readonly lineUomOptions = computed(() => uomOptions(this.lineUoms()));
  private uomSeq = 0;
  private readonly loadLineUoms = effect(() => {
    const id = this.lineProductId();
    const seq = ++this.uomSeq;
    this.lineUoms.set([]);
    this.lineUomId.set(null);
    if (!id) return;
    void firstValueFrom(this.itemsApi.uoms(id))
      .then((rows) => {
        if (seq !== this.uomSeq) return;
        this.lineUoms.set(rows);
        this.lineUomId.set(rows.find((u) => u.source === 'Stock')?.uomId ?? rows[0]?.uomId ?? null);
      })
      .catch(() => undefined);
  });
  private readonly products = storeProductPicker();
  protected readonly productOptions = this.products.options;
  protected readonly productSearching = this.products.searching;
  protected readonly onProductSearch = this.products.search;
  protected readonly productLabel = computed(() => {
    const id = this.lineProductId();
    return id ? (this.productOptions().find((o) => o.id === id)?.label ?? null) : null;
  });
  /** The fraction rule follows the line's unit (the stock unit's rule when the unit isn't known yet). */
  private readonly lineAllowsFractions = computed(() => {
    const uom = this.lineUomId();
    const known = uom ? this.referenceStore.units().get(uom) : undefined;
    return known
      ? known.allowsFractions
      : (this.productOptions().find((o) => o.id === this.lineProductId())?.allowsFractions ?? true);
  });
  protected readonly lineRules = computed(() => quantityRules(this.lineAllowsFractions()));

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
      await firstValueFrom(
        this.api.addLine(d.id, {
          productId,
          quantity: this.lineQty()!,
          notes: null,
          uomId: this.lineUomId(),
        }),
      );
      this.lineProductId.set(null);
      this.lineQty.set(null);
      this.detail.reload();
      this.changed.emit();
    });
  }

  /** A line's unit, «× factor» when it isn't the stock unit (AF-9). */
  protected lineUnit(line: PurchaseOrderLineDetail): string {
    const name = line.uomId ? (this.referenceStore.units().get(line.uomId)?.nameAr ?? '—') : '—';
    return line.conversionFactor && line.conversionFactor !== 1
      ? `${name} (× ${number(line.conversionFactor)})`
      : name;
  }

  protected async removeLine(line: PurchaseOrderLineDetail): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.api.removeLine(line.id));
      this.detail.reload();
      this.changed.emit();
    });
  }

  // ─── send / cancel / close short ──────────────────────────────────────────────────────────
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

  // ─── KPW-7: finance approves every PO (its «send») ───────────────────────────────────────────
  /** A PO the kitchen raised (`source` ≠ Manual) - shown for context only; every PO takes the same one approval. */
  protected readonly kitchenRaised = computed(() => {
    const d = this.detail.value();
    return !!d && (d.kitchenRaised ?? d.source !== 'Manual');
  });
  /** PO-6S: the BRD's statuses only - Draft → InProgress → PartiallyReceived → Received (+ Cancelled, ClosedShort). */
  protected readonly flowSteps = computed(() => ['Draft', 'InProgress', 'PartiallyReceived', 'Received']);
  protected readonly isDraft = computed(() => this.detail.value()?.status === 'Draft');
  /** PO-6S: «بدء التنفيذ» - Draft → InProgress in one step, by whoever may manage this order (`canManage`), and by the
   * kitchen (`Kitchen.MaterialRequests.Submit`) for a Draft it raised, wherever it is delivered (API `KitchenMayEdit`). */
  protected readonly canStart = computed(
    () =>
      this.isDraft() &&
      (this.canManage() ||
        (this.side() === 'kitchen' &&
          this.kitchenRaised() &&
          this.permissions.has(KitchenPermissions.MaterialRequests.Submit))),
  );

  // ─── PO-6S (G2/G3): the order's money, for Finance readers ───────────────────────────────────
  protected readonly canSeeMoney = computed(() => this.permissions.has(FinancePermissions.Transactions.View));
  protected readonly moneyRes = safeHttpResource<PurchaseOrderMoney>(() => {
    const id = this.currentId();
    return this.open() && id && this.canSeeMoney() ? `/api/inventory/purchase-orders/${id}/money` : undefined;
  });
  protected moneyDocType(type: string): string {
    return type === 'Income' ? 'مرتجع مشتريات' : 'استلام';
  }

  protected readonly financeOpen = signal(false);
  protected readonly estimateTotal = computed(() => {
    const d = this.detail.value();
    if (!d || d.lines.some((l) => l.estimatedUnitCost == null)) return null;
    return Math.round(d.lines.reduce((s, l) => s + (l.estimatedUnitCost ?? 0) * l.quantity, 0) * 100) / 100;
  });
  protected async financeApprove(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.send(d.id));
      this.toast.show(`بدأ تنفيذ أمر الشراء ${d.number}.`, 'success');
      this.financeOpen.set(false);
      this.detail.reload();
      this.changed.emit();
    });
  }

  // ─── KD-4: the kitchen receives its own PO into its store ───────────────────────────────────
  protected readonly canKitchenReceive = computed(() => {
    const d = this.detail.value();
    return !!d && this.isOpen() && d.toKitchen && this.permissions.has(KitchenPermissions.Purchases.Receive);
  });
  protected readonly receiveOpen = signal(false);
  protected readonly receiveQty = signal<Readonly<Record<string, number | null>>>({});
  protected readonly receiveRate = signal<Readonly<Record<string, number | null>>>({});
  /** KPW-8: «تحديث سعر الصنف؟» per line - the price becomes the supplier's last known price. */
  protected readonly receiveUpdate = signal<Readonly<Record<string, boolean>>>({});
  protected readonly receiveNotes = signal('');
  protected readonly receiveFile = signal<File | null>(null);
  protected readonly receiveError = signal<string | null>(null);
  protected readonly receiveTotal = computed(() => {
    let total = 0;
    for (const [id, q] of Object.entries(this.receiveQty())) total += (q ?? 0) * (this.receiveRate()[id] ?? 0);
    return Math.round(total * 100) / 100;
  });

  protected startKitchenReceive(): void {
    const d = this.detail.value();
    if (!d) return;
    const open = d.lines.filter((l) => this.remaining(l) > 0);
    this.receiveQty.set(Object.fromEntries(open.map((l) => [l.id, this.remaining(l)])));
    this.receiveRate.set(Object.fromEntries(open.map((l) => [l.id, l.estimatedUnitCost ?? null])));
    this.receiveUpdate.set(Object.fromEntries(open.map((l) => [l.id, false])));
    this.receiveNotes.set('');
    this.receiveFile.set(null);
    this.receiveError.set(null);
    this.receiveOpen.set(true);
  }
  protected setReceiveQty(lineId: string, value: number | null): void {
    this.receiveQty.update((m) => ({ ...m, [lineId]: value }));
  }
  protected setReceiveRate(lineId: string, value: number | null): void {
    this.receiveRate.update((m) => ({ ...m, [lineId]: value }));
  }
  protected setReceiveUpdate(lineId: string, value: boolean): void {
    this.receiveUpdate.update((m) => ({ ...m, [lineId]: value }));
  }
  protected readonly openLines = computed(() => (this.detail.value()?.lines ?? []).filter((l) => this.remaining(l) > 0));

  protected async kitchenReceive(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    const lines: { purchaseOrderLineId: string; qty: number; rate: number; updatePrice: boolean }[] = [];
    for (const l of this.openLines()) {
      const qty = this.receiveQty()[l.id] ?? 0;
      if (!qty) continue;
      const rate = this.receiveRate()[l.id];
      if (!(qty > 0)) return this.receiveError.set('الكمية يجب أن تكون أكبر من صفر.');
      if (rate === null || rate === undefined || !(rate > 0) || rate > 10_000_000)
        return this.receiveError.set('أدخل السعر الفعلي لكل صنف مستلم.');
      lines.push({ purchaseOrderLineId: l.id, qty: Math.round(qty * 1000) / 1000, rate: Math.round(rate * 1e6) / 1e6,
        updatePrice: this.receiveUpdate()[l.id] ?? false,
      });
    }
    if (!lines.length) return this.receiveError.set('أدخل كمية صنف واحد على الأقل.');
    this.busy.set(true);
    this.receiveError.set(null);
    try {
      const res = await firstValueFrom(
        this.kitchenApi.receivePurchase(d.id, { lines, notes: this.receiveNotes().trim() || null }, this.receiveFile()),
      );
      this.toast.show(`استُلم في مخزن المطبخ بالإذن ${res.number}.`, 'success');
      this.receiveOpen.set(false);
      this.detail.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.receiveError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
      if (this.canSeeMoney()) this.moneyRes.reload();
    }
  }

  // ─── association_docs#97: the kitchen's one window ──────────────────────────────────────────
  protected readonly inKitchen = computed(() => this.side() === 'kitchen');
  protected readonly title = computed(() => {
    const d = this.detail.value();
    if (!this.currentId()) return 'أمر شراء يدوي';
    if (!d) return 'أمر شراء';
    // With no supplier the order is recorded under «الجمعية».
    return this.inKitchen() ? `شراء من ${d.supplierNameAr ?? this.supplierLabel(d.supplierId) ?? 'الجمعية'}` : `${d.number} · أمر شراء`;
  });
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const d = this.detail.value();
    if (!d || !this.inKitchen()) return [];
    const pill = docStatusPill(d.status);
    return [{ label: pill.label, tone: pill.variant }];
  });
  protected readonly meta = computed(() => {
    const d = this.detail.value();
    return d && this.inKitchen() ? `${d.number} · ${this.storeName()}` : null;
  });
  protected readonly rowsToReceive = computed<readonly ReceiveRow[]>(() =>
    this.openLines().map((l) => ({
      id: l.id,
      nameAr: l.productNameAr ?? this.referenceStore.items().get(l.productId)?.nameAr ?? '—',
      unitAr: this.lineUnit(l),
      remaining: this.remaining(l),
      price: l.estimatedUnitCost ?? null,
    })),
  );
  /** While the order is read again its rows still show what was just received: nothing may be sent from them. */
  protected readonly settling = computed(() => this.busy() || this.detail.isLoading());
  private readonly receiveRowsPart = viewChild(AmsReceiveRows);

  protected async receiveInRows(): Promise<void> {
    const d = this.detail.value();
    const rows = this.receiveRowsPart();
    this.error.set(null);
    const entry = rows?.read();
    if (!d || !rows || !entry) return;
    await this.run(async () => {
      const receipt = await firstValueFrom(this.kitchenApi.receivePurchase(d.id, entry.request, entry.invoice));
      this.toast.show(`استُلم في مخزن المطبخ بالإذن ${receipt.number}.`, 'success');
      rows.reset();
      this.detail.reload();
      this.changed.emit();
    });
    if (this.canSeeMoney()) this.moneyRes.reload();
  }

  // ─── receive against the PO (INV3-W2b: the purchase receipt document) ───────────────────────
  protected remaining(line: PurchaseOrderLineDetail): number {
    return Math.max(0, Math.round((line.quantity - line.receivedQuantity) * 1000) / 1000);
  }

  protected receive(): void {
    const d = this.detail.value();
    if (!d) return;
    void this.router.navigate(['/inventory/documents/new'], {
      queryParams: { type: 'PurchaseReceipt', receiptKind: 'Purchase', purchaseOrderId: d.id },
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
      this.error.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
      const d = this.detail.value();
      if (d && hasCode(error, 'PurchaseOrder.HasDraftReceipts')) await this.loadDraftReceipts(d);
      this.detail.reload();
    } finally {
      this.busy.set(false);
    }
  }

  /** The Draft receipts against `d` (INV3-W AF-5: `/purchase-receipts?purchaseOrderId=&status=Draft`, one read).
   * Gated like the list (`Inventory.StockEntries.View`). */
  private async loadDraftReceipts(d: PurchaseOrderDetail): Promise<void> {
    if (!this.canOpenReceipts()) return;
    try {
      const res = await firstValueFrom(
        this.documentsApi.list('PurchaseReceipt', {
          purchaseOrderId: d.id,
          status: 'Draft',
          page: 0,
          pageSize: 20,
        }),
      );
      this.draftReceipts.set((res.body ?? []).map((e) => ({ id: e.id, number: e.number })));
    } catch {
      // The refusal's own message above already says what to do.
    }
  }
}
