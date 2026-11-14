import { HttpErrorResponse } from '@angular/common/http';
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
import { StockReportsApiService } from '@data/inventory/stock-reports-api.service';
import type {
  LendableUnitSummary,
  RetirementDetail,
  RetirementSummary,
} from '@data/inventory/models/lending.model';
import type { StockBalanceRow } from '@data/inventory/models/stock-report.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { pageThrough } from '@util/page-through';
import { totalCount } from '@util/server-paging';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { DISPOSAL_OPTIONS, RETIREMENT_REASON_OPTIONS } from './lending-shared';
import { safeHttpResource } from '@util/safe-resource';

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
  imports: [
    AmsQuickCreate,
    AmsButton,
    AmsCard,
    AmsDialog,
    AmsEmpty,
    AmsField,
    AmsFileDrop,
    AmsPagedTable,
    AmsPill,
    AmsCellTemplateDirective,
    RouterLink,
  ],
  templateUrl: './retirement-tab.html',
  styleUrl: './lending.scss',
})
export class LendingRetirementTab {
  private readonly api = inject(LendingApiService);
  private readonly stockReports = inject(StockReportsApiService);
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
  protected readonly paging: PagingQuery = new PagingQuery(
    () => [this.status(), this.scope.selectedWarehouseId()],
    { total: () => this.total() },
  );
  protected readonly requests = safeHttpResource<readonly RetirementSummary[]>(() => {
    const warehouseId = this.scope.selectedWarehouseId();
    return {
      url: '/api/inventory/retirement-requests',
      params: {
        ...(warehouseId ? { warehouseId } : {}),
        ...(this.status() ? { status: this.status() } : {}),
        ...this.paging.params(),
      },
    };
  });
  protected readonly rows = computed(() => this.requests.value() ?? []);
  protected readonly total = computed<number>(() =>
    totalCount(this.requests.headers(), this.rows().length),
  );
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

  private loadSeq = 0;

