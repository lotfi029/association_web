import { formatDateOnly } from '@core/date/date';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { TransfersApiService } from '@data/inventory/transfers-api.service';
import type { CreateTransferCommand, TransferSummary } from '@data/inventory/models/transfer.model';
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
import { TransferDrawer } from '../drawer/transfer-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'transferNumber', label: 'الرقم' },
  { key: 'source', label: 'من مخزن' },
  { key: 'destination', label: 'إلى مخزن' },
  { key: 'dispatchDate', label: 'تاريخ الإرسال' },
  { key: 'status', label: 'الحالة' },
];

interface CreateFormModel {
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  notes: string;
}

/** M4 — `/inventory/transfers` (prototype `dTrf`). Two-step: Dispatch (decrements the source),
 * Receive (increments the destination by the actual quantity, with a mandatory reason for any
 * shortfall). */
@Component({
  selector: 'app-transfers-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsPagedTable, TransferDrawer],
  templateUrl: './transfers-list.html',
  styleUrl: './transfers-list.scss',
})
export class TransfersListPage {
  private readonly api = inject(TransfersApiService);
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
  protected readonly transfers = httpResource<readonly TransferSummary[]>(() => {
    const warehouseId = this.scopeStore.selectedWarehouseId();
    return { url: '/api/inventory/transfers', params: { ...(warehouseId ? { warehouseId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.transfers.value() ?? []);
  protected readonly total = computed(() => totalCount(this.transfers.headers(), this.items().length));

  /** M9 F2/R2: the SOURCE must be a warehouse the caller operates (matches `WarehouseScopeGuard`'s
   * own dispatch-side check) — the DESTINATION stays unscoped, any active warehouse, exactly as
   * the plan calls out (a transfer's destination is never scope-restricted, only its source). */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && this.scopeStore.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );
  protected readonly destinationWarehouseOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeWarehouses().values()].map((w) => ({ value: w.id, label: w.nameAr })),
  );

  protected readonly rowId = (row: TransferSummary) => row.id;
  protected readonly cellText = (row: TransferSummary, key: string): string => {
    switch (key) {
      case 'transferNumber':
        return row.transferNumber;
      case 'source':
        return this.referenceStore.warehouses().get(row.sourceWarehouseId)?.nameAr ?? '—';
      case 'destination':
        return this.referenceStore.warehouses().get(row.destinationWarehouseId)?.nameAr ?? '—';
      case 'dispatchDate':
        return formatDateOnly(row.dispatchDate);
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>({ sourceWarehouseId: '', destinationWarehouseId: '', notes: '' });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  constructor() {
    // D4 («مستند جديد»): `?new=1` opens the create form once its pickers are loaded.
    openOnNewParam(this.permissions.has(InventoryPermissions.Transfers.Create), () => this.warehouseOptions().length > 0, () => this.openCreateForm());
  }

  protected openCreateForm(): void {
    const scopedWarehouseId = this.scopeStore.selectedWarehouseId();
    const source = scopedWarehouseId ?? this.warehouseOptions()[0]?.value ?? '';
    const other = this.destinationWarehouseOptions().find((o) => o.value !== source)?.value ?? '';
    this.createForm.set({ sourceWarehouseId: source, destinationWarehouseId: other, notes: '' });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const sourceWarehouseId = f.sourceWarehouseId || this.warehouseOptions()[0]?.value;
    // Same fallback-at-submit-time pattern as every other create form in this module (M1's
    // products-list, M3's receipt/distribution drawers) — the initial select value can be seeded
    // before `ReferenceStore.activeWarehouses()` finishes its first load. Here the fallback also
    // has to avoid re-picking the same warehouse as the source.
    let destinationWarehouseId = f.destinationWarehouseId || this.destinationWarehouseOptions().find((o) => o.value !== sourceWarehouseId)?.value;
    if (destinationWarehouseId === sourceWarehouseId) {
      destinationWarehouseId = this.destinationWarehouseOptions().find((o) => o.value !== sourceWarehouseId)?.value;
    }
    if (!sourceWarehouseId || !destinationWarehouseId) {
      this.createError.set('يجب اختيار مخزن المصدر والوجهة.');
      return;
    }
    if (sourceWarehouseId === destinationWarehouseId) {
      this.createError.set('لا يمكن أن يكون مخزن المصدر والوجهة نفس المخزن — لا يوجد مخزن آخر متاح.');
      return;
    }
    const command: CreateTransferCommand = { sourceWarehouseId, destinationWarehouseId, notes: f.notes.trim() || null };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء إذن التحويل.', 'success');
      this.showCreateForm.set(false);
      this.transfers.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onTransferSaved(): void {
    this.transfers.reload();
  }
}
