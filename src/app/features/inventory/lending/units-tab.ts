import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { listParam } from '@core/router/list-param';
import type { LendableUnitSummary } from '@data/inventory/models/lending.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { DeviceRegister } from './device-register';
import { DeviceWindow } from './device-window';
import { lendingAddress } from './lending-address';
import { CONDITION_OPTIONS, UNIT_STATUS_OPTIONS, unitStatusVariant, warehouseNames, warehouseSettled } from './lending-shared';

const URL = '/api/inventory/lendable-units';

type ListKey = 'all' | 'Available' | 'OnLoan' | 'UnderMaintenance' | 'PendingRetirement';
const LISTS: readonly { readonly key: ListKey; readonly label: string; readonly empty: string }[] = [
  { key: 'all', label: 'الكل', empty: 'لا أجهزة بعد.' },
  { key: 'Available', label: 'متاحة', empty: 'لا أجهزة متاحة الآن.' },
  { key: 'OnLoan', label: 'لدى الأسر', empty: 'لا أجهزة لدى الأسر الآن.' },
  { key: 'UnderMaintenance', label: 'في الصيانة', empty: 'لا أجهزة في الصيانة.' },
  { key: 'PendingRetirement', label: 'تنتظر التكهين', empty: 'لا أجهزة تنتظر التكهين.' },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'device', label: 'الجهاز', stackRole: 'main' },
  { key: 'place', label: 'المكان', stackRole: 'wide' },
  { key: 'condition', label: 'الحالة الفنية', drops: 2 },
  { key: 'timesLent', label: 'مرات الإعارة', drops: 1 },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

/**
 * «الأجهزة» (association_docs#245): every device that is lent, with where it is or who has it. `GET /api/inventory/lendable-units`
 * (`Inventory.Lending.View`) filters, counts and pages. A row opens the device's window (`?open=<id>`, its tab `?at=`), which is also its page.
 */
@Component({
  selector: 'app-lending-units',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsOpener, AmsPageFrame, AmsPager, AmsPill, AmsTable, DeviceRegister, DeviceWindow],
  template: `
    <ams-page-frame>
      <ams-list-frame
        heading="الأجهزة"
        testId="lnd-units"
        searchLabel="بحث"
        searchPlaceholder="ابحث باسم الجهاز أو رقمه"
        [searchMax]="100"
        [search]="typed()"
        [hasFilters]="true"
        [filtersChosen]="chosen()"
        [lists]="lists()"
        [loading]="!settled() || !paging.sizeReady() || devices.isLoading()"
        [failed]="!!devices.error()"
        [rowCount]="rows().length"
        errorMessage="تعذّر تحميل الأجهزة."
        [emptyTitle]="narrowed() ? 'لا أجهزة بهذا البحث.' : picked().empty"
        [canShowAll]="narrowed()"
        (searchTyped)="onSearch($event)"
        (filtersOpened)="filtersOpen.set(true)"
        (listPicked)="pick($event)"
        (allShown)="showAll()"
        (retried)="reload()"
        (fitRows)="paging.fitTo($event)"
      >
        @if (canManage()) {
          <ams-button listCreate variant="primary" (click)="registerOpen.set(true)" data-testid="lnd-register">تسجيل أجهزة</ams-button>
        }
        @if (linked() && item() === linked()) {
          <p listChosen class="one-family" data-testid="lnd-units-item-only">أجهزة {{ itemName() }} فقط <ams-opener (click)="item.set('')">عرض كل الأصناف</ams-opener></p>
        }
        <ams-table label="الأجهزة" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText" (rowClicked)="open.show($event.id)">
          <ng-template amsCellTemplate="device" let-row>
            <strong class="ams-row__name" [title]="row.productNameAr">{{ row.productNameAr }}</strong>
            <span class="ams-row__sub"><bdi dir="ltr">{{ row.unitNumber }}</bdi>@if (row.serialNumber) { · <bdi dir="ltr">{{ row.serialNumber }}</bdi>}</span>
          </ng-template>
          <ng-template amsCellTemplate="place" let-row>
            @if (row.holder; as h) {
              <span class="ams-cell" [title]="h.familyNameAr ?? '—'">{{ h.familyNameAr ?? '—' }}</span>
              @if (h.memberNameAr) {
                <span class="ams-row__sub">{{ h.memberNameAr }}</span>
              }
            } @else {
              {{ row.warehouseId ? warehouse(row.warehouseId) : '—' }}
            }
          </ng-template>
          <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="variant(row.status)">{{ enumLabel('unitStatus', row.status) }}</ams-pill></ng-template>
        </ams-table>
        <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="total()" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
      </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="lnd-units-filters">
      <div class="fields">
        <ams-field label="الصنف" kind="select" [optional]="true" emptyLabel="كل الأصناف" [options]="items()" [value]="item()" (valueChange)="item.set($event ?? '')" />
        <ams-field label="الحالة الفنية" kind="select" [optional]="true" emptyLabel="الكل" [options]="conditionOptions" [value]="condition()" (valueChange)="condition.set($event ?? '')" />
        <ams-field label="الحالة" kind="select" [optional]="true" emptyLabel="كل الحالات" [options]="statusOptions" [value]="status()" (valueChange)="setStatus($event)" />
        @if (chosen() > 0) {
          <div><ams-button variant="ghost" (click)="clearFilters()" data-testid="lnd-units-filters-clear">مسح التصفية</ams-button></div>
        }
      </div>
    </ams-dialog>
    <app-device-window [deviceId]="open.id()" [tab]="open.tab()" (tabChange)="open.moveTo($event)" (closed)="open.close()" (changed)="reload()" />
    <app-device-register [(open)]="registerOpen" [item]="item()" (registered)="reload()" />
  `,
  styleUrl: './lending-list.scss',
})
export class LendingUnitsTab {
  private readonly permissions = inject(PermissionService);
  private readonly scope = inject(ScopeStore);
  private readonly reference = inject(ReferenceStore);
  /** The device open in its window, in the address. */
  protected readonly open = lendingAddress();
  protected readonly canManage = computed(() => this.permissions.has(InventoryPermissions.Lending.Manage));
  protected readonly registerOpen = signal(false);

