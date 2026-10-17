import { formatDateOnly } from '@core/date/date';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { KitchenIssuesApiService } from '@data/inventory/kitchen-issues-api.service';
import { KitchenRequestsApiService } from '@data/inventory/kitchen-requests-api.service';
import type { OpenKitchenRequestItem } from '@data/inventory/models/kitchen-request.model';
import type { KitchenIssueDetail, KitchenIssueItemDetail } from '@data/inventory/models/kitchen-issue.model';
import type { StockLevelItem } from '@data/inventory/models/stock.model';
import { StockApiService } from '@data/inventory/stock-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { extraPurposeText } from '@util/extra-purpose';
import { pageThrough } from '@util/page-through';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { quantityError, quantityRules } from '@util/quantity';

interface LineFormModel {
  productId: string;
  quantity: number | null;
  overrideEnabled: boolean;
  overrideBatchId: string;
}

const EMPTY_LINE_FORM: LineFormModel = { productId: '', quantity: null, overrideEnabled: false, overrideBatchId: '' };

/** M5 — the kitchen-issue drawer (prototype `dKis`). No tabs — one continuous panel, matching the
 * other N7/N8 document drawers. Cancel is Draft-only here (`CancelKitchenIssueHandler`'s own
 * guard), the opposite of Receipts/Distributions/Returns — nothing has moved stock yet at Draft, so
 * there is no reversal path once Confirmed. */
@Component({
  selector: 'app-kitchen-issue-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, AmsReasonDialog, AmsStatusFlow],
  templateUrl: './kitchen-issue-drawer.html',
  styleUrl: './kitchen-issue-drawer.scss',
})
export class KitchenIssueDrawer {
  private readonly api = inject(KitchenIssuesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;

  readonly issueId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = httpResource<KitchenIssueDetail>(() => {
    const id = this.issueId();
    return id ? `/api/inventory/kitchen-issues/${id}` : undefined;
  });

  /** KXW-4 (W8): the source request's «إضافي» pill. Inventory reads kitchen requests only as the open list (no by-id
   * read), so it shows while the request is still open — the case where the issuer needs it. */
  private readonly kitchenRequestsApi = inject(KitchenRequestsApiService);
  protected readonly sourceRequest = signal<OpenKitchenRequestItem | null>(null);
  protected readonly sourceExtraText = computed(() => {
    const r = this.sourceRequest();
    return r ? extraPurposeText(r.purpose, r.extra) : null;
  });
  private sourceFor: string | null = null;

  constructor() {
    effect(() => {
      const employeeId = this.detail.value()?.issuedByEmployeeId;
      if (employeeId) this.referenceStore.resolveEmployeeNames([employeeId]);
    });
    effect(() => {
      const d = this.detail.value();
      const key = d?.requestId ? `${d.kitchenId}:${d.requestId}` : null;
      if (key === this.sourceFor) return;
      this.sourceFor = key;
      this.sourceRequest.set(null);
      if (!d?.requestId) return;
      const requestId = d.requestId;
      void pageThrough((page, size) => firstValueFrom(this.kitchenRequestsApi.list({ kitchenId: d.kitchenId, page, pageSize: size })), { firstPage: 0 })
        .then((p) => {
          if (this.sourceFor === key) this.sourceRequest.set(p.items.find((r) => r.id === requestId) ?? null);
        })
        .catch(() => undefined);
    });
  }

  protected readonly productOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeProducts().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  );
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  protected readonly canOverride = computed(() => this.permissions.has(InventoryPermissions.Batches.OverrideAllocation));

  // ─── W1 (M9.5 G8): override options = the warehouse's stock rows of the product with quantity > 0 ─────────
  private readonly stockApi = inject(StockApiService);
  /** The issuing warehouse's stock (every page of `/api/inventory/stock?warehouseId`, 200 at a time — the API has no
   * product filter), loaded once per warehouse when the override is switched on. */
  private readonly warehouseStock = signal<{ readonly warehouseId: string; readonly rows: readonly StockLevelItem[] } | null>(null);
  private stockLoading: string | null = null;

  private ensureWarehouseStock(warehouseId: string): void {
    if (this.warehouseStock()?.warehouseId === warehouseId || this.stockLoading === warehouseId) return;
    if (!this.permissions.has(InventoryPermissions.Stock.View)) return;
    this.stockLoading = warehouseId;
    void (async () => {
      try {
        const { items: rows } = await this.stockApi.listAll(warehouseId);
        this.warehouseStock.set({ warehouseId, rows });
      } finally {
        this.stockLoading = null;
      }
    })();
  }

  /** The override batches of `productId`: its stock rows here with quantity > 0, labelled «الدفعة — الكمية — ينتهي». */
  protected batchOptions(productId: string): readonly FieldOption[] {
    const warehouseId = this.detail.value()?.warehouseId;
    if (!warehouseId) return [];
    this.ensureWarehouseStock(warehouseId);
    const batches = this.referenceStore.batchesOf(warehouseId);
    return (this.warehouseStock()?.warehouseId === warehouseId ? this.warehouseStock()!.rows : [])
      .filter((row) => row.productId === productId && row.quantity > 0)
      .map((row) => {
        const batch = batches.get(row.batchId);
        const number = this.batchNumber(row.batchId);
        const expiry = batch?.expiryDate ? ` — ينتهي ${formatDateOnly(batch.expiryDate)}` : '';
        return { value: row.batchId, label: `${number} — متاح ${row.quantity}${expiry}` };
      });
  }

  /** The batch number (never the raw id): «بدون دفعة» for an untracked product's implicit batch, «—» while unknown. */
  protected batchNumber(batchId: string): string {
    return this.referenceStore.batchLabel(this.detail.value()?.warehouseId ?? null, batchId);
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

  protected async submitLine(): Promise<void> {
    const issueId = this.issueId();
    const f = this.lineForm();
    const productId = f.productId || this.productOptions()[0]?.value;
    if (!issueId || !productId || !f.quantity) {
      this.lineError.set('الصنف والكمية حقلان مطلوبان.');
      return;
    }
    // W1 (M9.5 G5): the unit's AllowsFractions decides whether a fraction is accepted.
    const qtyError = quantityError(f.quantity, this.referenceStore.products().get(productId)?.allowsFractions);
    if (qtyError) {
      this.lineError.set(qtyError);
      return;
    }
    if (f.overrideEnabled && !f.overrideBatchId) {
      this.lineError.set('اختر الدفعة عند تجاوز التخصيص التلقائي.');
      return;
    }
    this.addingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(
        this.api.addItem(issueId, { productId, quantity: f.quantity, overrideBatchId: f.overrideEnabled ? f.overrideBatchId : null }),
      );
      this.toast.show('تمت إضافة السطر.', 'success');
      this.showLineForm.set(false);
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.addingLine.set(false);
    }
  }

  protected async removeLine(item: KitchenIssueItemDetail): Promise<void> {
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

  // ─── confirm / cancel (both Draft-only) ──────────────────────────────────────────────────
  protected readonly confirming = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly cancelling = signal(false);
  protected readonly cancelDialog = viewChild.required(AmsReasonDialog);

  protected async confirmIssue(): Promise<void> {
    const id = this.issueId();
    if (!id) return;
    this.confirming.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.confirm(id));
      this.toast.show('تم تأكيد صرف المواد للمطبخ.', 'success');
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
    const id = this.issueId();
    if (!id) return;
    this.cancelling.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id, reason));
      this.toast.show('تم إلغاء إذن الصرف.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.cancelling.set(false);
    }
  }

  protected onClose(): void {
    this.showLineForm.set(false);
    this.closed.emit();
  }
}
