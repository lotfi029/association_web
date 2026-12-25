import { Component, computed, DestroyRef, inject, signal, viewChild, type Signal } from '@angular/core';
import { number } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { listParam } from '@core/router/list-param';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import type { ProductionLineFacets, ProductionLineSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { formatDateOnly, todayCairo } from '@util/date';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { kitchenPill } from '../shared/kitchen-pill';
import { lineAddress } from './line-address';
import { lineFacts, lineNeed } from './line-facts';
import { type LineAction, type LineActionId, mayTake } from './line-now';
import { KitchenLineWindow } from './line-window';
import { NewLine, type NewLineMade } from './new-line';
import type { LineArrival } from './window/line-store';

type ListKey = 'today' | 'waiting' | 'ready' | 'production' | 'produced' | 'all';
/** Every status a line shows but «ملغى». */
const NOT_CANCELLED = ['Draft', 'AwaitingMaterials', 'Ready', 'InProduction', 'Produced'];
/** `statuses`: what the list holds; none = every line, the drafts and the cancelled ones too. */
const LISTS: readonly { readonly key: ListKey; readonly label: string; readonly empty: string; readonly statuses: readonly string[] | null }[] = [
  { key: 'today', label: 'اليوم', empty: 'لا توجد بنود إنتاج لليوم.', statuses: NOT_CANCELLED },
  { key: 'waiting', label: 'تنتظر المواد', empty: 'لا يوجد بند ينتظر المواد.', statuses: ['AwaitingMaterials'] },
  { key: 'ready', label: 'جاهزة', empty: 'لا يوجد بند جاهز للإنتاج.', statuses: ['Ready'] },
  { key: 'production', label: 'قيد الإنتاج', empty: 'لا يوجد بند قيد الإنتاج.', statuses: ['InProduction'] },
  { key: 'produced', label: 'مُنتجة', empty: 'لم يُنتج أي بند بعد.', statuses: ['Produced'] },
  { key: 'all', label: 'الكل', empty: 'لا توجد بنود إنتاج بعد.', statuses: null },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'البند', stackRole: 'main' },
  { key: 'servings', label: 'الحصص' },
  { key: 'date', label: 'الموعد' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'need', label: 'ما يحتاجه الآن', stackRole: 'wide' },
  { key: 'action', label: 'الإجراء', stackRole: 'action' },
];

/**
 * «بنود الإنتاج» (association_docs#94): the lines, opening on today's. The ready lists, the filters and the pages are the
 * server's. A row opens the line's window (`?open=<id>`) and says what the line needs now; its button opens the window too and
 * runs that step (`lineNow`). The lines' read has only their status: the rest comes from `lineFacts`.
 * «بند إنتاج جديد» (`?new=1`) opens its own window (`new-line.ts`), which becomes the line.
 */
