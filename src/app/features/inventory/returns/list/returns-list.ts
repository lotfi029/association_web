import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { DistributionsApiService } from '@data/inventory/distributions-api.service';
import { ReturnsApiService } from '@data/inventory/returns-api.service';
import type { CreateReturnCommand, ReturnDirection, ReturnSummary } from '@data/inventory/models/return.model';
import type { DistributionSummary } from '@data/inventory/models/distribution.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { ReturnDrawer } from '../drawer/return-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'returnNumber', label: 'الرقم' },
  { key: 'direction', label: 'الاتجاه' },
  { key: 'party', label: 'الطرف' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'returnDate', label: 'التاريخ' },
  { key: 'status', label: 'الحالة' },
];

const DIRECTION_LABELS: Record<ReturnDirection, string> = {
  FromBeneficiary: 'من مستفيد',
  ToSupplier: 'إلى مورد',
};

export function returnDirectionLabel(direction: string): string {
  return DIRECTION_LABELS[direction as ReturnDirection] ?? direction;
}

interface CreateFormModel {
  direction: ReturnDirection;
  beneficiaryId: string;
  supplierId: string;
  sourceDistributionId: string;
  warehouseId: string;
  returnDate: string;
  reason: string;
  notes: string;
}

/** M4 — `/inventory/returns` (prototype `dRet`). One document type, one endpoint set — `direction`
 * alone decides which party field applies (`FromBeneficiary` increases stock, `ToSupplier`
 * decreases it, BR-INV-003/004). */
@Component({
  selector: 'app-returns-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsPagedTable, ReturnDrawer],
  templateUrl: './returns-list.html',
  styleUrl: './returns-list.scss',
})
export class ReturnsListPage {
  private readonly api = inject(ReturnsApiService);
  private readonly distributionsApi = inject(DistributionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;
  protected readonly directionLabel = returnDirectionLabel;

  protected readonly returns = httpResource<readonly ReturnSummary[]>(() => {
    const warehouseId = this.scopeStore.selectedWarehouseId();
    return warehouseId ? `/api/inventory/returns?warehouseId=${warehouseId}` : '/api/inventory/returns';
  });
  protected readonly items = computed(() => this.returns.value() ?? []);

  /** UIA-P: the API answers the whole list, so it pages here (search and filters first) — server paging later. */
  protected readonly paging = new PagingQuery(() => [this.scopeStore.selectedWarehouseId()], { ready: () => this.scopeStore.warehouseScopeLoaded(), total: (): number => this.items().length });
  protected readonly pageRows = computed(() => clientPage(this.items(), this.paging.page(), this.paging.pageSize()));
  protected readonly directionOptions: readonly FieldOption[] = [
    { value: 'FromBeneficiary', label: 'من مستفيد' },
    { value: 'ToSupplier', label: 'إلى مورد' },
  ];
  protected readonly beneficiaryOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeBeneficiaries().values()].map((b) => ({ value: b.id, label: `${b.fullNameAr} (${b.number})` })),
  );
  protected readonly supplierOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeSuppliers().values()].map((s) => ({ value: s.id, label: s.nameAr })),
  );
  /** M9 F2/R2: the caller's own operable warehouses only — see `AdjustmentsListPage`'s identical
   * comment. */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && this.scopeStore.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  protected partyName(row: ReturnSummary): string {
    if (row.direction === 'FromBeneficiary' && row.beneficiaryId) {
      return this.referenceStore.beneficiaries().get(row.beneficiaryId)?.fullNameAr ?? '—';
    }
    if (row.direction === 'ToSupplier' && row.supplierId) {
      return this.referenceStore.suppliers().get(row.supplierId)?.nameAr ?? '—';
    }
    return '—';
  }

  protected readonly rowId = (row: ReturnSummary) => row.id;
  protected readonly cellText = (row: ReturnSummary, key: string): string => {
    switch (key) {
      case 'returnNumber':
        return row.returnNumber;
      case 'direction':
        return returnDirectionLabel(row.direction);
      case 'party':
        return this.partyName(row);
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'returnDate':
        return formatDateOnly(row.returnDate);
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>(emptyForm());
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  /** Confirmed distributions for the selected beneficiary — a `FromBeneficiary` return needs one
   * to know which batches it may credit back (`ReturnableBatchResolver`). Loaded on demand (not a
   * `httpResource` keyed on the form signal) since it's a one-shot lookup triggered by a field
   * change, not a URL this page always needs. */
  private readonly sourceDistributionsList = signal<readonly DistributionSummary[]>([]);
  protected readonly sourceDistributionOptions = computed<readonly FieldOption[]>(() =>
    this.sourceDistributionsList()
      .filter((d) => d.status === 'Confirmed')
      .map((d) => ({ value: d.id, label: `${d.distributionNumber} — ${formatDateOnly(d.distributionDate)}` })),
  );

  protected async loadSourceDistributions(beneficiaryId: string): Promise<void> {
    if (!beneficiaryId) {
      this.sourceDistributionsList.set([]);
      return;
    }
    try {
      const list = await firstValueFrom(this.distributionsApi.byBeneficiary(beneficiaryId));
      this.sourceDistributionsList.set(list);
    } catch {
      this.sourceDistributionsList.set([]);
    }
  }

  constructor() {
    // D4 («مستند جديد»): `?new=1` opens the create form once its pickers are loaded.
    openOnNewParam(this.permissions.has(InventoryPermissions.Returns.Create), () => this.warehouseOptions().length > 0, () => this.openCreateForm());
  }

  protected openCreateForm(): void {
    const scopedWarehouseId = this.scopeStore.selectedWarehouseId();
    this.createForm.set({ ...emptyForm(), warehouseId: scopedWarehouseId ?? this.warehouseOptions()[0]?.value ?? '' });
    this.sourceDistributionsList.set([]);
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
    if (key === 'beneficiaryId' && typeof value === 'string') {
      void this.loadSourceDistributions(value);
    }
    if (key === 'direction') {
      this.createForm.update((f) => ({ ...f, beneficiaryId: '', supplierId: '', sourceDistributionId: '' }));
      this.sourceDistributionsList.set([]);
    }
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const warehouseId = f.warehouseId || this.warehouseOptions()[0]?.value;
    if (!warehouseId || !f.returnDate || !f.reason.trim()) {
      this.createError.set('المخزن والتاريخ والسبب حقول مطلوبة.');
      return;
    }
    if (f.direction === 'FromBeneficiary' && !f.beneficiaryId) {
      this.createError.set('المستفيد مطلوب لمرتجع من مستفيد.');
      return;
    }
    if (f.direction === 'ToSupplier' && !f.supplierId) {
      this.createError.set('المورد مطلوب لمرتجع إلى مورد.');
      return;
    }
    const command: CreateReturnCommand = {
      direction: f.direction,
      beneficiaryId: f.direction === 'FromBeneficiary' ? f.beneficiaryId : null,
      supplierId: f.direction === 'ToSupplier' ? f.supplierId : null,
      warehouseId,
      returnDate: f.returnDate,
      reason: f.reason.trim(),
      sourceDistributionId: f.direction === 'FromBeneficiary' ? f.sourceDistributionId || null : null,
      notes: f.notes.trim() || null,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء المرتجع.', 'success');
      this.showCreateForm.set(false);
      this.returns.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onReturnSaved(): void {
    this.returns.reload();
  }
}

function emptyForm(): CreateFormModel {
  return {
    direction: 'FromBeneficiary',
    beneficiaryId: '',
    supplierId: '',
    sourceDistributionId: '',
    warehouseId: '',
    returnDate: todayCairo(),
    reason: '',
    notes: '',
  };
}
