import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { DistributionsApiService } from '@data/inventory/distributions-api.service';
import type { CreateDistributionCommand, DistributionSummary } from '@data/inventory/models/distribution.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { DistributionDrawer } from '../drawer/distribution-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'distributionNumber', label: 'الرقم' },
  { key: 'beneficiary', label: 'المستفيد' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'distributionDate', label: 'التاريخ' },
  { key: 'proof', label: 'الإثبات' },
  { key: 'status', label: 'الحالة' },
];

interface CreateFormModel {
  beneficiaryId: string;
  warehouseId: string;
  distributionDate: string;
  notes: string;
}

/** M3 — `/inventory/distributions` (prototype `vDsts`). */
@Component({
  selector: 'app-distributions-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsTable, DistributionDrawer],
  templateUrl: './distributions-list.html',
  styleUrl: './distributions-list.scss',
})
export class DistributionsListPage {
  private readonly api = inject(DistributionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly navBadge = inject(NavBadgeService);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;

  protected readonly distributions = httpResource<readonly DistributionSummary[]>(() => {
    const warehouseId = this.scopeStore.selectedWarehouseId();
    return warehouseId ? `/api/inventory/distributions?warehouseId=${warehouseId}` : '/api/inventory/distributions';
  });
  protected readonly items = computed(() => this.distributions.value() ?? []);

  /** Sidebar 'dDst' badge — see `ReceiptsListPage`'s own identical comment. */
  constructor() {
    effect(() => this.navBadge.setCount('dDst', this.items().filter((r) => r.status === 'Draft').length));
  }

  protected readonly beneficiaryOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeBeneficiaries().values()].map((b) => ({ value: b.id, label: `${b.fullNameAr} (${b.number})` })),
  );
  /** M9 F2/R2: the caller's own operable warehouses only — see `AdjustmentsListPage`'s identical
   * comment. */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && this.scopeStore.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  protected readonly rowId = (row: DistributionSummary) => row.id;
  protected readonly cellText = (row: DistributionSummary, key: string): string => {
    switch (key) {
      case 'distributionNumber':
        return row.distributionNumber;
      case 'beneficiary':
        return this.referenceStore.beneficiaries().get(row.beneficiaryId)?.fullNameAr ?? '—';
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'distributionDate':
        return row.distributionDate;
      case 'proof':
        return row.hasProof ? 'مرفوع' : 'لا يوجد';
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>({ beneficiaryId: '', warehouseId: '', distributionDate: todayIso(), notes: '' });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected openCreateForm(): void {
    const scopedWarehouseId = this.scopeStore.selectedWarehouseId();
    this.createForm.set({
      beneficiaryId: this.beneficiaryOptions()[0]?.value ?? '',
      warehouseId: scopedWarehouseId ?? this.warehouseOptions()[0]?.value ?? '',
      distributionDate: todayIso(),
      notes: '',
    });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const beneficiaryId = f.beneficiaryId || this.beneficiaryOptions()[0]?.value;
    const warehouseId = f.warehouseId || this.warehouseOptions()[0]?.value;
    if (!beneficiaryId || !warehouseId || !f.distributionDate) {
      this.createError.set('المستفيد والمخزن وتاريخ الصرف حقول مطلوبة.');
      return;
    }
    const command: CreateDistributionCommand = {
      beneficiaryId,
      warehouseId,
      distributionDate: f.distributionDate,
      notes: f.notes.trim() || null,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء إذن الصرف.', 'success');
      this.showCreateForm.set(false);
      this.distributions.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onDistributionSaved(): void {
    this.distributions.reload();
  }
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
