import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { AdjustmentsApiService } from '@data/inventory/adjustments-api.service';
import { ADJUSTMENT_SELECTABLE_REASONS, type AdjustmentReason, type AdjustmentSummary, type CreateAdjustmentCommand } from '@data/inventory/models/adjustment.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { PagingQuery } from '@core/paging/paging-query';
import { totalCount } from '@util/server-paging';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AdjustmentDrawer } from '../drawer/adjustment-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'adjustmentNumber', label: 'الرقم' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'adjustmentDate', label: 'التاريخ' },
  { key: 'reason', label: 'السبب' },
  { key: 'status', label: 'الحالة' },
];

/** M0/M4's reason vocabulary — read verbatim from `Inventory.Domain/Enums/AdjustmentReason.cs`. */
const REASON_LABELS: Record<AdjustmentReason, string> = {
  Damaged: 'تالف',
  Lost: 'مفقود',
  Expired: 'منتهي الصلاحية',
  PhysicalCountDifference: 'فرق جرد فعلي',
  DataEntryError: 'خطأ إدخال بيانات',
  TransitLoss: 'خسارة نقل (تلقائي)',
  Other: 'غير ذلك',
};

export function adjustmentReasonLabel(reason: string): string {
  return REASON_LABELS[reason as AdjustmentReason] ?? reason;
}

interface CreateFormModel {
  warehouseId: string;
  adjustmentDate: string;
  reason: AdjustmentReason;
  reasonText: string;
}

/** M4 — `/inventory/adjustments` (prototype `dAdj`). Draft → Confirmed, or a Draft discarded → Cancelled
 * (API RV3, INV-F6); a Confirmed adjustment is never cancelled. */
@Component({
  selector: 'app-adjustments-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsPagedTable, AdjustmentDrawer],
  templateUrl: './adjustments-list.html',
  styleUrl: './adjustments-list.scss',
})
export class AdjustmentsListPage {
  private readonly api = inject(AdjustmentsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;
  protected readonly reasonLabel = adjustmentReasonLabel;

  /** API RV6 (INV-F7, KIT-M3): server paging; back to page 1 when the header warehouse changes. */
  protected readonly paging = new PagingQuery(() => this.scopeStore.selectedWarehouseId(), { ready: () => this.scopeStore.warehouseScopeLoaded(), total: (): number => this.total() });
  protected readonly adjustments = httpResource<readonly AdjustmentSummary[]>(() => {
    const warehouseId = this.scopeStore.selectedWarehouseId();
    return { url: '/api/inventory/adjustments', params: { ...(warehouseId ? { warehouseId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.adjustments.value() ?? []);
  protected readonly total = computed(() => totalCount(this.adjustments.headers(), this.items().length));

  /** M9 F2/R2: create-form options are the caller's own OPERABLE warehouses, not every warehouse
   * they can merely view — `scopeStore.warehouseScope().warehouses` is already the caller's own
   * scoped list (kept items only, unless `hasAll`), filtered down further to `canOperate`. */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && this.scopeStore.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );
  protected readonly reasonOptions: readonly FieldOption[] = ADJUSTMENT_SELECTABLE_REASONS.map((r) => ({ value: r, label: REASON_LABELS[r] }));

  protected readonly rowId = (row: AdjustmentSummary) => row.id;
  protected readonly cellText = (row: AdjustmentSummary, key: string): string => {
    switch (key) {
      case 'adjustmentNumber':
        return row.adjustmentNumber;
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'adjustmentDate':
        return formatDateOnly(row.adjustmentDate);
      case 'reason':
        return adjustmentReasonLabel(row.reason);
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>({ warehouseId: '', adjustmentDate: todayIso(), reason: 'PhysicalCountDifference', reasonText: '' });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  constructor() {
    // D4 («مستند جديد»): `?new=1` opens the create form once its pickers are loaded.
    openOnNewParam(this.permissions.has(InventoryPermissions.Adjustments.Create), () => this.warehouseOptions().length > 0, () => this.openCreateForm());
  }

  protected openCreateForm(): void {
    const scopedWarehouseId = this.scopeStore.selectedWarehouseId();
    this.createForm.set({
      warehouseId: scopedWarehouseId ?? this.warehouseOptions()[0]?.value ?? '',
      adjustmentDate: todayIso(),
      reason: 'PhysicalCountDifference',
      reasonText: '',
    });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const warehouseId = f.warehouseId || this.warehouseOptions()[0]?.value;
    if (!warehouseId || !f.adjustmentDate) {
      this.createError.set('المخزن والتاريخ حقلان مطلوبان.');
      return;
    }
    if (f.reason === 'Other' && !f.reasonText.trim()) {
      this.createError.set('نص السبب مطلوب عند اختيار "غير ذلك".');
      return;
    }
    const command: CreateAdjustmentCommand = { warehouseId, adjustmentDate: f.adjustmentDate, reason: f.reason, reasonText: f.reasonText.trim() || null };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء التسوية.', 'success');
      this.showCreateForm.set(false);
      this.adjustments.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onAdjustmentSaved(): void {
    this.adjustments.reload();
  }
}

function todayIso(): string {
  // M9 F16/R-Should: Cairo-local date, not toISOString's UTC one - between local midnight and
  // ~03:00 the old UTC-based version defaulted to yesterday.
  return todayCairo();
}
