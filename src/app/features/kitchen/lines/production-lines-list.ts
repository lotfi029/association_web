import { Component, computed, inject, signal, type Signal } from '@angular/core';
import { number } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import type { ProductionLineFacets, ProductionLineSummary, SeasonSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { ENUM_LABELS } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenListShell, statusChips } from '../shared/kitchen-list-shell';
import { KitchenRecordWindow } from '../shared/kitchen-record-window';
import { ProductionLinePage } from './production-line-page';

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'البند', stackRole: 'main' },
  { key: 'number', label: 'الرقم' },
  { key: 'date', label: 'التاريخ المخطط' },
  { key: 'meal', label: 'الوجبة' },
  { key: 'plan', label: 'الخطة' },
  { key: 'planned', label: 'مخطط', numeric: true },
  { key: 'produced', label: 'منتج', numeric: true },
  { key: 'open', label: 'مفتوح', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

const STATUS_ORDER = ['Draft', 'AwaitingMaterials', 'AwaitingPurchase', 'Ready', 'InProduction', 'PartiallyProduced', 'ToClose', 'Produced', 'ClosedShort', 'Cancelled'];

/** KW4 (BRD §9) → K-R2 (lists A): the header kitchen's production lines - search (number, line or request name, meal), status chips with the
 * server's counts (`/production-lines/facets`), the other filters in «الفلاتر», server paging (K-R0: no 500 cap). A row
 * opens the line's record `/kitchen/lines/:id`. */
@Component({
  selector: 'app-kitchen-production-lines-list',
  imports: [KitchenRecordWindow, ProductionLinePage, KitchenListShell, AmsEmpty, AmsField, AmsPagedTable, AmsPill, AmsCellTemplateDirective],
  template: `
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
        @if (canSeasons()) {
          <ams-field kind="select" label="الموسم" [options]="seasonOptions()" emptyLabel="كل المواسم" [value]="seasonId()" (valueChange)="seasonId.set($any($event))" />
        }
        <ams-field kind="select" label="الوجبة" [options]="mealOptions()" emptyLabel="كل الوجبات" [value]="mealId()" (valueChange)="mealId.set($any($event))" />
        <ams-field kind="date" label="من" [value]="from()" (valueChange)="from.set($any($event))" />
        <ams-field kind="date" label="إلى" [value]="to()" (valueChange)="to.set($any($event))" />
      </div>
      @if (lines.isLoading() && !lines.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (lines.error()) {
        <p class="error" role="alert">تعذّر تحميل البنود. <button type="button" class="linklike" (click)="lines.reload()">إعادة المحاولة</button></p>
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
    <app-kitchen-record-window [recordId]="openId()" title="بند الإنتاج" route="/kitchen/lines" (closed)="closeRecord()">
      @if (openId(); as rid) {
        <app-kitchen-production-line-page [recordId]="rid" (left)="closeRecord()" />
      }
    </app-kitchen-record-window>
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
  private readonly scope = inject(ScopeStore);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);

  protected readonly columns = COLUMNS;
  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly seasonId = signal<string | null>(null);
  protected readonly mealId = signal<string | null>(null);
  protected readonly from = signal<string | null>(null);
  protected readonly to = signal<string | null>(null);

  protected readonly canSeasons = computed(() => this.permissions.has(KitchenPermissions.Seasons.View));
  private readonly seasons = safeHttpResource<readonly SeasonSummary[]>(() =>
    this.canSeasons() ? { url: '/api/kitchen/seasons', params: clean({ kitchenId: this.scope.selectedKitchenId() }) } : undefined,
  );
  protected readonly seasonOptions = computed<readonly FieldOption[]>(() =>
    (this.seasons.value() ?? []).map((s) => ({ value: s.id, label: s.nameAr })),
  );
  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.reference.meals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  );
  protected readonly filtersChosen = computed(() => [this.seasonId(), this.mealId(), this.from(), this.to()].filter((v) => !!v).length);
  protected readonly filtered = computed(() => this.filtersChosen() > 0 || !!this.search() || this.chip() !== 'all');

  /** Every filter but the status: the facets' query (the chips keep counting the other statuses). */
  private readonly baseFilters = computed(() =>
    clean({
      kitchenId: this.scope.selectedKitchenId(),
      seasonId: this.seasonId(),
      mealId: this.mealId(),
      from: this.from(),
      to: this.to(),
      search: this.search(),
    }),
  );
  protected readonly paging = new PagingQuery(() => [this.baseFilters(), this.chip()], { firstPage: 0, total: () => this.total() });
  protected readonly lines = safeHttpResource<readonly ProductionLineSummary[]>(() => ({
    url: '/api/kitchen/production-lines',
    params: { ...this.baseFilters(), ...(this.chip() === 'all' ? {} : { status: this.chip() }), ...this.paging.params() },
  }));
  private readonly facets = safeHttpResource<ProductionLineFacets>(() => ({
    url: '/api/kitchen/production-lines/facets',
    params: this.baseFilters(),
  }));
  protected readonly rows = computed(() => this.lines.value() ?? []);
  protected readonly total: Signal<number> = computed((): number => totalCount(this.lines.headers(), this.lines.value()?.length ?? 0));
  protected readonly chips = computed(() =>
    statusChips(
      STATUS_ORDER,
      ENUM_LABELS.kitchenLineStatus,
      this.facets.value()?.facets['status'] ?? null,
      this.chip(),
    ),
  );

  protected clearFilters(): void {
    this.seasonId.set(null);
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
      case 'plan':
        return r.operationalPlanNumber ?? 'بلا خطة';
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
