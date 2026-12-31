import { Component, computed, effect, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { formatInstantCairo } from '@core/date/date';
import { number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import type { MealWasteSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { matchesSearch } from '../shared/kitchen-list-shell';
import { WASTE_SOURCE_LABELS, wasteSource } from './meal-batch';
import { MealWasteCreate, WASTE_REASONS } from './meal-waste-create';
import { MealWasteWindow } from './meal-waste-window';

const COLUMNS: readonly TableColumn[] = [
  { key: 'meal', label: 'الوجبة', stackRole: 'main' },
  { key: 'servings', label: 'الحصص', stackRole: 'end' },
  { key: 'reason', label: 'السبب' },
  { key: 'source', label: 'المصدر' },
  { key: 'by', label: 'سجّله', hideAt: 'drawer' },
  { key: 'created', label: 'التاريخ' },
];

const SOURCES: readonly FieldOption[] = Object.entries(WASTE_SOURCE_LABELS).map(([value, label]) => ({ value, label }));

/**
 * «الهدر» (association_docs#99): the servings that were wasted, each with where the record came from: a person, the expiry job,
 * or a hand-out. A row opens its window (`?open=<id>`).
 * Another screen opens new waste here with `?tab=waste&new=1`, and `&batch=<batchId>` chooses the batch.
 */
@Component({
  selector: 'app-kitchen-meal-waste-list',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPager, AmsTable, MealWasteCreate, MealWasteWindow],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="الهدر"
      testId="kmx"
      searchLabel="بحث"
      searchPlaceholder="ابحث بالوجبة أو رقم الهدر أو الدفعة"
      [search]="search()"
      [hasFilters]="true"
      [filtersChosen]="(reason() ? 1 : 0) + (source() ? 1 : 0)"
      [loading]="waste.isLoading()"
      [failed]="!!waste.error()"
      [rowCount]="page().rows.length"
      errorMessage="تعذّر تحميل الهدر."
      [emptyTitle]="search() || reason() || source() ? 'لا يوجد هدر بهذا البحث.' : 'لا يوجد هدر مسجَّل.'"
      (searchTyped)="search.set($event.trim())"
      (filtersOpened)="filtersOpen.set(true)"
      (retried)="waste.reload()"
      (fitRows)="paging.fitTo($event)"
    >
      <span listSummary>{{ waste.hasValue() ? number(servings()) + ' حصة مهدرة في ' + number(shown().length) + ' سجل' : '—' }}</span>
      @if (canCreate()) {
        <ams-button listCreate variant="primary" (click)="create().start()" data-testid="kmx-new">هدر جديد</ams-button>
      }
      <ams-table label="الهدر" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns" [rows]="page().rows" [selectable]="true" [(selectedIds)]="chosen" [rowId]="rowId" [cellText]="cellText" (rowClicked)="drawer.open($event.id)">
        <ams-menu-button amsTableBulkActions label="تصدير" icon="download" variant="secondary" testId="kmx-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(chosen(), $event)" />
        <ng-template amsCellTemplate="meal" let-row>
          @if (batchOf(row)?.mealNameAr; as meal) {
            <strong class="ams-row__name" [title]="meal">{{ meal }}</strong>
            <span class="ams-row__sub ams-row__sub--whole"><bdi dir="ltr">{{ row.number }}</bdi> · <bdi dir="ltr">{{ row.batchNumber ?? '—' }}</bdi></span>
          } @else {
            <strong class="ams-row__name"><bdi dir="ltr">{{ row.batchNumber ?? '—' }}</bdi></strong>
            <span class="ams-row__sub ams-row__sub--whole"><bdi dir="ltr">{{ row.number }}</bdi></span>
          }
        </ng-template>
      </ams-table>
      <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="page().totalCount" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
    </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="kmx-filters">
      <div class="fields">
        <ams-field label="السبب" kind="select" [optional]="true" emptyLabel="كل الأسباب" [options]="reasons" [value]="reason()" (valueChange)="reason.set($event ?? '')" />
        <ams-field label="المصدر" kind="select" [optional]="true" emptyLabel="كل المصادر" [options]="sources" [value]="source()" (valueChange)="source.set($event ?? '')" />
      </div>
    </ams-dialog>
    <app-meal-waste-create (saved)="onSaved()" (unsure)="waste.reload()" />
    <app-meal-waste-window
      [wasteId]="drawer.id()"
      [waste]="selected()"
      [batch]="selectedBatch()"
      [loading]="waste.isLoading()"
      (closed)="drawer.close()"
      (deleted)="onDeleted()"
    />
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class MealWasteList {
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  protected readonly drawer = drawerParam();
  protected readonly create = viewChild.required(MealWasteCreate);

  protected readonly columns = COLUMNS;
  protected readonly reasons = WASTE_REASONS;
  protected readonly sources = SOURCES;
  protected readonly number = number;
  protected readonly canCreate = computed(() => this.permissions.has(KitchenPermissions.MealWaste.Create));

  protected readonly search = signal('');
  protected readonly reason = signal('');
  protected readonly source = signal('');
  protected readonly filtersOpen = signal(false);

  protected readonly waste = safeRxResource({ stream: () => this.api.waste() });
  private readonly all = computed(() => (this.waste.hasValue() ? this.waste.value() : []));
  /** A waste row carries only its batch's number: the meal's name is the batch's. Without it the number stays. */
  private readonly batches = safeRxResource({
    params: () => (this.permissions.has(KitchenPermissions.Stock.View) ? {} : undefined),
    stream: () => this.api.batches(),
  });
  private readonly batchById = computed(() => new Map((this.batches.hasValue() ? this.batches.value() : []).map((b) => [b.id, b])));
  protected readonly shown = computed(() =>
    this.all().filter(
      (w) =>
        (!this.reason() || w.reason === this.reason()) &&
        (!this.source() || wasteSource(w) === this.source()) &&
        matchesSearch(this.search(), w.number, w.batchNumber, this.batchOf(w)?.mealNameAr),
    ),
  );
  protected readonly servings = computed(() => this.shown().reduce((n, w) => n + w.quantity, 0));
  protected readonly paging = new PagingQuery(() => [this.search(), this.reason(), this.source()], { total: () => this.shown().length, fit: true });
  /** What is ticked: it goes with the rows, so another page, search or filter drops it. */
  protected readonly chosen = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.search(), this.reason(), this.source(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly exporting = injectDocumentsExport('meal-waste');
  protected readonly page = computed(() => clientPage(this.shown(), this.paging.page(), this.paging.pageSize()));
  protected readonly selected = computed(() => this.all().find((w) => w.id === this.drawer.id()) ?? null);
  protected readonly selectedBatch = computed(() => {
    const w = this.selected();
    return w ? this.batchOf(w) : null;
  });

  constructor() {
    effect(() => this.reference.resolveEmployeeNames([...new Set(this.all().flatMap((w) => (w.employeeId ? [w.employeeId] : [])))]));
    const batchId = inject(ActivatedRoute).snapshot.queryParamMap.get('batch');
    openOnNewParam(
      () => this.canCreate(),
      () => true,
      () => this.create().start(batchId),
      ['batch'],
    );
  }

  protected batchOf(w: MealWasteSummary) {
    return this.batchById().get(w.mealBatchId) ?? null;
  }

  protected readonly rowId = (w: MealWasteSummary): string => w.id;
  protected readonly cellText = (w: MealWasteSummary, key: string): string => {
    switch (key) {
      case 'servings':
        return `${number(w.quantity)} حصة`;
      case 'reason':
        return enumLabel('mealWasteReason', w.reason);
      case 'source':
        return WASTE_SOURCE_LABELS[wasteSource(w)];
      case 'by':
        return w.employeeId ? (this.reference.employeeNames().get(w.employeeId)?.fullNameAr ?? '—') : 'النظام';
      case 'created':
        return formatInstantCairo(w.createdAtUtc);
      default:
        return '';
    }
  };

  protected onSaved(): void {
    this.toast.show('سُجّل الهدر.', 'success');
    this.waste.reload();
  }

  protected onDeleted(): void {
    this.drawer.close();
    this.waste.reload();
  }
}
