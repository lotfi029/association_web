import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { openOnNewParam } from '@core/router/new-param';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@util/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { LendingApiService, openBlob } from '@data/inventory/lending-api.service';
import type {
  LendingDetail,
  LendingSummary,
  LendingTimelineItem,
  ReturnOutcome,
  UnitCondition,
} from '@data/inventory/models/lending.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { totalCount } from '@util/server-paging';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsNeedChips } from '@ui/need-chips/need-chips';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import {
  CONDITION_OPTIONS,
  LENDING_STATUS_OPTIONS,
  RETURN_OUTCOME_OPTIONS,
  dueBadge,
  lendingStatusVariant,
} from './lending-shared';
import { LendingWizard } from './lending-wizard';
import { OpeningLoanDialog } from './opening-loan-dialog';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'رقم الإعارة' },
  { key: 'family', label: 'المستفيد' },
  { key: 'lentOn', label: 'تاريخ الإعارة' },
  { key: 'period', label: 'المدة' },
  { key: 'units', label: 'الأجهزة', hideAt: 'tablet' },
  { key: 'due', label: 'الموعد' },
  { key: 'status', label: 'الحالة' },
];

const DUE_OPTIONS: readonly FieldOption[] = [
  { value: 'overdue', label: 'متأخرة' },
  { value: 'dueSoon', label: 'قرب الموعد' },
  { value: 'openFollowUp', label: 'مفتوحة منذ مدة طويلة' },
];

const PERIOD_CHANGE_OPTIONS: readonly FieldOption[] = [
  { value: 'Extend', label: 'تمديد' },
  { value: 'ToOpen', label: 'تحويل إلى مفتوحة حتى الإرجاع' },
  { value: 'SetEndDate', label: 'تحديد تاريخ إرجاع' },
];

type DialogKind = 'period' | 'return' | 'cancel' | 'handover' | null;

interface ReturnRow {
  readonly itemId: string;
  readonly label: string;
  included: boolean;
  conditionIn: UnitCondition;
  outcome: ReturnOutcome;
  note: string;
}

/** LR W2 «الإعارات» (plan §11): the list, the lending page inline (lines, period history, returns, attachments, timeline), and
 * the M1 dialogs: تعديل المدة · استلام مرتجع · إلغاء · التسليم (pledge upload + print). «إعارة جديدة» opens the M6 wizard. */
@Component({
  selector: 'app-lending-lendings',
  imports: [
    AmsButton,
    AmsCard,
    AmsNeedChips,
    AmsDialog,
    AmsEmpty,
    AmsField,
    AmsFileDrop,
    AmsPagedTable,
    AmsPill,
    AmsCellTemplateDirective,
    RouterLink,
    LendingWizard,
    OpeningLoanDialog,
  ],
  templateUrl: './lendings-tab.html',
  styleUrl: './lending.scss',
})
export class LendingLendingsTab {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly P = InventoryPermissions;
  protected readonly ref = inject(ReferenceStore);
  protected readonly scope = inject(ScopeStore);
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly statusOptions = LENDING_STATUS_OPTIONS;
  protected readonly dueOptions = DUE_OPTIONS;
  /** LR-FIX-1: only the changes the API accepts for this period type - Fixed: extend / to open; Open: set an end date. */
  protected readonly changeOptions = computed<readonly FieldOption[]>(() => {
    const open = this.detail()?.lending.periodType === 'Open';
    return PERIOD_CHANGE_OPTIONS.filter((o) =>
      open ? o.value === 'SetEndDate' : o.value !== 'SetEndDate',
    );
  });
  protected readonly conditionOptions = CONDITION_OPTIONS;
  protected readonly outcomeOptions = RETURN_OUTCOME_OPTIONS;
  protected readonly variant = lendingStatusVariant;
  protected readonly due = dueBadge;
  protected readonly formatDate = formatDateOnly;
  protected readonly formatInstant = formatInstantCairo;

  protected readonly status = signal('');
  protected readonly dueFilter = signal('');
  protected readonly search = signal('');
  protected readonly familyFilter = signal(this.route.snapshot.queryParamMap.get('familyId') ?? '');

