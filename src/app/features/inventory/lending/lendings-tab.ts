import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/inventory/documents-export';
import type { LendingSummary } from '@data/inventory/models/lending.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { formatDateOnly, todayCairo } from '@util/date';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { lendingAddress } from './lending-address';
import { LendingCreate, type LendingPreset, type LendingSaved } from './lending-create';
import { devicesText, dueText } from './lending-now';
import { LENDING_STATUS_OPTIONS, lendingStatusVariant, warehouseSettled } from './lending-shared';
import { LendingWindow } from './lending-window';

const URL = '/api/inventory/lendings';

type ListKey = 'out' | 'draft' | 'all';
const LISTS: readonly { readonly key: ListKey; readonly label: string; readonly empty: string; readonly asks: Readonly<Record<string, string>> }[] = [
  { key: 'out', label: 'لدى الأسر', empty: 'لا أجهزة لدى الأسر الآن.', asks: { open: 'true' } },
  { key: 'draft', label: 'مسودات', empty: 'لا مسودات تنتظر التسليم.', asks: { status: 'Draft' } },
  { key: 'all', label: 'الكل', empty: 'لا إعارات بعد.', asks: {} },
];

const DUE_OPTIONS: readonly FieldOption[] = [
  { value: 'overdue', label: 'متأخرة' },
  { value: 'dueSoon', label: 'قرب الموعد' },
  { value: 'openFollowUp', label: 'مفتوحة منذ مدة طويلة' },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'family', label: 'الأسرة', stackRole: 'main' },
  { key: 'devices', label: 'الأجهزة', stackRole: 'wide', drops: 2 },
  { key: 'lentOn', label: 'سُلِّمت', drops: 1 },
  { key: 'due', label: 'الموعد' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

/**
 * «الإعارات» (association_docs#243): every loan, opening on those still with the families. `GET /api/inventory/lendings` (`Inventory.Lending.View`)
 * filters, counts and pages. A row opens the loan's window (`?open=<id>`, its tab `?at=`), which is also its page. `?new=1` opens «إعارة جديدة» once
 * (the page's own menu asks for it so), with `?familyId=&memberId=` for a family.
 */
@Component({
  selector: 'app-lending-lendings',
  imports: [
    AmsButton, AmsCellTemplateDirective, AmsDateRange, AmsDialog, AmsField, AmsListFrame, AmsMenuButton, AmsOpener, AmsPageFrame, AmsPager, AmsPill, AmsTable, LendingCreate, LendingWindow,
  ],
  template: `
    <ams-page-frame>
      <ams-list-frame
        heading="الإعارات"
        testId="lnd"
        searchLabel="بحث"
        searchPlaceholder="ابحث برقم الإعارة أو اسم المستلم"
        [searchMax]="100"
        [search]="typed()"
        [hasFilters]="true"
        [filtersChosen]="chosen()"
        [lists]="lists()"
        [loading]="!settled() || !paging.sizeReady() || lendings.isLoading()"
        [failed]="!!lendings.error()"
        [rowCount]="rows().length"
        errorMessage="تعذّر تحميل الإعارات."
        [emptyTitle]="narrowed() ? 'لا إعارات بهذا البحث.' : picked().empty"
        [canShowAll]="narrowed()"
        (searchTyped)="onSearch($event)"
        (filtersOpened)="filtersOpen.set(true)"
        (listPicked)="pick($event)"
        (allShown)="showAll()"
        (retried)="reload()"
        (fitRows)="paging.fitTo($event)"
      >
        @if (familyId()) {
          <p listChosen class="one-family" data-testid="lnd-family-only">إعارات {{ rows()[0]?.familyNameAr ?? 'أسرة واحدة' }} فقط <ams-opener (click)="familyId.set('')">عرض كل الأسر</ams-opener></p>
        }
        <ams-table label="الإعارات" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText" [selectable]="true" [(selectedIds)]="selected" (rowClicked)="open.show($event.id)">
          <ams-menu-button amsTableBulkActions label="تصدير" icon="download" variant="secondary" testId="lnd-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(selected(), $event)" />
          <ng-template amsCellTemplate="family" let-row>
            <strong class="ams-row__name" [title]="row.familyNameAr ?? '—'">{{ row.familyNameAr ?? '—' }}</strong>
            <span class="ams-row__sub">
              @if (row.memberNameAr) {
                {{ row.memberNameAr }} ·
              }
              <bdi dir="ltr">{{ row.number }}</bdi>
            </span>
          </ng-template>
          <ng-template amsCellTemplate="due" let-row>
            @if (dueText(row, today); as due) {
              <span class="due" [class.due--late]="row.isOverdue" [class.due--calm]="!row.isOverdue && !row.isDueSoon && !row.isOpenFollowUp">{{ due }}</span>
            } @else {
              —
            }
          </ng-template>
          <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="variant(row.status)">{{ enumLabel('lendingStatus', row.status) }}</ams-pill></ng-template>
        </ams-table>
        <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="total()" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
      </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="lnd-filters">
      <div class="fields">
        <ams-field label="الموعد" kind="select" [optional]="true" emptyLabel="الكل" [options]="dueOptions" [value]="due()" (valueChange)="due.set($event ?? '')" />
        <ams-field label="المدة" kind="select" [optional]="true" emptyLabel="الكل" [options]="periodOptions" [value]="period()" (valueChange)="period.set($event ?? '')" />
        <ams-field label="الحالة" kind="select" [optional]="true" emptyLabel="كل الحالات" [options]="statusOptions" [value]="status()" (valueChange)="setStatus($event)" />
        <ams-date-range fromLabel="سُلِّمت من" toLabel="إلى" [from]="from()" [to]="to()" (fromChange)="from.set($event)" (toChange)="to.set($event)" />
        @if (chosen() > 0) {
          <div><ams-button variant="ghost" (click)="clearFilters()" data-testid="lnd-filters-clear">مسح التصفية</ams-button></div>
        }
      </div>
    </ams-dialog>
    <app-lending-window [lendingId]="open.id()" [tab]="open.tab()" [step]="open.step()" (stepOpened)="open.stepOpened()" [refusal]="refusal()" (tabChange)="open.moveTo($event)" (closed)="open.close()" (changed)="saved.set(null); reload()" />
    <app-lending-create [(open)]="wizardOpen" [preset]="preset" (created)="onCreated($event)" />
  `,
  styleUrl: './lending-list.scss',
})
export class LendingLendingsTab {
  private readonly permissions = inject(PermissionService);
  protected readonly scope = inject(ScopeStore);
  /** The loan open in its window, in the address. */
  protected readonly open = lendingAddress();
  protected readonly canManage = computed(() => this.permissions.has(InventoryPermissions.Lending.Manage));

  protected readonly columns = COLUMNS;
  protected readonly variant = lendingStatusVariant;
  protected readonly enumLabel = enumLabel;
  protected readonly dueText = dueText;
  protected readonly today = todayCairo();

  // ─── what the list asks for ───────────────────────────────────────────────────────────────
  /** The loans of one family, for a link that names it (`?familyId=`): all of them. */
  protected readonly familyId = signal(inject(ActivatedRoute).snapshot.queryParamMap.get('familyId') ?? '');
  protected readonly list = signal<ListKey>(this.familyId() ? 'all' : 'out');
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
  protected readonly dueOptions = DUE_OPTIONS;
  protected readonly periodOptions = enumOptions('lendingPeriodType');
  protected readonly statusOptions = LENDING_STATUS_OPTIONS;
  /** A link may name it: «عرض الكل» of the late loans in «نظرة عامة» (`?due=overdue`). */
  private readonly linkedDue = inject(ActivatedRoute).snapshot.queryParamMap.get('due');
  protected readonly due = signal(DUE_OPTIONS.find((o) => o.value === this.linkedDue)?.value ?? '');
  protected readonly period = signal('');
  protected readonly status = signal('');
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly chosen = computed(() => [this.due(), this.period(), this.status(), this.from() || this.to()].filter(Boolean).length);
  protected readonly narrowed = computed(() => this.chosen() > 0 || !!this.search() || !!this.familyId());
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
    for (const filter of [this.due, this.period, this.status, this.from, this.to]) filter.set('');
  }
  protected showAll(): void {
    this.clearFilters();
    clearTimeout(this.searchTimer);
    this.typed.set('');
    this.search.set('');
    this.familyId.set('');
    this.list.set('all');
  }

  /** What every ready list is counted with. */
  private readonly filters = computed((): Readonly<Record<string, string>> => {
    const all = {
      warehouseId: this.scope.selectedWarehouseId(), familyId: this.familyId(), search: this.search(), due: this.due(), periodType: this.period(), from: this.from(), to: this.to(),
    };
    return Object.fromEntries(Object.entries(all).filter((f): f is [string, string] => !!f[1]));
  });

  protected readonly settled = warehouseSettled();
  protected readonly paging: PagingQuery = new PagingQuery(() => [this.filters(), this.list(), this.status()], { ready: this.settled, total: () => this.total(), fit: true });
  protected readonly lendings = safeHttpResource<readonly LendingSummary[]>(() =>
    this.settled() && this.paging.sizeReady() ? { url: URL, params: { ...this.filters(), ...this.picked().asks, ...(this.status() ? { status: this.status() } : {}), ...this.paging.params() } } : undefined,
  );
  protected readonly rows = computed(() => this.lendings.value() ?? []);
  protected readonly total = computed<number>(() => totalCount(this.lendings.headers(), this.rows().length));

  /** Each ready list's count: one read of one row, for the count beside it. */
  private readonly counts = LISTS.map(({ asks }) =>
    safeHttpResource<readonly LendingSummary[]>(() => (this.settled() ? { url: URL, params: { ...this.filters(), ...asks, page: '0', pageSize: '1' } } : undefined)),
  );
  protected readonly lists = computed<readonly ReadyList<ListKey>[]>(() =>
    LISTS.map(({ key, label }, i) => ({ key, label, on: key === this.list(), count: this.counts[i].hasValue() ? totalCount(this.counts[i].headers(), 0) : null })),
  );
  protected reload(): void {
    this.lendings.reload();
    this.counts.forEach((c) => c.reload());
  }

  /** The loans chosen for one file: of the rows on screen only. */
  protected readonly exporting = injectDocumentsExport('lendings');
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.filters(), this.list(), this.status(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });

  protected readonly rowId = (row: LendingSummary): string => row.id;
  protected readonly cellText = (row: LendingSummary, key: string): string => {
    if (key === 'devices') return devicesText(row);
    return key === 'lentOn' && row.status !== 'Draft' ? formatDateOnly(row.lentOn) : '—';
  };

  // ─── «إعارة جديدة» ────────────────────────────────────────────────────────────
  protected readonly wizardOpen = signal(false);
  /** The family a link opens it for (`?new=1&familyId=&memberId=`); read before the address drops them. */
  protected readonly preset: LendingPreset;
  /** The loan made last; why it was not handed over is said in its own window. */
  protected readonly saved = signal<LendingSaved | null>(null);
  protected readonly refusal = computed(() => (this.saved()?.id === this.open.id() ? (this.saved()?.refusal ?? null) : null));
  protected onCreated(saved: LendingSaved): void {
    this.saved.set(saved);
    this.reload();
    this.open.show(saved.id);
  }

  constructor() {
    const asked = inject(ActivatedRoute).snapshot.queryParamMap;
    this.preset = { familyId: asked.get('familyId'), memberId: asked.get('memberId') };
    // It opens once the person's warehouses are in: the form picks its warehouse as it opens.
    openOnNewParam(
      () => this.canManage() && this.settled(),
      this.settled,
      () => this.wizardOpen.set(true),
      ['familyId', 'memberId'],
    );
  }
}
