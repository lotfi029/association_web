import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { money, number as formatNumber } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import type { ItemSummary } from '@data/inventory/models/item.model';
import type { StockBalanceReport, StockBalanceRow } from '@data/inventory/models/stock-report.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented, SegmentOption } from '@ui/segmented/segmented';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { safeHttpResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { ItemCreateDialog } from '../item-create-dialog';
import { ITEM_KIND_LABELS, itemListParams } from '../item-rules';
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';

/**
 * INV3-W3: «الأصناف» (`/api/inventory/items`, 0-based pages + `X-Total-Count`). A search, an item group (sub-groups on
 * by default), the kind segment «الكل / القوالب ومتغيراتها / أصناف عادية» and «غير النشطة». A template row narrows the
 * list to its variants (`?template=`, shown as a removable chip). Balance and value come from one AF-10
 * `stock-balance?itemIds=` read per page and show only with `Reports.View` or `Stock.View` (no 403 otherwise). A row
 * opens the item page; «صنف جديد» (and `?new=1`) opens the one item window.
 */
@Component({
  selector: 'app-items-list',
  imports: [AmsPhoneFilters, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPagedTable, AmsPill, AmsSegmented, AmsCellTemplateDirective, ItemCreateDialog],
  templateUrl: './items-list.html',
  styleUrl: './items-list.scss',
})
export class ItemsListPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);
  protected readonly P = InventoryPermissions;

  private readonly initial = this.route.snapshot.queryParamMap;
  protected readonly search = signal((this.initial.get('q') ?? '').trim());
  private readonly searchApplied = signal(this.search());
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly groupId = signal(this.initial.get('group') ?? '');
  protected readonly includeSubgroups = signal(true);
  protected readonly kind = signal<'all' | 'templates' | 'plain'>((this.initial.get('kind') as 'all' | 'templates' | 'plain') || 'all');
  protected readonly includeInactive = signal(false);
  protected readonly templateId = signal(this.initial.get('template') ?? '');

  protected readonly kindOptions: readonly SegmentOption[] = [
    { value: 'all', label: 'الكل' },
    { value: 'templates', label: 'القوالب ومتغيراتها' },
    { value: 'plain', label: 'أصناف عادية' },
  ];
  protected readonly groupOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'كل الأقسام' }, ...this.reference.categoryOptions()]);

  private readonly filters = computed(() => ({
    search: this.searchApplied(),
    groupId: this.groupId(),
    includeSubgroups: this.includeSubgroups(),
    kind: this.kind(),
    includeInactive: this.includeInactive(),
    templateId: this.templateId(),
  }));
  protected readonly paging = new PagingQuery(() => this.filters(), { firstPage: 0, total: (): number => this.total() });

  protected readonly itemsRes = safeHttpResource<readonly ItemSummary[]>(() => ({
    url: '/api/inventory/items',
    params: { ...itemListParams(this.filters()), ...this.paging.params() },
  }));
  protected readonly items = computed(() => this.itemsRes.value() ?? []);
  protected readonly total = computed(() => totalCount(this.itemsRes.headers(), this.items().length));

  /** AF-7/AF-10: the balance columns read `stock-balance`, which needs `Reports.View` or `Stock.View`. */
  protected readonly canSeeBalance = computed(() => this.permissions.hasAny([this.P.Reports.View, this.P.Stock.View]));
  /** A list of variants groups per item; any other list per template (a template row sums its variants). */
  private readonly balanceRes = safeHttpResource<StockBalanceReport>(() => {
    const ids = this.items().map((i) => i.id);
    if (!this.canSeeBalance() || ids.length === 0) return undefined;
    return {
      url: '/api/inventory/reports/stock-balance',
      params: { itemIds: ids, groupBy: this.templateId() ? 'item' : 'template', pageSize: 200, page: 0 },
    };
  });
  /** INV3-UA (U11): a unit-attribute template has one balance row per unit - the cell lists them, never one summed qty. */
  private readonly balances = computed(() => {
    const out = new Map<string, StockBalanceRow[]>();
    for (const r of this.balanceRes.value()?.rows ?? []) out.set(r.id, [...(out.get(r.id) ?? []), r]);
    return out;
  });

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'code', label: 'الرمز' },
    { key: 'nameAr', label: 'الاسم' },
    { key: 'kind', label: 'النوع' },
    { key: 'group', label: 'القسم' },
    { key: 'uom', label: 'وحدة المخزون' },
    ...(this.canSeeBalance()
      ? [
          { key: 'qty', label: 'الرصيد', numeric: true },
          { key: 'value', label: 'القيمة', numeric: true },
        ]
      : []),
    { key: 'isActive', label: 'الحالة' },
  ]);

  protected readonly templateName = computed(() => {
    const id = this.templateId();
    if (!id) return null;
    this.reference.resolveItems([id]);
    return this.reference.items().get(id)?.nameAr ?? '—';
  });

  protected readonly createOpen = signal(false);

  constructor() {
    openOnNewParam(
      () => this.permissions.has(this.P.Products.Create),
      () => true,
      () => this.createOpen.set(true),
    );
  }

  protected readonly rowId = (row: ItemSummary) => row.id;
  protected readonly cellText = (row: ItemSummary, key: string): string => {
    switch (key) {
      case 'code':
        return row.code;
      case 'nameAr':
        return row.nameAr;
      case 'kind':
        return ITEM_KIND_LABELS[row.kind];
      case 'group':
        return this.reference.categoryPath(row.itemGroupId);
      case 'uom':
        return this.reference.units().get(row.stockUomId)?.nameAr ?? '—';
      case 'qty': {
        const b = this.balances().get(row.id);
        if (!b) return '—';
        if (b.length === 1) return formatNumber(b[0].qty);
        return b.map((r) => `${formatNumber(r.qty)} ${r.stockUomNameAr ?? ''}`.trim()).join(' · ');
      }
      case 'value': {
        const b = this.balances().get(row.id);
        return b ? money(b.reduce((sum, r) => sum + r.value, 0)) : '—';
      }
      case 'isActive':
        return row.isActive ? 'نشط' : 'غير نشط';
      default:
        return '';
    }
  };

  protected kindText(row: ItemSummary): string {
    return ITEM_KIND_LABELS[row.kind];
  }

  protected onSearch(value: string): void {
    this.search.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.searchApplied.set(value.trim()), 300);
  }

  protected setKind(value: string): void {
    this.kind.set(value as 'all' | 'templates' | 'plain');
  }

  protected showVariants(row: ItemSummary, event: Event): void {
    event.stopPropagation();
    this.templateId.set(row.id);
  }

  protected open(row: ItemSummary): void {
    void this.router.navigate(['/inventory/items', row.id]);
  }

  protected onCreated(id: string): void {
    void this.router.navigate(['/inventory/items', id]);
  }

}
