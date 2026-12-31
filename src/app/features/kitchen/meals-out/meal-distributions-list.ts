import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import type { MealDistributionSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { enumLabel } from '@util/enum-labels';
import { isolate } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { matchesSearch } from '../shared/kitchen-list-shell';
import { kitchenPill } from '../shared/kitchen-pill';
import { HandOutCreate, type HandOutSaved } from './hand-out-create';
import { handOutStep } from './hand-out-step';
import { type HandOutRefusal, HandOutWindow } from './hand-out-window';
import { mealsInRow, mealsText, recipientText } from './recipient-text';

type ListKey = 'open' | 'delivered' | 'all';
const LISTS: readonly { readonly key: ListKey; readonly label: string; readonly empty: string; readonly holds: (d: MealDistributionSummary) => boolean }[] = [
  { key: 'open', label: 'لم تُسلَّم', empty: 'لا يوجد صرف ينتظر.', holds: (d) => handOutStep(d.status, true) !== null },
  { key: 'delivered', label: 'مسلَّمة', empty: 'لم يُسلَّم أي صرف بعد.', holds: (d) => d.status === 'Delivered' },
  { key: 'all', label: 'الكل', empty: 'لا يوجد صرف وجبات بعد.', holds: () => true },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'who', label: 'إلى', stackRole: 'main' },
  { key: 'meals', label: 'الوجبات', stackRole: 'wide' },
  { key: 'planned', label: 'الموعد' },
  { key: 'servings', label: 'مطلوب / مصروف / مسلَّم' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'action', label: 'الإجراء', stackRole: 'action' },
];

const MODES: readonly FieldOption[] = ['Beneficiaries', 'Sponsor', 'Bulk'].map((value) => ({ value, label: enumLabel('mealDistributionMode', value) }));

/**
 * «الصرف» (association_docs#100): the hand-outs, opening on those not delivered yet, each row with the one button of its
 * step. A row opens its window (`?open=<id>`), where it is handed out and delivered; «صرف» on a row hands out at once, and a
 * refusal opens the window, which says why.
 * Another screen opens a new hand-out here with `?tab=distributions&new=1`, and `&meal=<mealId>` and `&batch=<batchId>` choose
 * the meal and the batch.
 */
