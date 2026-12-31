import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { drawerParam } from '@core/router/drawer-param';
import { listParam } from '@core/router/list-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import type { MealBatchSummary } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { AmsUseBy } from '@ui/use-by/use-by';
import { safeRxResource } from '@util/safe-resource';
import { matchesSearch } from '../shared/kitchen-list-shell';
import { mayHandOut } from '../shared/kitchen-doors';
import { kitchenPill } from '../shared/kitchen-pill';
import { bySoonest, canBeHandedOut, handOutQuery } from './meal-batch';
import { MealBatchWindow } from './meal-batch-window';

type ListKey = 'ready' | 'soon' | 'all';
const LISTS: readonly { readonly key: ListKey; readonly label: string; readonly empty: string; readonly holds: (b: MealBatchSummary) => boolean }[] = [
  { key: 'ready', label: 'متاحة', empty: 'لا توجد وجبات جاهزة للصرف.', holds: canBeHandedOut },
  { key: 'soon', label: 'تنتهي قريبًا', empty: 'لا توجد دفعة قرب انتهاء صلاحيتها.', holds: (b) => canBeHandedOut(b) && (b.isNearExpiry ?? b.hoursLeft <= 24) },
  { key: 'all', label: 'الكل', empty: 'لا توجد دفعات وجبات بعد.', holds: () => true },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'meal', label: 'الوجبة', stackRole: 'main' },
  { key: 'remaining', label: 'المتبقي' },
  { key: 'distributed', label: 'صُرف' },
  { key: 'wasted', label: 'هُدر' },
  { key: 'useBy', label: 'الصلاحية' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'action', label: 'الإجراء', stackRole: 'action' },
];

const HOURS: readonly FieldOption[] = [6, 12, 24, 48].map((h) => ({ value: String(h), label: `خلال ${h} ساعة` }));

/**
 * «الوجبات الجاهزة» (association_docs#99): the batches of ready meals, opening on what can be handed out with the batch that
 * expires soonest first. «صرف» on a row opens a new hand-out with its meal and batch chosen; a row opens its window
 * (`?open=<id>`).
 */
