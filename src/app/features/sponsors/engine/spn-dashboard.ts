import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnDashboardFilter, SpnExportFormat } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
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
  imports: [RouterLink, AmsButton, AmsDate, AmsEmpty, AmsField, AmsKpiRow, AmsPill, AmsSegmented],
  template: `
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

    @if (data.value(); as d) {
      <ams-kpi-row [items]="kpis()" label="مؤشرات الكفالات" />
      @if (d.rows.length) {
        <div class="table-wrap">
          <table class="sp-table" data-testid="spn-dashboard-rows">
            <thead>
              <tr><th>الرقم</th><th>الكفالة</th><th>النوع</th><th>الصندوق</th><th>الأسر</th><th>المطلوب</th><th>المحصّل</th><th>المتأخر</th><th>الاستحقاق القادم</th><th>الحالة</th></tr>
            </thead>
            <tbody>
              @for (r of d.rows; track r.sponsorshipId) {
                <tr [class.late]="r.late > 0">
                  <td><a routerLink="/sponsorships" [queryParams]="{ tab: 'sponsorships', open: r.sponsorshipId }" dir="ltr">{{ r.number }}</a></td>
                  <td>{{ r.nameAr }}</td>
                  <td>{{ label('spnSponsorshipType', r.type) }}</td>
                  <td>{{ r.fundNameAr ?? '—' }}</td>
                  <td class="num">{{ r.families }}</td>
                  <td class="num">{{ money(r.required) }}</td>
                  <td class="num">{{ money(r.collected) }}</td>
                  <td class="num">{{ r.late ? money(r.late) + ' (' + r.lateCount + ')' : '—' }}</td>
                  <td>@if (r.nextDueOn) { <ams-date [value]="r.nextDueOn" /> · {{ money(r.nextDueAmount) }} } @else { — }</td>
                  <td><ams-pill [variant]="statusVariant(r.status)">{{ label('spnSponsorshipStatus', r.status) }}</ams-pill></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <ams-empty message="لا كفالات في هذا العرض." />
      }
    } @else if (data.error()) {
      <p class="error" role="alert">تعذّر تحميل اللوحة. <button class="linkbtn" (click)="data.reload()">إعادة المحاولة</button></p>
    } @else {
      <p class="muted">جارٍ التحميل…</p>
    }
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
