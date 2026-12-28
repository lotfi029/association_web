import { Component, computed, effect, inject, signal } from '@angular/core';
import { money, number, qty } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { KitchenStoreItem } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { arabicIncludes } from '@util/arabic-normalize';
import { countAr } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { lineAddress } from '../lines/line-address';
import { KitchenLineWindow } from '../lines/line-window';
import { StoreItemWindow } from './store-item-window';
import { type ItemLeft, leftByItem, noneShared } from './store-left';

/** The keys are the values of `?part=`. */
type ListKey = 'all' | 'leftovers' | 'none-shared' | 'on-the-way';
const LISTS: readonly { readonly key: ListKey; readonly label: string; readonly empty: string }[] = [
  { key: 'all', label: 'الكل', empty: 'لا أصناف في المخزن.' },
  { key: 'leftovers', label: 'متبقٍ على بنود مغلقة', empty: 'لا مواد متبقية على بنود مغلقة.' },
  { key: 'none-shared', label: 'لا مشترك منها', empty: 'لكل صنف في المخزن كمية مشتركة.' },
  { key: 'on-the-way', label: 'في الطريق', empty: 'لا شيء في الطريق.' },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'item', label: 'الصنف', stackRole: 'main' },
  { key: 'qty', label: 'الرصيد' },
  { key: 'attributed', label: 'مخصص للبنود' },
  { key: 'shared', label: 'مشترك' },
  { key: 'inTransit', label: 'في الطريق' },
  { key: 'value', label: 'القيمة' },
  { key: 'action', label: 'الإجراء', stackRole: 'action' },
];

/**
 * «المخزن» (association_docs#96): what one kitchen warehouse holds, one row per item. A row opens the item in its window
 * (`?item=<id>`). What closed lines still hold is a ready list and a note on the item; its «إرجاع للمخزن» opens the line
 * (`?open=<id>`), or the item's window when more than one line holds it. It is read with `Kitchen.Production.View`: without it
 * the list, the notes and the buttons are not there. With more than one kitchen warehouse the page chooses (`?warehouse=<id>`,
 * none = the default); the choice is for who may read them. Money is null without `Kitchen.Costing.View`: «—».
 */
