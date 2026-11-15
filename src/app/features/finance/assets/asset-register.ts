import { Component, computed, inject, signal } from '@angular/core';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { AssetsApiService } from '@data/finance/assets-api.service';
import type { AssetCategoryItem, AssetItem, AssetRegister } from '@data/finance/models/asset.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { PagingQuery } from '@core/paging/paging-query';
import { totalCount } from '@util/server-paging';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { safeValue } from '../shared/finance-errors';
import { AssetDrawer } from './asset-drawer';
import { assetErrorMessage } from './asset-errors';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'name', label: 'الأصل' },
  { key: 'category', label: 'الفئة' },
  { key: 'life', label: 'العمر' },
  { key: 'acquired', label: 'تاريخ الاقتناء' },
  { key: 'source', label: 'المصدر' },
  { key: 'fund', label: 'الصندوق' },
  { key: 'custodian', label: 'العهدة' },
  { key: 'cost', label: 'التكلفة', numeric: true },
  { key: 'monthly', label: 'شهريًا', numeric: true },
  { key: 'accumulated', label: 'نقص حتى الآن', numeric: true },
  { key: 'book', label: 'القيمة الحالية', numeric: true },
  { key: 'status', label: 'الحالة' },
];

/**
 * R2W7 (G7-A's register, kept as a tab for review and export) — tab `fasset.register`: `GET /api/finance/assets?fundId&
 * categoryId&status&search&page&pageSize` (`Finance.Assets.View`; `PagingQuery`), the totals over the whole filter
 * (`AssetRegister`), CSV with `Finance.Reports.Export`. A row opens the asset drawer (`?open=`).
 */
@Component({
  selector: 'app-asset-register',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPagedTable, AmsStatCard, AmsCellTemplateDirective, AssetDrawer],
  template: `
    <div class="pagehead pagehead--spaced">
      <div>
        <h1>سجل الأصول</h1>
        <p>كل الأصول في جدول واحد — للمراجعة والتصدير. الإجماليات على التصفية كلها لا على الصفحة.</p>
      </div>
      <div class="pagehead__actions">
        @if (canExport()) {
          <ams-button variant="secondary" data-testid="assets-csv" [disabled]="exporting()" (click)="exportCsv()">تصدير CSV</ams-button>
        }
      </div>
    </div>
    @if (reg(); as r) {
      <div class="kpis" data-testid="register-totals">
        <ams-stat-card label="العدد" [value]="total()" />
        <ams-stat-card label="التكلفة" [value]="money(r.totalCost)" />
        <ams-stat-card label="نقص القيمة" [value]="money(r.totalAccumulated)" tone="warning" />
        <ams-stat-card label="القيمة الحالية" [value]="money(r.totalBookValue)" />
      </div>
    }
    <ams-card [flush]="true">
      <div class="filters">
        <ams-field label="الفئة" kind="select" [options]="categoryOptions()" [value]="categoryId() ?? ''" (valueChange)="categoryId.set($any($event) || null)" />
        <ams-field label="الحالة" kind="select" [options]="statusOptions" [value]="status() ?? ''" (valueChange)="status.set($any($event) || null)" />
        <ams-field label="بحث" placeholder="اسم الأصل أو رقمه" [value]="searchText()" (valueChange)="onSearch($any($event))" />
      </div>
    </ams-card>
    <ams-card [flush]="true">
      @if (register.isLoading() && !register.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (listError(); as msg) {
        <ams-empty [message]="msg" />
      } @else if (total() === 0) {
        <ams-empty message="لا أصول بهذه التصفية." />
      } @else {
        <ams-paged-table
          data-testid="assets-table"
          [columns]="columns"
          [rows]="items()"
          [rowId]="rowId"
          [cellText]="cellText"
          [page]="paging.page()"
          [pageSize]="paging.pageSize()"
          [totalCount]="total()"
          (pageChanged)="paging.changed($event)"
          (rowClicked)="drawer.open($event.id)"
        >
          <ng-template amsCellTemplate="number" let-row><span dir="ltr">{{ row.number }}</span></ng-template>
        </ams-paged-table>
      }
    </ams-card>
    <app-asset-drawer [assetId]="drawer.id()" (closed)="drawer.close()" (changed)="register.reload()" />
  `,
  styleUrls: ['../shared/finance.scss', './assets.scss'],
})
export class AssetRegisterTab {
  private readonly api = inject(AssetsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly money = money;
  protected readonly canExport = computed(() => this.permissions.has(FinancePermissions.Reports.Export));

  protected readonly categoryId = signal<string | null>(null);
  protected readonly status = signal<string | null>(null);
  protected readonly searchText = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly paging = new PagingQuery(() => [this.categoryId(), this.status(), this.search(), this.fundScope.fundIdParam()], { ready: () => this.fundScope.ready(), total: (): number => this.total() });
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...enumOptions('assetStatus')];
  private readonly categories = safeHttpResource<readonly AssetCategoryItem[]>(() => ({ url: '/api/finance/assets/categories', params: { includeInactive: true } }));
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'كل الفئات' }, ...(safeValue(this.categories) ?? []).map((c) => ({ value: c.id, label: c.nameAr }))]);

  private filters() {
    return { fundId: this.fundScope.fundIdParam(), categoryId: this.categoryId(), status: this.status(), search: this.search() || null };
  }

  protected readonly register = safeHttpResource<AssetRegister>(() => {
    if (!this.fundScope.ready()) return undefined;
    const params: Record<string, string> = { ...this.paging.params() };
    for (const [k, v] of Object.entries(this.filters())) if (v) params[k] = v;
    return { url: '/api/finance/assets', params };
  });
  protected readonly reg = computed(() => safeValue(this.register) ?? null);
  protected readonly items = computed(() => this.reg()?.items ?? []);
  protected readonly total = computed(() => totalCount(this.register.headers(), this.items().length));
  protected readonly listError = computed(() => {
    const e = this.register.error();
    return e ? assetErrorMessage(e, this.errorDisplay) : null;
  });

  protected onSearch(value: string | null): void {
    this.searchText.set(value ?? '');
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(this.searchText().trim()), 300);
  }

  protected readonly rowId = (row: AssetItem) => row.id;
  protected readonly cellText = (row: AssetItem, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'name':
        return row.nameAr;
      case 'category':
        return row.categoryNameAr;
      case 'life':
        return row.lifeYears ? `${row.lifeYears} سنوات` : 'لا يُهلك';
      case 'acquired':
        return formatDateOnly(row.acquiredOn);
      case 'source':
        return enumLabel('assetSource', row.source);
      case 'fund':
        return row.fundNameAr;
      case 'custodian':
        return row.custodianNameAr ?? '—';
      case 'cost':
        return money(row.cost);
      case 'monthly':
        return money(row.monthly);
      case 'accumulated':
        return money(row.accumulated);
      case 'book':
        return money(row.bookValue);
      case 'status':
        return enumLabel('assetStatus', row.status);
      default:
        return '';
    }
  };

  protected readonly exporting = signal(false);
  protected async exportCsv(): Promise<void> {
    this.exporting.set(true);
    try {
      await this.api.exportCsv(this.filters());
    } catch (error: unknown) {
      this.toast.show(assetErrorMessage(error, this.errorDisplay), 'danger');
    } finally {
      this.exporting.set(false);
    }
  }
}
