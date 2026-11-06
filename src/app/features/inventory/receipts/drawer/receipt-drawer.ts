import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ContributionKindsApiService } from '@data/inventory/contribution-kinds-api.service';
import { ReceiptsApiService } from '@data/inventory/receipts-api.service';
import type { ContributionKindLookupItem, ProductSummary } from '@data/inventory/models/inventory.model';
import type { AddReceiptItemRequest, StockReceiptDetail, StockReceiptItemDetail, UpdateReceiptHeaderRequest } from '@data/inventory/models/receipt.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { quantityError, quantityRules } from '@util/quantity';
import { AmsDate } from '@ui/date/date';

interface LineFormModel {
  productId: string;
  quantity: number | null;
  batchNumber: string;
  expiryDate: string;
  unitValue: number | null;
  notes: string;
  /** LR: one serial per line of text (a lendable product only). */
  serials: string;
}

const EMPTY_LINE_FORM: LineFormModel = { productId: '', quantity: null, batchNumber: '', expiryDate: '', unitValue: null, notes: '', serials: '' };

interface HeaderFormModel {
  supplierId: string;
  warehouseId: string;
  contributionKindId: string;
  receiptDate: string;
  referenceNumber: string;
  notes: string;
}

/** M3 — the receipt drawer (prototype `rcv` kind). No tabs — one continuous panel (status flow,
 * header, lines, actions), matching the prototype's own single-pane document drawers. */