@Component({
  selector: 'app-kitchen-meal-distributions-list',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPager, AmsPill, AmsTable, HandOutCreate, HandOutWindow],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="الصرف"
      testId="kmd"
      searchLabel="بحث"
      searchPlaceholder="ابحث برقم الصرف أو المستلم"
      [search]="search()"
      [hasFilters]="true"
      [filtersChosen]="mode() ? 1 : 0"
      [lists]="lists()"
      [loading]="handOuts.isLoading()"
      [failed]="!!handOuts.error()"
      [rowCount]="page().rows.length"
      errorMessage="تعذّر تحميل الصرف."
      [emptyTitle]="empty()"
      (searchTyped)="search.set($event.trim())"
      (filtersOpened)="filtersOpen.set(true)"
      (listPicked)="list.set($event)"
      (retried)="handOuts.reload()"
      (fitRows)="paging.fitTo($event)"
    >
      @if (canCreate()) {
        <ams-button listCreate variant="primary" (click)="create().start()" data-testid="kmd-new">صرف وجبات</ams-button>
      }
      <ams-table label="الصرف" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns" [rows]="page().rows" [selectable]="true" [(selectedIds)]="chosen" [rowId]="rowId" [cellText]="cellText" (rowClicked)="drawer.open($event.id)">
        <ams-menu-button amsTableBulkActions label="تصدير" icon="download" variant="secondary" testId="kmd-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(chosen(), $event)" />
        <ng-template amsCellTemplate="who" let-row>
          @let name = who(row);
          <strong class="ams-row__name" [title]="name">{{ name }}</strong>
          <span class="ams-row__sub"><bdi dir="ltr">{{ row.number }}</bdi> · {{ enumLabel('mealDistributionMode', row.mode) }}</span>
        </ng-template>
        <ng-template amsCellTemplate="meals" let-row><span class="ams-cell" [title]="cellText(row, 'meals')">{{ mealsInRow(row.lines) }}</span></ng-template>
        <ng-template amsCellTemplate="servings" let-row><bdi class="ams-cell--whole" dir="ltr">{{ cellText(row, 'servings') }}</bdi></ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="pill(row.status).variant">{{ pill(row.status).label }}</ams-pill>
        </ng-template>
        <ng-template amsCellTemplate="action" let-row>
          @switch (stepOf(row)) {
            @case ('handOut') {
              <ams-button [disabled]="busy()" (click)="handOut(row)" [attr.data-testid]="'kmd-give-' + row.number">صرف</ams-button>
            }
            @case ('deliver') {
              <ams-button (click)="drawer.open(row.id)" [attr.data-testid]="'kmd-receive-' + row.number">تسليم</ams-button>
            }
          }
        </ng-template>
      </ams-table>
      <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="page().totalCount" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
    </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="kmd-filters">
      <ams-field label="النوع" kind="select" [optional]="true" emptyLabel="كل الأنواع" [options]="modes" [value]="mode()" (valueChange)="mode.set($event ?? '')" />
    </ams-dialog>
    <app-hand-out-create (saved)="onSaved($event)" (unsure)="handOuts.reload()" />
    <app-hand-out-window [handOutId]="drawer.id()" [refusal]="refusal()" (closed)="refusal.set(null); drawer.close()" (changed)="handOuts.reload()" (deleted)="onDeleted()" />
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class MealDistributionsList {
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  protected readonly drawer = drawerParam();
  protected readonly create = viewChild.required(HandOutCreate);

  protected readonly columns = COLUMNS;
  protected readonly modes = MODES;
  protected readonly enumLabel = enumLabel;
  protected readonly mealsInRow = mealsInRow;
  protected readonly canCreate = computed(() => this.permissions.has(KitchenPermissions.MealDistributions.Create));
  private readonly canConfirm = computed(() => this.permissions.has(KitchenPermissions.MealDistributions.Confirm));

  protected readonly list = signal<ListKey>('open');
  protected readonly search = signal('');
  protected readonly mode = signal('');
  protected readonly filtersOpen = signal(false);

  protected readonly handOuts = safeRxResource({
    params: () => ({ status: null, mode: this.mode() || null, supplierId: null }),
    stream: ({ params }) => this.api.distributions(params),
  });
  private readonly all = computed(() => (this.handOuts.hasValue() ? this.handOuts.value() : []));
  protected readonly lists = computed<readonly ReadyList<ListKey>[]>(() =>
    LISTS.map(({ key, label, holds }) => ({ key, label, on: key === this.list(), count: this.handOuts.hasValue() ? this.all().filter(holds).length : null })),
  );
  private readonly picked = computed(() => LISTS.find((l) => l.key === this.list()) ?? LISTS[0]);
  private readonly shown = computed(() =>
    this.all().filter((d) => this.picked().holds(d) && matchesSearch(this.search(), d.number, d.recipientNote, d.receiverName, this.who(d))),
  );
  protected readonly empty = computed(() => (this.search() || this.mode() ? 'لا يوجد صرف بهذا البحث.' : this.picked().empty));
  protected readonly paging = new PagingQuery(() => [this.list(), this.mode(), this.search()], { total: () => this.shown().length, fit: true });
  /** What is ticked: it goes with the rows, so another page, search or filter drops it. */
  protected readonly chosen = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.list(), this.mode(), this.search(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly exporting = injectDocumentsExport('meal-distributions');
  protected readonly page = computed(() => clientPage(this.shown(), this.paging.page(), this.paging.pageSize()));

  constructor() {
    // The families are named by the first of each row, so that is all a list asks for.
    effect(() => {
      const first = this.all().map((d) => d.lines.find((l) => l.familyId)?.familyId);
      this.reference.resolveBeneficiaries([...new Set(first.filter((id): id is string => !!id))]);
    });
    const query = inject(ActivatedRoute).snapshot.queryParamMap;
    const preset = { mealId: query.get('meal'), batchId: query.get('batch') };
    openOnNewParam(
      () => this.canCreate(),
      () => true,
      () => this.create().start(preset),
      ['meal', 'batch'],
    );
  }

  private readonly familyName = (id: string): string | null => this.reference.beneficiaries().get(id)?.fullNameAr ?? null;
  protected who(d: MealDistributionSummary): string {
    return recipientText(d, this.familyName);
  }

  protected readonly rowId = (d: MealDistributionSummary): string => d.id;
  protected readonly cellText = (d: MealDistributionSummary, key: string): string => {
    switch (key) {
      case 'meals':
        return mealsText(d.lines);
      case 'planned':
        return formatDateOnly(d.plannedDate);
      case 'servings':
        return [number(d.requested), d.dispatched > 0 ? number(d.dispatched) : '—', number(d.delivered)].join(' / ');
      default:
        return '';
    }
  };

  protected pill(status: string) {
    return kitchenPill('mealDistributionStatus', status);
  }

  protected stepOf(d: MealDistributionSummary) {
    return handOutStep(d.status, this.canConfirm());
  }

  /** A hand-out refused on its row or by «حفظ وصرف»: its window opens and says why. */
  protected readonly refusal = signal<HandOutRefusal | null>(null);
  protected readonly busy = signal(false);

  protected async handOut(d: MealDistributionSummary): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.refusal.set(null);
    try {
      await firstValueFrom(this.api.dispatch(d.id));
      this.toast.show('صُرفت الوجبات. بقي التسليم.', 'success');
      this.handOuts.reload();
    } catch (e) {
      const text = e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الصرف.';
      this.refusal.set({ id: d.id, text });
      // Its own window says why, unless another hand-out is open there now.
      if (!this.drawer.id() || this.drawer.id() === d.id) this.drawer.open(d.id);
      else this.toast.show(`${isolate(d.number)}: ${text}`, 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  protected onSaved(saved: HandOutSaved): void {
    this.handOuts.reload();
    this.list.set('open');
    this.refusal.set(saved.refusal === null ? null : { id: saved.id, text: saved.refusal });
    if (saved.refusal === null) this.toast.show(saved.handedOut ? 'حُفظ وصُرف. بقي التسليم.' : 'حُفظ الصرف مسودة.', 'success');
    // A draft on purpose is done with; the other two go on in the window: to be delivered, or handed out again.
    if (saved.handedOut || saved.refusal !== null) this.drawer.open(saved.id);
  }

  protected onDeleted(): void {
    this.drawer.close();
    this.handOuts.reload();
  }
}