  protected readonly columns = COLUMNS;
  protected readonly variant = unitStatusVariant;
  protected readonly enumLabel = enumLabel;
  protected readonly warehouse = warehouseNames();

  // ─── what the list asks for ───────────────────────────────────────────────────────────────
  /** In the address too: «أجهزة لدى الأسر» of «نظرة عامة» opens those (`?list=OnLoan`). */
  protected readonly list = listParam<ListKey>(LISTS.map((l) => l.key), 'all');
  protected readonly picked = computed(() => LISTS.find((l) => l.key === this.list()) ?? LISTS[0]);
  protected readonly typed = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  protected onSearch(text: string): void {
    this.typed.set(text);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(text.trim()), 300);
  }

  protected readonly filtersOpen = signal(false);
  protected readonly conditionOptions = CONDITION_OPTIONS;
  protected readonly statusOptions = UNIT_STATUS_OPTIONS;
  /** `?productId=`: the devices of one item, opened from it (association_docs#235); those of its variants too. */
  protected readonly linked = signal(inject(ActivatedRoute).snapshot.queryParamMap.get('productId') ?? '').asReadonly();
  protected readonly item = signal(this.linked());
  protected readonly itemName = computed(() => this.reference.items().get(this.item())?.nameAr ?? '—');
  /** The items that are lent, the stopped ones and those with variants too, and the one a link named. */
  protected readonly items = computed<readonly FieldOption[]>(() =>
    [...this.reference.items().values()].filter((i) => i.isLendable || i.id === this.linked()).map((i) => ({ value: i.id, label: i.nameAr })),
  );
  protected readonly condition = signal('');
  protected readonly status = signal('');
  protected readonly chosen = computed(() => [this.item(), this.condition(), this.status()].filter(Boolean).length);
  protected readonly narrowed = computed(() => this.chosen() > 0 || !!this.search());
  /** A state and a ready list exclude each other: the last one asked for wins. */
  protected setStatus(value: string | null): void {
    this.status.set(value ?? '');
    if (value) this.list.set('all');
  }
  protected pick(key: ListKey): void {
    this.status.set('');
    this.list.set(key);
  }
  protected clearFilters(): void {
    for (const filter of [this.item, this.condition, this.status]) filter.set('');
  }
  protected showAll(): void {
    this.clearFilters();
    clearTimeout(this.searchTimer);
    this.typed.set('');
    this.search.set('');
    this.list.set('all');
  }

  /** What every ready list is counted with. */
  private readonly filters = computed((): Readonly<Record<string, string>> => {
    const all = { warehouseId: this.scope.selectedWarehouseId(), search: this.search(), productId: this.item(), condition: this.condition() };
    return Object.fromEntries(Object.entries(all).filter((f): f is [string, string] => !!f[1]));
  });
  private readonly asked = computed((): Readonly<Record<string, string>> => {
    const status = this.status() || (this.list() === 'all' ? '' : this.list());
    return status ? { status } : {};
  });

  protected readonly settled = warehouseSettled();
  protected readonly paging: PagingQuery = new PagingQuery(() => [this.filters(), this.asked()], { ready: this.settled, total: () => this.total(), fit: true });
  protected readonly devices = safeHttpResource<readonly LendableUnitSummary[]>(() =>
    this.settled() && this.paging.sizeReady() ? { url: URL, params: { ...this.filters(), ...this.asked(), ...this.paging.params() } } : undefined,
  );
  protected readonly rows = computed(() => this.devices.value() ?? []);
  protected readonly total = computed<number>(() => totalCount(this.devices.headers(), this.rows().length));

  /** Each ready list's count: one read of one row, for the count beside it. */
  private readonly counts = LISTS.map(({ key }) =>
    safeHttpResource<readonly LendableUnitSummary[]>(() =>
      this.settled() ? { url: URL, params: { ...this.filters(), ...(key === 'all' ? {} : { status: key }), page: '0', pageSize: '1' } } : undefined,
    ),
  );
  protected readonly lists = computed<readonly ReadyList<ListKey>[]>(() =>
    LISTS.map(({ key, label }, i) => ({ key, label, on: key === this.list(), count: this.counts[i].hasValue() ? totalCount(this.counts[i].headers(), 0) : null })),
  );
  protected reload(): void {
    this.devices.reload();
    this.counts.forEach((c) => c.reload());
  }

  protected readonly rowId = (row: LendableUnitSummary): string => row.id;
  protected readonly cellText = (row: LendableUnitSummary, key: string): string => (key === 'condition' ? enumLabel('unitCondition', row.condition) : key === 'timesLent' ? String(row.timesLent) : '');
}
