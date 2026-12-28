import { Component, input, output } from '@angular/core';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { money } from '@core/format/format';
import type { AccountStatementRow } from '@data/finance/models/finance-report.model';
import { AmsDialog } from '@ui/dialog/dialog';

/** «الرصيد الافتتاحي»: what an account started with. It is not a document, so its movement opens here. A changed starting balance
 * is a second movement with the difference, entered by whoever changed it. */
@Component({
  selector: 'app-opening-balance-dialog',
  imports: [AmsDialog],
  template: `
    <ams-dialog [open]="row() !== null" title="الرصيد الافتتاحي" closeLabel="إغلاق" testId="opening-balance" [showSave]="false" (closed)="closed.emit()">
      @if (row(); as r) {
        <dl class="deflist" data-testid="opening-balance-detail">
          <dt>المبلغ</dt>
          <dd class="num">{{ money(r.amount) }}</dd>
          <dt>الحساب</dt>
          <dd>{{ accountNameAr() }}</dd>
          <dt>الصندوق</dt>
          <dd>{{ r.fundNameAr || '—' }}</dd>
          <dt>التاريخ</dt>
          <dd>{{ formatDateOnly(r.date) }}</dd>
          <dt>أدخله</dt>
          <dd>{{ r.enteredByNameAr || '—' }}</dd>
          <dt>أُدخل في</dt>
          <dd>{{ r.enteredAtUtc ? formatInstantCairo(r.enteredAtUtc) : '—' }}</dd>
        </dl>
      }
    </ams-dialog>
  `,
  styleUrl: '../shared/finance.scss',
})
export class OpeningBalanceDialog {
  readonly row = input<AccountStatementRow | null>(null);
  readonly accountNameAr = input('');
  readonly closed = output<void>();
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
}
