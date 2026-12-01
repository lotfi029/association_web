import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnDashboardFilter, SpnDashboardRow, SpnExportFormat } from '@data/sponsors/models/spn.model';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { AmsCard } from '@ui/card/card';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { spnTable } from './spn-table';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented } from '@ui/segmented/segmented';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { EXPORT_FORMATS, spnLabel, sponsorshipStatusVariant } from './spn-shared';

/** SPN «لوحة الكفالات» (`GET /api/spn/dashboard`): the totals and one row per sponsorship, filtered current / upcoming / late. */
@Component({
  selector: 'app-spn-dashboard',
  imports: [AmsButton, AmsCard, AmsCellTemplateDirective, AmsEmpty, AmsField, AmsFitRows, AmsKpiRow, AmsPagedTable, AmsPill, AmsSegmented],
  template: `
    @if (data.value(); as d) {
      <ams-kpi-row [items]="kpis()" label="مؤشرات الكفالات" />
    }
    <ams-card class="board" [flush]="true">
      <div class="toolbar">
        <ams-segmented label="العرض" [options]="filterOptions" [(value)]="filter" />
        @if (filter() === 'upcoming') {
          <ams-field kind="number" label="خلال (يوم)" [(value)]="days" />
        }
        <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [(value)]="fundId" />
        <span class="spacer"></span>
        @if (canExport()) {
          @for (f of formats; track f.id) {
            <ams-button variant="ghost" size="sm" [disabled]="exporting()" (click)="exportAs(f.id)" [attr.data-testid]="'spn-dash-export-' + f.id"><span dir="ltr">{{ f.label }}</span></ams-button>
          }
        }
      </div>

      <div class="rows" amsFitRows [rowHeight]="56" [reserve]="150" (fitRows)="fitSize.set($event)">
        @if (data.value(); as d) {
          @if (d.rows.length) {
            <ams-paged-table
              data-testid="spn-dashboard-rows"
              label="الكفالات"
              [stack]="true"
              [customizable]="false"
              [columns]="columns"
              [rows]="page().rows"
              [page]="paging.page()"
              [pageSize]="paging.pageSize()"
              [fitSize]="paging.fitSize()"
              [fitting]="paging.fitting()"
              [totalCount]="page().totalCount"
              (pageChanged)="paging.changed($event)"
              [rowId]="rowId"
              [cellText]="cellText"
              (rowClicked)="open($event)"
            >
              <ng-template amsCellTemplate="number" let-row><span dir="ltr">{{ row.number }}</span></ng-template>
              <ng-template amsCellTemplate="late" let-row>
                @if (row.late > 0) { <span class="late-value">{{ money(row.late) }} ({{ row.lateCount }})</span> } @else { — }
              </ng-template>
              <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="statusVariant(row.status)">{{ label('spnSponsorshipStatus', row.status) }}</ams-pill></ng-template>
            </ams-paged-table>
          } @else {
            <ams-empty message="لا كفالات في هذا العرض." />
          }
        } @else if (data.error()) {
          <p class="error" role="alert">تعذّر تحميل اللوحة. <button class="linkbtn" (click)="data.reload()">إعادة المحاولة</button></p>
        } @else {
          <p class="loading">جارٍ التحميل…</p>
        }
      </div>
    </ams-card>
  `,
  styleUrl: './spn.scss',
})
export class SpnDashboardTab {
  private readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly statusVariant = sponsorshipStatusVariant;
  protected readonly formats = EXPORT_FORMATS;
  protected readonly canExport = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Export));

  protected readonly filterOptions = [
    { value: 'current', label: 'الحالية' },
    { value: 'upcoming', label: 'القادمة' },
    { value: 'late', label: 'المتأخرة' },
  ];
  protected readonly filter = signal<string>('current');
  protected readonly days = signal<number | null>(30);
  protected readonly fundId = signal<string | null>(null);
  protected readonly exporting = signal(false);

  private readonly funds = safeRxResource({ params: () => ({}), stream: () => this.api.funds(true) });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الصناديق' },
    ...(this.funds.value() ?? []).map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

  private readonly params = computed(() => ({ filter: this.filter() as SpnDashboardFilter, days: this.filter() === 'upcoming' ? (this.days() ?? 30) : null, fundId: this.fundId() }));
  protected readonly data = safeRxResource({ params: () => this.params(), stream: ({ params }) => this.api.dashboard(params) });

  protected readonly fitSize = signal<number | null>(null);
  private readonly rows = computed(() => this.data.value()?.rows ?? []);
  protected readonly paging: PagingQuery = new PagingQuery(() => [this.filter(), this.days(), this.fundId()], {
    total: (): number => this.rows().length,
    fit: () => this.fitSize(),
  });
  protected readonly page = computed(() => clientPage(this.rows(), this.paging.page(), this.paging.pageSize()));
  protected readonly rowId = (r: SpnDashboardRow): string => r.sponsorshipId;

  private readonly table = spnTable<SpnDashboardRow>([
    { key: 'number', label: 'الرقم', hideAt: 'phone', text: (r) => r.number },
    { key: 'name', label: 'الكفالة', stackRole: 'main', text: (r) => r.nameAr },
    { key: 'type', label: 'النوع', hideAt: 'tablet', text: (r) => spnLabel('spnSponsorshipType', r.type) },
    { key: 'fund', label: 'الصندوق', hideAt: 'tablet', text: (r) => r.fundNameAr ?? '—' },
    { key: 'families', label: 'الأسر', numeric: true, text: (r) => String(r.families) },
    { key: 'required', label: 'المطلوب', numeric: true, text: (r) => money(r.required) },
    { key: 'collected', label: 'المحصّل', numeric: true, text: (r) => money(r.collected) },
    { key: 'late', label: 'المتأخر', numeric: true, stackRole: 'end', text: (r) => (r.late ? `${money(r.late)} (${r.lateCount})` : '—') },
    { key: 'next', label: 'الاستحقاق القادم', hideAt: 'tablet', text: (r) => (r.nextDueOn ? `${formatDateOnly(r.nextDueOn)} · ${money(r.nextDueAmount)}` : '—') },
    { key: 'status', label: 'الحالة', text: (r) => spnLabel('spnSponsorshipStatus', r.status) },
  ]);
  protected readonly columns = this.table.columns;
  protected readonly cellText = this.table.cellText;

  private readonly router = inject(Router);
  protected open(r: SpnDashboardRow): void {
    void this.router.navigate(['/sponsorships'], { queryParams: { tab: 'sponsorships', open: r.sponsorshipId } });
  }

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const d = this.data.value();
    if (!d) return [];
    return [
      { key: 'count', label: 'الكفالات', value: String(d.sponsorships) },
      { key: 'required', label: 'المطلوب', value: money(d.required) },
      { key: 'collected', label: 'المحصّل', value: money(d.collected) },
      { key: 'late', label: 'المتأخر', value: money(d.late), tone: d.late > 0 ? 'danger' : null },
      { key: 'upcoming', label: 'القادم', value: money(d.upcoming) },
      { key: 'approvals', label: 'بانتظار الاعتماد', value: String(d.pendingApprovals), tone: d.pendingApprovals ? 'warn' : null },
      { key: 'unassigned', label: 'احتياجات بلا كفيل', value: String(d.unassignedNeeds), tone: d.unassignedNeeds ? 'accent' : null },
      { key: 'payments', label: 'دفعات معلقة', value: String(d.pendingPayments) },
      { key: 'orders', label: 'أوامر مفتوحة', value: String(d.openOrders) },
    ];
  });

  protected exportAs(format: SpnExportFormat): void {
    this.exporting.set(true);
    this.api
      .export('dashboard', format, this.params())
      .catch((e: unknown) => this.toast.show(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر التصدير.', 'danger'))
      .finally(() => this.exporting.set(false));
  }
}
