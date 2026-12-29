import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { debounceTime } from 'rxjs';
import { number } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { listParam } from '@core/router/list-param';
import { openOnNewParam } from '@core/router/new-param';
import type { ItemSummary } from '@data/inventory/models/item.model';
import type { LowStockRow, StockBalanceReport, StockBalanceRow } from '@data/inventory/models/stock-report.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { countAr } from '@util/date';
import { checkedOf } from '@util/dom';
import { safeHttpResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { ItemBuy, itemBuying } from '../item-buy';
import { ItemForm } from '../edit/item-form';
import { ITEM_LISTS, type ItemListFilters, type ItemListKey, itemListParams } from '../item-rules';
import { balanceText, shortagesByItem, shortageText } from '../item-shortage';
import { ItemWindow } from '../window/item-window';

const LISTS: Readonly<Record<ItemListKey, { readonly label: string; readonly empty: string }>> = {
  all: { label: 'كل الأصناف', empty: 'لا توجد أصناف بعد.' },
  low: { label: 'تحت حد الطلب', empty: 'لا يوجد صنف تحت حد الطلب.' },
  lend: { label: 'أصناف العهدة', empty: 'لا توجد أصناف عهدة.' },
  off: { label: 'موقوفة', empty: 'لا يوجد صنف موقوف.' },
};

const KINDS: readonly FieldOption[] = [
  { value: 'templates', label: 'أصناف لها متغيرات' },
  { value: 'plain', label: 'أصناف بلا متغيرات' },
];

/** More rows than a page of items can have (an item whose variants are kept in several units has one for each). */
const ALL_ROWS = 500;

/**
 * «الأصناف» (association_docs#235): one row for each item, an item with variants too, with its balance and what it needs. The ready lists
 * are in the address (`?list=low`), and a row opens the item's window (`?open=<id>&section=<tab>`). The balances and what is under
 * «حد الطلب» are one read each for the rows on screen, only for who may see balances.
 */
@Component({
  selector: 'app-items-list',
  imports: [
    AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsOpener, AmsPageFrame, AmsPager, AmsPill, AmsTable, ItemBuy, ItemForm, ItemWindow,
    NgTemplateOutlet,
  ],
  template: `
    <ams-page-frame>
      <ams-list-frame
        heading="الأصناف"
        testId="items"
        searchLabel="بحث"
        searchPlaceholder="ابحث باسم الصنف أو كوده"
        [searchMax]="100"
        [search]="search()"
        [hasFilters]="true"
        [filtersChosen]="(groupId() ? 1 : 0) + (kind() ? 1 : 0)"
        [lists]="lists()"
        [loading]="itemsRes.isLoading() || !paging.sizeReady()"
        [failed]="!!itemsRes.error()"
        [rowCount]="items().length"
        errorMessage="تعذّر تحميل الأصناف."
        [emptyTitle]="empty()"
        [canShowAll]="narrowed()"
        (allShown)="showAll()"
        (filtersOpened)="filtersOpen.set(true)"
        (searchTyped)="search.set($event)"
        (listPicked)="list.set($event)"
        (retried)="itemsRes.reload()"
        (fitRows)="paging.fitTo($event)"
      >
        @if (canCreate()) {
          <ams-button listCreate variant="primary" data-testid="item-new" (click)="createOpen.set(true)">صنف جديد</ams-button>
        }
        <ng-template #variants let-row>
          @if (row.variantCount) {
            <span class="ams-row__sub"><ams-opener [testId]="'item-variants-' + row.code" (click)="openVariants(row.id)">{{ variantsText(row.variantCount) }}</ams-opener></span>
          }
        </ng-template>
        <ams-table label="الأصناف" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns()" [rows]="items()" [rowId]="rowId" [cellText]="cellText" (rowClicked)="drawer.open($event.id)">
          <ng-template amsCellTemplate="name" let-row>
            <strong class="ams-row__name" [title]="row.nameAr">{{ row.nameAr }}</strong>
            <span class="ams-row__sub"><bdi dir="ltr">{{ row.code }}</bdi>{{ row.isLendable ? ' · صنف عهدة' : '' }}</span>
          </ng-template>
          <ng-template amsCellTemplate="balance" let-row>
            <span class="ams-cell">{{ cellText(row, 'balance') }}</span>
            <ng-container [ngTemplateOutlet]="variants" [ngTemplateOutletContext]="{ $implicit: row }" />
          </ng-template>
          <ng-template amsCellTemplate="unit" let-row>
            <span class="ams-cell">{{ cellText(row, 'unit') }}</span>
            <ng-container [ngTemplateOutlet]="variants" [ngTemplateOutletContext]="{ $implicit: row }" />
          </ng-template>
          <ng-template amsCellTemplate="need" let-row>
            @if (!row.isActive) {
              <ams-pill variant="archived">موقوف</ams-pill>
            } @else {
              <span class="ams-cell">{{ needOf(row) }}</span>
            }
          </ng-template>
          <ng-template amsCellTemplate="action" let-row>
            @if (buyableOf(row).length) {
              <ams-button [attr.data-testid]="'item-buy-' + row.code" (click)="buying.set(buyableOf(row))">شراء</ams-button>
            }
          </ng-template>
        </ams-table>
        <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="total()" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
      </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="items-filters">
      <div class="filters">
        <ams-field label="القسم" kind="select" [optional]="true" emptyLabel="كل الأقسام" [options]="reference.categoryOptions()" [value]="groupId()" (valueChange)="groupId.set($event ?? '')" />
        @if (groupId()) {
          <label class="check">
            <input type="checkbox" [checked]="includeSubgroups()" (change)="includeSubgroups.set(checkedOf($event))" />
            يشمل الأقسام الفرعية
          </label>
        }
        <ams-field label="المتغيرات" kind="select" [optional]="true" emptyLabel="الكل" [options]="kinds" [value]="kind()" (valueChange)="setKind($event)" />
      </div>
    </ams-dialog>
    <app-item-form [(open)]="createOpen" (created)="onCreated($event)" />
    <app-item-window [itemId]="drawer.id()" (closed)="showWindow(null)" (changed)="reread()" (otherAsked)="showWindow($event)" />
    <app-item-buy [rows]="buying()" [stores]="orders.stores()" (closed)="bought()" />
  `,
  styles: `
    .filters {
      display: grid;
      gap: var(--s3);
    }
    .check {
      display: flex;
      align-items: center;
      gap: var(--s2);
      min-height: var(--ctl-h-touch);
      cursor: pointer;
    }
  `,
})
export class ItemsListPage {
  private readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly start = this.route.snapshot.queryParamMap;
  protected readonly drawer = drawerParam();
  protected readonly checkedOf = checkedOf;
  protected readonly kinds = KINDS;
  protected readonly canCreate = computed(() => this.permissions.has(InventoryPermissions.Products.Create));

  private readonly canSeeBalance = computed(() => this.permissions.hasAny([InventoryPermissions.Reports.View, InventoryPermissions.Stock.View]));
  /** Which items run low is a fact of the stock: only for who may read the balances. */
  private readonly offered = computed(() => ITEM_LISTS.filter((key) => key !== 'low' || this.canSeeBalance()));
  protected readonly list = listParam<ItemListKey>(ITEM_LISTS, 'all');
  /** The list on screen: an address may name one the person is not offered. */
  private readonly shownList = computed<ItemListKey>(() => (this.offered().includes(this.list()) ? this.list() : 'all'));
  protected readonly search = signal((this.start.get('q') ?? '').trim());
  private readonly searched = signal(this.search());

  protected readonly groupId = signal(this.start.get('group') ?? '');
  protected readonly includeSubgroups = signal(true);
  protected readonly kind = signal<ItemListFilters['kind']>('');
  protected readonly filtersOpen = signal(false);
  protected readonly narrowed = computed(() => !!(this.searched() || this.groupId() || this.kind()));

  private readonly filters = computed<ItemListFilters>(() => ({ search: this.searched(), groupId: this.groupId(), includeSubgroups: this.includeSubgroups(), kind: this.kind() }));
  protected readonly paging = new PagingQuery(() => [this.shownList(), this.filters()], { total: (): number => this.total(), fit: true });
  protected readonly itemsRes = safeHttpResource<readonly ItemSummary[]>(() =>
    this.paging.sizeReady() ? { url: '/api/inventory/items', params: { ...itemListParams(this.shownList(), this.filters()), ...this.paging.params() } } : undefined,
  );
  protected readonly items = computed(() => this.itemsRes.value() ?? []);
  protected readonly total = computed(() => totalCount(this.itemsRes.headers(), this.items().length));

  // ─── the balance of the rows on screen, and what is under «حد الطلب»: one read of each for the page ───────────────────────────
  private readonly shownIds = computed(() => this.items().map((i) => i.id));
  private readonly balancesRes = safeHttpResource<StockBalanceReport>(() =>
    this.canSeeBalance() && this.shownIds().length
      ? { url: '/api/inventory/reports/stock-balance', params: { itemIds: this.shownIds(), groupBy: 'template', page: 0, pageSize: ALL_ROWS } }
      : undefined,
  );
  private readonly balances = computed(() => {
    const report = this.balancesRes.value();
    if (!report) return null;
    const out = new Map<string, StockBalanceRow[]>();
    for (const r of report.rows) out.set(r.id, [...(out.get(r.id) ?? []), r]);
    return out;
  });
  private readonly shortagesRes = safeHttpResource<readonly LowStockRow[]>(() =>
    this.canSeeBalance() && this.shownIds().length
      ? { url: '/api/inventory/reports/low-stock', params: { itemIds: this.shownIds(), page: 0, pageSize: ALL_ROWS } }
      : undefined,
  );
  private readonly shortages = computed(() => shortagesByItem(this.shortagesRes.value() ?? []));
  protected readonly orders = itemBuying(() => this.shortagesRes.value() ?? []);
  /** The shortages whose order is being written; null = none. */
  protected readonly buying = signal<readonly LowStockRow[] | null>(null);

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'name', label: 'الصنف', stackRole: 'main', rowHeader: true },
    { key: 'group', label: 'القسم', drops: 1 },
    ...(this.canSeeBalance()
      ? [
          { key: 'balance', label: 'الرصيد' },
          { key: 'need', label: 'يحتاج إلى' },
          ...(this.orders.stores().size ? [{ key: 'action', label: 'الإجراء', stackRole: 'action' as const }] : []),
        ]
      : [
          { key: 'unit', label: 'وحدة المخزون' },
          { key: 'status', label: 'الحالة' },
        ]),
  ]);

  private readonly counts = Object.fromEntries(ITEM_LISTS.map((key) => [key, this.countOf(key)])) as Record<ItemListKey, ReturnType<ItemsListPage['countOf']>>;
  protected readonly lists = computed<readonly ReadyList<ItemListKey>[]>(() =>
    this.offered().map((key) => ({ key, label: LISTS[key].label, on: key === this.shownList(), count: this.counts[key].hasValue() ? totalCount(this.counts[key].headers(), 0) : null })),
  );
  protected readonly empty = computed(() => (this.narrowed() ? 'لا يوجد صنف بهذا البحث.' : LISTS[this.shownList()].empty));

  constructor() {
    toObservable(this.search)
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe((text) => this.searched.set(text.trim()));
    this.setKind(this.start.get('kind'));
    openOnNewParam(() => this.canCreate(), () => true, () => this.createOpen.set(true));
    // The address of an item's variants before association_docs#235.
    const template = this.start.get('template');
    if (template) this.openVariants(template);
  }

  protected setKind(value: string | null): void {
    this.kind.set(value === 'templates' || value === 'plain' ? value : '');
  }
  protected showAll(): void {
    this.search.set('');
    this.searched.set('');
    this.groupId.set('');
    this.kind.set('');
  }

  // ─── the item's window and «صنف جديد» ────────────────────────────────────────────────────────────────────────────────
  protected readonly createOpen = signal(false);
  protected onCreated(made: { readonly id: string; readonly hasVariants: boolean }): void {
    this.reread();
    this.showWindow(made.id, made.hasVariants ? 'variants' : null);
  }
  /** Another item, or none: the tab and the page of its movements leave the address with the one before. */
  protected showWindow(id: string | null, section: string | null = null): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { open: id, section, template: null, mPage: null, mPageSize: null, lPage: null, lPageSize: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
  protected openVariants(id: string): void {
    this.showWindow(id, 'variants');
  }
  protected variantsText(n: number): string {
    return `في ${countAr(n, 'متغير واحد', 'متغيرين', 'متغيرات', 'متغيرًا')}`;
  }
  /** Something was done to an item: the rows, their figures and the counts may have changed. */
  protected reread(): void {
    this.itemsRes.reload();
    this.balancesRes.reload();
    this.shortagesRes.reload();
    for (const count of Object.values(this.counts)) count.reload();
  }

  /** How many rows a ready list has with the search and the filters: one row is asked for, the header says how many there are. */
  private countOf(key: ItemListKey) {
    return safeHttpResource<readonly ItemSummary[]>(() =>
      this.offered().includes(key) ? { url: '/api/inventory/items', params: { ...itemListParams(key, this.filters()), page: 0, pageSize: 1 } } : undefined,
    );
  }

  protected readonly rowId = (row: ItemSummary): string => row.id;
  protected readonly cellText = (row: ItemSummary, key: string): string => {
    switch (key) {
      case 'group':
        return this.reference.categoryPath(row.itemGroupId);
      case 'balance':
        return this.balanceOf(row);
      case 'unit':
        return this.unitOf(row);
      case 'status':
        return row.isActive ? 'نشط' : 'موقوف';
      default:
        return '';
    }
  };

  private unitOf(row: ItemSummary): string {
    return this.reference.units().get(row.stockUomId)?.nameAr ?? '—';
  }
  /** An item that never moved is not in the report: its balance is 0. «—» only while the report is not here. */
  private balanceOf(row: ItemSummary): string {
    const all = this.balances();
    return all ? balanceText(all.get(row.id) ?? [], this.unitOf(row), number) : '—';
  }
  protected needOf(row: ItemSummary): string {
    return shortageText(this.shortages().get(row.id) ?? [], number);
  }
  protected buyableOf(row: ItemSummary): readonly LowStockRow[] {
    return row.isActive ? this.orders.buyable(this.shortages().get(row.id) ?? []) : [];
  }

  /** The window of the order is gone: what is on order may have changed. */
  protected bought(): void {
    this.buying.set(null);
    this.shortagesRes.reload();
  }
}
