import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { LoanDetail } from '@data/finance/models/loan.model';
import type { BorrowerDetail } from '@data/finance/models/loan-setup.model';
import { enumLabel } from '@util/enum-labels';
import { telHref, waHref } from '@util/phone';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsMeter } from '@ui/meter/meter';
import { AmsPill } from '@ui/pill/pill';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { NOT_IN_SCOPE, safeValue } from '../../shared/finance-errors';
import { loanErrorMessage } from '../shared/loan-errors';
import { checkPill, displayStatusPill, installmentPill, loanStatusPill, percent } from '../shared/loan-view';

const TABS: readonly DrawerTab[] = [
  { id: 'summary', label: 'ملخص' },
  { id: 'schedule', label: 'الأقساط' },
  { id: 'payments', label: 'المدفوعات' },
  { id: 'contacts', label: 'التواصل' },
  { id: 'actions', label: 'الإجراءات' },
];

/**
 * R2W2 (G5-B, prototype `lnstmt`): one loan — `GET /api/finance/loans/{id}` (`Finance.Loans.View`; a 404 reads
 * «غير موجود أو خارج صناديقك», R3). Rendered as an overlay from the loans list (`?open=`) and inline as the loan page
 * (`/finance/loans/:id`, `detail()`).
 * - Header: the borrower, the display + lifecycle pills, the number, «قرض متزامن»; chips to the borrower's other loans
 *   (`GET /borrowers/{borrowerId}`).
 * - KPI strip: remaining, late, first unpaid, the payment ratio meter. Every figure is the API's (rule 1).
 * - Tabs: «ملخص» (terms, dates, guarantor, the sheet's three figure rows), «الأقساط» (the schedule with its states),
 *   «المدفوعات» (collection order, the check, review flag, document link, reversed), «التواصل», «الإجراءات».
 * - «طباعة الكشف»: the sheet layout (G5-A) in `ams-print-page` (A4, the letterhead with the logo).
 * The actions by permission × lifecycle are added by R2W3 (payout, cancel, approve, edit), R2W4 (collect) and R2W5
 * (write-off, contacts).
 */
@Component({
  selector: 'app-loan-drawer',
  imports: [AmsButton, AmsDrawer, AmsMeter, AmsPill, AmsPrintPage, RouterLink],
  templateUrl: './loan-drawer.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './loan-drawer.scss'],
})
export class LoanDrawer {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly enumLabel = enumLabel;
  protected readonly displayStatusPill = displayStatusPill;
  protected readonly loanStatusPill = loanStatusPill;
  protected readonly installmentPill = installmentPill;
  protected readonly checkPill = checkPill;
  protected readonly telHref = telHref;
  protected readonly waHref = waHref;
  protected readonly tabs = TABS;

  readonly loanId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly activeTabId = signal('summary');
  protected readonly canViewTransactions = computed(() => this.permissions.has(FinancePermissions.Transactions.View));

  protected readonly detail = httpResource<LoanDetail>(() => {
    const id = this.loanId();
    return id ? `/api/finance/loans/${id}` : undefined;
  });
  protected readonly loaded = computed(() => safeValue(this.detail) ?? null);
  protected readonly detailError = computed(() => {
    const e = this.detail.error();
    return e ? loanErrorMessage(e, this.errorDisplay) : null;
  });
  protected readonly title = computed(() => {
    const d = this.loaded();
    if (d) return `${d.loan.number} · ${d.loan.borrowerName}`;
    return this.detail.error() ? NOT_IN_SCOPE : '';
  });

  private readonly borrower = httpResource<BorrowerDetail>(() => {
    const d = this.loaded();
    return d ? `/api/finance/borrowers/${d.loan.borrowerId}` : undefined;
  });
  /** The borrower's other loans (chips linking to their pages). */
  protected readonly otherLoans = computed(() => {
    const d = this.loaded();
    const b = safeValue(this.borrower);
    return d && b ? b.loans.filter((l) => l.id !== d.loan.id) : [];
  });

  constructor() {
    effect(() => {
      this.loanId();
      untracked(() => this.activeTabId.set('summary'));
    });
  }

  protected reload(): void {
    this.detail.reload();
    this.borrower.reload();
    this.changed.emit();
  }

  protected print(): void {
    window.print();
  }
}
