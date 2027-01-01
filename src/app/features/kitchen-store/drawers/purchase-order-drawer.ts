import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { hasCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer, SAFE_TO_REPEAT, wasDone } from '@core/errors/lost-answer';
import { RequestKey, savedBefore } from '@core/errors/request-key';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import {
  FinancePermissions,
  InventoryPermissions,
  KitchenPermissions,
  SuppliersPermissions,
} from '@core/permissions/permissions';
import { fundCheck } from '@data/finance/fund-check';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { DocumentSummary } from '@data/inventory/models/document.model';
import type { ResolvableUom } from '@data/inventory/models/item.model';
import {
  OPEN_PURCHASE_ORDER_STATUSES,
  type PurchaseOrderDetail,
  type PurchaseOrderMoney,
  type PurchaseOrderLineDetail,
} from '@data/inventory/models/purchase-order.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { SupplierProductsApiService } from '@data/suppliers/supplier-products-api.service';
import { todayCairo } from '@util/date';
import { checkedOf } from '@util/dom';
import { enumLabel } from '@util/enum-labels';
import { quantityError, quantityRules } from '@util/quantity';
import { RecordCalls } from '@util/record-calls';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { injectMayStartOrder, kitchenRaised } from '@data/kitchen/purchase-order-start';
import { PurchaseReceipts } from '@data/kitchen/purchase-receipts';
import { AMS_DRAWER_PAGE, AmsDrawer, type DrawerChip } from '@ui/drawer/drawer';
import { AmsEntityPicker } from '@ui/entity-picker/entity-picker';
import { AmsField } from '@ui/field/field';
import { AmsFundNote } from '@ui/fund-note/fund-note';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsNeedChips } from '@ui/need-chips/need-chips';
import { AmsPill } from '@ui/pill/pill';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsReceiveRows, type ReceiveEntry, type ReceiveRow } from '@ui/receive-rows/receive-rows';
import { AmsStatusFlow, docStatusPill, type DocStatusInfo } from '@ui/status-flow/status-flow';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { DRAFT_LATE, draftIsLate, orderIsLate, receiptOfOrder } from '@data/inventory/order-step';
import { canOpenPurchaseOrderPage, purchaseOrderPageLink } from '../po-page';
import { purchaseOrderSourceLabel, type StoreSide } from '../store-side';
import { storeProductPicker, uomOptions } from './store-product-search';
import { Paper } from '@util/paper';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';

/** A store the new PO can be for. */
export interface PoStoreOption {
  readonly id: string;
  readonly nameAr: string;
}

