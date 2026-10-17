import { formatDateOnly } from '@core/date/date';
import { AmsDate } from '@ui/date/date';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { DistributionsApiService } from '@data/inventory/distributions-api.service';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import type { NeedSummary } from '@data/beneficiaries/models/beneficiary.model';
import type {
  AddDistributionItemRequest,
  AvailableStockRow,
  DistributionDetail,
  DistributionItemDetail,
  DistributionSource,
  DistributionSourceItem,
  UpdateDistributionHeaderRequest,
} from '@data/inventory/models/distribution.model';
import { errorCode } from '@core/errors/api-error';
import { enumLabel } from '@util/enum-labels';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { distributionSourceLabel } from '../list/distributions-list';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { quantityError, quantityRules } from '@util/quantity';

interface HeaderFormModel {
  beneficiaryId: string;
  warehouseId: string;
  distributionDate: string;
  notes: string;
  /** W2 (DS-W W3). */
  source: DistributionSource;
  supplierId: string;
}

interface LineFormModel {
  productId: string;
  quantity: number | null;
  needId: string;
  /** W2 (DS-W W4): an explicit batch from the same source (`Inventory.Batches.OverrideAllocation`). */
  overrideEnabled: boolean;
  overrideBatchId: string;
}

const EMPTY_LINE_FORM: LineFormModel = { productId: '', quantity: null, needId: '', overrideEnabled: false, overrideBatchId: '' };

