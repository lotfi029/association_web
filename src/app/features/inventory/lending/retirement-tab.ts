import { Component, computed, inject, signal } from '@angular/core';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { RetirementSummary } from '@data/inventory/models/lending.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { lendingAddress } from './lending-address';
import { RETIREMENT_REASON_OPTIONS, warehouseNames, warehouseSettled } from './lending-shared';
import { RetirementCreate } from './retirement-create';
import { RetirementForms } from './retirement-forms';
import { requestItems, requestStatusVariant, requestSteps } from './retirement-rules';
import { RetirementWindow } from './retirement-window';

const URL = '/api/inventory/retirement-requests';

type ListKey = 'waits' | 'all';
const LISTS: readonly { readonly key: ListKey; readonly label: string; readonly empty: string; readonly asks: Readonly<Record<string, string>> }[] = [
  { key: 'waits', label: 'تنتظر التكهين', empty: 'لا طلبات تنتظر التكهين.', asks: { status: 'Pending' } },
  { key: 'all', label: 'الكل', empty: 'لا طلبات تكهين بعد.', asks: {} },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'items', label: 'الجهاز', stackRole: 'main' },
  { key: 'reason', label: 'السبب', stackRole: 'wide' },
  { key: 'warehouse', label: 'المخزن', drops: 1 },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'action', label: 'الإجراء', stackRole: 'action' },
];

/**
 * «التكهين» (association_docs#245): the requests to take a device out for good, opening on those that wait, each with the one button that carries
 * it out. `GET /api/inventory/retirement-requests` filters, counts and pages. A row opens the request's window (`?open=<id>`), which is also its page.
 */
@Component({
  selector: 'app-lending-retirement',
  imports: [
    AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsPageFrame, AmsPager, AmsPill, AmsTable, RetirementCreate, RetirementForms, RetirementWindow,
  ],
  template: `
    <ams-page-frame>
      <ams-list-frame
        heading="التكهين"
        testId="rtr"
        searchLabel="بحث"
        searchPlaceholder="ابحث بالجهاز أو رقم الطلب"
        [searchMax]="100"
        [search]="typed()"
        [hasFilters]="true"
        [filtersChosen]="chosen()"
        [lists]="lists()"
        [loading]="!settled() || !paging.sizeReady() || requests.isLoading()"
        [failed]="!!requests.error()"
        [rowCount]="rows().length"
        errorMessage="تعذّر تحميل طلبات التكهين."
        [emptyTitle]="narrowed() ? 'لا طلبات بهذا البحث.' : picked().empty"
        [canShowAll]="narrowed()"
        (searchTyped)="onSearch($event)"
        (filtersOpened)="filtersOpen.set(true)"
        (listPicked)="pick($event)"
        (allShown)="showAll()"
        (retried)="reload()"
        (fitRows)="paging.fitTo($event)"
      >
        @if (may()) {
          <ams-button listCreate variant="primary" (click)="create.start()" data-testid="rtr-new">طلب تكهين جديد</ams-button>
        }
        <ams-table label="طلبات التكهين" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText" (rowClicked)="open.show($event.id)">
          <ng-template amsCellTemplate="items" let-row>
            <strong class="ams-row__name" [title]="requestItems(row)">{{ requestItems(row) }}</strong>
            <span class="ams-row__sub"><bdi dir="ltr">{{ row.number }}</bdi></span>
          </ng-template>
          <ng-template amsCellTemplate="reason" let-row>
            {{ enumLabel('retirementReason', row.reason) }}
            @if (row.details) {
              <span class="ams-row__sub" [title]="row.details">{{ row.details }}</span>
            }
          </ng-template>
          <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="variant(row.status)">{{ enumLabel('retirementStatus', row.status) }}</ams-pill></ng-template>
          <ng-template amsCellTemplate="action" let-row>
            @if (requestSteps(row, may()).retire) {
              <ams-button size="sm" (click)="forms.start('retire', row)" data-testid="rtr-row-retire">تكهين</ams-button>
            }
          </ng-template>
        </ams-table>
        <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="total()" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
      </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="rtr-filters">
      <div class="fields">
        <ams-field label="السبب" kind="select" [optional]="true" emptyLabel="كل الأسباب" [options]="reasonOptions" [value]="reason()" (valueChange)="reason.set($event ?? '')" />
        <ams-field label="الحالة" kind="select" [optional]="true" emptyLabel="كل الحالات" [options]="statusOptions" [value]="status()" (valueChange)="setStatus($event)" />
        @if (chosen() > 0) {
          <div><ams-button variant="ghost" (click)="clearFilters()" data-testid="rtr-filters-clear">مسح التصفية</ams-button></div>
        }
      </div>
    </ams-dialog>
    <app-retirement-window [requestId]="open.id()" [retire]="open.retires()" (retireOpened)="open.stepOpened()" (closed)="open.close()" (changed)="reload()" />
    <app-retirement-forms #forms (done)="reload()" />
    <app-retirement-create #create (created)="onCreated($event)" />
  `,
  styleUrl: './lending-list.scss',
})
export class LendingRetirementTab {
  private readonly permissions = inject(PermissionService);
  private readonly scope = inject(ScopeStore);
  private readonly warehouse = warehouseNames();
  /** The request open in its window, in the address. */
  protected readonly open = lendingAddress();
  protected readonly may = computed(() => this.permissions.has(InventoryPermissions.Retirement.Request));