const RECEIPT_COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'المستند', stackRole: 'main' },
  { key: 'kind', label: 'النوع' },
  { key: 'date', label: 'التاريخ' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

/** What may have happened when no answer came to a receipt. */
const RECEIVED = 'الاستلام سُجّل';

/**
 * One purchase order, from either module. Draft: the header and the items change, and «تأكيد الأمر» (Draft → InProgress) confirms it in one
 * press. InProgress / PartiallyReceived: receiving, «إغلاق بما استُلم» once something arrived (ClosedShort «أُغلق بالمستلم»), «إلغاء الأمر» while
 * nothing has; both ask for a reason in a window on top. «طباعة التقرير» prints the A4 order. Estimates (`estimatedUnitCost`) show only when
 * non-null. Every error arrives through `ErrorDisplay`; `PurchaseOrder.HasDraftReceipts` (closing while a draft receipt waits) also lists those
 * receipts, each linking to its page.
 * - Kitchen (association_docs#97): it receives in the order's rows (`ams-receive-rows`).
 * - Inventory (association_docs#241): «استلام» opens the purchase receipt filled with what is left (`?purchaseOrderId=`); the window also has the date
 *   the goods are needed by, and the order's receipts. What goes to a kitchen store is received in a window of its own.
 */
@Component({
  selector: 'app-purchase-order-drawer',
  imports: [
    AmsButton,
    AmsCellTemplateDirective,
    AmsDialog,
    AmsFileDrop,
    AmsDrawer,
    AmsEntityPicker,
    AmsField,
    AmsFundNote,
    AmsLoadError,
    AmsMenuButton,
    AmsNeedChips,
    AmsPill,
    AmsPrintPage,
    AmsReasonDialog,
    AmsReceiveRows,
    AmsStatusFlow,
    AmsSupplierLookupPicker,
    AmsTable,
    RouterLink,
  ],
  templateUrl: './purchase-order-drawer.html',
  styleUrl: './store-drawers.scss',
})
export class PurchaseOrderDrawer {
  private readonly api = inject(PurchaseOrdersApiService);
  private readonly receipts = inject(PurchaseReceipts);
  private readonly itemsApi = inject(ItemsApiService);
  private readonly documentsApi = inject(DocumentsApiService);
  private readonly router = inject(Router);
  private readonly catalogApi = inject(SupplierProductsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  /** On the order's own page a phone fixes the buttons over the bottom bar. */
  protected readonly onPage = inject(AMS_DRAWER_PAGE, { optional: true }) !== null;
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
  protected readonly checkedOf = checkedOf;
  protected readonly enumLabel = enumLabel;
  protected readonly docStatusPill = docStatusPill;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly formatDateOnly = formatDateOnly;

  readonly open = input(false);
  readonly poId = input<string | null>(null);
  readonly side = input<StoreSide>('kitchen');
  /** The kitchen's stores, when the page behind knows them: an order for one of them is its own to manage. */
  readonly storeOptions = input<readonly PoStoreOption[]>([]);
  /** What the page behind has to say about this order: a new one that was made only in part. */
  readonly notice = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly detail = safeHttpResource<PurchaseOrderDetail>(() => {
    const id = this.poId();
    return this.open() && id ? `/api/inventory/purchase-orders/${id}` : undefined;
  });

  /** PO-6S: the Inventory side writes with `PurchaseOrders.Manage` on an operable warehouse; the Kitchen side writes with
   * `Kitchen.Purchases.Manage` on a kitchen warehouse («مخازن المطبخ»): the order says so itself (`toKitchen`), because the
   * home and the order's own page pass no `storeOptions`. The API checks
   * the same rule (403 `PurchaseOrder.KitchenWarehouseOnly`). Before PO-6S the Kitchen side was read-only (history). */
  protected readonly canManage = computed(() => {
    const warehouseId = this.detail.value()?.warehouseId;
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
  /** association_docs#241: said on the inventory's side; the kitchen's window is as it was. */
  protected readonly late = computed(() => {
    const d = this.detail.value();
    return !!d && !this.inKitchen() && orderIsLate(d, todayCairo());
  });
  protected readonly DRAFT_LATE = DRAFT_LATE;
  /** Said beside the date, in the colour of what waits for the person; red is for an order the supplier is late with. */
  protected readonly draftLate = computed(() => {
    const d = this.detail.value();
    return !!d && !this.inKitchen() && draftIsLate(d, todayCairo());
  });
  protected readonly hasEstimates = computed(() =>
    (this.detail.value()?.lines ?? []).some((l) => l.estimatedUnitCost != null),
  );
  protected readonly isOpen = computed(() =>
    ['InProgress', 'PartiallyReceived'].includes(this.detail.value()?.status ?? ''),
  );

  /** What the window shows: an order or nothing. An answer that comes after it changed is written nowhere. */
  private readonly shown = computed(() => (this.open() ? this.poId() : null));
  private readonly calls = new RecordCalls(this.shown);
  protected readonly busy = this.calls.busy;
  private readonly destroyed = inject(DestroyRef);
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
   * warehouse and the remaining lines), gated like creating one: `Inventory.StockEntries.Create` in a warehouse they operate.
   * The kitchen's side offers it only beside managing the order. */
  protected readonly canReceive = computed(() => {
    const d = this.detail.value();
    if (!d || !this.isOpen() || !this.permissions.has(InventoryPermissions.StockEntries.Create)) return false;
    return this.inKitchen() ? this.canManage() : this.scopeStore.canOperateWarehouse(d.warehouseId);
  });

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

    // Another order, or none: nothing typed, asked or refused in the one before follows it.
    effect(() => {
      this.shown();
      untracked(() => {
        this.error.set(null);
        this.draftReceipts.set([]);
        this.editingHeader.set(false);
        this.lineProductId.set(null);
        this.lineQty.set(null);
        this.receiveOpen.set(false);
        this.startReceipt();
      });
    });
    // The order shows the receipt whose answer was lost: the next one is a receipt of its own.
    effect(() => {
      const [sent, d] = [this.unseenReceipt(), this.detail.value()];
      if (!sent || !d || this.settling() || !this.receipts.shows(sent.request, sent.before, d.lines)) return;
      untracked(() => {
        this.startReceipt();
        this.receiveRowsPart()?.reset();
        this.receiveOpen.set(false);
        // A refusal of another step stays where it is.
        if ([null, SAFE_TO_REPEAT].includes(this.error())) this.error.set(wasDone(RECEIVED));
        else this.toast.show(wasDone(RECEIVED), 'info');
      });
    });
  }

  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected supplierLabel(id: string | null): string | null {
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? null) : null;
  }


  // ─── header (Draft) ───────────────────────────────────────────────────────────────────────
  protected readonly editingHeader = signal(false);
  protected readonly headerSupplierId = signal<string | null>(null);
  protected readonly headerNeededBy = signal('');
  protected readonly headerNotes = signal('');

  /** The catalogue's links for this PO's products (`Inventory.SupplierProducts.View` only): preferred suppliers first. */
  private readonly catalog = signal<readonly { supplierId: string; preferredFor: number }[]>([]);
  protected readonly preferred = computed(() => this.catalog().filter((c) => c.preferredFor > 0));

  protected async startEditHeader(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    this.headerSupplierId.set(d.supplierId);
    this.headerNeededBy.set(d.requestedDeliveryDate ?? '');
    this.headerNotes.set(d.notes ?? '');
    this.editingHeader.set(true);
    const here = this.calls.watch();
    if (this.permissions.has(SuppliersPermissions.SupplierProducts.View) && d.lines.length) {
      const counts = new Map<string, number>();
      const results = await Promise.all(
        d.lines.map((l) => firstValueFrom(this.catalogApi.byProduct(l.productId)).catch(() => [])),
      );
      if (!here()) return;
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
    await this.run(async (here) => {
      await firstValueFrom(
        this.api.updateHeader(d.id, {
          warehouseId: d.warehouseId,
          supplierId: this.headerSupplierId(),
          notes: this.headerNotes().trim() || null,
          // The kitchen's form has no date, so it sends none: the order keeps its own.
          ...(this.inKitchen() ? {} : { requestedDeliveryDate: this.headerNeededBy() || null }),
        }),
      );
      if (here()) this.editingHeader.set(false);
      this.reread(here);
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
  protected readonly productSearchFailure = this.products.failure;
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
    await this.run(async (here) => {
      await firstValueFrom(
        this.api.addLine(d.id, {
          productId,
          quantity: this.lineQty()!,
          notes: null,
          uomId: this.lineUomId(),
        }),
      );
      if (here()) {
        this.lineProductId.set(null);
        this.lineQty.set(null);
      }
      this.reread(here);
    });
  }

  private readonly paper = inject(Paper);
  private readonly onPaper = this.paper.on;
  /** The estimates only when there are any, and the button only on a draft of who may change it, never on paper. */
  protected readonly lineColumns = computed<readonly TableColumn[]>(() => [
    { key: 'item', label: 'الصنف', stackRole: 'main' },
    { key: 'unit', label: 'الوحدة' },
    { key: 'quantity', label: 'المطلوب', numeric: true },
    { key: 'received', label: 'المستلم', numeric: true },
    { key: 'remaining', label: 'المتبقي', numeric: true },
    ...(this.hasEstimates() ? [{ key: 'estimate', label: 'تكلفة تقديرية', numeric: true }] : []),
    ...(this.isDraft() && this.canManage() && !this.onPaper() ? [{ key: 'action', label: 'الإجراء', stackRole: 'action' as const }] : []),
  ]);
  protected readonly lineId = (line: PurchaseOrderLineDetail): string => line.id;
  protected readonly lineText = (line: PurchaseOrderLineDetail, key: string): string => {
    switch (key) {
      case 'item':
        return line.productNameAr ?? this.referenceStore.items().get(line.productId)?.nameAr ?? '—';
      case 'unit':
        return this.lineUnit(line);
      case 'quantity':
        return number(line.quantity);
      case 'received':
        return number(line.receivedQuantity);
      case 'remaining':
        return number(this.remaining(line));
      case 'estimate':
        return line.estimatedUnitCost == null ? '' : money(line.estimatedUnitCost);
      default:
        return '';
    }
  };

  /** A line's unit, «× factor» when it isn't the stock unit (AF-9). */
  protected lineUnit(line: PurchaseOrderLineDetail): string {
    return this.receipts.unitName(line);
  }

  protected async removeLine(line: PurchaseOrderLineDetail): Promise<void> {
    await this.run(async (here) => {
      await firstValueFrom(this.api.removeLine(line.id));
      this.reread(here);
    });
  }

  // ─── send / cancel / close short ──────────────────────────────────────────────────────────
  private readonly cancelDialog = viewChild.required<AmsReasonDialog>('cancelDialog');
  private readonly closeDialog = viewChild.required<AmsReasonDialog>('closeDialog');
  /** A reason is asked about one order: another one in the window takes the question away. */
  protected readonly cancelOpen = linkedSignal({ source: this.shown, computation: () => false });
  protected readonly closeOpen = linkedSignal({ source: this.shown, computation: () => false });

  protected async cancel(): Promise<void> {
    const d = this.detail.value();
    const reason = await this.cancelDialog().request();
    if (!d || reason === null) return;
    await this.run(async (here) => {
      await firstValueFrom(this.api.cancel(d.id, reason));
      this.toast.show(`أُلغي أمر الشراء ${d.number}.`, 'success');
      this.reread(here);
    });
  }

  protected async closeShort(): Promise<void> {
    const d = this.detail.value();
    const reason = await this.closeDialog().request();
    if (!d || reason === null) return;
    await this.run(async (here) => {
      await firstValueFrom(this.api.closeShort(d.id, reason));
      this.toast.show(`أُغلق أمر الشراء ${d.number} بما استُلم.`, 'success');
      this.reread(here);
    });
  }

  // ─── KPW-7: finance approves every PO (its «send») ───────────────────────────────────────────
  /** PO-6S: the BRD's statuses only - Draft → InProgress → PartiallyReceived → Received (+ Cancelled, ClosedShort). */
  protected readonly flowSteps = computed(() => ['Draft', 'InProgress', 'PartiallyReceived', 'Received']);
  protected readonly isDraft = computed(() => this.detail.value()?.status === 'Draft');
  /** PO-6S: «تأكيد الأمر» - Draft → InProgress in one step. On the kitchen side by the one rule of its screens
   * (`mayStartOrder`), for the kitchen's own orders: raised by it, delivered to it, or of a store the window was given;
   * any other is read only there. On the inventory side by whoever may manage this order (`canManage`). */
  private readonly startable = injectMayStartOrder(() => this.side() === 'kitchen');
  protected readonly canStart = computed(() => {
    const d = this.detail.value();
    if (!d) return false;
    if (this.side() !== 'kitchen') return this.isDraft() && this.canManage();
    const ofKitchen = kitchenRaised(d) || d.toKitchen || this.storeOptions().some((s) => s.id === d.warehouseId);
    return ofKitchen && this.startable(d);
  });

  // ─── PO-6S (G2/G3): the order's money, for Finance readers ───────────────────────────────────
  protected readonly canSeeMoney = computed(() => this.permissions.has(FinancePermissions.Transactions.View));
  protected readonly moneyRes = safeHttpResource<PurchaseOrderMoney>(() => {
    const id = this.poId();
    return this.open() && id && this.canSeeMoney() ? `/api/inventory/purchase-orders/${id}/money` : undefined;
  });
  /** The order's money is read again each time the order was. */
  private moneyOf: PurchaseOrderDetail | undefined;
  private readonly rereadMoney = effect(() => {
    const d = this.detail.value();
    const again = !!d && this.moneyOf?.id === d.id;
    this.moneyOf = d;
    if (again) untracked(() => this.moneyRes.reload());
  });
  /** association_docs#138: does the order's fund cover what remains to receive? A warning only. An order without a fund
   * has nothing to check. */
  protected readonly fund = fundCheck(() => {
    const d = this.detail.value();
    return d?.fundId && OPEN_PURCHASE_ORDER_STATUSES.includes(d.status) ? { url: `/api/inventory/purchase-orders/${d.id}`, record: d } : null;
  });
  /** The window's own note: for whoever has no figure of the fund in «المال والمالية», which shows the balance and what waits
   * itself and only takes what is missing from the check. */
  protected readonly fundNote = computed(() => {
    const m = this.moneyRes.value();
    if (this.canSeeMoney() && (m ? m.fundBalance !== null : this.moneyRes.isLoading())) return null;
    return this.fund();
  });
  protected moneyDocType(type: string): string {
    return type === 'Income' ? 'مرتجع مشتريات' : 'استلام';
  }

  protected async confirmOrder(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    await this.run(async (here) => {
      await firstValueFrom(this.api.send(d.id));
      this.toast.show(`تأكَّد أمر الشراء ${d.number}.`, 'success');

      this.reread(here);
    });
  }

  // ─── association_docs#241: what came of the order, and when (the inventory's side) ───────────
  private readonly receivedOrder = computed(() => {
    const d = this.detail.value();
    return this.open() && d && d.status !== 'Draft' && !this.inKitchen() && this.canOpenReceipts() ? d : undefined;
  });
  protected readonly listsReceipts = computed(() => !!this.receivedOrder());
  /** Read again each time the order was. */
  protected readonly orderReceipts = safeRxResource({
    params: () => this.receivedOrder(),
    stream: ({ params }) => this.documentsApi.list('PurchaseReceipt', { purchaseOrderId: params.id }).pipe(map((res) => res.body ?? [])),
  });
  protected readonly receiptColumns = RECEIPT_COLUMNS;
  protected readonly receiptId = (r: DocumentSummary): string => r.id;
  protected readonly receiptText = (r: DocumentSummary, key: string): string =>
    key === 'kind' ? (r.isReturn ? 'مرتجع للمورد' : 'استلام') : key === 'date' ? formatDateOnly(r.postingDate) : '';
  protected receiptPill(r: DocumentSummary): DocStatusInfo {
    // The words of a stock document (association_docs#237); the shared pill's «Submitted» is a request of the kitchen.
    return { variant: r.status === 'Submitted' ? 'success' : docStatusPill(r.status).variant, label: enumLabel('stockDocStatus', r.status) };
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
  /** Null («—») while something that arrived has no price. */
  protected readonly receiveTotal = computed(() => {
    let total = 0;
    for (const [id, q] of Object.entries(this.receiveQty())) {
      if (!q) continue;
      const rate = this.receiveRate()[id] ?? null;
      if (rate === null) return null;
      total += q * rate;
    }
    return Math.round(total * 100) / 100;
  });

  // ─── one receipt ──────────────────────────────────────────────────────────────────────────
  private readonly receiptOnce = new RequestKey();
  /** A receipt whose answer was lost, and the order's lines as it was sent, until the order shows it. */
  private readonly unseenReceipt = signal<{ readonly request: ReceiveEntry['request']; readonly before: PurchaseOrderDetail['lines'] } | null>(null);
  private startReceipt(): void {
    this.receiptOnce.renew();
    this.unseenReceipt.set(null);
  }
  /** Sends it with its one-time number. When it may have been made, the order and the list behind it are read again. */
  private async sendReceipt(d: PurchaseOrderDetail, entry: ReceiveEntry, here: () => boolean): Promise<void> {
    const sent = this.receiptOnce.number;
    try {
      const receipt = await firstValueFrom(this.receiptOnce.send((key) => this.receipts.send(d.id, entry, key)));
      if (here()) this.unseenReceipt.set(null);
      this.toast.show(this.receipts.doneText(receipt), 'success');
    } catch (error: unknown) {
      const lost = noAnswer(error);
      if (lost && (!here() || this.destroyed.destroyed)) this.toast.show(mayBeDone(RECEIVED), 'danger');
      else if (lost && this.receiptOnce.holds(sent)) this.unseenReceipt.set({ request: entry.request, before: d.lines });
      else if (savedBefore(error) && here()) this.unseenReceipt.set(null);
      if (lost || savedBefore(error)) this.reread(here);
      throw error;
    }
  }
  /** `sent` is the number it went with: closed and opened again, the window holds another one. */
  private receiptRefusal(error: unknown, sent: string): string {
    if (noAnswer(error)) return this.receiptOnce.holds(sent) ? SAFE_TO_REPEAT : mayBeDone(RECEIVED);
    return this.refusal(error);
  }

  protected startKitchenReceive(): void {
    const d = this.detail.value();
    if (!d) return;
    this.startReceipt();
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
    const sent = this.receiptOnce.number;
    await this.calls.run(async (here) => {
      this.receiveError.set(null);
      try {
        const entry = { request: { lines, notes: this.receiveNotes().trim() || null }, invoice: this.receiveFile() };
        await this.sendReceipt(d, entry, here);
        if (here()) this.receiveOpen.set(false);
        this.reread(here);
      } catch (error: unknown) {
        if (here()) (this.receiveOpen() ? this.receiveError : this.error).set(this.receiptRefusal(error, sent));
      }
    });
  }

  // ─── association_docs#97: the kitchen's one window ──────────────────────────────────────────
  protected readonly inKitchen = computed(() => this.side() === 'kitchen');
  protected readonly title = computed(() => {
    const d = this.detail.value();

    if (!d) return 'أمر شراء';
    if (!this.inKitchen() && !d.supplierId) return 'أمر شراء بلا مورد';
    // With no supplier the order is recorded under «الجمعية» once it is confirmed.
    return `شراء من ${d.supplierNameAr ?? this.supplierLabel(d.supplierId) ?? 'الجمعية'}`;
  });
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const d = this.detail.value();
    if (!d) return [];
    const pill = docStatusPill(d.status);
    return [{ label: pill.label, tone: pill.variant }];
  });
  protected readonly meta = computed(() => {
    const d = this.detail.value();
    return d ? `${d.number} · ${this.storeName()}` : null;
  });
  protected readonly rowsToReceive = computed<readonly ReceiveRow[]>(() => this.receipts.rows(this.detail.value()?.lines ?? []));
  /** While the order is read again its rows still show what was just received: nothing may be sent from them. */
  protected readonly settling = computed(() => this.busy() || this.detail.isLoading());
  private readonly receiveRowsPart = viewChild(AmsReceiveRows);

  protected async receiveInRows(): Promise<void> {
    const d = this.detail.value();
    const rows = this.receiveRowsPart();
    this.error.set(null);
    const entry = rows?.read();
    if (!d || !rows || !entry) return;
    const sent = this.receiptOnce.number;
    await this.run(async (here) => {
      await this.sendReceipt(d, entry, here);
      if (here()) rows.reset();
      this.reread(here);
    }, (error) => this.receiptRefusal(error, sent));
  }

  // ─── receive against the PO (INV3-W2b: the purchase receipt document) ───────────────────────
  protected remaining(line: PurchaseOrderLineDetail): number {
    return this.receipts.remaining(line);
  }

  protected receive(): void {
    const d = this.detail.value();
    if (!d) return;
    void this.router.navigate(['/inventory/documents/new'], {
      queryParams: receiptOfOrder(d.id),
    });
  }

  protected readonly exporting = injectDocumentsExport('purchase-orders', true);
  protected print(id: string): void {
    this.paper.print(() => void this.exporting.print(id, { wanted: () => this.shown() === id }));
  }

  private readonly refusal = (error: unknown): string => (error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');

  private async run(action: (here: () => boolean) => Promise<void>, wordsOf = this.refusal): Promise<void> {
    await this.calls.run(async (here) => {
      this.error.set(null);
      this.draftReceipts.set([]);
      try {
        await action(here);
      } catch (error: unknown) {
        if (!here()) return;
        this.error.set(wordsOf(error));
        const d = this.detail.value();
        if (d && hasCode(error, 'PurchaseOrder.HasDraftReceipts')) await this.loadDraftReceipts(d, here);
        if (here()) this.detail.reload();
      }
    });
  }

  /** After a step: the order is read again where it is still shown, and the list behind it always. */
  private reread(here: () => boolean): void {
    if (here()) this.detail.reload();
    this.tellList();
  }
  private tellList(): void {
    if (!this.destroyed.destroyed) this.changed.emit();
  }

  /** The Draft receipts against `d` (INV3-W AF-5: `/purchase-receipts?purchaseOrderId=&status=Draft`, one read).
   * Gated like the list (`Inventory.StockEntries.View`). */
  private async loadDraftReceipts(d: PurchaseOrderDetail, here: () => boolean): Promise<void> {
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
      if (here()) this.draftReceipts.set((res.body ?? []).map((e) => ({ id: e.id, number: e.number })));
    } catch {
      // The refusal's own message above already says what to do.
    }
  }
}