/** M3 — the distribution drawer (prototype `dst` kind). No tabs, single continuous panel. */
@Component({
  selector: 'app-distribution-drawer',
  imports: [AmsDate, AmsButton, AmsDrawer, AmsField, AmsFileDrop, AmsPill, AmsReasonDialog, AmsStatusFlow],
  templateUrl: './distribution-drawer.html',
  styleUrl: './distribution-drawer.scss',
})
export class DistributionDrawer {
  private readonly api = inject(DistributionsApiService);
  private readonly needsApi = inject(NeedsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;

  readonly distributionId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = httpResource<DistributionDetail>(() => {
    const id = this.distributionId();
    return id ? `/api/inventory/distributions/${id}` : undefined;
  });

  /** M9 F5/R8 (B1.2-3): `requiresProof` now travels on the detail itself, read server-side —
   * replaces the old `/api/inventory/settings` re-read, which 403'd for any role without
   * `Settings.View` and compared the wrong casing (`'true'` vs. the server's own `'True'`). */
  protected readonly proofRequired = computed(() => this.detail.value()?.requiresProof ?? false);

  protected readonly beneficiaryOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeBeneficiaries().values()].map((b) => ({ value: b.id, label: `${b.fullNameAr} (${b.number})` })),
  );
  /** W1 (M9.5 G3): the header edit offers only the caller's own operable warehouses (the list page's create form
   * does the same) — a Storekeeper never sees a warehouse they can't write to. W2: never a kitchen store. */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && !w.isKitchenStore && this.scopeStore.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  // ─── W2 (DS-W W4): the add-line products = the source's available stock, summed per product ──────────
  protected readonly availableStock = httpResource<readonly AvailableStockRow[]>(() => {
    const d = this.detail.value();
    if (!d || d.status !== 'Draft' || !this.showLineForm()) return undefined;
    const params: Record<string, string> = { warehouseId: d.warehouseId, source: d.source ?? 'Any' };
    if (d.source === 'Supplier' && d.sourceSupplierId) params['supplierId'] = d.sourceSupplierId;
    return { url: '/api/inventory/distributions/available-stock', params };
  });
  private readonly availableByProduct = computed(() => {
    const totals = new Map<string, number>();
    for (const row of this.availableStock.value() ?? []) totals.set(row.productId, (totals.get(row.productId) ?? 0) + row.quantity);
    return totals;
  });
  protected readonly productOptions = computed<readonly FieldOption[]>(() =>
    [...this.availableByProduct().entries()].map(([id, qty]) => ({
      value: id,
      label: `${this.productName(id)} (المتاح من المصدر: ${Math.round(qty * 1000) / 1000}${this.unitSuffix(id)})`,
    })),
  );
  /** Override batches of the chosen product: the same rows, «رقم الدفعة — ينتهي … — المتاح n». */
  protected readonly overrideBatchOptions = computed<readonly FieldOption[]>(() => {
    const productId = this.lineForm().productId || this.productOptions()[0]?.value;
    return (this.availableStock.value() ?? [])
      .filter((row) => row.productId === productId)
      .map((row) => ({
        value: row.batchId,
        label: `${row.batchNumber === '(none)' ? 'بدون دفعة' : row.batchNumber}${row.expiryDate ? ` — ينتهي ${formatDateOnly(row.expiryDate)}` : ''} — المتاح ${row.quantity}`,
      }));
  });
  protected readonly canOverride = computed(() => this.permissions.has(InventoryPermissions.Batches.OverrideAllocation));

  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—';
  }
  private unitSuffix(productId: string): string {
    const unit = this.referenceStore.products().get(productId)?.unitNameAr;
    return unit ? ` ${unit}` : '';
  }

  // ─── W2 (DS-W W3): the header's source ────────────────────────────────────────────────────────────
  protected readonly sourceText = computed(() => {
    const d = this.detail.value();
    return d ? distributionSourceLabel(d, (id) => this.referenceStore.suppliers().get(id)?.nameAr) : '—';
  });
  protected readonly sourceLabel = (source: DistributionSource) => enumLabel('distributionSource', source);
  protected readonly headerSources = httpResource<readonly DistributionSourceItem[]>(() => {
    const warehouseId = this.editingHeader() ? this.headerForm().warehouseId : null;
    return warehouseId ? { url: '/api/inventory/distributions/sources', params: { warehouseId } } : undefined;
  });
  protected readonly headerHasAssociation = computed(() => (this.headerSources.value() ?? []).some((s) => s.source === 'Association'));
  protected readonly headerSupplierOptions = computed<readonly FieldOption[]>(() => {
    const options = (this.headerSources.value() ?? [])
      .filter((s) => s.source === 'Supplier' && s.supplierId)
      .map((s) => ({
        value: s.supplierId as string,
        label: `${s.nameAr} — ${enumLabel('supplierType', s.supplierType)} (المتاح: ${s.availableQuantity})`,
      }));
    // the current supplier stays selectable even when it has no stock left here
    const current = this.detail.value()?.sourceSupplierId;
    if (current && !options.some((o) => o.value === current)) {
      options.unshift({ value: current, label: `${this.referenceStore.suppliers().get(current)?.nameAr ?? '—'} (لا رصيد متاح)` });
    }
    return options;
  });
  /** «سيُعاد توزيع البنود…» when a Draft with lines changes warehouse or source. */
  protected readonly reallocates = computed(() => {
    const d = this.detail.value();
    const f = this.headerForm();
    if (!d || d.items.length === 0) return false;
    return f.warehouseId !== d.warehouseId || f.source !== (d.source ?? 'Any') || (f.source === 'Supplier' && f.supplierId !== (d.sourceSupplierId ?? ''));
  });

  /** The batch column: number from `ReferenceStore.batchLabel`, and its source (supplier name or «مخزون الجمعية»). */
  protected batchText(item: DistributionItemDetail, warehouseId: string): string {
    return this.referenceStore.batchLabel(warehouseId, item.batchId);
  }
  protected batchSourceText(item: DistributionItemDetail, warehouseId: string): string {
    const batch = this.referenceStore.batchesOf(warehouseId).get(item.batchId);
    if (!batch) return '—';
    return batch.supplierId ? (this.referenceStore.suppliers().get(batch.supplierId)?.nameAr ?? '—') : 'مخزون الجمعية';
  }
  protected beneficiaryName(id: string): string {
    return this.referenceStore.beneficiaries().get(id)?.fullNameAr ?? '—';
  }

  /** The open distribution's own beneficiary's needs, for the add-line form's `needId` select —
   * only needs for the same product actually make sense to link, but the server itself validates
   * that (`AddDistributionItemCommand` fails if the need's product/beneficiary don't match), so
   * this just offers every one of the beneficiary's needs and lets the server be the final word. */
  protected readonly beneficiaryNeeds = signal<readonly NeedSummary[]>([]);

  constructor() {
    // W2: the source supplier and every line batch's supplier, by name (lookup for a role without Suppliers.View).
    useResolvedNames(
      computed(() => {
        const d = this.detail.value();
        if (!d) return [];
        const batches = this.referenceStore.batchesOf(d.warehouseId);
        const ids = d.items.map((i) => batches.get(i.batchId)?.supplierId).filter((id): id is string => !!id);
        if (d.sourceSupplierId) ids.push(d.sourceSupplierId);
        return [...new Set(ids)];
      }),
      'supplier',
    );
    effect(() => {
      const beneficiaryId = this.detail.value()?.beneficiaryId;
      const issuedBy = this.detail.value()?.issuedByEmployeeId;
      if (issuedBy) this.referenceStore.resolveEmployeeNames([issuedBy]);
      if (!beneficiaryId) {
        this.beneficiaryNeeds.set([]);
        return;
      }
      firstValueFrom(this.needsApi.byBeneficiary(beneficiaryId)).then(
        (needs) => this.beneficiaryNeeds.set(needs.filter((n) => n.status === 'Active')),
        () => this.beneficiaryNeeds.set([]),
      );
    });
  }

  protected needOptions(productId: string): readonly FieldOption[] {
    return [
      { value: '', label: 'بدون احتياج' },
      ...this.beneficiaryNeeds()
        .filter((n) => n.productId === productId)
        .map((n) => ({ value: n.id, label: `${this.productName(n.productId)} · ${n.requiredQuantity}` })),
    ];
  }

  // ─── header ───────────────────────────────────────────────────────────────────────────────
  protected readonly editingHeader = signal(false);
  protected readonly headerForm = signal<HeaderFormModel>({
    beneficiaryId: '',
    warehouseId: '',
    distributionDate: '',
    notes: '',
    source: 'Any',
    supplierId: '',
  });
  protected readonly savingHeader = signal(false);
  protected readonly headerError = signal<string | null>(null);

  protected startEditHeader(): void {
    const d = this.detail.value();
    if (!d) return;
    this.headerForm.set({
      beneficiaryId: d.beneficiaryId,
      warehouseId: d.warehouseId,
      distributionDate: d.distributionDate,
      notes: d.notes ?? '',
      source: d.source ?? 'Any',
      supplierId: d.sourceSupplierId ?? '',
    });
    this.headerError.set(null);
    this.editingHeader.set(true);
  }

  protected updateHeaderField<K extends keyof HeaderFormModel>(key: K, value: HeaderFormModel[K]): void {
    this.headerForm.set({ ...this.headerForm(), [key]: value });
  }

  protected async saveHeader(): Promise<void> {
    const id = this.distributionId();
    const f = this.headerForm();
    if (!id || !f.beneficiaryId || !f.warehouseId || !f.distributionDate) {
      this.headerError.set('كل الحقول الأساسية مطلوبة.');
      return;
    }
    if (f.source === 'Supplier' && !f.supplierId) {
      this.headerError.set('اختر المورد / المتبرع الذي يُصرف من دفعاته.');
      return;
    }
    const reallocated = this.reallocates();
    const request: UpdateDistributionHeaderRequest = {
      beneficiaryId: f.beneficiaryId,
      warehouseId: f.warehouseId,
      distributionDate: f.distributionDate,
      notes: f.notes.trim() || null,
      source: f.source,
      supplierId: f.source === 'Supplier' ? f.supplierId : null,
    };
    this.savingHeader.set(true);
    this.headerError.set(null);
    try {
      await firstValueFrom(this.api.updateHeader(id, request));
      this.toast.show(reallocated ? 'حُفظ المصدر — أُعيد تخصيص البنود على دفعات المصدر الجديد.' : 'تم الحفظ.', 'success');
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
    this.lineForm.set({ ...EMPTY_LINE_FORM });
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
    const distributionId = this.distributionId();
    const f = this.lineForm();
    const productId = f.productId || this.productOptions()[0]?.value;
    if (!distributionId || !productId || !f.quantity) {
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
    // W2: never more than the source has (the server says the same with a 409; this avoids the round trip).
    const available = this.availableByProduct().get(productId) ?? 0;
    if (f.quantity > available) {
      this.lineError.set(`الكمية المتاحة من هذا المصدر في هذا المخزن ${available} فقط.`);
      return;
    }
    const request: AddDistributionItemRequest = {
      productId,
      quantity: f.quantity,
      needId: f.needId || null,
      overrideBatchId: f.overrideEnabled ? f.overrideBatchId : null,
    };
    this.addingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.addItem(distributionId, request));
      this.toast.show('تمت إضافة السطر.', 'success');
      this.showLineForm.set(false);
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
      // W2 way out: the chosen batch is not from this source (or has changed) — drop the override, refresh the rows.
      if (errorCode(error) === 'Distribution.OverrideBatchNotFromSource') this.lineForm.update((f) => ({ ...f, overrideEnabled: false, overrideBatchId: '' }));
      if (errorCode(error) === 'Distribution.InsufficientStockFromSource' || errorCode(error) === 'Distribution.OverrideBatchNotFromSource') {
        this.availableStock.reload();
      }
    } finally {
      this.addingLine.set(false);
    }
  }

  protected async removeLine(item: DistributionItemDetail): Promise<void> {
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

  // ─── proof ────────────────────────────────────────────────────────────────────────────────
  protected readonly uploadingProof = signal(false);
  protected readonly proofError = signal<string | null>(null);

  protected async onProofSelected(file: File): Promise<void> {
    const id = this.distributionId();
    if (!id) return;
    this.uploadingProof.set(true);
    this.proofError.set(null);
    try {
      await firstValueFrom(this.api.uploadProof(id, file));
      this.toast.show('تم رفع الإثبات.', 'success');
      this.detail.reload();
    } catch (error: unknown) {
      this.proofError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.uploadingProof.set(false);
    }
  }

  protected async removeProof(): Promise<void> {
    const id = this.distributionId();
    if (!id) return;
    this.uploadingProof.set(true);
    this.proofError.set(null);
    try {
      await firstValueFrom(this.api.removeProof(id));
      this.toast.show('تم حذف الإثبات.', 'success');
      this.detail.reload();
    } catch (error: unknown) {
      this.proofError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.uploadingProof.set(false);
    }
  }

  // ─── confirm / cancel ─────────────────────────────────────────────────────────────────────
  protected readonly overrideReason = signal('');
  protected readonly confirming = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly cancelling = signal(false);
  protected readonly cancelDialog = viewChild.required(AmsReasonDialog);

  protected async confirmDistribution(): Promise<void> {
    const id = this.distributionId();
    if (!id) return;
    this.confirming.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.confirm(id, { entitlementOverrideReason: this.overrideReason().trim() || null }));
      this.toast.show('تم تأكيد الصرف.', 'success');
      this.overrideReason.set('');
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
    const id = this.distributionId();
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
    this.editingHeader.set(false);
    this.showLineForm.set(false);
    this.overrideReason.set('');
    this.closed.emit();
  }
}
