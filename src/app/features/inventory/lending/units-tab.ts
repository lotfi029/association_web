import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type {
  LendableUnitDetail,
  LendableUnitSummary,
  UnitEventItem,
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
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { registerProblem } from './lending-rules';
import { CONDITION_OPTIONS, UNIT_STATUS_OPTIONS, unitStatusVariant } from './lending-shared';
import { safeHttpResource } from '@util/safe-resource';
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';

const COLUMNS: readonly TableColumn[] = [
  { key: 'unitNumber', label: 'رقم الجهاز' },
  { key: 'product', label: 'الصنف' },
  { key: 'serial', label: 'الرقم التسلسلي', hideAt: 'tablet' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'condition', label: 'الحالة الفنية' },
  { key: 'status', label: 'الحالة' },
  { key: 'timesLent', label: 'مرات الإعارة', hideAt: 'tablet' },
];

type DialogKind = 'register' | 'maintenance' | 'condition' | 'found' | null;

/** LR W1 «الأجهزة» (plan §11): units list with filters, the unit page inline (timeline «سجل الجهاز», «لدى: BEN_…» link while on
 * loan), and the M1 dialogs: register from existing stock, maintenance in/out, condition. */
@Component({
  selector: 'app-lending-units',
  imports: [AmsPhoneFilters, 
    AmsQuickCreate,
    AmsButton,
    AmsCard,
    AmsDialog,
    AmsEmpty,
    AmsField,
    AmsPagedTable,
    AmsPill,
    AmsCellTemplateDirective,
    RouterLink,
  ],
  templateUrl: './units-tab.html',
  styleUrl: './lending.scss',
})
export class LendingUnitsTab {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly P = InventoryPermissions;
  protected readonly ref = inject(ReferenceStore);
  protected readonly scope = inject(ScopeStore);
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly statusOptions = UNIT_STATUS_OPTIONS;
  protected readonly conditionOptions = CONDITION_OPTIONS;
  protected readonly variant = unitStatusVariant;
  protected readonly formatDate = formatDateOnly;
  protected readonly formatInstant = formatInstantCairo;
  protected readonly label = enumLabel;

  protected readonly status = signal('');
  protected readonly condition = signal('');
  /** `?productId=`: an item's devices, opened from the item (association_docs#235). */
  protected readonly productId = signal(inject(ActivatedRoute).snapshot.queryParamMap.get('productId') ?? '');
  protected readonly search = signal('');

  protected readonly paging: PagingQuery = new PagingQuery(
    () => [
      this.status(),
      this.condition(),
      this.productId(),
      this.search(),
      this.scope.selectedWarehouseId(),
    ],
    {
      total: () => this.total(),
    },
  );
  protected readonly units = safeHttpResource<readonly LendableUnitSummary[]>(() => {
    const warehouseId = this.scope.selectedWarehouseId();
    return {
      url: '/api/inventory/lendable-units',
      params: {
        ...(warehouseId ? { warehouseId } : {}),
        ...(this.status() ? { status: this.status() } : {}),
        ...(this.condition() ? { condition: this.condition() } : {}),
        ...(this.productId() ? { productId: this.productId() } : {}),
        ...(this.search() ? { search: this.search() } : {}),
        ...this.paging.params(),
      },
    };
  });
  protected readonly rows = computed(() => this.units.value() ?? []);
  protected readonly total = computed<number>(() =>
    totalCount(this.units.headers(), this.rows().length),
  );

  protected readonly productOptions = computed<readonly FieldOption[]>(() =>
    [...this.ref.items().values()]
      .filter((p) => p.isActive || p.id === this.productId())
      .map((p) => ({ value: p.id, label: p.nameAr })),
  );

  /** INV3: only stock items flagged lendable can be registered (never a template). */
  protected readonly lendableOptions = computed<readonly FieldOption[]>(() =>
    [...this.ref.items().values()]
      .filter((p) => p.isActive && p.isLendable && p.kind !== 'Template')
      .map((p) => ({ value: p.id, label: p.nameAr })),
  );

  protected readonly cellText = (row: LendableUnitSummary, key: string): string => {
    switch (key) {
      case 'unitNumber':
        return row.unitNumber;
      case 'product':
        return row.productNameAr;
      case 'serial':
        return row.serialNumber ?? '—';
      case 'warehouse':
        return row.warehouseId
          ? (this.ref.warehouses().get(row.warehouseId)?.nameAr ?? '—')
          : row.holder
            ? `لدى ${row.holder.lendingNumber}`
            : '—';
      case 'condition':
        return row.conditionAr;
      case 'status':
        return row.statusAr;
      case 'timesLent':
        return String(row.timesLent);
      default:
        return '';
    }
  };
  protected readonly rowId = (row: LendableUnitSummary) => row.id;

  // ─── the unit page (inline) ───
  protected readonly detail = signal<LendableUnitDetail | null>(null);
  protected readonly history = signal<readonly UnitEventItem[]>([]);

  constructor() {
    effect(() => {
      const id = this.drawer.id();
      if (id) void this.load(id);
      else {
        this.detail.set(null);
        this.history.set([]);
      }
    });
    effect(() => {
      const ids = this.rows().flatMap((r) => (r.holder ? [r.holder.familyId] : []));
      if (ids.length) this.ref.resolveBeneficiaries(ids);
    });
  }

  private loadSeq = 0;

  private async load(id: string): Promise<void> {
    const seq = ++this.loadSeq;
    try {
      const [detail, history] = await Promise.all([
        firstValueFrom(this.api.unit(id)),
        firstValueFrom(this.api.unitHistory(id)),
      ]);
      if (seq !== this.loadSeq) return; // LR-FIX-1: a slower earlier answer never replaces the open unit
      this.detail.set(detail);
      this.history.set(history.items);
      if (detail.unit.holder) this.ref.resolveBeneficiaries([detail.unit.holder.familyId]);
    } catch (e) {
      if (seq !== this.loadSeq) return;
      this.detail.set(null);
      this.errors.toastFor(e as HttpErrorResponse);
    }
  }

  /** LR-FIX-1/2: a Retired unit whose retirement came from a loss - «عُثر عليه» brings it back. Mirrors the API's rule: the
   * last status-changing event is the retirement, and the latest of «فُقد» / «عُثر عليه» is «فُقد» (found once is final). */
  protected readonly canMarkFound = computed(() => {
    if (
      this.detail()?.unit.status !== 'Retired' ||
      !this.permissions.has(this.P.Lending.Manage)
    )
      return false;
    const events = this.history().filter((e) => e.eventType !== 'PeriodChanged');
    const last = events.at(-1);
    const lostOrFound = events
      .filter((e) => e.eventType === 'ReportedLost' || e.eventType === 'Found')
      .at(-1);
    return last?.eventType === 'Retired' && lostOrFound?.eventType === 'ReportedLost';
  });
  protected readonly found = signal({ warehouseId: '', condition: 'Good' });

  protected familyLabel(id: string): string {
    const f = this.ref.beneficiaries().get(id);
    return f ? `${f.number} — ${f.fullNameAr}` : '—';
  }

  // ─── dialogs ───
  protected readonly dialog = signal<DialogKind>(null);
  protected readonly today = todayCairo();
  protected readonly busy = signal(false);
  protected readonly dialogError = signal<string | null>(null);
  protected readonly note = signal('');
  protected readonly newCondition = signal('Good');
  /** INV3: no batch - register creates and submits an opening balance (OB) that brings the devices in (AF-6: works again for
   * an item that already has units in the warehouse). */
  protected readonly reg = signal({
    productId: '',
    warehouseId: '',
    count: '1',
    condition: 'Good',
    serials: '',
    notes: '',
    acquiredOn: '',
    unitValue: '',
  });
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scope
      .warehouseScope()
      .warehouses.filter(
        (w) => w.isActive && !w.isKitchenStore && this.scope.canOperateWarehouse(w.id),
      )
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  protected openDialog(kind: DialogKind): void {
    this.dialogError.set(null);
    this.note.set('');
    if (kind === 'condition') this.newCondition.set(this.detail()?.unit.condition ?? 'Good');
    if (kind === 'found') {
      const selected = this.scope.selectedWarehouseId();
      const inOptions = !!selected && this.warehouseOptions().some((o) => o.value === selected);
      this.found.set({
        warehouseId: inOptions ? selected : (this.warehouseOptions()[0]?.value ?? ''),
        condition: 'Good',
      });
    }
    if (kind === 'register')
      this.reg.set({
        productId: this.productId(),
        warehouseId: this.scope.selectedWarehouseId() ?? '',
        count: '1',
        condition: 'Good',
        serials: '',
        notes: '',
        acquiredOn: '',
        unitValue: '',
      });
    this.dialog.set(kind);
  }

  protected setReg(key: keyof ReturnType<typeof this.reg>, value: string): void {
    this.reg.update((r) => ({ ...r, [key]: value }));
  }

  protected async save(): Promise<void> {
    const unit = this.detail()?.unit;
    this.busy.set(true);
    this.dialogError.set(null);
    try {
      switch (this.dialog()) {
        case 'register': {
          const r = this.reg();
          const serials = r.serials
            .split(/[\n,]/)
            .map((s) => s.trim())
            .filter(Boolean);
          const problem = registerProblem(r, serials.length);
          if (problem) {
            this.dialogError.set(problem);
            return;
          }
          const res = await firstValueFrom(
            this.api.registerUnits({
              productId: r.productId,
              warehouseId: r.warehouseId,
              count: Number(r.count),
              condition: r.condition,
              serialNumbers: serials.length ? serials : null,
              notes: r.notes || null,
              acquiredOn: r.acquiredOn || null,
              unitValue: r.unitValue === '' ? null : Number(r.unitValue),
            }),
          );
          this.toast.show(`سُجّل ${res.ids.length} جهاز`, 'success');
          break;
        }
        case 'maintenance':
          if (!unit) return;
          await firstValueFrom(
            this.api.setMaintenance(unit.id, unit.status === 'Available', this.note()),
          );
          this.toast.show(
            unit.status === 'Available' ? 'دخل الجهاز الصيانة' : 'خرج الجهاز من الصيانة',
            'success',
          );
          break;
        case 'found':
          if (!unit) return;
          await firstValueFrom(this.api.markFound(unit.id, { ...this.found(), note: this.note() }));
          this.toast.show('عاد الجهاز إلى المخزن', 'success');
          break;
        case 'condition':
          if (!unit) return;
          await firstValueFrom(this.api.setCondition(unit.id, this.newCondition(), this.note()));
          this.toast.show('حُدّثت الحالة الفنية', 'success');
          break;
      }
      this.dialog.set(null);
      this.units.reload();
      const id = this.drawer.id();
      if (id) await this.load(id);
    } catch (e) {
      this.dialogError.set(this.errors.messageFor(e as HttpErrorResponse));
    } finally {
      this.busy.set(false);
    }
  }
}