  protected readonly paging: PagingQuery = new PagingQuery(
    () => [this.status(), this.dueFilter(), this.search(), this.scope.selectedWarehouseId()],
    { total: () => this.total() },
  );
  protected readonly lendings = safeHttpResource<readonly LendingSummary[]>(() => {
    const warehouseId = this.scope.selectedWarehouseId();
    return {
      url: '/api/inventory/lendings',
      params: {
        ...(warehouseId ? { warehouseId } : {}),
        ...(this.status() ? { status: this.status() } : {}),
        ...(this.dueFilter() ? { due: this.dueFilter() } : {}),
        ...(this.search() ? { search: this.search() } : {}),
        ...(this.familyFilter() ? { familyId: this.familyFilter() } : {}),
        ...this.paging.params(),
      },
    };
  });
  protected readonly rows = computed(() => this.lendings.value() ?? []);
  protected readonly total = computed<number>(() =>
    totalCount(this.lendings.headers(), this.rows().length),
  );
  protected readonly rowId = (row: LendingSummary) => row.id;
  protected readonly cellText = (row: LendingSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'family':
        return this.familyName(row.familyId);
      case 'lentOn':
        return formatDateOnly(row.lentOn);
      case 'period':
        return row.periodType === 'Open'
          ? 'مفتوحة'
          : `حتى ${formatDateOnly(row.expectedReturnDate)}`;
      case 'units':
        return `${row.openUnitCount} من ${row.unitCount}`;
      case 'due':
        return dueBadge(row)?.label ?? '—';
      case 'status':
        return row.statusAr;
      default:
        return '';
    }
  };

  // ─── wizard ───
  protected readonly wizardOpen = signal(false);
  protected readonly openingOpen = signal(false);

  // ─── the lending page ───
  protected readonly detail = signal<LendingDetail | null>(null);
  protected readonly timeline = signal<readonly LendingTimelineItem[]>([]);

  constructor() {
    effect(() => {
      const ids = this.rows().map((r) => r.familyId);
      if (ids.length) this.ref.resolveBeneficiaries(ids);
    });
    effect(() => {
      const id = this.drawer.id();
      if (id) void this.load(id);
      else this.detail.set(null);
    });
    // RVF-LOW (W7): `?new=1` opens the wizard once and is dropped from the URL, so a reload or back never reopens it.
    // It opens once the caller's warehouses are in: the wizard picks its warehouse as it opens.
    this.scope.ensureWarehouseScopeLoaded();
    openOnNewParam(
      () => this.permissions.has(InventoryPermissions.Lending.Manage) && this.scope.warehouseScopeSettled(),
      () => this.scope.warehouseScopeSettled(),
      () => this.wizardOpen.set(true),
    );
  }

  protected familyName(id: string): string {
    const f = this.ref.beneficiaries().get(id);
    return f ? `${f.fullNameAr} (${f.number})` : '—';
  }

  private loadSeq = 0;

  private async load(id: string): Promise<void> {
    const seq = ++this.loadSeq;
    try {
      const [d, t] = await Promise.all([
        firstValueFrom(this.api.lending(id)),
        firstValueFrom(this.api.timeline(id)),
      ]);
      if (seq !== this.loadSeq) return; // LR-FIX-1: a slower earlier answer never replaces the open lending
      this.detail.set(d);
      this.timeline.set(t);
      this.ref.resolveBeneficiaries([d.lending.familyId]);
    } catch (e) {
      if (seq !== this.loadSeq) return;
      this.detail.set(null);
      this.errors.toastFor(e as HttpErrorResponse);
    }
  }

  protected async created(id: string): Promise<void> {
    this.wizardOpen.set(false);
    this.lendings.reload();
    this.drawer.open(id);
  }

  protected async printPledge(): Promise<void> {
    const d = this.detail();
    if (!d) return;
    try {
      openBlob(
        await firstValueFrom(this.api.file(`/api/inventory/lendings/${d.lending.id}/pledge.pdf`)),
        `إقرار-${d.lending.number}.pdf`,
      );
    } catch (e) {
      this.errors.toastFor(e as HttpErrorResponse);
    }
  }

  protected async printReturn(returnId: string, number: string): Promise<void> {
    try {
      openBlob(
        await firstValueFrom(
          this.api.file(`/api/inventory/lending-returns/${returnId}/receipt.pdf`),
        ),
        `مرتجع-${number}.pdf`,
      );
    } catch (e) {
      this.errors.toastFor(e as HttpErrorResponse);
    }
  }

  protected async download(attachmentId: string, name: string): Promise<void> {
    try {
      openBlob(
        await firstValueFrom(this.api.file(`/api/inventory/lending-attachments/${attachmentId}`)),
        name,
      );
    } catch (e) {
      this.errors.toastFor(e as HttpErrorResponse);
    }
  }

  // ─── dialogs ───
  protected readonly dialog = signal<DialogKind>(null);
  protected readonly busy = signal(false);
  protected readonly dialogError = signal<string | null>(null);
  protected readonly changeType = signal('Extend');
  protected readonly newDate = signal('');
  protected readonly reason = signal('');
  protected readonly returnedOn = signal(todayCairo());
  protected readonly returnedBy = signal('');
  protected readonly returnWarehouse = signal('');
  protected readonly returnRows = signal<ReturnRow[]>([]);
  protected readonly pledgeFile = signal<File | null>(null);
  protected readonly today = todayCairo();

  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scope
      .warehouseScope()
      .warehouses.filter(
        (w) => w.isActive && !w.isKitchenStore && this.scope.canOperateWarehouse(w.id),
      )
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  protected openDialog(kind: DialogKind): void {
    const d = this.detail();
    if (!d) return;
    this.dialogError.set(null);
    this.reason.set('');
    this.pledgeFile.set(null);
    if (kind === 'period') {
      this.changeType.set(d.lending.periodType === 'Open' ? 'SetEndDate' : 'Extend');
      this.newDate.set('');
    }
    if (kind === 'return') {
      this.returnedOn.set(todayCairo());
      this.returnedBy.set(d.lending.receiverName);
      this.returnWarehouse.set(d.lending.warehouseId);
      this.returnRows.set(
        d.items
          .filter((i) => i.isOpen)
          .map((i) => ({
            itemId: i.id,
            label: `${i.productNameAr} ${i.unitNumber}`,
            included: true,
            conditionIn: i.conditionOut,
            outcome: 'ToStock',
            note: '',
          })),
      );
    }
    this.dialog.set(kind);
  }

  protected setRow(index: number, patch: Partial<ReturnRow>): void {
    this.returnRows.update((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  protected readonly dialogTitle = computed(() => {
    switch (this.dialog()) {
      case 'period':
        return 'تعديل المدة';
      case 'return':
        return 'استلام مرتجع';
      case 'cancel':
        return 'إلغاء المسودة';
      default:
        return 'التسليم';
    }
  });

  protected async save(): Promise<void> {
    const d = this.detail();
    if (!d) return;
    const id = d.lending.id;
    this.busy.set(true);
    this.dialogError.set(null);
    try {
      switch (this.dialog()) {
        case 'period':
          await firstValueFrom(
            this.api.changePeriod(
              id,
              this.changeType(),
              this.changeType() === 'ToOpen' ? null : this.newDate() || null,
              this.reason(),
            ),
          );
          this.toast.show('عُدّلت المدة', 'success');
          break;
        case 'return': {
          const lines = this.returnRows()
            .filter((r) => r.included)
            .map((r) => ({
              lendingItemId: r.itemId,
              conditionIn: r.conditionIn,
              outcome: r.outcome,
              note: r.note || null,
            }));
          const res = await firstValueFrom(
            this.api.recordReturn(id, {
              returnedOn: this.returnedOn(),
              returnedByName: this.returnedBy(),
              warehouseId: this.returnWarehouse(),
              notes: null,
              lines,
            }),
          );
          this.toast.show(
            res.retirementNumber
              ? `استُلم المرتجع ${res.number} وأُنشئ طلب التكهين ${res.retirementNumber}`
              : `استُلم المرتجع ${res.number}`,
            'success',
          );
          break;
        }
        case 'cancel':
          await firstValueFrom(this.api.cancel(id, this.reason()));
          this.toast.show('أُلغيت المسودة', 'success');
          break;
        case 'handover':
          if (this.pledgeFile())
            await firstValueFrom(this.api.uploadPledge(id, this.pledgeFile()!));
          await firstValueFrom(this.api.handOver(id, null));
          this.toast.show('تم التسليم', 'success');
          break;
      }
      this.dialog.set(null);
      this.lendings.reload();
      await this.load(id);
    } catch (e) {
      this.dialogError.set(this.errors.messageFor(e as HttpErrorResponse));
    } finally {
      this.busy.set(false);
    }
  }
}
