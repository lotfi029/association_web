import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal, type Signal } from '@angular/core';
import { firstValueFrom, switchMap, timer } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number, qty } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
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
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { formatDateOnly, todayCairo } from '@util/date';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { totalCount } from '@util/server-paging';
import { kitchenPill } from '../shared/kitchen-pill';
import { lineAddress } from './line-address';
import { lineFacts, lineNeed } from './line-facts';
import { LineInput, lineDraftError, lineDraftName, type LineDraft } from './line-input';
import type { LineAction, LineActionId } from './line-now';
import { KitchenLineWindow } from './line-window';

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
 * PNK: «بند إنتاج جديد» (`?new=1`) opens the create window - the line's fields, its fund and warehouse, each with a
 * «الافتراضي» box that fills the production settings' default.
 */
@Component({
  selector: 'app-kitchen-production-lines-list',
  imports: [
    KitchenLineWindow,
    LineInput,
    AmsButton,
    AmsCellTemplateDirective,
    AmsDateRange,
    AmsDialog,
    AmsField,
    AmsListFrame,
    AmsPager,
    AmsPill,
    AmsQuickCreate,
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
        <ams-button listCreate variant="primary" (click)="openCreate()" data-testid="lines-new">بند إنتاج جديد</ams-button>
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
      (tabChange)="line.moveTo($event)"
      (closed)="closeRecord()"
    />
    <ams-quick-create
      [(open)]="createOpen"
      title="بند إنتاج جديد"
      saveLabel="إنشاء البند"
      [busy]="busy()"
      [showMore]="false"
      (saved)="create()"
      testId="line-create"
    >
      <app-kitchen-line-input [(value)]="draft" />
      <div class="pick">
        <ams-field
          kind="select"
          label="الصندوق"
          [options]="fundOptions()"
          emptyLabel="اختر الصندوق"
          [value]="newFundId()"
          [disabled]="useDefaultFund()"
          (valueChange)="newFundId.set($any($event) || null)"
        />
        <label class="check">
          <input
            type="checkbox"
            [checked]="useDefaultFund()"
            [disabled]="!defaults()?.defaultFundId"
            (change)="setDefaultFund($any($event.target).checked)"
            data-testid="line-default-fund"
          />
          اختر الصندوق الافتراضي للمطبخ
        </label>
        <ams-field
          kind="select"
          label="المخزن"
          [options]="createWarehouseOptions()"
          emptyLabel="اختر من مخازن المطبخ"
          [value]="newWarehouseId()"
          [disabled]="useDefaultWarehouse()"
          (valueChange)="newWarehouseId.set($any($event) || null)"
        />
        <label class="check">
          <input
            type="checkbox"
            [checked]="useDefaultWarehouse()"
            [disabled]="!defaults()?.defaultWarehouseId"
            (change)="setDefaultWarehouse($any($event.target).checked)"
            data-testid="line-default-warehouse"
          />
          اختر المخزن الافتراضي للمطبخ
        </label>
      </div>
      <ams-field
        kind="textarea"
        label="ملاحظات (اختياري)"
        [value]="newNotes()"
        (valueChange)="newNotes.set($any($event) ?? '')"
        data-testid="line-notes"
      />
      @if (preview.value(); as pv) {
        <section class="preview" aria-label="المواد المطلوبة">
          <h3 class="preview__title">المواد المطلوبة</h3>
          @if (pv.items.length === 0) {
            <p class="hint">لا توجد مكونات في الوصفة الحالية.</p>
          } @else {
            <div class="preview__scroll">
              <table class="preview__table">
                <thead>
                  <tr>
                    <th scope="col">المادة</th>
                    <th scope="col">المطلوب</th>
                    <th scope="col">في مخزون المطبخ</th>
                    <th scope="col">في المخزن</th>
                    <th scope="col">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  @for (i of pv.items; track i.itemId) {
                    <tr>
                      <td>{{ i.itemNameAr ?? '—' }}</td>
                      <td>{{ qtyText(i.needed, i.unitNameAr) }}</td>
                      <td>{{ qtyText(i.inStore, i.unitNameAr) }}</td>
                      <td>{{ qtyText(i.inWarehouse, i.unitNameAr) }}</td>
                      <td>{{ i.enough ? 'متوفر' : 'ناقص' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <p class="hint">
              {{
                pv.allEnough
                  ? 'كل المواد متوفرة.'
                  : 'بعض المواد ناقصة - يمكن طلبها بأمر شراء بعد اعتماد البند.'
              }}
              @if (pv.estimatedTotal !== null) {
                التكلفة التقديرية {{ moneyText(pv.estimatedTotal) }}
                @if (pv.estimatedPerServing !== null) {
                  ({{ moneyText(pv.estimatedPerServing) }} للوجبة)
                }
                .
              }
            </p>
            <p class="hint">
              الكميات = كمية الوصفة للوجبة الواحدة × عدد الوجبات (لا تُقرَّب إلى دفعات كاملة؛ الوحدة
              غير القابلة للكسر تُقرَّب لأعلى). تكلفة البند = تكلفة الوجبة الواحدة × عدد الوجبات.
            </p>
          }
        </section>
      } @else if (preview.isLoading()) {
        <p class="hint">جارٍ حساب المواد…</p>
      }
      @if (canReadSettings() && (!defaults()?.defaultFundId || !defaults()?.defaultWarehouseId)) {
        <p class="hint">لا يوجد صندوق أو مخزن افتراضي في «المخازن والقيم الافتراضية» - اختر من القائمة.</p>
      }
      @if (createError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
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
  /** Something may have been done in the window: the rows, the counts and what each line needs. */
  protected closeRecord(): void {
    this.line.close();
    this.startWith.set(null);
    this.lines.reload();
    this.facets.reload();
    this.todayFacets.reload();
    this.facts.reload();
  }
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly production = inject(KitchenProductionApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);

  protected readonly columns = COLUMNS;
  protected readonly number = number;
  protected readonly list = signal<ListKey>('today');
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
          const action = now?.action && this.permissions.hasAny(now.action.anyOf) ? now.action : null;
          return [l.id, { need: lineNeed(l, now), action, nothing: !now || (!now.action && now.step !== 'ordering') }] as const;
        }),
      ),
  );
  protected nextOf(l: ProductionLineSummary): { readonly need: string; readonly action: LineAction | null; readonly nothing: boolean } {
    return this.nexts().get(l.id)!;
  }

  /** PNK: the create window. */
  protected readonly canCreate = computed(() =>
    this.permissions.has(KitchenPermissions.Production.Create),
  );
  protected readonly createOpen = signal(false);
  protected readonly busy = signal(false);
  protected readonly createError = signal<string | null>(null);
  protected readonly draft = signal<LineDraft>({
    mealId: null,
    servings: null,
    plannedDate: null,
    nameAr: null,
  });
  protected readonly newFundId = signal<string | null>(null);
  protected readonly newWarehouseId = signal<string | null>(null);
  protected readonly newNotes = signal('');
  /** KL-A6: a line picks its warehouse only from «مخازن المطبخ». */
  private readonly kitchenWarehouses = safeRxResource({
    params: () => (this.canCreate() ? true : undefined),
    stream: () => this.production.kitchenWarehouses(),
  });
  protected readonly createWarehouseOptions = computed<readonly FieldOption[]>(() =>
    (this.kitchenWarehouses.value() ?? [])
      .filter((w) => w.warehouseIsActive)
      .map((w) => ({ value: w.warehouseId, label: w.warehouseNameAr ?? '—' })),
  );
  /** B3: what the recipe needs and whether the warehouse holds it, before the line exists. */
  protected readonly preview = safeRxResource({
    params: () => {
      const d = this.draft();
      const servings = d.servings ?? 0;
      return this.createOpen() && d.mealId && servings > 0
        ? { mealId: d.mealId, servings, warehouseId: this.newWarehouseId() }
        : undefined;
    },
    stream: ({ params }) =>
      timer(300).pipe(
        switchMap(() =>
          this.production.linePreview(params.mealId, params.servings, null, params.warehouseId),
        ),
      ),
  });
  protected readonly qtyText = (value: number, unit: string | null) => qty(value, unit);
  protected readonly moneyText = (value: number | null) => money(value);
  protected readonly useDefaultFund = signal(false);
  protected readonly useDefaultWarehouse = signal(false);
  /** The defaults are read with their own permission; without it the window opens with none. */
  protected readonly canReadSettings = computed(() => this.permissions.has(KitchenPermissions.Settings.View));
  private readonly settings = safeRxResource({
    params: () => (this.canCreate() && this.canReadSettings() ? true : undefined),
    stream: () => this.production.settings(),
  });
  protected readonly defaults = computed(() => this.settings.value() ?? null);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
    openOnNewParam(
      () => this.canCreate(),
      () => !this.settings.isLoading(),
      () => this.openCreate(),
    );
  }

  protected openCreate(): void {
    const d = this.defaults();
    this.draft.set({ mealId: null, servings: null, plannedDate: todayCairo(), nameAr: null });
    this.useDefaultFund.set(!!d?.defaultFundId);
    this.useDefaultWarehouse.set(!!d?.defaultWarehouseId);
    this.newFundId.set(d?.defaultFundId ?? null);
    this.newWarehouseId.set(d?.defaultWarehouseId ?? null);
    this.newNotes.set('');
    this.createError.set(null);
    this.createOpen.set(true);
  }

  protected setDefaultFund(on: boolean): void {
    this.useDefaultFund.set(on);
    if (on) this.newFundId.set(this.defaults()?.defaultFundId ?? null);
  }

  protected setDefaultWarehouse(on: boolean): void {
    this.useDefaultWarehouse.set(on);
    if (on) this.newWarehouseId.set(this.defaults()?.defaultWarehouseId ?? null);
  }

  protected async create(): Promise<void> {
    const d = this.draft();
    const problem =
      lineDraftError(d) ??
      (!this.newFundId() ? 'اختر الصندوق.' : null) ??
      (!this.newWarehouseId() ? 'اختر المخزن.' : null);
    if (problem) {
      this.createError.set(problem);
      return;
    }
    this.busy.set(true);
    this.createError.set(null);
    try {
      const created = await firstValueFrom(
        this.production.createLine({
          mealId: d.mealId!,
          servings: d.servings!,
          plannedDate: d.plannedDate!,
          recipeVersionId: null,
          sponsorSupplierId: null,
          fundId: this.newFundId(),
          warehouseId: this.newWarehouseId(),
          nameAr: lineDraftName(d),
          notes: this.newNotes().trim() || null,
        }),
      );
      this.toast.show('أُنشئ بند الإنتاج.', 'success');
      this.createOpen.set(false);
      this.lines.reload();
      this.openRecord(created.id);
    } catch (e) {
      this.createError.set(
        e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر إنشاء البند.',
      );
    } finally {
      this.busy.set(false);
    }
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