@Component({
  selector: 'app-kitchen-kitchen-store-tab',
  imports: [AmsButton, AmsCellTemplateDirective, AmsField, AmsListFrame, AmsLoadError, AmsPageFrame, AmsPager, AmsTable, KitchenLineWindow, StoreItemWindow],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="المخزن"
      testId="kitchen-store"
      searchLabel="بحث"
      searchPlaceholder="ابحث باسم الصنف"
      [search]="search()"
      [lists]="lists()"
      [loading]="loading()"
      [failed]="failed()"
      [rowCount]="page().rows.length"
      errorMessage="تعذّر تحميل المخزن."
      [emptyTitle]="empty()"
      (searchTyped)="search.set($event.trim())"
      (listPicked)="pick($event)"
      (retried)="retry()"
      (fitRows)="paging.fitTo($event)"
    >
      <span listSummary data-testid="store-summary">{{ store.hasValue() ? summary() : '—' }}</span>
      @if (unread(); as what) {
        <ams-load-error listSummary [compact]="true" [message]="what" (retried)="retry()" />
      }
      @if (warehouseOptions().length > 1) {
        <ams-field listActions kind="select" aria-label="مخزن المطبخ" [options]="warehouseOptions()" [value]="warehouseShown()" (valueChange)="chooseWarehouse($event)" data-testid="store-warehouse" />
      }
      <ams-table label="المخزن" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns" [rows]="page().rows" [rowId]="rowId" [cellText]="cellText" (rowClicked)="item.open($event.itemId)">
        <ng-template amsCellTemplate="item" let-row>
          <strong class="ams-row__name" [title]="row.itemNameAr ?? ''">{{ row.itemNameAr ?? '—' }}</strong>
          @let unit = unitOf(row.itemId);
          @let l = left().get(row.itemId);
          <span class="ams-row__sub">{{ unit }}@if (l) {@if (unit) { · }<span class="left">{{ leftText(l) }}</span>}</span>
        </ng-template>
        <ng-template amsCellTemplate="action" let-row>
          @if (canReturn() && left().get(row.itemId); as l) {
            <ams-button variant="secondary" [disabled]="leftovers.isLoading()" (click)="giveBack(row, l)" data-testid="store-return">إرجاع للمخزن</ams-button>
          }
        </ng-template>
      </ams-table>
      <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="page().totalCount" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
    </ams-list-frame>
    </ams-page-frame>

    <!-- One window at a time: the line takes the item's place, and closing it gives the item back. -->
    <app-kitchen-store-item-window
      [itemId]="lineId() ? null : item.id()"
      [item]="selected()"
      [unit]="unitOf(item.id())"
      [loading]="loading()"
      [warehouseId]="store.value()?.storeWarehouseId ?? null"
      [warehouseName]="store.value()?.storeNameAr ?? null"
      [left]="selectedLeft()"
      [canReturn]="canReturn()"
      (closed)="item.close()"
      (returned)="line.show($event)"
    />
    <app-kitchen-line-window [lineId]="lineId()" [tab]="line.tab()" [run]="line.run()" (tabChange)="line.moveTo($event)" (closed)="closeLine()" />
  `,
  styleUrl: '../shared/kitchen-records.scss',
  styles: `
    .left { color: var(--warning); font-weight: 500; }
  `,
})
export class KitchenStoreTab {
  private readonly api = inject(KitchenProductionApiService);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  protected readonly columns = COLUMNS;

  // ─── the warehouse ───
  /** The gate of `GET /api/kitchen/warehouses`: not the one of this tab. */
  private readonly seesWarehouses = computed(() =>
    this.permissions.hasAny([KitchenPermissions.Settings.View, KitchenPermissions.Production.Create, KitchenPermissions.Purchases.Manage]),
  );
  private readonly warehouses = safeRxResource({ params: () => this.seesWarehouses() || undefined, stream: () => this.api.kitchenWarehouses() });
  private readonly asked = drawerParam('warehouse');
  /** The warehouse the address names while it is the kitchen's (the API refuses another); null = the default, undefined = not known yet. */
  private readonly chosen = computed<string | null | undefined>(() => {
    const id = this.asked.id();
    if (!id || !this.seesWarehouses()) return null;
    if (!this.warehouses.value() && !this.warehouses.error()) return undefined;
    return this.warehouses.value()?.some((w) => w.warehouseId === id) ? id : null;
  });
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => (this.warehouses.value() ?? []).map((w) => ({ value: w.warehouseId, label: w.warehouseNameAr ?? '—' })));
  private readonly defaultWarehouse = computed(() => this.warehouses.value()?.find((w) => w.isDefault)?.warehouseId ?? '');
  protected readonly warehouseShown = computed(() => this.chosen() ?? this.defaultWarehouse());
  protected chooseWarehouse(id: string | null): void {
    if (!id || id === this.defaultWarehouse()) this.asked.close();
    else this.asked.open(id);
  }

  // ─── the reads ───
  protected readonly store = safeRxResource({
    params: () => {
      const warehouseId = this.chosen();
      return warehouseId === undefined ? undefined : { warehouseId };
    },
    stream: ({ params }) => this.api.store(params.warehouseId),
  });
  private readonly seesLines = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly canReturn = computed(() => this.permissions.has(KitchenPermissions.Production.Produce));
  protected readonly leftovers = safeRxResource({ params: () => this.seesLines() || undefined, stream: () => this.api.lineLeftovers() });
  /** Of the warehouse the store answered for: the read has the lines of all of them. */
  protected readonly left = computed(() => leftByItem(this.leftovers.value() ?? [], this.store.value()?.storeWarehouseId ?? null));

  protected readonly loading = computed(
    () => this.chosen() === undefined || this.store.isLoading() || (this.picked().key === 'leftovers' && !this.leftovers.value() && this.leftovers.isLoading()),
  );
  protected readonly failed = computed(() => !!this.store.error() || (this.picked().key === 'leftovers' && !!this.leftovers.error()));
  /** What is missing from a list that still shows. */
  protected readonly unread = computed(() => {
    if (this.failed()) return null;
    if (this.leftovers.error()) return 'تعذّر معرفة المتبقي على البنود المغلقة.';
    return this.warehouses.error() ? 'تعذّر تحميل مخازن المطبخ.' : null;
  });
  protected retry(): void {
    for (const read of [this.store, this.leftovers, this.warehouses]) if (read.error()) read.reload();
  }

  // ─── the list ───
  private readonly items = computed(() => this.store.value()?.items ?? []);
  private readonly part = drawerParam('part');
  private readonly offered = computed(() => LISTS.filter((l) => l.key !== 'leftovers' || this.seesLines()));
  private readonly picked = computed(() => this.offered().find((l) => l.key === this.part.id()) ?? LISTS[0]);
  private holds(list: ListKey, i: KitchenStoreItem): boolean {
    switch (list) {
      case 'leftovers':
        return this.left().has(i.itemId);
      case 'none-shared':
        return noneShared(i);
      case 'on-the-way':
        return i.inTransit > 0;
      default:
        return true;
    }
  }
  protected readonly lists = computed<readonly ReadyList<ListKey>[]>(() =>
    this.offered().map(({ key, label }) => {
      const known = !!this.store.value() && (key !== 'leftovers' || !!this.leftovers.value());
      return { key, label, on: key === this.picked().key, count: known ? this.items().filter((i) => this.holds(key, i)).length : null };
    }),
  );
  protected readonly search = signal('');
  private readonly shown = computed(() =>
    this.items()
      .filter((i) => this.holds(this.picked().key, i) && arabicIncludes(i.itemNameAr ?? '', this.search()))
      .sort((a, b) => (a.itemNameAr ?? '').localeCompare(b.itemNameAr ?? '', 'ar')),
  );
  protected readonly empty = computed(() => {
    if (this.store.value()?.storeWarehouseId === null) return 'لم يُضف مخزن للمطبخ بعد.';
    return this.search() ? 'لا يوجد صنف بهذا البحث.' : this.picked().empty;
  });
  protected readonly paging = new PagingQuery(() => [this.chosen(), this.picked().key, this.search()], { total: () => this.shown().length, fit: true });
  protected readonly page = computed(() => clientPage(this.shown(), this.paging.page(), this.paging.pageSize()));
  /** The store's name, and what all of it is worth for who may see money. */
  protected readonly summary = computed(() => {
    const values = this.items().flatMap((i) => (i.value === null ? [] : [i.value]));
    return [this.store.value()?.storeNameAr, values.length ? `قيمة الموجود ${money(values.reduce((sum, v) => sum + v, 0))}` : null].filter(Boolean).join(' · ');
  });

  constructor() {
    effect(() => this.reference.resolveItems(this.items().map((i) => i.itemId)));
  }

  protected pick(key: ListKey): void {
    if (key === 'all') this.part.close();
    else this.part.open(key);
  }

  protected readonly rowId = (i: KitchenStoreItem): string => i.itemId;
  protected readonly cellText = (i: KitchenStoreItem, key: string): string => {
    switch (key) {
      case 'qty':
        return number(i.qty);
      case 'attributed':
        return number(i.attributed);
      case 'shared':
        return number(i.shared);
      case 'inTransit':
        return number(i.inTransit);
      case 'value':
        return money(i.value);
      default:
        return '';
    }
  };
  /** The store's read has no unit: the item's own stock unit, once it is known. */
  protected unitOf(itemId: string | null): string | null {
    return this.reference.items().get(itemId ?? '')?.unitNameAr || null;
  }
  protected leftText(l: ItemLeft): string {
    return `${qty(l.qty, l.unit)} متبقية على ${countAr(l.lines.length, 'بند مغلق', 'بندين مغلقين', 'بنود مغلقة', 'بندًا مغلقًا')}`;
  }

  // ─── the windows ───
  protected readonly item = drawerParam('item');
  protected readonly selected = computed(() => this.items().find((i) => i.itemId === this.item.id()) ?? null);
  protected readonly selectedLeft = computed(() => this.left().get(this.item.id() ?? '') ?? null);
  protected readonly line = lineAddress();
  protected readonly lineId = computed(() => (this.seesLines() ? this.line.id() : null));

  /** A line returns all it has left in its own window. With several lines the person first says which, in the item's. */
  protected giveBack(row: KitchenStoreItem, l: ItemLeft): void {
    if (l.lines.length === 1) this.line.show(l.lines[0].lineId);
    else this.item.open(row.itemId);
  }
  protected closeLine(): void {
    this.line.close();
    this.store.reload();
    this.leftovers.reload();
  }
}
