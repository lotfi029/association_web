import { Component, computed, inject, input, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import type { LoanFundSummary } from '@data/finance/models/loan.model';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsLoadError } from '@ui/load-state/load-state';
import { financeErrorMessage, safeValue } from '../../shared/finance-errors';
import { safeHttpResource } from '@util/safe-resource';

/**
 * R2W5 / R2W8: «صندوق القرض» — `GET /api/finance/loans/fund-summary?from&to` (`Finance.Loans.View`): the cash identity
 * (opening + donations + collections − payouts + other income − other expenses ± transfers/adjustments ± reversals =
 * closing), then outstanding with borrowers, grants, write-offs and the donors. Every figure is the API's; «مصروفات أخرى
 * من صندوق القرض» is its own line (R10). Used in «ملخص القروض».
 */
@Component({
  selector: 'app-loan-fund-summary',
  imports: [AmsDateRange, AmsLoadError],
  template: `
    @if (withDates()) {
      <div class="filters">
        <ams-date-range fromLabel="من تاريخ" toLabel="إلى تاريخ" [(from)]="from" [(to)]="to" />
      </div>
    }
    @if (summary(); as s) {
      <div class="table-wrap">
        <table class="lines" data-testid="fund-summary">
          <caption class="sr-only">صندوق القرض الحسن</caption>
          <tbody>
            <tr><th scope="row">رصيد أول المدة</th><td class="num" data-testid="fs-opening">{{ money(s.openingCash) }}</td></tr>
            <tr><th scope="row">+ تبرعات للصندوق</th><td class="num" data-testid="fs-donations">{{ money(s.donations) }}</td></tr>
            <tr><th scope="row">+ تحصيلات الأقساط</th><td class="num" data-testid="fs-collections">{{ money(s.collections) }}</td></tr>
            <tr><th scope="row">− صرف القروض</th><td class="num" data-testid="fs-payouts">{{ money(s.payouts) }}</td></tr>
            <tr><th scope="row">+ إيرادات أخرى</th><td class="num">{{ money(s.otherIncome) }}</td></tr>
            <tr><th scope="row">− مصروفات أخرى من صندوق القرض</th><td class="num">{{ money(s.otherExpenses) }}</td></tr>
            <tr><th scope="row">± تحويلات وتسويات الفروق</th><td class="num">{{ money(s.transfersAndAdjustments) }}</td></tr>
            <tr><th scope="row">± عكس مستندات</th><td class="num">{{ money(s.reversals) }}</td></tr>
            <tr class="total"><th scope="row">رصيد آخر المدة</th><td class="num" data-testid="fs-closing">{{ money(s.closingCash) }}</td></tr>
            <tr><th scope="row">لدى المستفيدين (متبقٍ)</th><td class="num" data-testid="fs-outstanding">{{ money(s.outstandingWithBorrowers) }}</td></tr>
            <tr><th scope="row">منها قروض قائمة عند البدء</th><td class="num" data-testid="fs-opening-loans">{{ money(s.openingLoans) }}</td></tr>
            <tr><th scope="row">منح (خصومات القروض)</th><td class="num">{{ money(s.grants) }}</td></tr>
            <tr><th scope="row">إعفاءات</th><td class="num">{{ money(s.writeOffs) }}</td></tr>
          </tbody>
        </table>
      </div>
      @if (s.donors.length) {
        <h3 class="sub-h">المتبرعون للصندوق</h3>
        <ul class="donors">
          @for (d of s.donors; track d.name + d.supplierId) {
            <li>{{ d.name }} — <span class="num">{{ money(d.amount) }}</span> ({{ d.count }})</li>
          }
        </ul>
      }
    } @else if (error(); as msg) {
      <ams-load-error [message]="msg" hint="" (retried)="resource.reload()" />
    } @else if (resource.isLoading()) {
      <div class="loading">جارٍ التحميل…</div>
    }
  `,
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss'],
  styles: `
    .total th,
    .total td {
      font-weight: 700;
      border-top: 2px solid var(--text-3);
    }
    .sub-h {
      font-size: var(--fs-body);
      margin: var(--s3) 0 var(--s2);
    }
    .donors {
      margin: 0;
      padding-inline-start: var(--s5);
    }
  `,
})
export class LoanFundSummaryView {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly money = money;
  /** Show the from / to pickers (the report); the summary shows the API's default period. */
  readonly withDates = input(false);
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly resource = safeHttpResource<LoanFundSummary>(() => {
    const params: Record<string, string> = {};
    if (this.from()) params['from'] = this.from();
    if (this.to()) params['to'] = this.to();
    return { url: '/api/finance/loans/fund-summary', params };
  });
  protected readonly summary = computed(() => safeValue(this.resource) ?? null);
  protected readonly error = computed(() => {
    const e = this.resource.error();
    return e ? financeErrorMessage(e, this.errorDisplay) : null;
  });
}
