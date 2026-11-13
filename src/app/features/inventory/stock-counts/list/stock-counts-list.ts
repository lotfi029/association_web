import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { formatDateOnly, isolate } from '@core/date/date';
import { number as formatNumber } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import type { StockCountPage, StockCountSummary } from '@data/inventory/models/stock-count.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsMenuButton, MenuItem } from '@ui/menu-button/menu-button';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented, SegmentOption } from '@ui/segmented/segmented';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { canCreateCount, stockCountStatusPill } from '../shared/stock-count-rules';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم', stackRole: 'main' },
  { key: 'reason', label: 'السبب', stackRole: 'wide' },
  { key: 'warehouse', label: 'المخزن', hideAt: 'phone' },
  { key: 'countDate', label: 'التاريخ' },
  { key: 'counted', label: 'المعدود / السطور', numeric: true, hideAt: 'tablet' },
  { key: 'totalDifference', label: 'صافي الفرق', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * INV2-S8 — «الجرد» (`/inventory/stock-counts`, plan §2.6): counts and opening balances. The kind segment (الكل / جرد /
 * رصيد افتتاحي), status, a number search and a date range narrow it; the header warehouse narrows it too (server scope
 * narrows it further). A row opens the count's page. «جرد جديد» opens `/inventory/stock-counts/new` (`?opening=1` for an
 * opening balance), gated like the create route (`Inventory.StockCounts.Create` or `Kitchen.Store.Operate`). An old
 * adjustment deep link (`?open=<id>`, D5 kept the id) opens that count; `?status=` presets the filter (dashboard links).
 */
@Component({
  selector: 'app-stock-counts-list-page',
  imports: [AmsCard, AmsEmpty, AmsField, AmsDateRange, AmsMenuButton, AmsPagedTable, AmsPill, AmsSegmented, AmsCellTemplateDirective],
  templateUrl: './stock-counts-list.html',
  styleUrl: './stock-counts-list.scss',
})
export class StockCountsListPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  protected readonly scope = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly statusPill = stockCountStatusPill;

  private readonly initial = this.route.snapshot.queryParamMap;
  protected readonly kind = signal<string>(this.initial.get('kind') === 'opening' ? 'opening' : this.initial.get('kind') === 'count' ? 'count' : '');
  protected readonly status = signal<string>(['Draft', 'Submitted', 'Cancelled'].includes(this.initial.get('status') ?? '') ? this.initial.get('status')! : '');
  protected readonly search = signal('');
  private readonly searchApplied = signal('');
  protected readonly from = signal('');
  protected readonly to = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly kindSegments: readonly SegmentOption[] = [
    { value: '', label: 'الكل' },
    { value: 'count', label: 'جرد' },
    { value: 'opening', label: 'رصيد افتتاحي' },
  ];
  protected readonly statusOptions: readonly FieldOption[] = enumOptions('stockCountStatus');

  private readonly filters = computed(() => ({
    kind: this.kind(),
    status: this.status(),
    q: this.searchApplied(),
    from: this.from(),
    to: this.to(),
    warehouseId: this.scope.selectedWarehouseId(),
  }));

  protected readonly paging = new PagingQuery(() => this.filters(), {
    firstPage: 1,
    ready: () => this.scope.warehouseScopeLoaded(),
    total: (): number => this.total(),
  });

  protected readonly counts = safeHttpResource<StockCountPage>(() => {
    if (!this.scope.warehouseScopeLoaded()) return undefined;
    const f = this.filters();
    const params: Record<string, string> = { ...this.paging.params() };
    if (f.warehouseId) params['warehouseId'] = f.warehouseId;
    if (f.status) params['status'] = f.status;
    if (f.kind) params['isOpening'] = f.kind === 'opening' ? 'true' : 'false';
    if (f.q) params['q'] = f.q;
    if (f.from) params['fromDate'] = f.from;
    if (f.to) params['toDate'] = f.to;
    return { url: '/api/inventory/stock-counts', params };
  });
  protected readonly items = computed(() => (this.counts.hasValue() ? this.counts.value().items : []));
  protected readonly total = computed(() => (this.counts.hasValue() ? this.counts.value().totalCount : 0));

  protected readonly newItems = computed<readonly MenuItem[]>(() => {
    if (!canCreateCount((p) => this.permissions.has(p))) return [];
    const path = '/inventory/stock-counts/new';
    return [
      { id: 'count', label: 'جرد جديد', detail: 'عدّ الأرصدة ومطابقتها', path, query: null },
      { id: 'opening', label: 'رصيد افتتاحي', detail: 'إدخال أرصدة مخزن لأول مرة', path, query: { opening: '1' } },
    ];
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    });
    const open = this.initial.get('open');
    if (open && GUID.test(open)) void this.router.navigate(['/inventory/stock-counts', open], { replaceUrl: true });
    else if (this.initial.get('new') === '1') {
      void this.router.navigate(['/inventory/stock-counts/new'], { queryParams: this.initial.get('opening') === '1' ? { opening: '1' } : {}, replaceUrl: true });
    }
    effect(() => {
      const ids = [...new Set(this.items().map((c) => c.warehouseId))];
      if (ids.length) untracked(() => this.reference.resolveWarehouses(ids));
    });
  }

  protected onSearch(value: string): void {
    this.search.set(value);
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.searchApplied.set(value.trim()), 300);
  }

  protected readonly rowId = (row: StockCountSummary) => row.id;

  protected readonly cellText = (row: StockCountSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'reason':
        return enumLabel('countReason', row.reason);
      case 'warehouse':
        return this.reference.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'countDate':
        return formatDateOnly(row.countDate);
      case 'counted':
        return `${formatNumber(row.countedLines)} / ${formatNumber(row.lineCount)}`;
      case 'totalDifference':
        // A signed number: isolated LTR so the minus stays on its left in an RTL cell (Z review).
        return isolate(formatNumber(row.totalDifference));
      case 'status':
        return stockCountStatusPill(row.status).label;
      default:
        return '';
    }
  };

  protected open(row: StockCountSummary): void {
    void this.router.navigate(['/inventory/stock-counts', row.id]);
  }
}
