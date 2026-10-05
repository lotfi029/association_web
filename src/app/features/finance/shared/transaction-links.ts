import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { TransactionLinks } from '@data/finance/models/transaction.model';

/**
 * R2W-FU3 (A-1): the links a document carries, as small chips — never a category guess (they replace the R2W
 * `CategoryKindStore` badge):
 * - «قرض LN_…» + the borrower → the loan page (`/finance/loans/:id`);
 * - «سداد مستحق» → the settled entry on «التسويات البسيطة» (`?tab=entries&open=`);
 * - «رواتب» → the payroll sheet (`/finance/payroll/:id`).
 * Inside a clickable table row the click stops here, so the link wins over the row's drawer.
 */
@Component({
  selector: 'app-transaction-links',
  imports: [RouterLink],
  template: `
    @let d = doc();
    @if (d.loanId) {
      <a
        class="tx-link"
        data-testid="tx-loan-link"
        [routerLink]="['/finance/loans', d.loanId]"
        (click)="$event.stopPropagation()"
      >
        قرض <span dir="ltr">{{ d.loanNumber }}</span>
        @if (d.borrowerName) {
          · {{ d.borrowerName }}
        }
      </a>
    }
    @if (d.settlesEntryId) {
      <a
        class="tx-link"
        data-testid="tx-entry-link"
        routerLink="/finance/transactions"
        [queryParams]="{ tab: 'entries', open: d.settlesEntryId }"
        (click)="$event.stopPropagation()"
        >سداد مستحق</a
      >
    }
    @if (d.payrollPostingId) {
      <a
        class="tx-link"
        data-testid="tx-payroll-link"
        [routerLink]="['/finance/payroll', d.payrollPostingId]"
        (click)="$event.stopPropagation()"
        >رواتب</a
      >
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .tx-link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px var(--s2);
      border: 1px solid var(--border);
      border-radius: var(--r-pill);
      font-size: 12px;
      white-space: nowrap;
    }
  `,
})
export class TransactionLinksChips {
  readonly doc = input.required<TransactionLinks>();
}
