import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { money, number as formatNumber } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type {
  LendableUnitSummary,
  LendingItemEvent,
  LendingItemOverview,
  LendingSummary,
  ProductLendingHistoryRow,
} from '@data/inventory/models/lending.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsKpiRow, KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsSegmented, SegmentOption } from '@ui/segmented/segmented';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { formatDateOnly, formatInstantCairo } from '@util/date';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';

type Sub = 'units' | 'lendings' | 'history' | 'events';
type Row = LendableUnitSummary | LendingSummary | ProductLendingHistoryRow | LendingItemEvent;

const URL: Record<Sub, string> = {
  units: 'units',
  lendings: 'lendings',
  history: 'history',
  events: 'events',
};

const COLUMNS: Record<Sub, readonly TableColumn[]> = {
  units: [
    { key: 'unitNumber', label: 'رقم الجهاز' },
    { key: 'serial', label: 'الرقم التسلسلي', hideAt: 'tablet' },
    { key: 'warehouse', label: 'المخزن' },
    { key: 'condition', label: 'الحالة الفنية' },
    { key: 'status', label: 'الحالة' },
    { key: 'timesLent', label: 'مرات الإعارة', hideAt: 'tablet' },
  ],
  lendings: [
    { key: 'number', label: 'رقم الإعارة' },
    { key: 'family', label: 'المستفيد' },
    { key: 'lentOn', label: 'تاريخ التسليم' },
    { key: 'due', label: 'موعد الإرجاع', hideAt: 'tablet' },
    { key: 'units', label: 'الأجهزة' },
    { key: 'status', label: 'الحالة' },
  ],
  history: [
    { key: 'unit', label: 'الجهاز' },
    { key: 'lending', label: 'رقم الإعارة' },
    { key: 'family', label: 'المستفيد' },
    { key: 'from', label: 'من' },
    { key: 'to', label: 'إلى' },
    { key: 'days', label: 'الأيام', hideAt: 'tablet' },
    { key: 'outcome', label: 'النتيجة' },
  ],
  events: [
    { key: 'when', label: 'الوقت' },
    { key: 'unit', label: 'الجهاز' },
    { key: 'event', label: 'الحدث' },
    { key: 'doc', label: 'المستند', hideAt: 'tablet' },
    { key: 'note', label: 'ملاحظة', hideAt: 'tablet' },
  ],
};

/**
 * INV3-W4: «العهدة» of an item (`/items/{id}/lending/*`, Lending.View) - the lending item page of API P4 step 7:
 * KPIs, donors and retirements (overview), then the units, the loans, the loan history and the unit events, each paged
 * 0-based with `X-Total-Count`. A row opens the unit or the loan on «الإعارة والتكهين». Names come from the reference
 * store, never ids (R1).
 */
@Component({
  selector: 'app-item-lending',
  imports: [RouterLink, AmsCellTemplateDirective, AmsKpiRow, AmsLoadError, AmsLoading, AmsPagedTable, AmsSegmented, AmsTable],
  templateUrl: './item-lending.html',
  styleUrl: '../window/item-parts.scss',
})
export class ItemLending {
  readonly itemId = input.required<string>();

  private readonly api = inject(LendingApiService);
  private readonly router = inject(Router);
  protected readonly ref = inject(ReferenceStore);
  protected readonly money = money;
  /** «طلبات التكهين» has a guard of its own; without it the number is only text. */
  private readonly permissions = inject(PermissionService);
  protected readonly canOpenRetirement = computed(() => this.permissions.has(InventoryPermissions.Retirement.Request));

  protected readonly donorColumns: readonly TableColumn[] = [
    { key: 'donor', label: 'المتبرع', stackRole: 'main', rowHeader: true },
    { key: 'units', label: 'الأجهزة' },
    { key: 'states', label: 'الحالات' },
  ];
  protected readonly donorId = (d: LendingItemOverview['donors'][number]): string => d.supplierId ?? 'none';
  protected readonly donorText = (d: LendingItemOverview['donors'][number], key: string): string =>
    key === 'donor' ? this.donor(d.supplierId, d.supplierNameAr) : key === 'units' ? String(d.units) : this.statusText(d.byStatus);
  protected readonly retirementColumns: readonly TableColumn[] = [
    { key: 'number', label: 'الطلب', stackRole: 'main', rowHeader: true },
    { key: 'reason', label: 'السبب' },
    { key: 'units', label: 'الأجهزة' },
    { key: 'status', label: 'الحالة' },
    { key: 'date', label: 'التاريخ', drops: 1 },
  ];
  protected readonly retirementId = (r: LendingItemOverview['retirements'][number]): string => r.id;
  protected readonly retirementText = (r: LendingItemOverview['retirements'][number], key: string): string => {
    const cells: Record<string, string> = {
      number: r.number, reason: r.reasonAr, units: String(r.units), status: r.statusAr, date: formatInstantCairo(r.requestedAtUtc),
    };
    return cells[key] ?? '';
  };

