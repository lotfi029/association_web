import { Component, computed, input } from '@angular/core';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { money } from '@core/format/format';
import type { TransactionDetail } from '@data/finance/models/transaction.model';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { enumLabel } from '@util/enum-labels';

const TITLES: Readonly<Record<string, string>> = {
  Income: 'سند قبض',
  Expense: 'سند صرف',
  Transfer: 'سند تحويل',
  Adjustment: 'سند تسوية',
  Reversal: 'سند عكس',
};

/**
 * FRD print voucher («سند قبض / صرف / تحويل»): `ams-print-page` (the saved letterhead, the title and the number line)
 * around the document's fields and the signature lines. Only on paper (`print-only`): the record window renders it and
 * «طباعة» / «طباعة الإيصال» call `window.print()`. No new data: the window's `TransactionDetail`.
 */
@Component({
  selector: 'app-transaction-print',
  imports: [AmsPrintPage],
  template: `
    @if (doc(); as d) {
      <ams-print-page [title]="title()" [subtitle]="subtitle()" [signatures]="signatures()">
        <div class="print-only voucher" data-testid="transaction-voucher">
          <table>
            <tbody>
              <tr>
                <th scope="row">رقم المستند</th>
                <td dir="ltr">{{ d.number }}</td>
                <th scope="row">التاريخ</th>
                <td>{{ formatDateOnly(d.date) }}</td>
              </tr>
              <tr>
                <th scope="row">المبلغ</th>
                <td dir="ltr"><b>{{ d.amount > 0 ? money(d.amount) : 'لم يُحدَّد' }}</b></td>
                <th scope="row">الصندوق</th>
                <td>{{ d.fundNameAr }}</td>
              </tr>
              @if (d.type === 'Transfer') {
                <tr>
                  <th scope="row">من حساب</th>
                  <td>{{ d.fromAccountNameAr || '—' }}</td>
                  <th scope="row">إلى حساب</th>
                  <td>{{ d.toAccountNameAr || '—' }}</td>
                </tr>
              } @else {
                <tr>
                  <th scope="row">الحساب</th>
                  <td>{{ d.accountNameAr || '—' }}</td>
                  <th scope="row">البند</th>
                  <td>{{ d.categoryNameAr || '—' }}</td>
                </tr>
                <tr>
                  <th scope="row">{{ d.type === 'Income' ? 'استلمنا من' : 'صُرف إلى' }}</th>
                  <td>{{ party() || '—' }}</td>
                  <th scope="row">طريقة الدفع</th>
                  <td>{{ d.paymentMethod ? enumLabel('paymentMethod', d.paymentMethod) : '—' }}</td>
                </tr>
              }
              <tr>
                <th scope="row">البيان</th>
                <td colspan="3">{{ d.notes || '—' }}</td>
              </tr>
              <tr>
                <th scope="row">المرجع</th>
                <td>{{ d.reference || '—' }}</td>
                <th scope="row">الحالة</th>
                <td>{{ enumLabel('transactionStatus', d.status) }}</td>
              </tr>
              <tr>
                <th scope="row">أنشأه</th>
                <td>{{ d.createdByNameAr || '—' }}</td>
                <th scope="row">رُحّل في</th>
                <td>{{ d.approvedAtUtc ? formatInstantCairo(d.approvedAtUtc) : '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </ams-print-page>
    }
  `,
  styles: `
    .voucher table {
      width: 100%;
      border-collapse: collapse;
    }
    .voucher th {
      text-align: start;
      width: 18%;
    }
  `,
})
export class TransactionPrint {
  readonly doc = input<TransactionDetail | null>(null);
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly title = computed(() => TITLES[this.doc()?.type ?? ''] ?? 'سند');
  protected readonly subtitle = computed(() => {
    const d = this.doc();
    return d ? `${d.number} · ${formatDateOnly(d.date)}` : '';
  });
  protected readonly signatures = computed(() => (this.doc()?.type === 'Income' ? ['المستلم', 'المحاسب'] : this.doc()?.type === 'Expense' ? ['المستلم', 'المحاسب', 'المدير المالي'] : ['المحاسب', 'المدير المالي']));
  protected readonly party = computed(() => {
    const d = this.doc();
    if (!d) return '';
    if (d.type === 'Income') return d.sourceSupplierNameAr ?? d.sourceText ?? '';
    return d.payeeSupplierNameAr ?? d.payeeBeneficiaryNameAr ?? d.payeeText ?? '';
  });
}
