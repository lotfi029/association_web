import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, type Signal } from '@angular/core';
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
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatDateOnly, todayCairo } from '@util/date';
import { ENUM_LABELS } from '@util/enum-labels';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { totalCount } from '@util/server-paging';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenListShell, statusChips } from '../shared/kitchen-list-shell';
import { KitchenRecordWindow } from '../shared/kitchen-record-window';
import { LineInput, lineDraftError, lineDraftName, type LineDraft } from './line-input';
import { ProductionLinePage } from './production-line-page';

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'البند', stackRole: 'main' },
  { key: 'number', label: 'الرقم' },
  { key: 'date', label: 'التاريخ المخطط' },
  { key: 'meal', label: 'الوجبة' },
  { key: 'planned', label: 'مخطط', numeric: true },
  { key: 'produced', label: 'منتج', numeric: true },
  { key: 'open', label: 'مفتوح', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

const STATUS_ORDER = [
  'Draft',
  'AwaitingMaterials',
  'AwaitingPurchase',
  'Ready',
  'InProduction',
  'PartiallyProduced',
  'ToClose',
  'Produced',
  'ClosedShort',
  'Cancelled',
];

/** KW4 (BRD §9) → K-R2 (lists A): the header kitchen's production lines - search (number, line or request name, meal), status chips with the
 * server's counts (`/production-lines/facets`), the other filters in «الفلاتر», server paging (K-R0: no 500 cap). A row
 * opens the line's record `/kitchen/lines/:id`. PNK: «بند إنتاج جديد» (`?new=1`) opens the floating create window - the
 * line's fields, its fund and warehouse, each with a «الافتراضي» box that fills the production settings' default. */
@Component({
  selector: 'app-kitchen-production-lines-list',
  imports: [
    KitchenRecordWindow,
    ProductionLinePage,
    KitchenListShell,
    LineInput,
    AmsButton,
    AmsEmpty,
    AmsField,
    AmsPagedTable,
    AmsPill,
    AmsQuickCreate,
    AmsCellTemplateDirective,
  ],
  template: `
    @if (canCreate()) {
      <div class="head">
        <span></span>
        <div class="actions">
          <ams-button variant="primary" (click)="openCreate()" data-testid="lines-new"
            >بند إنتاج جديد</ams-button
          >
        </div>
      </div>
    }
    <app-kitchen-list-shell
      testId="lines"
      searchPlaceholder="ابحث باسم البند أو رقمه أو الوجبة أو الطلب"
      [(search)]="search"
      [chips]="chips()"
      [(chip)]="chip"
      [hasFilters]="true"
      [filtersChosen]="filtersChosen()"
      [total]="total()"
      unit="بند"
      (cleared)="clearFilters()"
    >
      <div shellFilters class="shell-filters" data-testid="lines-filters">
        <ams-field
          kind="select"
          label="المخزن"
          [options]="warehouseOptions()"
          emptyLabel="كل المخازن"
          [value]="warehouseId()"
          (valueChange)="warehouseId.set($any($event) || null)"
        />
        <ams-field
          kind="select"
          label="الصندوق"
          [options]="fundOptions()"
          emptyLabel="كل الصناديق"
          [value]="fundId()"
          (valueChange)="fundId.set($any($event) || null)"
        />
        <ams-field
          kind="select"
          label="الوجبة"
          [options]="mealOptions()"
          emptyLabel="كل الوجبات"
          [value]="mealId()"
          (valueChange)="mealId.set($any($event))"
        />
        <ams-field kind="date" label="من" [value]="from()" (valueChange)="from.set($any($event))" />
        <ams-field kind="date" label="إلى" [value]="to()" (valueChange)="to.set($any($event))" />
      </div>
      @if (lines.isLoading() && !lines.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (lines.error()) {
        <p class="error" role="alert">
          تعذّر تحميل البنود.
          <button type="button" class="linklike" (click)="lines.reload()">إعادة المحاولة</button>
        </p>
      } @else if (rows().length === 0) {
        <ams-empty [message]="filtered() ? 'لا نتائج لهذه الفلاتر.' : 'لا توجد بنود إنتاج.'" />
      } @else {
        <ams-paged-table
          label="بنود الإنتاج"
          [stack]="true"
          [customizable]="false"
          [columns]="columns"
          [rows]="rows()"
          [page]="paging.page()"
          [pageSize]="paging.pageSize()"
          [totalCount]="total()"
          (pageChanged)="paging.changed($event)"
          [rowId]="rowId"
          [cellText]="cellText"
          (rowClicked)="openRecord($event.id)"
        >
          <ng-template amsCellTemplate="number" let-row>
            <span dir="ltr">{{ row.number }}</span>
          </ng-template>
          <ng-template amsCellTemplate="status" let-row>
            @let p = pill(row.status);
            <ams-pill [variant]="p.variant">{{ p.label }}</ams-pill>
          </ng-template>
        </ams-paged-table>
      }
    </app-kitchen-list-shell>
    <app-kitchen-record-window
      [recordId]="openId()"
      title="بند الإنتاج"
      route="/kitchen/lines"
      (closed)="closeRecord()"
    >
      @if (openId(); as rid) {
        <app-kitchen-production-line-page [recordId]="rid" (left)="closeRecord()" />
      }
    </app-kitchen-record-window>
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
        <p class="hint">لا يوجد صندوق أو مخزن افتراضي في «إعدادات الإنتاج» - اختر من القائمة.</p>
      }
      @if (createError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
  `,
  styleUrl: './kitchen-page.scss',
})
export class ProductionLinesList {
  /** K-R3 (record A): the row opened in its floating window. */
  protected readonly openId = signal<string | null>(null);
  protected openRecord(id: string): void {
    this.openId.set(id);
  }
  protected closeRecord(): void {
    this.openId.set(null);
    this.lines.reload();
  }
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly production = inject(KitchenProductionApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);

  protected readonly columns = COLUMNS;
  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly warehouseId = signal<string | null>(null);
  protected readonly fundId = signal<string | null>(null);
  protected readonly mealId = signal<string | null>(null);
  protected readonly from = signal<string | null>(null);
  protected readonly to = signal<string | null>(null);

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
    () =>
      [this.warehouseId(), this.fundId(), this.mealId(), this.from(), this.to()].filter((v) => !!v)
        .length,
  );
  protected readonly filtered = computed(
    () => this.filtersChosen() > 0 || !!this.search() || this.chip() !== 'all',
  );

  /** Every filter but the status: the facets' query (the chips keep counting the other statuses). */
  private readonly baseFilters = computed(() =>
    clean({
      warehouseId: this.warehouseId(),
      fundId: this.fundId(),
      mealId: this.mealId(),
      from: this.from(),
      to: this.to(),
      search: this.search(),
    }),
  );
  protected readonly paging = new PagingQuery(() => [this.baseFilters(), this.chip()], {
    firstPage: 0,
    total: () => this.total(),
  });
  protected readonly lines = safeHttpResource<readonly ProductionLineSummary[]>(() => ({
    url: '/api/kitchen/production-lines',
    params: {
      ...this.baseFilters(),
      ...(this.chip() === 'all' ? {} : { status: this.chip() }),
      ...this.paging.params(),
    },
  }));
  private readonly facets = safeHttpResource<ProductionLineFacets>(() => ({
    url: '/api/kitchen/production-lines/facets',
    params: this.baseFilters(),
  }));
  protected readonly rows = computed(() => this.lines.value() ?? []);
  protected readonly total: Signal<number> = computed((): number =>
    totalCount(this.lines.headers(), this.lines.value()?.length ?? 0),
  );
  protected readonly chips = computed(() =>
    statusChips(
      STATUS_ORDER,
      ENUM_LABELS.kitchenLineStatus,
      this.facets.value()?.facets['status'] ?? null,
      this.chip(),
    ),
  );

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
    this.from.set(null);
    this.to.set(null);
  }

  protected readonly rowId = (r: ProductionLineSummary) => r.id;
  protected readonly cellText = (r: ProductionLineSummary, key: string): string => {
    switch (key) {
      case 'name':
        return r.displayNameAr ?? r.mealNameAr ?? '—';
      case 'number':
        return r.number;
      case 'date':
        return formatDateOnly(r.plannedDate);
      case 'meal':
        return `${r.mealNameAr ?? '—'}${r.recipeVersionCode ? ` (${r.recipeVersionCode})` : ''}`;
      case 'planned':
        return number(r.plannedServings);
      case 'produced':
        return number(r.producedServings);
      case 'open':
        return number(r.openServings);
      case 'status':
        return kitchenPill('kitchenLineStatus', r.status).label;
      default:
        return '';
    }
  };
  protected pill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }
}

function clean(params: Record<string, string | null>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v) out[k] = v;
  return out;
}