  private readonly overviewRes = safeRxResource({
    params: () => ({ id: this.itemId() }),
    stream: ({ params }) => this.api.itemOverview(params.id),
  });
  protected readonly overview = computed<LendingItemOverview | null>(() =>
    this.overviewRes.hasValue() ? (this.overviewRes.value() ?? null) : null,
  );
  protected readonly overviewError = computed(() => !!this.overviewRes.error());

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const k = this.overview()?.kpis;
    if (!k) return [];
    return [
      { key: 'total', label: 'كل الأجهزة', value: String(k.total) },
      { key: 'available', label: 'متاحة', value: String(k.available) },
      { key: 'onLoan', label: 'معارة', value: String(k.onLoan), tone: 'accent' },
      {
        key: 'overdue',
        label: 'متأخرة',
        value: String(k.overdue),
        tone: k.overdue > 0 ? 'danger' : null,
      },
      {
        key: 'dueSoon',
        label: 'قرب الموعد',
        value: String(k.dueSoon),
        tone: k.dueSoon > 0 ? 'warn' : null,
      },
      { key: 'maintenance', label: 'في الصيانة', value: String(k.underMaintenance) },
      { key: 'pending', label: 'بانتظار التكهين', value: String(k.pendingRetirement) },
      { key: 'retired', label: 'مكهّنة', value: String(k.retired) },
      { key: 'lost', label: 'مفقودة', value: String(k.lost), tone: k.lost > 0 ? 'warn' : null },
      {
        key: 'timesLent',
        label: 'مرات الإعارة',
        value: String(k.timesLent),
        detail: k.averageLoanDays === null ? null : `متوسط ${formatNumber(k.averageLoanDays)} يوم`,
      },
    ];
  });

  protected readonly subs: readonly SegmentOption[] = [
    { value: 'units', label: 'الأجهزة' },
    { value: 'lendings', label: 'الإعارات' },
    { value: 'history', label: 'سجل الإعارات' },
    { value: 'events', label: 'الأحداث' },
  ];
  protected readonly sub = signal<Sub>('units');
  protected readonly columns = computed(() => COLUMNS[this.sub()]);

  protected readonly paging: PagingQuery = new PagingQuery(() => [this.itemId(), this.sub()], {
    pageParam: 'lPage',
    sizeParam: 'lPageSize',
    total: () => this.total(),
  });
  private readonly list = safeHttpResource<readonly Row[]>(() => ({
    url: `/api/inventory/items/${this.itemId()}/lending/${URL[this.sub()]}`,
    params: { ...this.paging.params() },
  }));
  protected readonly listLoading = computed(() => this.list.isLoading() && !this.list.hasValue());
  protected readonly listError = computed(() => !!this.list.error());
  protected readonly rows = computed<readonly Row[]>(() => this.list.value() ?? []);
  protected readonly total = computed(() => totalCount(this.list.headers(), this.rows().length));

  constructor() {
    // R1: names for every family, warehouse and donor the page shows.
    effect(() => {
      const rows = this.rows();
      const sub = this.sub();
      untracked(() => {
        const families = new Set<string>();
        const warehouses = new Set<string>();
        for (const r of rows) {
          if (sub === 'units') {
            const u = r as LendableUnitSummary;
            if (u.warehouseId) warehouses.add(u.warehouseId);
            if (u.holder) families.add(u.holder.familyId);
          } else if (sub === 'lendings' || sub === 'history') {
            families.add((r as LendingSummary | ProductLendingHistoryRow).familyId);
          }
        }
        if (families.size) this.ref.resolveBeneficiaries([...families]);
        if (warehouses.size) this.ref.resolveWarehouses([...warehouses]);
      });
    });
    effect(() => {
      const donors = this.overview()?.donors ?? [];
      untracked(() =>
        this.ref.resolveSuppliers(donors.flatMap((d) => (d.supplierId ? [d.supplierId] : []))),
      );
    });
  }

  protected reload(): void {
    this.overviewRes.reload();
    this.list.reload();
  }

  protected setSub(v: string): void {
    this.sub.set(v as Sub);
  }

  protected readonly rowId = (row: Row): string => {
    switch (this.sub()) {
      case 'units':
        return (row as LendableUnitSummary).id;
      case 'lendings':
        return (row as LendingSummary).id;
      case 'history': {
        const h = row as ProductLendingHistoryRow;
        return `${h.lendingId}|${h.unitId}`;
      }
      default:
        return (row as LendingItemEvent).event.id;
    }
  };

  protected readonly cellText = (row: Row, key: string): string => {
    switch (this.sub()) {
      case 'units': {
        const u = row as LendableUnitSummary;
        const cells: Record<string, string> = {
          unitNumber: u.unitNumber,
          serial: u.serialNumber ?? '—',
          warehouse: u.warehouseId
            ? (this.ref.warehouses().get(u.warehouseId)?.nameAr ?? '—')
            : u.holder
              ? `لدى ${this.family(u.holder.familyId)}`
              : '—',
          condition: u.conditionAr,
          status: u.statusAr,
          timesLent: String(u.timesLent),
        };
        return cells[key] ?? '';
      }
      case 'lendings': {
        const l = row as LendingSummary;
        const cells: Record<string, string> = {
          number: l.number,
          family: this.family(l.familyId),
          lentOn: formatDateOnly(l.lentOn),
          due: l.periodType === 'Open' ? 'مفتوحة' : formatDateOnly(l.expectedReturnDate),
          units: `${l.openUnitCount} من ${l.unitCount}`,
          status: l.statusAr,
        };
        return cells[key] ?? '';
      }
      case 'history': {
        const h = row as ProductLendingHistoryRow;
        const cells: Record<string, string> = {
          unit: h.unitNumber,
          lending: h.lendingNumber,
          family: this.family(h.familyId),
          from: formatDateOnly(h.lentOn),
          to: formatDateOnly(h.returnedOn),
          days: String(h.days),
          outcome: h.outcomeAr ?? '—',
        };
        return cells[key] ?? '';
      }
      default: {
        const e = row as LendingItemEvent;
        const cells: Record<string, string> = {
          when: formatInstantCairo(e.event.occurredAtUtc),
          unit: e.unitNumber,
          event: e.event.eventTypeAr,
          doc: e.event.documentNumber ?? '—',
          note: e.event.note ?? '—',
        };
        return cells[key] ?? '';
      }
    }
  };

  protected open(row: Row): void {
    switch (this.sub()) {
      case 'units':
        void this.router.navigate(['/inventory/lending'], {
          queryParams: { tab: 'units', open: (row as LendableUnitSummary).id },
        });
        return;
      case 'lendings':
        void this.router.navigate(['/inventory/lending'], {
          queryParams: { tab: 'lendings', open: (row as LendingSummary).id },
        });
        return;
      case 'history':
        void this.router.navigate(['/inventory/lending'], {
          queryParams: { tab: 'lendings', open: (row as ProductLendingHistoryRow).lendingId },
        });
        return;
      default:
        void this.router.navigate(['/inventory/lending'], {
          queryParams: { tab: 'units', open: (row as LendingItemEvent).unitId },
        });
    }
  }

  protected family(id: string): string {
    const f = this.ref.beneficiaries().get(id);
    return f ? `${f.number} — ${f.fullNameAr}` : '—';
  }

  protected donor(id: string | null, nameAr: string | null): string {
    if (!id) return 'بلا متبرع';
    return nameAr ?? this.ref.suppliers().get(id)?.nameAr ?? '—';
  }

  protected statusText(byStatus: Readonly<Record<string, number>>): string {
    const labels: Record<string, string> = {
      Available: 'متاحة',
      OnLoan: 'معارة',
      UnderMaintenance: 'صيانة',
      PendingRetirement: 'بانتظار التكهين',
      Retired: 'مكهّنة',
    };
    const parts = Object.entries(byStatus)
      .filter(([, n]) => n > 0)
      .map(([s, n]) => `${labels[s] ?? s} ${n}`);
    return parts.length ? parts.join('، ') : '—';
  }
}
