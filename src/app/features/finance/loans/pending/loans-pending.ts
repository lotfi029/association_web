import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { EntriesApiService } from '@data/finance/entries-api.service';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanPendingWork } from '@data/finance/models/loan.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { problemCode, safeValue } from '../../shared/finance-errors';
import { loanErrorMessage } from '../shared/loan-errors';
import { safeHttpResource } from '@util/safe-resource';

/** The one text for a row the caller may not act on (`canApprove` false: its own document, or a write-off it asked for). */
export const OWN_ROW = 'أنشأتها أنت — يعتمدها شخص آخر';

interface RejectTarget {
  readonly kind: 'transaction' | 'entry';
  readonly id: string;
  readonly number: string;
}

/**
 * R2W-FU1 (G9-B «تنتظر اعتمادك», A-2): what a manager approves inside the loans workspace, from one read —
 * `GET /api/finance/loans/pending` (any of Loans.Approve / Transactions.Approve / Entries.Approve; the tab's IA gate is
 * the same any-of + Loans.View, so the page never calls it without one). The server decides everything shown:
 * - a section is `null` when the caller lacks its permission → not drawn;
 * - `canApprove` false (own document, or a write-off the caller requested — A3) → no buttons, «أنشأتها أنت — يعتمدها شخص آخر»;
 * - payouts and collections are approved / rejected as documents (`POST /transactions/{id}/approve|reject`); a
 *   collection shows the server's coverage `sentence`, ⚠ when `needsReview`, «مع {n} تحصيل آخر معلّق»;
 * - «تمت المراجعة» (`POST /loans/collections/{id}/review`) on the reviewed collections;
 * - concurrent loans (`POST /loans/{id}/approve`), «قرض قائم» for an opening loan, with the borrower's other loans;
 * - write-offs (`POST /entries/{id}/approve|reject`), «تغيّر المتبقي» when `stale`.
 * After an action the read reloads and the `lnAppr` / `fAppr` / `fRev` badges are invalidated.
 */
@Component({
  selector: 'app-loans-pending',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsPill, AmsReasonDialog, RouterLink],
  templateUrl: './loans-pending.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss'],
})
export class LoansPendingPage {
  private readonly loans = inject(LoansApiService);
  private readonly transactions = inject(TransactionsApiService);
  private readonly entries = inject(EntriesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly badges = inject(NavBadgeService);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly enumLabel = enumLabel;
  protected readonly own = OWN_ROW;

  protected readonly work = safeHttpResource<LoanPendingWork>(() => '/api/finance/loans/pending');
  protected readonly data = computed(() => safeValue(this.work));
  protected readonly loadError = computed(() => {
    const e = this.work.error();
    return e ? loanErrorMessage(e, this.errorDisplay) : null;
  });

  protected readonly rowError = signal<Readonly<Record<string, string>>>({});
  protected readonly busyId = signal<string | null>(null);
  protected readonly rejecting = signal<RejectTarget | null>(null);
  protected readonly rejectOpen = signal(false);

  protected approveDocument(id: string, number: string): Promise<void> {
    return this.act(id, () => firstValueFrom(this.transactions.approve(id)), `اعتُمد ${number}`);
  }

  protected markReviewed(id: string): Promise<void> {
    return this.act(id, () => firstValueFrom(this.loans.reviewCollection(id)), 'تمت المراجعة');
  }

  protected approveLoan(id: string): Promise<void> {
    return this.act(
      id,
      () => firstValueFrom(this.loans.approveConcurrent(id)),
      'وُوفق على القرض المتزامن',
    );
  }

  protected approveEntry(id: string, number: string): Promise<void> {
    return this.act(id, () => firstValueFrom(this.entries.approve(id)), `اعتُمد ${number}`);
  }

  protected askReject(target: RejectTarget): void {
    this.rejecting.set(target);
    this.rejectOpen.set(true);
  }

  protected async reject(reason: string): Promise<void> {
    const t = this.rejecting();
    if (!t) return;
    const call =
      t.kind === 'entry'
        ? () => firstValueFrom(this.entries.reject(t.id, reason))
        : () => firstValueFrom(this.transactions.reject(t.id, reason));
    await this.act(t.id, call, `رُفض ${t.number}`);
  }

  private async act(id: string, call: () => Promise<unknown>, success: string): Promise<void> {
    this.busyId.set(id);
    this.rowError.update((m) => ({ ...m, [id]: '' }));
    try {
      await call();
      this.toast.show(success, 'success');
    } catch (error: unknown) {
      const code = problemCode(error);
      const msg =
        code === 'Loan.SelfApproval' ||
        code === 'Entry.SelfApproval' ||
        code === 'Finance.SelfApproval'
          ? OWN_ROW
          : loanErrorMessage(error, this.errorDisplay);
      this.rowError.update((m) => ({ ...m, [id]: msg }));
      if (!(error instanceof HttpErrorResponse)) throw error;
    } finally {
      this.busyId.set(null);
      this.work.reload();
      this.badges.invalidateMany(['lnAppr', 'fAppr', 'fRev']);
    }
  }
}