  protected readonly columns = COLUMNS;
  protected readonly variant = requestStatusVariant;
  protected readonly enumLabel = enumLabel;
  protected readonly requestItems = requestItems;
  protected readonly requestSteps = requestSteps;

  // ─── what the list asks for ───────────────────────────────────────────────────────────────
  protected readonly list = signal<ListKey>('waits');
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
  protected readonly reasonOptions = RETIREMENT_REASON_OPTIONS;
  protected readonly statusOptions = enumOptions('retirementStatus');
  protected readonly reason = signal('');
  protected readonly status = signal('');
  protected readonly chosen = computed(() => [this.reason(), this.status()].filter(Boolean).length);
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
    this.reason.set('');
    this.status.set('');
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
    const all = { warehouseId: this.scope.selectedWarehouseId(), search: this.search(), reason: this.reason() };
    return Object.fromEntries(Object.entries(all).filter((f): f is [string, string] => !!f[1]));
  });

  protected readonly settled = warehouseSettled();
  protected readonly paging: PagingQuery = new PagingQuery(() => [this.filters(), this.list(), this.status()], { ready: this.settled, total: () => this.total(), fit: true });
  protected readonly requests = safeHttpResource<readonly RetirementSummary[]>(() =>
    this.settled() && this.paging.sizeReady() ? { url: URL, params: { ...this.filters(), ...this.picked().asks, ...(this.status() ? { status: this.status() } : {}), ...this.paging.params() } } : undefined,
  );
  protected readonly rows = computed(() => this.requests.value() ?? []);
  protected readonly total = computed<number>(() => totalCount(this.requests.headers(), this.rows().length));

  /** Each ready list's count: one read of one row, for the count beside it. */
  private readonly counts = LISTS.map(({ asks }) =>
    safeHttpResource<readonly RetirementSummary[]>(() => (this.settled() ? { url: URL, params: { ...this.filters(), ...asks, page: '0', pageSize: '1' } } : undefined)),
  );
  protected readonly lists = computed<readonly ReadyList<ListKey>[]>(() =>
    LISTS.map(({ key, label }, i) => ({ key, label, on: key === this.list(), count: this.counts[i].hasValue() ? totalCount(this.counts[i].headers(), 0) : null })),
  );
  protected reload(): void {
    this.requests.reload();
    this.counts.forEach((c) => c.reload());
  }
  protected onCreated(id: string): void {
    this.reload();
    this.open.show(id);
  }

  protected readonly rowId = (row: RetirementSummary): string => row.id;
  protected readonly cellText = (row: RetirementSummary, key: string): string => (key === 'warehouse' ? this.warehouse(row.warehouseId) : '');
}
