import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { DistributionsApiService } from '@data/inventory/distributions-api.service';
import type {
  CreateDistributionCommand,
  DistributionSource,
  DistributionSourceItem,
  DistributionSummary,
} from '@data/inventory/models/distribution.model';
import { enumLabel } from '@util/enum-labels';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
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
import { DistributionDrawer } from '../drawer/distribution-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'distributionNumber', label: 'الرقم' },
  { key: 'beneficiary', label: 'المستفيد' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'source', label: 'المصدر' },
  { key: 'distributionDate', label: 'التاريخ' },
  { key: 'proof', label: 'الإثبات' },
  { key: 'status', label: 'الحالة' },
];

interface CreateFormModel {
  beneficiaryId: string;
  warehouseId: string;
  distributionDate: string;
  notes: string;
  /** W2 (DS-W W2). */
  source: DistributionSource;
  supplierId: string;
}

/** W2 (DS-W W5): the list/history «المصدر» cell — the supplier's name (through `ReferenceStore.suppliers`, lookup for
 * a role without `Suppliers.View`) or the source's Arabic label. */
export function distributionSourceLabel(
  row: { readonly source?: DistributionSource | null; readonly sourceSupplierId?: string | null },
  supplierName: (id: string) => string | undefined,
): string {
  if (row.source === 'Supplier' && row.sourceSupplierId) return supplierName(row.sourceSupplierId) ?? '—';
  return row.source === 'Association' ? 'مخزون الجمعية' : 'أي مصدر';
}

/** M3 — `/inventory/distributions` (prototype `vDsts`). */
@Component({
  selector: 'app-distributions-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsPagedTable, DistributionDrawer],
  templateUrl: './distributions-list.html',
  styleUrl: './distributions-list.scss',
})
export class DistributionsListPage {
  private readonly api = inject(DistributionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;

  /** API RV6 (INV-F7, KIT-M3): server paging; back to page 1 when the header warehouse changes. */
  protected readonly paging = new PagingQuery(() => this.scopeStore.selectedWarehouseId(), { ready: () => this.scopeStore.warehouseScopeLoaded(), total: (): number => this.total() });
  protected readonly distributions = httpResource<readonly DistributionSummary[]>(() => {
    const warehouseId = this.scopeStore.selectedWarehouseId();
    return { url: '/api/inventory/distributions', params: { ...(warehouseId ? { warehouseId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.distributions.value() ?? []);
  protected readonly total = computed(() => totalCount(this.distributions.headers(), this.items().length));

  protected readonly beneficiaryOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeBeneficiaries().values()].map((b) => ({ value: b.id, label: `${b.fullNameAr} (${b.number})` })),
  );
  /** M9 F2/R2: the caller's own operable warehouses only — see `AdjustmentsListPage`'s identical
   * comment. W2: never a kitchen's own store (`Distribution.WarehouseIsKitchenStore`). */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && !w.isKitchenStore && this.scopeStore.canOperateWarehouse(w.id))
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
      case 'source':
        return distributionSourceLabel(row, (id) => this.referenceStore.suppliers().get(id)?.nameAr);
      case 'distributionDate':
        return formatDateOnly(row.distributionDate);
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
  protected readonly createForm = signal<CreateFormModel>({
    beneficiaryId: '',
    warehouseId: '',
    distributionDate: todayIso(),
    notes: '',
    source: 'Any',
    supplierId: '',
  });

  // ─── W2 (DS-W W2): the source — reloaded when the warehouse changes, an invalid choice cleared ────────
  protected readonly sources = httpResource<readonly DistributionSourceItem[]>(() => {
    const warehouseId = this.showCreateForm() ? this.createForm().warehouseId || this.warehouseOptions()[0]?.value : null;
    return warehouseId ? { url: '/api/inventory/distributions/sources', params: { warehouseId } } : undefined;
  });
  protected readonly hasAssociationStock = computed(() => (this.sources.value() ?? []).some((s) => s.source === 'Association'));
  protected readonly supplierSourceOptions = computed<readonly FieldOption[]>(() =>
    (this.sources.value() ?? [])
      .filter((s) => s.source === 'Supplier' && s.supplierId)
      .map((s) => ({
        value: s.supplierId as string,
        label: `${s.nameAr} — ${enumLabel('supplierType', s.supplierType)} (المتاح: ${s.availableQuantity})`,
      })),
  );
  protected readonly sourceLabel = (source: DistributionSource) => enumLabel('distributionSource', source);

  constructor() {
    // D4 («مستند جديد»): `?new=1` opens the create form once its pickers are loaded.
    openOnNewParam(this.permissions.has(InventoryPermissions.Distributions.Create), () => this.warehouseOptions().length > 0 && this.beneficiaryOptions().length > 0, () => this.openCreateForm());
    effect(() => {
      if (!this.sources.hasValue()) return;
      const f = this.createForm();
      if (f.source === 'Association' && !this.hasAssociationStock()) this.createForm.set({ ...f, source: 'Any', supplierId: '' });
      else if (f.source === 'Supplier' && f.supplierId && !this.supplierSourceOptions().some((o) => o.value === f.supplierId)) {
        this.createForm.set({ ...f, supplierId: '' });
      }
    });
    useResolvedNames(
      computed(() => [...new Set(this.items().map((r) => r.sourceSupplierId).filter((id): id is string => !!id))]),
      'supplier',
    );
  }
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected openCreateForm(): void {
    const scopedWarehouseId = this.scopeStore.selectedWarehouseId();
    this.createForm.set({
      beneficiaryId: this.beneficiaryOptions()[0]?.value ?? '',
      warehouseId: scopedWarehouseId ?? this.warehouseOptions()[0]?.value ?? '',
      distributionDate: todayIso(),
      notes: '',
      source: 'Any',
      supplierId: '',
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
    if (f.source === 'Supplier' && !f.supplierId) {
      this.createError.set('اختر المورد / المتبرع الذي يُصرف من دفعاته.');
      return;
    }
    const command: CreateDistributionCommand = {
      beneficiaryId,
      warehouseId,
      distributionDate: f.distributionDate,
      notes: f.notes.trim() || null,
      source: f.source,
      supplierId: f.source === 'Supplier' ? f.supplierId : null,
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
  // M9 F16/R-Should: Cairo-local date, not toISOString's UTC one - between local midnight and
  // ~03:00 the old UTC-based version defaulted to yesterday.
  return todayCairo();
}
