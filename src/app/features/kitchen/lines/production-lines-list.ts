import { Component, computed, inject, signal, viewChild, type Signal } from '@angular/core';
import { number } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import type { ProductionLineFacets, ProductionLineSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { ENUM_LABELS } from '@util/enum-labels';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenListShell, statusChips } from '../shared/kitchen-list-shell';
import { lineAddress } from './line-address';
import { KitchenLineWindow } from './line-window';
import { NewLine, type NewLineMade } from './new-line';
import type { LineArrival } from './window/line-store';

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
 * opens the line's window (`?open=<id>`). «بند إنتاج جديد» (`?new=1`) opens its own window (`new-line.ts`), which becomes the line. */
@Component({
  selector: 'app-kitchen-production-lines-list',
  imports: [
    KitchenLineWindow,
    KitchenListShell,
    NewLine,
    AmsButton,
    AmsEmpty,
    AmsField,
    AmsPagedTable,
    AmsPill,
    AmsCellTemplateDirective,
  ],
  template: `
    @if (canCreate()) {
      <div class="head">
        <span></span>
        <div class="actions">
          <ams-button variant="primary" (click)="newLine().start()" data-testid="lines-new"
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
    <app-kitchen-line-window
      [lineId]="line.id()"
      [tab]="line.tab()"
      [run]="line.run()"
      [arrival]="arrival()"
      (tabChange)="line.moveTo($event)"
      (closed)="closeRecord()"
    />
    <app-kitchen-new-line (made)="onMade($event)" (unsure)="lines.reload()" />
  `,
  styleUrl: './kitchen-page.scss',
})
export class ProductionLinesList {
  /** The line open in its window, kept in the address with its tab. */
  protected readonly line = lineAddress();
  protected openRecord(id: string): void {
    this.line.show(id);
  }
  protected closeRecord(): void {
    this.line.close();
    this.arrival.set(null);
    this.lines.reload();
  }
  private readonly lookups = inject(KitchenLookupsApiService);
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
  protected readonly newLine = viewChild.required(NewLine);
  protected readonly arrival = signal<LineArrival | null>(null);

  constructor() {
    openOnNewParam(
      () => this.canCreate(),
      () => true,
      () => this.newLine().start(),
    );
  }

  /** The window becomes the new line. */
  protected onMade({ id, arrival }: NewLineMade): void {
    this.arrival.set(arrival);
    this.lines.reload();
    this.line.show(id);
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
