import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { ReceiptsApiService } from '@data/inventory/receipts-api.service';
import { ContributionKindsApiService } from '@data/inventory/contribution-kinds-api.service';
import type { ContributionKindLookupItem } from '@data/inventory/models/inventory.model';
import type { CreateStockReceiptCommand, StockReceiptSummary } from '@data/inventory/models/receipt.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { ReceiptDrawer } from '../drawer/receipt-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'receiptNumber', label: 'الرقم' },
  { key: 'supplier', label: 'المورد / المتبرع' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'contributionKind', label: 'نوع المساهمة' },
  { key: 'receiptDate', label: 'التاريخ' },
  { key: 'referenceNumber', label: 'رقم مرجعي' },
  { key: 'status', label: 'الحالة' },
];

interface CreateFormModel {
  supplierId: string;
  warehouseId: string;
  contributionKindId: string;
  receiptDate: string;
  referenceNumber: string;
  notes: string;
}

/** M3 — `/inventory/receipts` (prototype `vRcv`). "المخزن" defaults to the header's own selected
 * warehouse scope when one is chosen (a receipt always belongs to exactly one warehouse). */
@Component({
  selector: 'app-receipts-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsPagedTable, ReceiptDrawer],
  templateUrl: './receipts-list.html',
  styleUrl: './receipts-list.scss',
})
export class ReceiptsListPage {
  private readonly api = inject(ReceiptsApiService);
  private readonly contributionKindsApi = inject(ContributionKindsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;

  protected readonly receipts = httpResource<readonly StockReceiptSummary[]>(() => {
    const warehouseId = this.scopeStore.selectedWarehouseId();
    return warehouseId ? `/api/inventory/receipts?warehouseId=${warehouseId}` : '/api/inventory/receipts';
  });
  protected readonly items = computed(() => this.receipts.value() ?? []);


  /** UIA-P: the API answers the whole list, so it pages here (search and filters first) — server paging later. */
  protected readonly paging = new PagingQuery(() => [this.scopeStore.selectedWarehouseId()], { ready: () => this.scopeStore.warehouseScopeLoaded(), total: (): number => this.items().length });
  protected readonly pageRows = computed(() => clientPage(this.items(), this.paging.page(), this.paging.pageSize()));
  /** M9 F5/R6 (B1.2-1): the role-safe lookup, gated `Receipts.View` instead of `Settings.View` —
   * a Storekeeper/InventoryManager creating a receipt holds the former but not the latter, so the
   * old admin route 403'd and left this dropdown empty. */
  protected readonly contributionKinds = rxResource<readonly ContributionKindLookupItem[], void>({
    stream: () => this.contributionKindsApi.lookups(true),
  });
  protected readonly activeContributionKindOptions = computed<readonly FieldOption[]>(() =>
    (this.contributionKinds.value() ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.nameAr })),
  );
  protected contributionKindName(id: string): string {
    return this.contributionKinds.value()?.find((c) => c.id === id)?.nameAr ?? '—';
  }

  protected readonly supplierOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.suppliers().values()].filter((s) => s.isActive).map((s) => ({ value: s.id, label: s.nameAr })),
  );
  /** M9 F2/R2: the caller's own operable warehouses only — see `AdjustmentsListPage`'s identical
   * comment. */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && this.scopeStore.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  protected readonly rowId = (row: StockReceiptSummary) => row.id;
  protected readonly cellText = (row: StockReceiptSummary, key: string): string => {
    switch (key) {
      case 'receiptNumber':
        return row.receiptNumber;
      case 'supplier':
        return this.referenceStore.suppliers().get(row.supplierId)?.nameAr ?? '—';
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'contributionKind':
        return this.contributionKindName(row.contributionKindId);
      case 'receiptDate':
        return formatDateOnly(row.receiptDate);
      case 'referenceNumber':
        return row.referenceNumber ?? '—';
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>({
    supplierId: '',
    warehouseId: '',
    contributionKindId: '',
    receiptDate: todayIso(),
    referenceNumber: '',
    notes: '',
  });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  constructor() {
    // D4 («مستند جديد»): `?new=1` opens the create form once its pickers are loaded.
    // D5: `&supplier=<id>` (the supplier panel's «إذن استلام جديد») presets the supplier.
    const presetSupplier = inject(ActivatedRoute).snapshot.queryParamMap.get('supplier');
    openOnNewParam(
      this.permissions.has(InventoryPermissions.Receipts.Create),
      () => this.warehouseOptions().length > 0 && this.supplierOptions().length > 0,
      () => {
        this.openCreateForm();
        if (presetSupplier && this.supplierOptions().some((o) => o.value === presetSupplier)) this.updateCreateField('supplierId', presetSupplier);
      },
      ['supplier'],
    );
  }

  protected openCreateForm(): void {
    const scopedWarehouseId = this.scopeStore.selectedWarehouseId();
    this.createForm.set({
      supplierId: this.supplierOptions()[0]?.value ?? '',
      warehouseId: scopedWarehouseId ?? this.warehouseOptions()[0]?.value ?? '',
      contributionKindId: this.activeContributionKindOptions()[0]?.value ?? '',
      receiptDate: todayIso(),
      referenceNumber: '',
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
    const supplierId = f.supplierId || this.supplierOptions()[0]?.value;
    const warehouseId = f.warehouseId || this.warehouseOptions()[0]?.value;
    const contributionKindId = f.contributionKindId || this.activeContributionKindOptions()[0]?.value;
    if (!supplierId || !warehouseId || !contributionKindId || !f.receiptDate) {
      this.createError.set('المورد والمخزن ونوع المساهمة وتاريخ الاستلام حقول مطلوبة.');
      return;
    }
    const command: CreateStockReceiptCommand = {
      supplierId,
      warehouseId,
      contributionKindId,
      receiptDate: f.receiptDate,
      referenceNumber: f.referenceNumber.trim() || null,
      notes: f.notes.trim() || null,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء إذن الاستلام.', 'success');
      this.showCreateForm.set(false);
      this.receipts.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onReceiptSaved(): void {
    this.receipts.reload();
  }
}

function todayIso(): string {
  // M9 F16/R-Should: Cairo-local date, not toISOString's UTC one - between local midnight and
  // ~03:00 the old UTC-based version defaulted to yesterday.
  return todayCairo();
}