@Component({
  selector: 'app-kitchen-production-lines-list',
  imports: [
    KitchenLineWindow,
    NewLine,
    AmsButton,
    AmsCellTemplateDirective,
    AmsDateRange,
    AmsDialog,
    AmsField,
    AmsListFrame,
    AmsPager,
    AmsPill,
    AmsTable,
  ],
  template: `
    <ams-list-frame
      heading="بنود الإنتاج"
      testId="lines"
      searchLabel="بحث"
      searchPlaceholder="ابحث باسم البند أو رقمه"
      [searchMax]="100"
      [search]="typed()"
      [hasFilters]="true"
      [filtersChosen]="filtersChosen()"
      [lists]="lists()"
      [loading]="lines.isLoading()"
      [failed]="!!lines.error()"
      [rowCount]="rows().length"
      errorMessage="تعذّر تحميل بنود الإنتاج."
      [emptyTitle]="empty()"
      (searchTyped)="onSearch($event)"
      (filtersOpened)="filtersOpen.set(true)"
      (listPicked)="pick($event)"
      (retried)="lines.reload()"
    >
      @if (facts.failed()) {
        <span listSummary role="alert">
          تعذّر معرفة ما تحتاجه بعض البنود.
          <button type="button" class="linklike" (click)="facts.reload()">إعادة المحاولة</button>
        </span>
      }
      @if (canCreate()) {
        <ams-button listCreate variant="primary" (click)="newLine().start()" data-testid="lines-new">بند إنتاج جديد</ams-button>
      }
      <ams-table label="بنود الإنتاج" [stack]="true" [customizable]="false" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText" (rowClicked)="openRecord($event.id)">
        <ng-template amsCellTemplate="name" let-row>
          <div class="cell">
            <strong>{{ row.displayNameAr ?? row.mealNameAr ?? '—' }}</strong>
            <span>
              <bdi dir="ltr">{{ row.number }}</bdi>
              @if (row.nameAr && row.mealNameAr) {
                · {{ row.mealNameAr }}
              }
            </span>
          </div>
        </ng-template>
        <ng-template amsCellTemplate="servings" let-row>
          <div class="cell">
            <b>{{ number(row.plannedServings) }}</b>
            @if (row.producedServings > 0) {
              <span>أُنتج {{ number(row.producedServings) }}</span>
            }
          </div>
        </ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="pill(row.status).variant">{{ pill(row.status).label }}</ams-pill>
        </ng-template>
        <ng-template amsCellTemplate="need" let-row>
          @let next = nextOf(row);
          <span class="ams-row__now" [class.is-mine]="next.action" [class.is-none]="next.nothing">{{ next.need }}</span>
        </ng-template>
        <ng-template amsCellTemplate="action" let-row>
          @if (nextOf(row).action; as action) {
            <ams-button [disabled]="lines.isLoading() || facts.loading()" (click)="openRecord(row.id, action.id)" [attr.data-testid]="'line-do-' + row.number">{{ action.label }}</ams-button>
          }
        </ng-template>
      </ams-table>
      <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="total()" (pageChanged)="paging.changed($event)" />
    </ams-list-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="lines-filters">
      <div class="fields">
        <ams-field kind="select" label="الوجبة" [optional]="true" emptyLabel="كل الوجبات" [options]="mealOptions()" [value]="mealId()" (valueChange)="mealId.set($event || null)" />
        <ams-field kind="select" label="المخزن" [optional]="true" emptyLabel="كل المخازن" [options]="warehouseOptions()" [value]="warehouseId()" (valueChange)="warehouseId.set($event || null)" />
        <ams-field kind="select" label="الصندوق" [optional]="true" emptyLabel="كل الصناديق" [options]="fundOptions()" [value]="fundId()" (valueChange)="fundId.set($event || null)" />
        <ams-date-range [from]="from()" [to]="to()" (fromChange)="setDate(from, $event)" (toChange)="setDate(to, $event)" />
        @if (filtersChosen() > 0) {
          <div><ams-button variant="ghost" (click)="clearFilters()" data-testid="lines-filters-clear">مسح التصفية</ams-button></div>
        }
      </div>
    </ams-dialog>
    <app-kitchen-line-window
      [lineId]="line.id()"
      [tab]="line.tab()"
      [run]="line.run()"
      [startAction]="startWith()"
      [arrival]="arrival()"
      (tabChange)="line.moveTo($event)"
      (closed)="closeRecord()"
    />
    <app-kitchen-new-line (made)="onMade($event)" (unsure)="reread()" />
  `,
  styleUrl: './kitchen-page.scss',
  styles: `
    .cell { display: grid; gap: var(--s1); min-width: 0; overflow-wrap: anywhere; }
    .cell strong { color: var(--text); }
    .cell span { color: var(--text-3); font-size: var(--fs-sm); }
    .fields { display: grid; gap: var(--s3); }
  `,
})
export class ProductionLinesList {
  /** The line open in its window, kept in the address with its tab. */
  protected readonly line = lineAddress();
  /** The step the row's button asked for; none when only the row was pressed. */
  protected readonly startWith = signal<LineActionId | null>(null);
  protected openRecord(id: string, action: LineActionId | null = null): void {
    this.startWith.set(action);
    this.line.show(id);
  }
  protected closeRecord(): void {
    this.line.close();
    this.startWith.set(null);
    this.arrival.set(null);
    this.reread();
  }
  /** Something may have been done or made: the rows, the counts and what each line needs. */
  protected reread(): void {
    this.lines.reload();
    this.facets.reload();
    this.todayFacets.reload();
    this.facts.reload();
  }
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);

  protected readonly columns = COLUMNS;
  protected readonly number = number;
  /** `?list=` names it: the home's figures open their own. */
  protected readonly list = listParam(LISTS.map((l) => l.key), 'today');
  /** What is in the search box, and what is searched for once the typing stops. */
  protected readonly typed = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  protected readonly filtersOpen = signal(false);
  protected readonly warehouseId = signal<string | null>(null);
  protected readonly fundId = signal<string | null>(null);
  protected readonly mealId = signal<string | null>(null);
  protected readonly from = signal('');
  protected readonly to = signal('');

  private readonly warehouses = safeRxResource({
    params: () => true,
    stream: () => this.lookups.warehouses('All'),
  });
  private readonly funds = safeRxResource({
    params: () => true,
    stream: () => this.lookups.funds(),
  });
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    (this.warehouses.value() ?? [])
      .filter((w) => w.isActive)
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );
  protected readonly fundOptions = computed<readonly FieldOption[]>(() =>
    (this.funds.value() ?? [])
      .filter((f) => f.isActive)
      .map((f) => ({ value: f.id, label: f.nameAr })),
  );
  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.reference.meals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  );
  protected readonly filtersChosen = computed(
    () => [this.warehouseId(), this.fundId(), this.mealId(), this.from(), this.to()].filter((v) => !!v).length,
  );

  /** Every filter but the dates and the status. */
  private readonly baseFilters = computed(() =>
    clean({ warehouseId: this.warehouseId(), fundId: this.fundId(), mealId: this.mealId(), search: this.search() }),
  );
  /** With the chosen dates, the earlier one first: the API refuses an end before its start. */
  private readonly datedFilters = computed(() => {
    const [from, to] = [this.from(), this.to()];
    const turned = !!from && !!to && from > to;
    return { ...this.baseFilters(), ...clean(turned ? { from: to, to: from } : { from, to }) };
  });
  private todayFilters(): Record<string, string> {
    const today = todayCairo();
    return { ...this.baseFilters(), from: today, to: today };
  }
  private readonly picked = computed(() => LISTS.find((l) => l.key === this.list()) ?? LISTS[0]);

  protected readonly paging = new PagingQuery(() => [this.datedFilters(), this.list()], {
    firstPage: 0,
    total: () => this.total(),
  });
  protected readonly lines = safeHttpResource<readonly ProductionLineSummary[]>(() => {
    const { key, statuses } = this.picked();
    return {
      url: '/api/kitchen/production-lines',
      params: {
        ...(key === 'today' ? this.todayFilters() : this.datedFilters()),
        ...(statuses ? { status: statuses.join(',') } : {}),
        ...this.paging.params(),
      },
    };
  });
  private readonly facets = safeHttpResource<ProductionLineFacets>(() => ({
    url: '/api/kitchen/production-lines/facets',
    params: this.datedFilters(),
  }));
  private readonly todayFacets = safeHttpResource<ProductionLineFacets>(() => ({
    url: '/api/kitchen/production-lines/facets',
    params: this.todayFilters(),
  }));
  protected readonly rows = computed(() => this.lines.value() ?? []);
  protected readonly total: Signal<number> = computed((): number =>
    totalCount(this.lines.headers(), this.lines.value()?.length ?? 0),
  );
  /** Each count is what its list would show. */
  protected readonly lists = computed<readonly ReadyList<ListKey>[]>(() =>
    LISTS.map(({ key, label, statuses }) => {
      const counts = (key === 'today' ? this.todayFacets : this.facets).value()?.facets['status'];
      const count = counts ? (statuses ?? Object.keys(counts)).reduce((n, s) => n + (counts[s] ?? 0), 0) : null;
      return { key, label, on: key === this.list(), count };
    }),
  );
  protected readonly empty = computed(() => (this.search() || this.filtersChosen() ? 'لا توجد بنود بهذا البحث.' : this.picked().empty));

  protected onSearch(value: string): void {
    this.typed.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(value.trim()), 300);
  }

  /** «اليوم» and a chosen date exclude each other: the last one asked for wins. */
  protected pick(key: ListKey): void {
    if (key === 'today') {
      this.from.set('');
      this.to.set('');
    }
    this.list.set(key);
  }
  protected setDate(date: typeof this.from, value: string): void {
    date.set(value);
    if (value && this.list() === 'today') this.list.set('all');
  }

  // ─── what each line needs now ─────────────────────────────────────────────────────────────────────────────────────────
  protected readonly facts = lineFacts(this.rows);
  private readonly nexts = computed(
    () =>
      new Map(
        this.rows().map((l) => {
          const now = this.facts.next(l);
          const action = now?.action && mayTake(now.action, (p) => this.permissions.has(p)) ? now.action : null;
          return [l.id, { need: lineNeed(l, now), action, nothing: !now || (!now.action && now.step !== 'ordering') }] as const;
        }),
      ),
  );
  protected nextOf(l: ProductionLineSummary): { readonly need: string; readonly action: LineAction | null; readonly nothing: boolean } {
    return this.nexts().get(l.id)!;
  }

  protected readonly canCreate = computed(() =>
    this.permissions.has(KitchenPermissions.Production.Create),
  );
  protected readonly newLine = viewChild.required(NewLine);
  protected readonly arrival = signal<LineArrival | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
    openOnNewParam(
      () => this.canCreate(),
      () => true,
      () => this.newLine().start(),
    );
  }

  /** The window becomes the new line. */
  protected onMade({ id, arrival }: NewLineMade): void {
    this.arrival.set(arrival);
    this.reread();
    this.line.show(id);
  }

  protected clearFilters(): void {
    this.warehouseId.set(null);
    this.fundId.set(null);
    this.mealId.set(null);
    this.from.set('');
    this.to.set('');
  }

  protected readonly rowId = (r: ProductionLineSummary) => r.id;
  protected readonly cellText = (r: ProductionLineSummary, key: string): string => (key === 'date' ? formatDateOnly(r.plannedDate) : '');
  protected pill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }
}

function clean(params: Record<string, string | null>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v) out[k] = v;
  return out;
}
