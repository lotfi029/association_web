import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { formatDateOnly, monthStartCairo, todayCairo } from '@core/date/date';
import { number as formatNumber } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import type { StockEntryPage, StockEntryPurpose, StockEntrySummary } from '@data/inventory/models/stock-entry.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsKpiRow, KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsMenuButton, MenuItem } from '@ui/menu-button/menu-button';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented, SegmentOption } from '@ui/segmented/segmented';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { PURPOSES_BY_TYPE, STOCK_ENTRY_TYPES, canCreatePurpose, isStockEntryType, stockEntryStatusPill, typeTone } from '../shared/stock-entry-rules';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم', stackRole: 'main' },
  { key: 'type', label: 'النوع' },
  { key: 'party', label: 'الجهة', stackRole: 'wide' },
  { key: 'warehouse', label: 'المخزن', hideAt: 'phone' },
  { key: 'postingDate', label: 'التاريخ' },
  { key: 'lineCount', label: 'السطور', numeric: true, hideAt: 'tablet' },
  { key: 'totalQuantity', label: 'إجمالي الكمية', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

const BASE = '/api/inventory/stock-entries';

/** One count read: the whole filter's `totalCount` at page size 1. */
type CountRead = { readonly url: string; readonly params: Record<string, string> } | undefined;

/**
 * INV2-S7 — «حركات المخزون» (`/inventory/stock-entries`, prototype `listPage`): the one list of every receipt, issue and
 * transfer. The type segment carries the API's per-type counts of the whole filter; status, purpose, a party/number
 * search and a date range narrow it; the header warehouse narrows it too (server scope narrows it further). Four
 * metrics over the same warehouse. A row opens the entry's page; «حركة جديدة» opens the full-page form
 * (`/inventory/stock-entries/new?type=…`), and a header action's `?new=1&type=&purpose=` lands there too.
 */
@Component({
  selector: 'app-stock-entries-list-page',
  imports: [AmsCard, AmsEmpty, AmsField, AmsDateRange, AmsKpiRow, AmsMenuButton, AmsPagedTable, AmsPill, AmsSegmented, AmsCellTemplateDirective],
  templateUrl: './stock-entries-list.html',
  styleUrl: './stock-entries-list.scss',
})
export class StockEntriesListPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly statusPill = stockEntryStatusPill;
  protected readonly typeTone = typeTone;

  // ─── filters ───
  protected readonly type = signal<string>('');
  protected readonly status = signal<string>('');
  protected readonly purpose = signal<string>('');
  protected readonly search = signal<string>('');
  private readonly searchApplied = signal<string>('');
  protected readonly from = signal<string>('');
  protected readonly to = signal<string>('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly filters = computed(() => ({
    type: this.type(),
    status: this.status(),
    purpose: this.purpose(),
    q: this.searchApplied(),
    from: this.from(),
    to: this.to(),
    warehouseId: this.scopeStore.selectedWarehouseId(),
  }));

  protected readonly paging = new PagingQuery(() => this.filters(), {
    firstPage: 1,
    ready: () => this.scopeStore.warehouseScopeLoaded(),
    total: (): number => this.total(),
  });

  private baseParams(): Record<string, string> {
    const f = this.filters();
    const p: Record<string, string> = {};
    if (f.warehouseId) p['warehouseId'] = f.warehouseId;
    if (f.from) p['fromDate'] = f.from;
    if (f.to) p['toDate'] = f.to;
    return p;
  }

  protected readonly entries = httpResource<StockEntryPage>(() => {
    if (!this.scopeStore.warehouseScopeLoaded()) return undefined;
    const f = this.filters();
    const params: Record<string, string> = { ...this.baseParams(), ...this.paging.params() };
    if (f.type) params['type'] = f.type;
    if (f.status) params['status'] = f.status;
    if (f.purpose) params['purpose'] = f.purpose;
    if (f.q) params['q'] = f.q;
    return { url: BASE, params };
  });
  protected readonly items = computed(() => this.entries.value()?.items ?? []);
  protected readonly total = computed(() => this.entries.value()?.totalCount ?? 0);

  /** The type segment: «الكل» and the three types, each with the API's count of the filter (type itself left out). */
  private readonly counts = httpResource<StockEntryPage>(() => {
    if (!this.scopeStore.warehouseScopeLoaded()) return undefined;
    const f = this.filters();
    const params: Record<string, string> = { ...this.baseParams(), page: '1', pageSize: '1' };
    if (f.status) params['status'] = f.status;
    if (f.purpose) params['purpose'] = f.purpose;
    if (f.q) params['q'] = f.q;
    return { url: BASE, params };
  });
  protected readonly typeSegments = computed<readonly SegmentOption[]>(() => {
    const byType = this.counts.value()?.countsByType;
    const n = (key: string): number | null => (byType ? (byType[key] ?? 0) : null);
    const all = byType ? STOCK_ENTRY_TYPES.reduce((sum, t) => sum + (byType[t] ?? 0), 0) : null;
    return [{ value: '', label: 'الكل', count: all }, ...STOCK_ENTRY_TYPES.map((t) => ({ value: t, label: enumLabel('stockEntryType', t), count: n(t) }))];
  });

  protected readonly statusOptions: readonly FieldOption[] = enumOptions('stockEntryStatus');
  protected readonly purposeOptions = computed<readonly FieldOption[]>(() => {
    const type = this.type();
    const purposes: readonly StockEntryPurpose[] = isStockEntryType(type)
      ? [...PURPOSES_BY_TYPE[type], ...(type === 'Receipt' ? (['KitchenReturn'] as const) : [])]
      : STOCK_ENTRY_TYPES.flatMap((t) => [...PURPOSES_BY_TYPE[t], ...(t === 'Receipt' ? (['KitchenReturn'] as const) : [])]);
    return purposes.map((p) => ({ value: p, label: enumLabel('stockEntryPurpose', p) }));
  });

  // ─── metrics (prototype: this month, open drafts, transfers in transit, beneficiaries served this month) ───
  private countRead(extra: Record<string, string>): CountRead {
    if (!this.scopeStore.warehouseScopeLoaded()) return undefined;
    const warehouseId = this.scopeStore.selectedWarehouseId();
    return { url: BASE, params: { ...(warehouseId ? { warehouseId } : {}), page: '1', pageSize: '1', ...extra } };
  }
  private readonly monthCount = httpResource<StockEntryPage>(() => this.countRead({ fromDate: monthStartCairo(), toDate: todayCairo() }));
  private readonly draftCount = httpResource<StockEntryPage>(() => this.countRead({ status: 'Draft' }));
  private readonly transitCount = httpResource<StockEntryPage>(() => this.countRead({ status: 'InTransit' }));
  /** Families served this month: the distinct families of this month's submitted Family issues (first 200). */
  private readonly familyIssues = httpResource<StockEntryPage>(() =>
    this.countRead({ type: 'Issue', purpose: 'Family', status: 'Submitted', fromDate: monthStartCairo(), toDate: todayCairo(), pageSize: '200' }),
  );
  protected readonly metrics = computed<readonly KpiItem[]>(() => {
    const total = (r: { value(): StockEntryPage | undefined }) => (r.value() ? formatNumber(r.value()!.totalCount) : '—');
    const families = this.familyIssues.value();
    // Counted from the first 200 issues; more than that reads «n+» rather than an undercount.
    const distinct = families ? new Set(families.items.map((e) => e.familyId).filter((id) => !!id)).size : 0;
    const served = families ? `${formatNumber(distinct)}${families.totalCount > families.items.length ? '+' : ''}` : '—';
    return [
      { key: 'month', label: 'حركات هذا الشهر', value: total(this.monthCount) },
      { key: 'drafts', label: 'مسودات مفتوحة', value: total(this.draftCount), tone: (this.draftCount.value()?.totalCount ?? 0) > 0 ? 'warn' : null },
      { key: 'transit', label: 'تحويلات في الطريق', value: total(this.transitCount), tone: (this.transitCount.value()?.totalCount ?? 0) > 0 ? 'warn' : null },
      { key: 'families', label: 'مستفيدون استلموا هذا الشهر', value: served },
    ];
  });

  // ─── «حركة جديدة» ───
  private readonly has = (p: string) => this.permissions.has(p);
  protected readonly newItems = computed<readonly MenuItem[]>(() => {
    const path = '/inventory/stock-entries/new';
    const items: MenuItem[] = [];
    const canType = (t: (typeof STOCK_ENTRY_TYPES)[number]) => PURPOSES_BY_TYPE[t].some((p) => canCreatePurpose(p, this.has));
    if (canType('Receipt')) items.push({ id: 'receipt', label: 'وارد', detail: 'تبرع، شراء، مرتجع', path, query: { type: 'Receipt' } });
    if (canType('Issue')) items.push({ id: 'issue', label: 'منصرف', detail: 'مستفيد، مطبخ، مورد، تالف', path, query: { type: 'Issue' } });
    if (canType('Transfer')) items.push({ id: 'transfer', label: 'تحويل', detail: 'نقل بين مخزنين', path, query: { type: 'Transfer' } });
    if (canCreatePurpose('Family', this.has)) {
      items.push({ id: 'issue-family', label: 'صرف لمستفيد', detail: 'اختصار يفتح المنصرف جاهزًا', path, query: { type: 'Issue', purpose: 'Family' } });
    }
    if (canCreatePurpose('Kitchen', this.has)) {
      items.push({ id: 'issue-kitchen', label: 'صرف لمطبخ', detail: 'اختصار يفتح المنصرف جاهزًا', path, query: { type: 'Issue', purpose: 'Kitchen' } });
    }
    return items;
  });

  constructor() {
    // A header action (`?new=1&type=&purpose=`, IA `actions`) opens the form page.
    const query = this.route.snapshot.queryParamMap;
    if (query.get('new') === '1') {
      const queryParams: Record<string, string> = {};
      for (const key of ['type', 'purpose', 'familyId', 'kitchenId', 'requestId', 'sourceEntryId', 'purchaseOrderId', 'warehouseId']) {
        const value = query.get(key);
        if (value) queryParams[key] = value;
      }
      void this.router.navigate(['/inventory/stock-entries/new'], { queryParams, replaceUrl: true });
    }
    // A purpose left over from another type is dropped.
    effect(() => {
      const options = this.purposeOptions();
      const current = untracked(() => this.purpose());
      if (current && !options.some((o) => o.value === current)) untracked(() => this.purpose.set(''));
    });
    // R1: the warehouse names of the page.
    effect(() => {
      const ids = this.items().flatMap((e) => [e.sourceWarehouseId, e.targetWarehouseId]).filter((id): id is string => !!id);
      if (ids.length) untracked(() => this.referenceStore.resolveWarehouses([...new Set(ids)]));
    });
  }

  protected onSearch(value: string): void {
    this.search.set(value);
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.searchApplied.set(value.trim()), 300);
  }

  protected readonly rowId = (row: StockEntrySummary) => row.id;

  private warehouseName(id: string | null): string {
    return id ? (this.referenceStore.warehouses().get(id)?.nameAr ?? '—') : '—';
  }

  protected partyText(row: StockEntrySummary): string {
    if (row.entryType === 'Transfer') return `${this.warehouseName(row.sourceWarehouseId)} ← ${this.warehouseName(row.targetWarehouseId)}`;
    if (row.partyNameAr) return row.partyNameAr;
    return row.purpose === 'InternalUse' || row.purpose === 'Loss' ? enumLabel('stockEntryPurpose', row.purpose) : '—';
  }

  protected readonly cellText = (row: StockEntrySummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'type':
        return `${enumLabel('stockEntryType', row.entryType)} · ${enumLabel('stockEntryPurpose', row.purpose)}`;
      case 'party':
        return this.partyText(row);
      case 'warehouse':
        return this.warehouseName(row.entryType === 'Receipt' ? row.targetWarehouseId : row.sourceWarehouseId);
      case 'postingDate':
        return formatDateOnly(row.postingDate);
      case 'lineCount':
        return formatNumber(row.lineCount);
      case 'totalQuantity':
        return formatNumber(row.totalQuantity);
      case 'status':
        return stockEntryStatusPill(row.status).label;
      default:
        return '';
    }
  };

  protected typeLabel(row: StockEntrySummary): string {
    return enumLabel('stockEntryType', row.entryType);
  }

  protected purposeLabel(row: StockEntrySummary): string {
    return enumLabel('stockEntryPurpose', row.purpose);
  }

  protected open(row: StockEntrySummary): void {
    void this.router.navigate(['/inventory/stock-entries', row.id]);
  }
}
