import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import type { ProductionLineSummary, SeasonSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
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
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'البند', stackRole: 'main' },
  { key: 'date', label: 'التاريخ المخطط' },
  { key: 'meal', label: 'الوجبة' },
  { key: 'plan', label: 'الخطة' },
  { key: 'planned', label: 'مخطط', numeric: true },
  { key: 'produced', label: 'منتج', numeric: true },
  { key: 'open', label: 'مفتوح', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

/** KW4 (BRD §9, prototype `lines`): the production lines of the header kitchen - filters (season, meal, status, planned
 * date range), client paging (the API answers ≤ 500 rows), a row opens the line card `/kitchen/lines/:id`. */
@Component({
  selector: 'app-kitchen-production-lines-list',
  imports: [AmsPhoneFilters, AmsCard, AmsEmpty, AmsField, AmsPagedTable, AmsPill, AmsCellTemplateDirective],
  template: `
    <div class="pagehead">
      <div>
        <h1>بنود الإنتاج</h1>
        <p>كل بند = وجبة واحدة بكمية. افتح البند لرؤية ملفه الكامل.</p>
      </div>
    </div>
    <ams-card [flush]="true">
      <div class="filters" data-testid="lines-filters">
        <ams-phone-filters>
        @if (canSeasons()) {
          <ams-field kind="select" label="الموسم" [options]="seasonOptions()" emptyLabel="كل المواسم" [value]="seasonId()" (valueChange)="seasonId.set($any($event))" />
        }
        <ams-field kind="select" label="الوجبة" [options]="mealOptions()" emptyLabel="كل الوجبات" [value]="mealId()" (valueChange)="mealId.set($any($event))" />
        <ams-field kind="select" label="الحالة" [options]="statusOptions" emptyLabel="كل الحالات" [value]="status()" (valueChange)="status.set($any($event))" />
        <ams-field kind="date" label="من" [value]="from()" (valueChange)="from.set($any($event))" />
        <ams-field kind="date" label="إلى" [value]="to()" (valueChange)="to.set($any($event))" />
        </ams-phone-filters>
      </div>
      @if (lines.isLoading() && !lines.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (lines.error()) {
        <p class="error" role="alert">تعذّر تحميل البنود. <button type="button" class="linklike" (click)="lines.reload()">إعادة المحاولة</button></p>
      } @else if (rows().length === 0) {
        <ams-empty message="لا توجد بنود إنتاج." />
      } @else {
        @if (matching() > rows().length) {
          <p class="note" role="status" data-testid="lines-capped">يُعرض أحدث {{ rows().length }} بندًا من {{ matching() }} — ضيّق التصفية (الموسم أو الوجبة أو التاريخ) لترى الباقي.</p>
        }
        <ams-paged-table
          label="بنود الإنتاج"
          [columns]="columns"
          [rows]="page().rows"
          [page]="paging.page()"
          [pageSize]="paging.pageSize()"
          [totalCount]="page().totalCount"
          (pageChanged)="paging.changed($event)"
          [rowId]="rowId"
          [cellText]="cellText"
          (rowClicked)="open($event)"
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
    </ams-card>
  `,
  styleUrl: './kitchen-page.scss',
})
export class ProductionLinesList {
  private readonly router = inject(Router);
  private readonly scope = inject(ScopeStore);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);

  protected readonly columns = COLUMNS;
  protected readonly seasonId = signal<string | null>(null);
  protected readonly mealId = signal<string | null>(null);
  protected readonly status = signal<string | null>(null);
  protected readonly from = signal<string | null>(null);
  protected readonly to = signal<string | null>(null);

  protected readonly canSeasons = computed(() => this.permissions.has(KitchenPermissions.Seasons.View));
  private readonly seasons = safeHttpResource<readonly SeasonSummary[]>(() =>
    this.canSeasons() ? { url: '/api/kitchen/seasons', params: kitchenParam(this.scope.selectedKitchenId()) } : undefined,
  );
  protected readonly seasonOptions = computed<readonly FieldOption[]>(() =>
    (this.seasons.value() ?? []).map((s) => ({ value: s.id, label: s.nameAr })),
  );
  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.reference.meals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  );
  protected readonly statusOptions: readonly FieldOption[] = Object.entries(ENUM_LABELS.kitchenLineStatus).map(([value, label]) => ({ value, label }));

  protected readonly lines = safeHttpResource<readonly ProductionLineSummary[]>(() => ({
    url: '/api/kitchen/production-lines',
    params: clean({
      kitchenId: this.scope.selectedKitchenId(),
      seasonId: this.seasonId(),
      mealId: this.mealId(),
      status: this.status(),
      from: this.from(),
      to: this.to(),
    }),
  }));
  protected readonly rows = computed(() => this.lines.value() ?? []);
  /** The API returns the newest 500 and says in X-Total-Count how many match. */
  protected readonly matching = computed(() => totalCount(this.lines.headers(), this.rows().length));
  protected readonly paging = new PagingQuery(
    () => [this.scope.selectedKitchenId(), this.seasonId(), this.mealId(), this.status(), this.from(), this.to()],
    { total: () => this.rows().length },
  );
  protected readonly page = computed(() => clientPage(this.rows(), this.paging.page(), this.paging.pageSize()));

  protected readonly rowId = (r: ProductionLineSummary) => r.id;
  protected readonly cellText = (r: ProductionLineSummary, key: string): string => {
    switch (key) {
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
  protected open(row: ProductionLineSummary): void {
    void this.router.navigate(['/kitchen/lines', row.id]);
  }
}

function kitchenParam(kitchenId: string | null): Record<string, string> {
  return kitchenId ? { kitchenId } : {};
}

function clean(params: Record<string, string | null>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v) out[k] = v;
  return out;
}