  private async load(id: string): Promise<void> {
    const seq = ++this.loadSeq;
    try {
      const d = await firstValueFrom(this.api.retirement(id));
      if (seq === this.loadSeq) this.detail.set(d);
    } catch (e) {
      if (seq !== this.loadSeq) return;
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
  protected readonly reqDisposal = signal('');
  /** INV3: quantity lines of ordinary (not lendable) items - `key` = the item id; the balance is the warehouse's item balance
   * (`/reports/stock-balance?groupBy=item`, Reports.View or Stock.View - AF-7). Without either, the section is hidden. */
  protected readonly reqLines = signal<readonly { key: string; quantity: string }[]>([]);
  protected readonly canQuantityLines = computed(
    () =>
      this.permissions.has(InventoryPermissions.Reports.View) ||
      this.permissions.has(InventoryPermissions.Stock.View),
  );
  private readonly stockRows = signal<readonly StockBalanceRow[]>([]);
  /** An item not yet resolved is never offered (it might be lendable). */
  protected readonly reqStock = computed(() => {
    const items = this.ref.items();
    return this.stockRows()
      .filter((r) => r.qty > 0 && items.get(r.id)?.isLendable === false)
      .map((r) => ({
        key: r.id,
        productId: r.id,
        quantity: r.qty,
        label: `${items.get(r.id)?.nameAr ?? r.nameAr} — الرصيد ${r.qty}`,
      }));
  });
  protected readonly stockOptions = computed<readonly FieldOption[]>(() =>
    this.reqStock().map((r) => ({ value: r.key, label: r.label })),
  );
  protected readonly reqPhoto = signal<File | null>(null);
  protected readonly reqMinutes = signal<File | null>(null);
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scope
      .warehouseScope()
      .warehouses.filter(
        (w) => w.isActive && !w.isKitchenStore && this.scope.canOperateWarehouse(w.id),
      )
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  private async loadUnits(warehouseId: string): Promise<void> {
    void this.loadStock(warehouseId);
    try {
      // RVF-LOW (W3): every unit, not the first 200 (a warehouse can hold more of one status).
      const all = (status: string) =>
        pageThrough(
          (page, pageSize) =>
            firstValueFrom(this.api.units({ warehouseId, status, page, pageSize })),
          { firstPage: 0 },
        );
      const [a, m] = await Promise.all([all('Available'), all('UnderMaintenance')]);
      this.reqUnits.set([...a.items, ...m.items]);
    } catch {
      this.reqUnits.set([]);
    }
  }

  private stockSeq = 0;

  /** The warehouse's item balances (lendable items are retired by unit, so they are filtered out above). */
  private async loadStock(warehouseId: string): Promise<void> {
    const seq = ++this.stockSeq;
    if (!this.canQuantityLines()) {
      this.stockRows.set([]);
      return;
    }
    try {
      const page = await pageThrough(
        async (p, pageSize) => {
          const r = await firstValueFrom(
            this.stockReports.balance({ warehouseId, groupBy: 'item', page: p, pageSize }),
          );
          return { items: r.rows, totalCount: r.totalCount };
        },
        { firstPage: 0 },
      );
      if (seq !== this.stockSeq) return;
      this.ref.resolveItems([...new Set(page.items.map((r) => r.id))]);
      this.stockRows.set(page.items);
    } catch {
      if (seq === this.stockSeq) this.stockRows.set([]);
    }
  }

  protected changeReqWarehouse(id: string): void {
    this.reqWarehouse.set(id);
    this.reqPicked.set(new Set());
    this.reqLines.set([]);
  }

  protected addLine(): void {
    this.reqLines.update((l) => [...l, { key: '', quantity: '1' }]);
  }

  protected setLine(i: number, patch: Partial<{ key: string; quantity: string }>): void {
    this.reqLines.update((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  }

  protected removeLine(i: number): void {
    this.reqLines.update((l) => l.filter((_, j) => j !== i));
  }

  /** The client checks: a stock row, a positive quantity, and the sum per row within its balance. */
  private linesError(): string | null {
    const sums = new Map<string, number>();
    for (const l of this.reqLines()) {
      const q = Number(l.quantity);
      if (!l.key) return 'اختر الصنف لكل بند كمية.';
      if (!Number.isFinite(q) || q <= 0) return 'الكمية يجب أن تكون أكبر من صفر.';
      sums.set(l.key, (sums.get(l.key) ?? 0) + q);
    }
    for (const [key, q] of sums) {
      const row = this.reqStock().find((r) => r.key === key);
      if (!row || q > row.quantity) return 'الكمية أكبر من رصيد الصنف في المخزن.';
    }
    return null;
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
      this.reqWarehouse.set(
        this.scope.selectedWarehouseId() ?? this.warehouseOptions()[0]?.value ?? '',
      );
      this.reqReason.set('Damaged');
      this.reqDetails.set('');
      this.reqPicked.set(new Set());
      this.reqLines.set([]);
      this.reqDisposal.set('');
      this.reqPhoto.set(null);
      this.reqMinutes.set(null);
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
          const lineError = this.linesError();
          if (lineError) {
            this.dialogError.set(lineError);
            return;
          }

          if (this.reqPicked().size === 0 && this.reqLines().length === 0) {
            this.dialogError.set('اختر جهازًا أو أضف بند كمية.');
            return;
          }

          const res = await firstValueFrom(
            this.api.requestRetirement({
              warehouseId: this.reqWarehouse(),
              reason: this.reqReason(),
              details: this.reqDetails().trim() || null,
              disposalMethod: this.reqDisposal() || null,
              unitIds: [...this.reqPicked()],
              lines: this.reqLines().map((l) => {
                const row = this.reqStock().find((r) => r.key === l.key)!;
                return { productId: row.productId, quantity: Number(l.quantity) };
              }),
            }),
          );
          // Photos / minutes go up after the request exists; a failed upload leaves the request and says so.
          for (const [file, kind] of [
            [this.reqPhoto(), 'Photo'],
            [this.reqMinutes(), 'Minutes'],
          ] as const) {
            if (!file) continue;
            try {
              await firstValueFrom(this.api.uploadRetirementFile(res.id, file, kind));
            } catch (e) {
              this.errors.toastFor(e as HttpErrorResponse);
            }
          }
          this.toast.show('أُرسل طلب التكهين للاعتماد', 'success');
          this.dialog.set(null);
          this.requests.reload();
          this.drawer.open(res.id);
          return;
        }
        case 'approve':
          await firstValueFrom(
            this.api.approveRetirement(
              d!.request.id,
              this.note().trim() || null,
              this.disposal() || null,
            ),
          );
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
