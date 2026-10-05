import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { CategoryKindStore } from '@data/finance/category-kind.store';
import { EntriesApiService } from '@data/finance/entries-api.service';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { EntryItem } from '@data/finance/models/entry.model';
import type { LoanListItem } from '@data/finance/models/loan.model';
import type { TransactionPage, TransactionSummary } from '@data/finance/models/transaction.model';
import { R2_BASELINE } from '@data/finance/r2-baseline';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { problemCode, safeValue } from '../../shared/finance-errors';
import { loanErrorMessage } from '../shared/loan-errors';

const OWN = 'أنشأته أنت — يعتمده شخص آخر';

/**
 * R2W5 (G9-B «تنتظر اعتمادك», A-2 fallback — `r2-baseline.ts`): what a manager approves inside the loans workspace,
 * from the reads the API already has. Each section only with the permissions of its reads and its actions:
 * - «قروض متزامنة» (Loans.Approve + Loans.View): `GET /loans?lifecycle=AwaitingApproval` → `POST /loans/{id}/approve`,
 *   the borrower's other loans beside it; `Loan.SelfApproval` → «أنشأته أنت — يعتمده شخص آخر».
 * - «تحصيلات تحتاج مراجعة» (Loans.Approve + Transactions.View + Categories.View): the register's `needsReview` rows
 *   whose category kind is LoanRepayment → «تمت المراجعة» (`POST /loans/collections/{id}/review`).
 * - «إعفاءات» (Entries.Approve + Entries.View): `GET /entries?template=Forgive&status=Pending` → approve / reject
 *   {reason}; own entries read «أنشأته أنت» with no button (A3: always another approver); `Loan.WriteOffStale` →
 *   «الرصيد تغيّر — يجب إعادة الطلب».
 * - Payouts and collections waiting for approval are ordinary documents: a link to «الاعتمادات» (Transactions.Approve).
 * After an action the section reloads and the `lnAppr` / `fAppr` / `fRev` badges are invalidated.
 */
@Component({
  selector: 'app-loans-pending',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsPill, AmsReasonDialog, RouterLink],
  templateUrl: './loans-pending.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss'],
})
export class LoansPendingPage {
  private readonly loans = inject(LoansApiService);
  private readonly entries = inject(EntriesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly badges = inject(NavBadgeService);
  protected readonly categoryKinds = inject(CategoryKindStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly own = OWN;
  protected readonly fallback = !R2_BASELINE.a2LoansPending;

  private readonly has = (p: string) => this.permissions.has(p);
  protected readonly showConcurrent = computed(() => this.has(FinancePermissions.Loans.Approve) && this.has(FinancePermissions.Loans.View));
  protected readonly showReview = computed(
    () => this.has(FinancePermissions.Loans.Approve) && this.has(FinancePermissions.Transactions.View) && this.has(FinancePermissions.Categories.View),
  );
  protected readonly showWriteOffs = computed(() => this.has(FinancePermissions.Entries.Approve) && this.has(FinancePermissions.Entries.View));
  protected readonly showApprovalsLink = computed(() => this.has(FinancePermissions.Transactions.Approve));
  protected readonly me = computed(() => this.permissions.employeeId());

  // ─── concurrent loans ─────────────────────────────────────────────────────────────────────
  protected readonly concurrent = httpResource<readonly LoanListItem[]>(() =>
    this.showConcurrent() ? { url: '/api/finance/loans', params: { lifecycle: 'AwaitingApproval', page: 0, pageSize: 100 } } : undefined,
  );
  protected readonly concurrentRows = computed(() => safeValue(this.concurrent) ?? []);
  /** The borrowers' other loans (one read per borrower on screen). */
  protected readonly others = signal<Readonly<Record<string, readonly LoanListItem[]>>>({});
  protected readonly rowError = signal<Readonly<Record<string, string>>>({});
  protected readonly busyId = signal<string | null>(null);

  protected async loadOthers(row: LoanListItem): Promise<void> {
    if (this.others()[row.borrowerId]) return;
    const loans = await firstValueFrom(this.loans.list({ borrowerId: row.borrowerId, page: 0, pageSize: 20 }));
    this.others.update((m) => ({ ...m, [row.borrowerId]: (loans.body ?? []).filter((l) => l.id !== row.id && ['Active', 'PayoutPending'].includes(l.status)) }));
  }

  protected async approveLoan(row: LoanListItem): Promise<void> {
    if (!this.showConcurrent()) return;
    await this.act(row.id, () => firstValueFrom(this.loans.approveConcurrent(row.id)), 'وُوفق على القرض المتزامن', () => this.concurrent.reload());
  }

  // ─── collections that need review ─────────────────────────────────────────────────────────
  private readonly reviewPage = httpResource<TransactionPage>(() =>
    this.showReview() ? { url: '/api/finance/transactions', params: { type: 'Income', needsReview: true, page: 1, size: 100 } } : undefined,
  );
  protected readonly reviewRows = computed(() => (safeValue(this.reviewPage)?.items ?? []).filter((t) => this.categoryKinds.kindOf(t.categoryId) === 'LoanRepayment'));

  protected async markReviewed(row: TransactionSummary): Promise<void> {
    if (!this.showReview()) return;
    await this.act(row.id, () => firstValueFrom(this.loans.reviewCollection(row.id)), 'تمت المراجعة', () => this.reviewPage.reload());
  }

  // ─── write-offs ───────────────────────────────────────────────────────────────────────────
  protected readonly writeOffs = httpResource<readonly EntryItem[]>(() =>
    this.showWriteOffs() ? { url: '/api/finance/entries', params: { template: 'Forgive', status: 'Pending', page: 0, pageSize: 100 } } : undefined,
  );
  protected readonly writeOffRows = computed(() => safeValue(this.writeOffs) ?? []);
  protected readonly rejecting = signal<EntryItem | null>(null);
  protected readonly rejectOpen = signal(false);

  protected async approveEntry(row: EntryItem): Promise<void> {
    if (!this.showWriteOffs() || row.createdBy === this.me()) return;
    await this.act(row.id, () => firstValueFrom(this.entries.approve(row.id)), `اعتُمد ${row.number}`, () => this.writeOffs.reload());
  }

  protected askReject(row: EntryItem): void {
    this.rejecting.set(row);
    this.rejectOpen.set(true);
  }

  protected async reject(reason: string): Promise<void> {
    const row = this.rejecting();
    if (!row || !this.showWriteOffs()) return;
    await this.act(row.id, () => firstValueFrom(this.entries.reject(row.id, reason)), `رُفض ${row.number}`, () => this.writeOffs.reload());
  }

  constructor() {
    this.categoryKinds.ensureLoaded();
  }

  private async act(id: string, call: () => Promise<unknown>, success: string, reload: () => void): Promise<void> {
    this.busyId.set(id);
    this.rowError.update((m) => ({ ...m, [id]: '' }));
    try {
      await call();
      this.toast.show(success, 'success');
    } catch (error: unknown) {
      const code = problemCode(error);
      const msg = code === 'Loan.SelfApproval' || code === 'Entry.SelfApproval' || code === 'Finance.SelfApproval' ? OWN : loanErrorMessage(error, this.errorDisplay);
      this.rowError.update((m) => ({ ...m, [id]: msg }));
      if (!(error instanceof HttpErrorResponse)) throw error;
    } finally {
      this.busyId.set(null);
      reload();
      this.badges.invalidateMany(['lnAppr', 'fAppr', 'fRev']);
    }
  }
}
