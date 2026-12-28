import { Component, computed, input } from '@angular/core';
import { formatDateOnly } from '@core/date/date';
import { money } from '@core/format/format';
import type { LoanDetail } from '@data/finance/models/loan.model';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { inOrder } from '../shared/loan-window';
import { checkPill, displayStatusPill, installmentPill, percent } from '../shared/loan-view';

/** «طباعة الكشف» (G5-A): the borrower's statement on paper, A4 with the letterhead (`ams-print-page`). */
@Component({
  selector: 'app-loan-sheet',
  imports: [AmsPrintPage],
  templateUrl: './loan-sheet.html',
})
export class LoanSheet {
  readonly detail = input.required<LoanDetail>();
  protected readonly schedule = computed(() => inOrder(this.detail().schedule));
  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly displayStatusPill = displayStatusPill;
  protected readonly installmentPill = installmentPill;
  protected readonly checkPill = checkPill;
}