@Component({
  selector: 'app-receipt-drawer',
  imports: [AmsDate, AmsButton, AmsDrawer, AmsField, AmsReasonDialog, AmsStatusFlow],
  templateUrl: './receipt-drawer.html',
  styleUrl: './receipt-drawer.scss',
})
export class ReceiptDrawer {
  private readonly api = inject(ReceiptsApiService);
  private readonly contributionKindsApi = inject(ContributionKindsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;

  readonly receiptId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = httpResource<StockReceiptDetail>(() => {
    const id = this.receiptId();
    return id ? `/api/inventory/receipts/${id}` : undefined;
  });

  constructor() {
    effect(() => {
      const d = this.detail.value();
      const ids = [d?.receivedByEmployeeId, d?.confirmedByEmployeeId, d?.cancelledByEmployeeId].filter((x): x is string => !!x);
      if (ids.length) this.referenceStore.resolveEmployeeNames(ids);
    });
  }

  /** M9 F5/R6 (B1.2-1) — see `ReceiptsListPage`'s identical comment. */
  protected readonly contributionKinds = rxResource<readonly ContributionKindLookupItem[], void>({
    stream: () => this.contributionKindsApi.lookups(true),
  });
  protected contributionKindName(id: string): string {
    return this.contributionKinds.value()?.find((c) => c.id === id)?.nameAr ?? '—';
  }
  protected readonly contributionKindOptions = computed<readonly FieldOption[]>(() =>
    (this.contributionKinds.value() ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.nameAr })),
  );
  protected readonly supplierOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.suppliers().values()].filter((s) => s.isActive).map((s) => ({ value: s.id, label: s.nameAr })),
  );
  /** W1 (M9.5 G3): the header edit offers only the caller's own operable warehouses (the list page's create form
   * does the same) — a Storekeeper never sees a warehouse they can't write to. */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && this.scopeStore.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );
  protected readonly productOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeProducts().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  );
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  /** `ReferenceStore.products()`'s normalized shape has no `isBatchTracked` (not needed by the
   * screens that built it) — fetched directly here instead, only for the add-line form's own
   * "batch number required" hint. */
  protected readonly rawProducts = httpResource<readonly ProductSummary[]>(() => '/api/inventory/products?includeInactive=true');
  protected isBatchTracked(productId: string): boolean {
    return this.rawProducts.value()?.find((p) => p.id === productId)?.isBatchTracked ?? false;
  }

  // ─── header ───────────────────────────────────────────────────────────────────────────────
  protected readonly editingHeader = signal(false);
  protected readonly headerForm = signal<HeaderFormModel>({
    supplierId: '',
    warehouseId: '',
    contributionKindId: '',
    receiptDate: '',
    referenceNumber: '',
    notes: '',
  });
  protected readonly savingHeader = signal(false);
  protected readonly headerError = signal<string | null>(null);

  protected startEditHeader(): void {
    const d = this.detail.value();
    if (!d) return;
    this.headerForm.set({
      supplierId: d.supplierId,
      warehouseId: d.warehouseId,
      contributionKindId: d.contributionKindId,
      receiptDate: d.receiptDate,
      referenceNumber: d.referenceNumber ?? '',
      notes: d.notes ?? '',
    });
    this.headerError.set(null);
    this.editingHeader.set(true);
  }

  protected updateHeaderField<K extends keyof HeaderFormModel>(key: K, value: HeaderFormModel[K]): void {
    this.headerForm.set({ ...this.headerForm(), [key]: value });
  }

  protected async saveHeader(): Promise<void> {
    const id = this.receiptId();
    const f = this.headerForm();
    if (!id || !f.supplierId || !f.warehouseId || !f.contributionKindId || !f.receiptDate) {
      this.headerError.set('كل الحقول الأساسية مطلوبة.');
      return;
    }
    const request: UpdateReceiptHeaderRequest = {
      supplierId: f.supplierId,
      warehouseId: f.warehouseId,
      contributionKindId: f.contributionKindId,
      receiptDate: f.receiptDate,
      referenceNumber: f.referenceNumber.trim() || null,
      notes: f.notes.trim() || null,
    };
    this.savingHeader.set(true);
    this.headerError.set(null);
    try {
      await firstValueFrom(this.api.updateHeader(id, request));
      this.toast.show('تم الحفظ.', 'success');
      this.editingHeader.set(false);
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.headerError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingHeader.set(false);
    }
  }

  // ─── lines ────────────────────────────────────────────────────────────────────────────────
  protected readonly showLineForm = signal(false);
  protected readonly lineForm = signal<LineFormModel>(EMPTY_LINE_FORM);
  protected readonly addingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);
  protected readonly removingLineId = signal<string | null>(null);

  protected openLineForm(): void {
    this.lineForm.set({ ...EMPTY_LINE_FORM, productId: this.productOptions()[0]?.value ?? '' });
    this.lineError.set(null);
    this.showLineForm.set(true);
  }

  protected updateLineField<K extends keyof LineFormModel>(key: K, value: LineFormModel[K]): void {
    this.lineForm.set({ ...this.lineForm(), [key]: value });
  }

  /** W1 (M9.5 G5): the quantity field's step follows the chosen product's unit. */
  protected readonly lineQtyRules = computed(() => {
    const productId = this.lineForm().productId || this.productOptions()[0]?.value;
    return quantityRules(productId ? this.referenceStore.products().get(productId)?.allowsFractions : undefined);
  });

  /** LR: a lendable product is received as numbered units (D5) - the line can carry their serials. */
  protected isLendable(productId: string | null | undefined): boolean {
    const id = productId || this.productOptions()[0]?.value;
    return !!(id && this.referenceStore.products().get(id)?.isLendable);
  }

  protected async submitLine(): Promise<void> {
    const receiptId = this.receiptId();
    const f = this.lineForm();
    const productId = f.productId || this.productOptions()[0]?.value;
    if (!receiptId || !productId || !f.quantity) {
      this.lineError.set('الصنف والكمية حقلان مطلوبان.');
      return;
    }
    // W1 (M9.5 G5): the unit's AllowsFractions decides whether a fraction is accepted.
    const qtyError = quantityError(f.quantity, this.referenceStore.products().get(productId)?.allowsFractions);
    if (qtyError) {
      this.lineError.set(qtyError);
      return;
    }
    const serials = this.isLendable(productId) ? f.serials.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : [];
    if (serials.length && serials.length !== f.quantity) {
      this.lineError.set(`عدد الأرقام التسلسلية (${serials.length}) يجب أن يساوي الكمية.`);
      return;
    }
    const request: AddReceiptItemRequest = {
      productId,
      quantity: f.quantity,
      batchNumber: f.batchNumber.trim() || null,
      expiryDate: f.expiryDate || null,
      unitValue: f.unitValue,
      notes: f.notes.trim() || null,
      ...(serials.length ? { serialNumbers: serials } : {}),
    };
    this.addingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.addItem(receiptId, request));
      this.toast.show('تمت إضافة السطر.', 'success');
      this.showLineForm.set(false);
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.addingLine.set(false);
    }
  }

  protected async removeLine(item: StockReceiptItemDetail): Promise<void> {
    this.removingLineId.set(item.id);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.removeItem(item.id));
      this.toast.show('تم حذف السطر.', 'success');
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.removingLineId.set(null);
    }
  }

  // ─── confirm / cancel ─────────────────────────────────────────────────────────────────────
  protected readonly confirming = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly cancelling = signal(false);
  protected readonly cancelDialog = viewChild.required(AmsReasonDialog);

  protected async confirmReceipt(): Promise<void> {
    const id = this.receiptId();
    if (!id) return;
    this.confirming.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.confirm(id));
      this.toast.show('تم تأكيد الاستلام.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.confirming.set(false);
    }
  }

  protected async askCancel(): Promise<void> {
    const reason = await this.cancelDialog().request();
    if (reason === null) return;
    const id = this.receiptId();
    if (!id) return;
    this.cancelling.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id, reason));
      this.toast.show('تم إلغاء الإذن.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.cancelling.set(false);
    }
  }

  protected onClose(): void {
    this.editingHeader.set(false);
    this.showLineForm.set(false);
    this.closed.emit();
  }
}
