import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { KitchenIssuesApiService } from '@data/inventory/kitchen-issues-api.service';
import type { KitchenIssueDetail, KitchenIssueItemDetail } from '@data/inventory/models/kitchen-issue.model';
import type { BatchListPage } from '@data/inventory/models/batch.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';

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
  imports: [AmsButton, AmsDrawer, AmsField, AmsReasonDialog, AmsStatusFlow],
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

  constructor() {
    effect(() => {
      const employeeId = this.detail.value()?.issuedByEmployeeId;
      if (employeeId) this.referenceStore.resolveEmployeeNames([employeeId]);
    });
  }

  protected readonly productOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeProducts().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  );
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? productId;
  }

  protected readonly canOverride = computed(() => this.permissions.has(InventoryPermissions.Batches.OverrideAllocation));

  protected readonly batches = httpResource<BatchListPage>(() => {
    const warehouseId = this.detail.value()?.warehouseId;
    return warehouseId ? `/api/inventory/batches?warehouseId=${warehouseId}&pageSize=200` : undefined;
  });
  protected batchOptions(productId: string): readonly FieldOption[] {
    return (this.batches.value()?.items ?? []).filter((b) => b.productId === productId).map((b) => ({ value: b.batchId, label: b.batchNumber }));
  }
  protected batchNumber(batchId: string): string {
    const raw = this.batches.value()?.items.find((b) => b.batchId === batchId)?.batchNumber;
    if (raw === undefined) return batchId;
    // `ProductBatch.UntrackedBatchNumber` — the server's own literal sentinel for an untracked
    // product's implicit (no real receipt batch) row.
    return raw === '(none)' ? 'بدون دفعة' : raw;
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

  protected async submitLine(): Promise<void> {
    const issueId = this.issueId();
    const f = this.lineForm();
    const productId = f.productId || this.productOptions()[0]?.value;
    if (!issueId || !productId || !f.quantity) {
      this.lineError.set('الصنف والكمية حقلان مطلوبان.');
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
