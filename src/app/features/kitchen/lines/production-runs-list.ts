import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { money, number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import type { ProductionRunSummary } from '@data/kitchen/models/kv2.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatDateOnly, formatInstantCairo } from '@util/date';
import { safeHttpResource } from '@util/safe-resource';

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
  imports: [AmsCard, AmsEmpty, AmsPagedTable, AmsCellTemplateDirective],
  template: `
    <div class="pagehead">
      <div>
        <h1>دفعات التشغيل</h1>
        <p>كل تشغيلة مؤكدة تخصم المواد من مخزن المطبخ وتنشئ دفعة وجبات.</p>
      </div>
    </div>
    <ams-card [flush]="true">
      @if (runs.isLoading() && !runs.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (runs.error()) {
        <p class="error" role="alert">تعذّر تحميل التشغيلات. <button type="button" class="linklike" (click)="runs.reload()">إعادة المحاولة</button></p>
      } @else if (rows().length === 0) {
        <ams-empty message="لا توجد تشغيلات." />
      } @else {
        <ams-paged-table
          label="دفعات التشغيل"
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
          <ng-template amsCellTemplate="number" let-row><span dir="ltr">{{ row.number }}</span></ng-template>
          <ng-template amsCellTemplate="line" let-row><span dir="ltr">{{ row.lineNumber ?? '—' }}</span></ng-template>
        </ams-paged-table>
      }
    </ams-card>
  `,
  styleUrl: './kitchen-page.scss',
})
export class ProductionRunsList {
  private readonly router = inject(Router);
  private readonly scope = inject(ScopeStore);

  protected readonly columns = COLUMNS;
  protected readonly runs = safeHttpResource<readonly ProductionRunSummary[]>(() => {
    const kitchenId = this.scope.selectedKitchenId();
    const params: Record<string, string> = kitchenId ? { kitchenId } : {};
    return { url: '/api/kitchen/production-runs', params };
  });
  protected readonly rows = computed(() => this.runs.value() ?? []);
  protected readonly paging = new PagingQuery(() => [this.scope.selectedKitchenId()], { total: () => this.rows().length });
  protected readonly page = computed(() => clientPage(this.rows(), this.paging.page(), this.paging.pageSize()));

  protected readonly rowId = (r: ProductionRunSummary) => r.id;
  protected readonly cellText = (r: ProductionRunSummary, key: string): string => {
    switch (key) {
      case 'number':
        return r.number;
      case 'line':
        return r.lineNumber ?? '—';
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
  protected open(row: ProductionRunSummary): void {
    void this.router.navigate(['/kitchen/runs', row.id]);
  }
}
