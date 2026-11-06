import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@util/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type { LendableUnitSummary, RetirementDetail, RetirementSummary } from '@data/inventory/models/lending.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { totalCount } from '@util/server-paging';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { DISPOSAL_OPTIONS, RETIREMENT_REASON_OPTIONS } from './lending-shared';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'رقم الطلب' },
  { key: 'reason', label: 'السبب' },
  { key: 'warehouse', label: 'المخزن', hideAt: 'tablet' },
  { key: 'lines', label: 'البنود' },
  { key: 'requestedAt', label: 'تاريخ الطلب' },
  { key: 'status', label: 'الحالة' },
];

function statusVariant(status: RetirementSummary['status']): PillVariant {
  switch (status) {
    case 'Pending':
      return 'warning';
    case 'Approved':
      return 'success';
    case 'Rejected':
      return 'danger';
    default:
      return 'archived';
  }
}

type DialogKind = 'request' | 'approve' | 'reject' | 'cancel' | null;

/** LR W2 «طلبات التكهين» (plan §11): the list, the request page inline, and the M1 dialogs - request (units of one warehouse),
 * approve (≠ the requester, server-checked), reject (note required), cancel (the requester, Pending only). */
@Component({
  selector: 'app-lending-retirement',
  imports: [AmsButton, AmsCard, AmsDialog, AmsEmpty, AmsField, AmsPagedTable, AmsPill, AmsCellTemplateDirective, RouterLink],
  templateUrl: './retirement-tab.html',
  styleUrl: './lending.scss',
})
export class LendingRetirementTab {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly P = InventoryPermissions;
  protected readonly ref = inject(ReferenceStore);
  protected readonly scope = inject(ScopeStore);
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly variant = statusVariant;
  protected readonly formatDate = formatDateOnly;
  protected readonly formatInstant = formatInstantCairo;
  protected readonly statusOptions = enumOptions('retirementStatus');
  protected readonly label = enumLabel;
  protected readonly reasonOptions = RETIREMENT_REASON_OPTIONS;
  protected readonly disposalOptions = DISPOSAL_OPTIONS;

  protected readonly status = signal('');
  protected readonly paging: PagingQuery = new PagingQuery(() => [this.status(), this.scope.selectedWarehouseId()], { total: () => this.total() });
  protected readonly requests = httpResource<readonly RetirementSummary[]>(() => {
    const warehouseId = this.scope.selectedWarehouseId();
    return {
      url: '/api/inventory/retirement-requests',
      params: { ...(warehouseId ? { warehouseId } : {}), ...(this.status() ? { status: this.status() } : {}), ...this.paging.params() },
    };
  });
  protected readonly rows = computed(() => this.requests.value() ?? []);
  protected readonly total = computed<number>(() => totalCount(this.requests.headers(), this.rows().length));
  protected readonly rowId = (r: RetirementSummary) => r.id;
  protected readonly cellText = (r: RetirementSummary, key: string): string => {
    switch (key) {
      case 'number':
        return r.number;
      case 'reason':
        return r.reasonAr;
      case 'warehouse':
        return this.ref.warehouses().get(r.warehouseId)?.nameAr ?? '—';
      case 'lines':
        return String(r.lines);
      case 'requestedAt':
        return formatInstantCairo(r.requestedAtUtc);
      case 'status':
        return r.statusAr;
      default:
        return '';
    }
  };

  protected readonly detail = signal<RetirementDetail | null>(null);

  constructor() {
    effect(() => {
      const id = this.drawer.id();
      if (id) void this.load(id);
      else this.detail.set(null);
    });
    effect(() => {
      const wh = this.reqWarehouse();
      if (this.dialog() === 'request' && wh) void this.loadUnits(wh);
    });
  }

  private async load(id: string): Promise<void> {
    try {
      this.detail.set(await firstValueFrom(this.api.retirement(id)));
    } catch (e) {
      this.detail.set(null);
      this.errors.toastFor(e as HttpErrorResponse);
    }
  }

