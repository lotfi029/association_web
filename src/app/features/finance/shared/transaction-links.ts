import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { TransactionLinks } from '@data/finance/models/transaction.model';

/**
 * R2W-FU3 (A-1): the links a document carries, as text in the line they stand in — never a category guess:
 * - «قرض LN_…» + the borrower → the loan page (`/finance/loans/:id`);
 * - «من ترحيل الرواتب» → plain text (RAP 2026-12: the payroll sheet page is gone; old documents still say where they
 *   came from).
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
    @if (d.payrollPostingId) {
      <span class="tx-link" data-testid="tx-payroll-link">من ترحيل الرواتب</span>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    /* A long borrower's name wraps: it must not make a list wider than its place. */
    .tx-link {
      overflow-wrap: anywhere;
    }
  `,
})
export class TransactionLinksChips {
  readonly doc = input.required<TransactionLinks>();
}
