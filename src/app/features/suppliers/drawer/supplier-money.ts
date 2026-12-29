import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { injectRecordOpener } from '@core/nav/record-window';
import type { TransactionPage } from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { AmsTableCards } from '@ui/table/table-cards';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';

const VARIANT: Readonly<Record<string, PillVariant>> = { Approved: 'success', PendingApproval: 'warning', Rejected: 'danger' };

/**
 * «المستندات المالية» of a supplier: what was paid to them and what came from them, newest first
 * (`GET /finance/transactions?supplierId=`, `Finance.Transactions.View` - the drawer's gate - and the caller's funds). A row opens
 * its document in the document's own window.
 */
@Component({
  selector: 'app-supplier-money',
  imports: [AmsTableCards, AmsLoadError, AmsPager, AmsPill],
  template: `
    @if (documents.error()) {
      <ams-load-error [compact]="true" [message]="message()" (retried)="documents.reload()" />
    } @else if (documents.hasValue()) {
      @if (rows().length) {
        <div class="sm-wrap">
          <table amsCards class="sm-table ams-cards-phone" data-testid="supplier-money">
            <thead>
              <tr>
                <th scope="col">المستند</th>
                <th scope="col">التاريخ</th>
                <th scope="col" class="num">المبلغ</th>
                <th scope="col">الحالة</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.row.id) {
                <tr [attr.data-row-id]="r.row.id">
                  <td>
                    @if (r.open; as open) {
                      <button type="button" class="sm-open" data-testid="supplier-money-open" (click)="open()">{{ r.row.notes || r.row.categoryNameAr || r.kind }}</button>
                    } @else {
                      <b>{{ r.row.notes || r.row.categoryNameAr || r.kind }}</b>
                    }
                    <span class="sm-sub">{{ r.kind }} · <bdi dir="ltr">{{ r.row.number }}</bdi> · {{ r.row.fundNameAr }}</span>
                  </td>
                  <td data-label="التاريخ">{{ formatDateOnly(r.row.date) }}</td>
                  <td data-label="المبلغ" class="num">{{ money(r.row.amount) }}</td>
                  <td data-label="الحالة"><ams-pill [variant]="r.variant">{{ r.status }}</ams-pill></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="sm-empty" data-testid="supplier-money">لا مستندات مالية لهذا المورد في صناديقك.</p>
      }
      <ams-pager [page]="page()" [pageSize]="pageSize()" [totalCount]="documents.value().totalCount" label="صفحات المستندات المالية" (pageChanged)="setPage($event)" />
    } @else {
      <div class="sm-empty">جارٍ التحميل…</div>
    }
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; }
    .sm-wrap { overflow-x: auto; max-width: 100%; }
    .sm-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .sm-table th, .sm-table td { padding: var(--s2) var(--s3); border-bottom: 1px solid var(--border); text-align: start; }
    .sm-table th { color: var(--text-2); font-weight: 600; }
    .sm-table .num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .sm-open { min-height: var(--ctl-h-auto); padding: 0; border: 0; background: none; color: var(--accent-fg); font: inherit; font-weight: 700; text-align: start; cursor: pointer; }
    .sm-sub { display: block; color: var(--text-2); }
    .sm-empty { text-align: center; color: var(--text-2); padding: var(--s4) 0; }
  `,
})
export class SupplierMoney {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly opener = injectRecordOpener();
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;

  readonly supplierId = input.required<string>();

  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly documents = safeHttpResource<TransactionPage>(() => ({
    url: '/api/finance/transactions',
    params: TransactionsApiService.params({ supplierId: this.supplierId(), page: this.page(), size: this.pageSize() }),
  }));
  protected readonly rows = computed(() =>
    (this.documents.hasValue() ? this.documents.value().items : []).map((row) => ({
      row,
      kind: enumLabel('transactionType', row.type),
      status: enumLabel('transactionStatus', row.status),
      variant: VARIANT[row.status] ?? 'archived',
      open: this.opener({ kind: 'transaction', id: row.id }, () => this.documents.reload()),
    })),
  );
  protected readonly message = computed(() => {
    const error = this.documents.error();
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'تعذّر تحميل المستندات.';
  });

  constructor() {
    effect(() => {
      this.supplierId();
      untracked(() => this.page.set(1));
    });
  }

  protected setPage(change: { readonly page: number; readonly pageSize: number }): void {
    this.pageSize.set(change.pageSize);
    this.page.set(change.page);
  }
}