  // ─── dialogs ───
  protected readonly dialog = signal<DialogKind>(null);
  protected readonly busy = signal(false);
  protected readonly dialogError = signal<string | null>(null);
  protected readonly note = signal('');
  protected readonly disposal = signal('');
  protected readonly reqWarehouse = signal('');
  protected readonly reqReason = signal('Damaged');
  protected readonly reqDetails = signal('');
  protected readonly reqUnits = signal<readonly LendableUnitSummary[]>([]);
  protected readonly reqPicked = signal<ReadonlySet<string>>(new Set());
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scope.warehouseScope().warehouses.filter((w) => w.isActive && !w.isKitchenStore && this.scope.canOperateWarehouse(w.id)).map((w) => ({ value: w.id, label: w.nameAr })),
  );

  private async loadUnits(warehouseId: string): Promise<void> {
    try {
      const [a, m] = await Promise.all([
        firstValueFrom(this.api.units({ warehouseId, status: 'Available', page: 0, pageSize: 200 })),
        firstValueFrom(this.api.units({ warehouseId, status: 'UnderMaintenance', page: 0, pageSize: 200 })),
      ]);
      this.reqUnits.set([...a.items, ...m.items]);
    } catch {
      this.reqUnits.set([]);
    }
  }

  protected changeReqWarehouse(id: string): void {
    this.reqWarehouse.set(id);
    this.reqPicked.set(new Set());
  }

  protected togglePick(id: string, on: boolean): void {
    this.reqPicked.update((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  protected openDialog(kind: DialogKind): void {
    this.dialogError.set(null);
    this.note.set('');
    this.disposal.set(this.detail()?.request.disposalMethod ?? '');
    if (kind === 'request') {
      this.reqWarehouse.set(this.scope.selectedWarehouseId() ?? this.warehouseOptions()[0]?.value ?? '');
      this.reqReason.set('Damaged');
      this.reqDetails.set('');
      this.reqPicked.set(new Set());
    }
    this.dialog.set(kind);
  }

  protected readonly dialogTitle = computed(() => {
    switch (this.dialog()) {
      case 'request':
        return 'طلب تكهين';
      case 'approve':
        return 'اعتماد التكهين';
      case 'reject':
        return 'رفض الطلب';
      default:
        return 'إلغاء الطلب';
    }
  });

  protected async save(): Promise<void> {
    this.busy.set(true);
    this.dialogError.set(null);
    try {
      const d = this.detail();
      switch (this.dialog()) {
        case 'request': {
          const res = await firstValueFrom(
            this.api.requestRetirement({
              warehouseId: this.reqWarehouse(),
              reason: this.reqReason(),
              details: this.reqDetails().trim() || null,
              disposalMethod: null,
              unitIds: [...this.reqPicked()],
              lines: [],
            }),
          );
          this.toast.show('أُرسل طلب التكهين للاعتماد', 'success');
          this.dialog.set(null);
          this.requests.reload();
          this.drawer.open(res.id);
          return;
        }
        case 'approve':
          await firstValueFrom(this.api.approveRetirement(d!.request.id, this.note().trim() || null, this.disposal() || null));
          this.toast.show('اعتُمد التكهين', 'success');
          break;
        case 'reject':
          await firstValueFrom(this.api.rejectRetirement(d!.request.id, this.note().trim()));
          this.toast.show('رُفض الطلب', 'success');
          break;
        case 'cancel':
          await firstValueFrom(this.api.cancelRetirement(d!.request.id));
          this.toast.show('أُلغي الطلب', 'success');
          break;
      }
      this.dialog.set(null);
      this.requests.reload();
      if (d) await this.load(d.request.id);
    } catch (e) {
      this.dialogError.set(this.errors.messageFor(e as HttpErrorResponse));
    } finally {
      this.busy.set(false);
    }
  }
}
