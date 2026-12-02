import { Component, computed, effect, inject, signal } from '@angular/core';
import { money, number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import type { ProductionRunSummary } from '@data/kitchen/models/kv2.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatDateOnly, formatInstantCairo } from '@util/date';
import { safeHttpResource } from '@util/safe-resource';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { KitchenListShell, matchesSearch } from '../shared/kitchen-list-shell';
import { KitchenRecordWindow } from '../shared/kitchen-record-window';
import { ProductionRunPage } from './production-run-page';
import { LineNamesStore } from '@data/kitchen/line-names.store';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'التشغيلة', stackRole: 'main' },
  { key: 'line', label: 'البند' },
  { key: 'date', label: 'التاريخ' },
  { key: 'time', label: 'من — إلى' },
  { key: 'servings', label: 'الحصص', numeric: true },
  { key: 'cost', label: 'التكلفة', numeric: true },
  { key: 'perServing', label: 'تكلفة الحصة', numeric: true },
  { key: 'batch', label: 'الدفعة' },
];

/** KW4 (BRD §11): the confirmed runs of the header kitchen (`GET /api/kitchen/production-runs`); money «—» without
 * `Kitchen.Costing.View`. A row opens `/kitchen/runs/:id`. */
@Component({
  selector: 'app-kitchen-production-runs-list',
  imports: [KitchenRecordWindow, ProductionRunPage, KitchenListShell, AmsEmpty, AmsPagedTable, AmsCellTemplateDirective],
  template: `
    <div class="pagehead">
      <div>
        <h1>دفعات التشغيل</h1>
        <p>كل تشغيلة مؤكدة تخصم المواد من مخزن المطبخ وتنشئ دفعة وجبات.</p>
      </div>
    </div>
    <app-kitchen-list-shell testId="runs" searchPlaceholder="ابحث برقم التشغيلة أو البند أو الدفعة" [(search)]="search" [kpis]="kpis()" [total]="filtered().length" unit="تشغيلة">
      @if (runs.isLoading() && !runs.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (runs.error()) {
        <p class="error" role="alert">تعذّر تحميل التشغيلات. <button type="button" class="linklike" (click)="runs.reload()">إعادة المحاولة</button></p>
      } @else if (filtered().length === 0) {
        <ams-empty [message]="rows().length ? 'لا نتائج لهذا البحث.' : 'لا توجد تشغيلات.'" />
      } @else {
        <ams-paged-table
          label="دفعات التشغيل"
          [stack]="true"
          [customizable]="false"
          [columns]="columns"
          [rows]="page().rows"
          [page]="paging.page()"
          [pageSize]="paging.pageSize()"
          [totalCount]="page().totalCount"
          (pageChanged)="paging.changed($event)"
          [rowId]="rowId"
          [cellText]="cellText"
          (rowClicked)="openRecord($event.id)"
        >
          <ng-template amsCellTemplate="number" let-row><span dir="ltr">{{ row.number }}</span></ng-template>
          <ng-template amsCellTemplate="line" let-row><bdi>{{ lineNames.label(row.lineId, row.lineNumber) }}</bdi></ng-template>
        </ams-paged-table>
      }
    </app-kitchen-list-shell>
    <app-kitchen-record-window [recordId]="openId()" title="التشغيلة" route="/kitchen/runs" (closed)="closeRecord()">
      @if (openId(); as rid) {
        <app-kitchen-production-run-page [recordId]="rid" (left)="closeRecord()" />
      }
    </app-kitchen-record-window>
  `,
  styleUrl: './kitchen-page.scss',
})
export class ProductionRunsList {
  /** K-R3 (record A): the row opened in its floating window. */
  protected readonly openId = signal<string | null>(null);
  protected openRecord(id: string): void {
    this.openId.set(id);
  }
  protected closeRecord(): void {
    this.openId.set(null);
    this.runs.reload();
  }
  private readonly scope = inject(ScopeStore);

  protected readonly columns = COLUMNS;
  protected readonly runs = safeHttpResource<readonly ProductionRunSummary[]>(() => {
    const kitchenId = this.scope.selectedKitchenId();
    const params: Record<string, string> = kitchenId ? { kitchenId } : {};
    return { url: '/api/kitchen/production-runs', params };
  });
  protected readonly lineNames = inject(LineNamesStore);
  protected readonly rows = computed(() => this.runs.value() ?? []);
  private readonly resolveNames = effect(() => this.lineNames.resolve(this.rows().map((r) => r.lineId)));
  protected readonly search = signal('');
  protected readonly filtered = computed(() => this.rows().filter((r) => matchesSearch(this.search(), r.number, r.lineNumber, this.lineNames.label(r.lineId, r.lineNumber), r.batchNumber)));
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const rows = this.rows();
    const costs = rows.filter((r) => r.cost !== null);
    return [
      { key: 'runs', label: 'التشغيلات', value: number(rows.length) },
      { key: 'servings', label: 'الحصص المنتجة', value: number(rows.reduce((a, r) => a + r.servings, 0)) },
      ...(costs.length ? [{ key: 'cost', label: 'تكلفة التشغيلات', value: money(costs.reduce((a, r) => a + (r.cost ?? 0), 0)) }] : []),
    ];
  });
  protected readonly paging = new PagingQuery(() => [this.scope.selectedKitchenId(), this.search()], { total: () => this.filtered().length });
  protected readonly page = computed(() => clientPage(this.filtered(), this.paging.page(), this.paging.pageSize()));

  protected readonly rowId = (r: ProductionRunSummary) => r.id;
  protected readonly cellText = (r: ProductionRunSummary, key: string): string => {
    switch (key) {
      case 'number':
        return r.number;
      case 'line':
        return this.lineNames.label(r.lineId, r.lineNumber);
      case 'date':
        return formatDateOnly(r.runDate);
      case 'time':
        return `${formatInstantCairo(r.startAtUtc)} — ${formatInstantCairo(r.endAtUtc)}`;
      case 'servings':
        return number(r.servings);
      case 'cost':
        return money(r.cost);
      case 'perServing':
        return money(r.costPerServing);
      case 'batch':
        return r.batchNumber ?? '—';
      default:
        return '';
    }
  };
}