@Component({
  selector: 'app-kitchen-meal-batches-list',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPager, AmsPill, AmsTable, AmsUseBy, MealBatchWindow],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="الوجبات الجاهزة"
      testId="kmb"
      searchLabel="بحث"
      searchPlaceholder="ابحث بالوجبة أو رقم الدفعة أو البند"
      [search]="search()"
      [hasFilters]="true"
      [filtersChosen]="(mealId() ? 1 : 0) + (hours() ? 1 : 0)"
      [lists]="lists()"
      [loading]="batches.isLoading()"
      [failed]="!!batches.error()"
      [rowCount]="page().rows.length"
      errorMessage="تعذّر تحميل الوجبات الجاهزة."
      [emptyTitle]="empty()"
      (searchTyped)="search.set($event.trim())"
      (filtersOpened)="filtersOpen.set(true)"
      (listPicked)="list.set($event)"
      (retried)="batches.reload()"
      (fitRows)="paging.fitTo($event)"
    >
      <span listSummary>{{ batches.hasValue() ? number(servings()) + ' حصة جاهزة للصرف' : '—' }}</span>
      @if (canHandOut()) {
        <ams-button listCreate variant="primary" (click)="handOut(null)" data-testid="kmb-new">صرف وجبات</ams-button>
      }
      <ams-table label="الوجبات الجاهزة" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns" [rows]="page().rows" [selectable]="true" [(selectedIds)]="chosen" [rowId]="rowId" [cellText]="cellText" (rowClicked)="drawer.open($event.id)">
        <ams-menu-button amsTableBulkActions label="تصدير" icon="download" variant="secondary" testId="kmb-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(chosen(), $event)" />
        <ng-template amsCellTemplate="meal" let-row>
          <strong class="ams-row__name" [title]="row.mealNameAr ?? ''">{{ row.mealNameAr ?? '—' }}</strong>
          <span class="ams-row__sub"><bdi dir="ltr">{{ row.number }}</bdi></span>
        </ng-template>
        <ng-template amsCellTemplate="remaining" let-row>
          <span class="ams-cell"><b>{{ number(row.remaining) }}</b> من {{ number(row.produced) }}</span>
          @if (row.inWarehouse > 0) {
            <span class="ams-row__sub">{{ number(row.inWarehouse) }} في المخازن</span>
          }
        </ng-template>
        <ng-template amsCellTemplate="useBy" let-row>
          @if (row.status === 'Depleted') {
            —
          } @else {
            <ams-use-by [useBy]="row.useByUtc" />
          }
        </ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="pill(row.status).variant">{{ pill(row.status).label }}</ams-pill>
        </ng-template>
        <ng-template amsCellTemplate="action" let-row>
          @if (canHandOut() && ready(row)) {
            <ams-button (click)="handOut(row)" [attr.data-testid]="'kmb-give-' + row.number">صرف</ams-button>
          }
        </ng-template>
      </ams-table>
      <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="page().totalCount" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
    </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="kmb-filters">
      <div class="fields">
        <ams-field label="الوجبة" kind="select" [optional]="true" emptyLabel="كل الوجبات" [options]="mealOptions()" [value]="mealId()" (valueChange)="mealId.set($event ?? '')" />
        <ams-field label="تنتهي" kind="select" [optional]="true" emptyLabel="في أي وقت" [options]="hourOptions" [value]="hours()" (valueChange)="hours.set($event ?? '')" />
      </div>
    </ams-dialog>
    <app-meal-batch-window [batchId]="drawer.id()" (closed)="drawer.close()" (changed)="batches.reload()" (deleted)="onDeleted()" />
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class MealBatchesList {
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  protected readonly drawer = drawerParam();

  protected readonly columns = COLUMNS;
  protected readonly hourOptions = HOURS;
  protected readonly number = number;
  protected readonly ready = canBeHandedOut;
  protected readonly canHandOut = computed(() => mayHandOut((p) => this.permissions.has(p)));

  /** `?list=` names it: the home's figures open their own. */
  protected readonly list = listParam(LISTS.map((l) => l.key), 'ready');
  protected readonly search = signal('');
  protected readonly mealId = signal('');
  protected readonly hours = signal('');
  protected readonly filtersOpen = signal(false);

  protected readonly batches = safeRxResource({
    params: () => ({ status: null, mealId: this.mealId() || null, expiringWithinHours: this.hours() ? Number(this.hours()) : null }),
    stream: ({ params }) => this.api.batches(params),
  });
  private readonly all = computed(() => (this.batches.hasValue() ? [...this.batches.value()].sort(bySoonest) : []));
  protected readonly servings = computed(() => this.all().filter(canBeHandedOut).reduce((n, b) => n + b.remaining, 0));
  protected readonly lists = computed<readonly ReadyList<ListKey>[]>(() =>
    LISTS.map(({ key, label, holds }) => ({ key, label, on: key === this.list(), count: this.batches.hasValue() ? this.all().filter(holds).length : null })),
  );
  private readonly picked = computed(() => LISTS.find((l) => l.key === this.list()) ?? LISTS[0]);
  private readonly shown = computed(() =>
    this.all().filter((b) => this.picked().holds(b) && matchesSearch(this.search(), b.number, b.mealNameAr, b.lineNumber, b.lineNameAr)),
  );
  protected readonly empty = computed(() => (this.search() || this.mealId() || this.hours() ? 'لا توجد دفعات بهذا البحث.' : this.picked().empty));
  protected readonly paging = new PagingQuery(() => [this.list(), this.search(), this.mealId(), this.hours()], { total: () => this.shown().length, fit: true });
  /** What is ticked: it goes with the rows, so another page, search or filter drops it. */
  protected readonly chosen = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.list(), this.search(), this.mealId(), this.hours(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly exporting = injectDocumentsExport('meal-batches');
  protected readonly page = computed(() => clientPage(this.shown(), this.paging.page(), this.paging.pageSize()));

  /** The meals there are batches of, by the batches' own names; kept while a filter narrows the read. */
  private readonly meals = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.meals()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'ar')),
  );

  constructor() {
    effect(() => {
      const named = this.all().flatMap((b) => (b.mealNameAr ? [[b.mealId, b.mealNameAr] as const] : []));
      this.meals.update((known) => (named.every(([id]) => known.has(id)) ? known : new Map([...known, ...named])));
    });
  }

  protected readonly rowId = (b: MealBatchSummary): string => b.id;
  protected readonly cellText = (b: MealBatchSummary, key: string): string => {
    switch (key) {
      case 'distributed':
        return number(b.distributed);
      case 'wasted':
        return number(b.wasted);
      default:
        return '';
    }
  };

  protected pill(status: string) {
    return kitchenPill('mealBatchStatus', status);
  }

  /** A new hand-out opens on «الصرف», with this batch chosen or empty. */
  protected handOut(b: MealBatchSummary | null): void {
    void this.router.navigate(['/kitchen/meals'], { queryParams: b ? handOutQuery(b) : { tab: 'distributions', new: '1' } });
  }

  protected onDeleted(): void {
    this.drawer.close();
    this.batches.reload();
  }
}
