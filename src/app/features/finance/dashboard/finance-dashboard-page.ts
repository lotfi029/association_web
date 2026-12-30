import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { IA_PAGES, tabAllowed } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import type { FinanceDashboard } from '@data/finance/models/finance-dashboard.model';
import type { LoanDashboard } from '@data/finance/models/loan.model';
import type { TransactionPage, TransactionSummary } from '@data/finance/models/transaction.model';
import { readFundShort } from '@data/finance/fund-short';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { AmsAttentionList, type AttentionItem } from '@ui/attention-list/attention-list';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsIcon, type IconName } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { countAr, daysAgo, formatDateOnly, longDateCairo, todayCairo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { FundDrawer } from '../funds/fund-drawer';
import { CollectDialog, type CollectRequest } from '../loans/collect-dialog/collect-dialog';
import { LoanDrawer } from '../loans/drawer/loan-drawer';
import { LOAN_READINESS_ERROR } from '../loans/shared/loan-view';
import { lateSince } from '../loans/shared/loans-now';
import { ReconciliationDrawer, type CheckAccount, type CheckStart } from '../reconciliations/reconciliation-drawer';
import { accountBalances, rowSign, signedMoney } from '../shared/effect';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { mayCheckAccounts } from '../shared/may';
import { accountsToCheck, type AccountToCheck } from '../shared/next-step';
import { partyParams, WAITING_VIEW, filterParams, viewToFilters } from '../transactions/register-filters';
import { TransactionCreateDrawer } from '../transactions/transaction-create-drawer';
import { TransactionDrawer } from '../transactions/transaction-drawer';
import type { EditableTransactionType } from '../transactions/transaction-form';
import { accountCell, rowTitle } from '../transactions/transaction-labels';
import { docStep, fundsBelowZero, lateLoans, missingOf, moneyNow, oldestCheck } from './home-view';

/** Each list shows this many rows, fewer in a small window (`ams-page-frame`); its link opens the rest. */
const ROWS = 5;
const WAITING = viewToFilters(WAITING_VIEW);

type QuickId = EditableTransactionType | 'collect';
interface QuickButton {
  readonly id: QuickId;
  readonly icon: IconName;
  readonly label: string;
}
const DOCUMENTS: readonly QuickButton[] = [
  { id: 'Income', icon: 'arrowDown', label: 'قبض' },
  { id: 'Expense', icon: 'arrowUp', label: 'صرف' },
  { id: 'Transfer', icon: 'repeat', label: 'تحويل' },
];
const COLLECT: QuickButton = { id: 'collect', icon: 'handCoins', label: 'تحصيل قسط' };

/** What a list shows now. */
type ListState = 'loading' | 'failed' | 'none' | 'rows';

/**
 * «الحسابات» (`/finance`, `Finance.Dashboard.View`), layout «ب»: the money, then the work. No charts and no period.
 *
 * - The band: «في البنك» and «نقدًا في الخزائن», never added up. Both are the dashboard's totals: the sum of the movements
 *   of every fund in the person's scope, by the kind of account they are on (`FundBalances` on the API), as the total line of
 *   «الصناديق». The accounts list gives an account's whole balance, so its sum would hold the money of a fund the person may
 *   not see when two funds share an account. The header fund narrows the pages behind and not these figures, which then say so.
 * - In the band: the cash box not counted for 7 days and the bank account not checked for the days of the setting (`accountsToCheck`), the oldest
 *   by name, each with its button (`Finance.Reconciliation.Prepare`); and the quick buttons, «قبض» / «صرف» / «تحويل»
 *   (`…Transactions.Create`) and «تحصيل قسط» (`…Loans.Collect` with the loan fund in scope).
 * - A fund whose whole balance is below zero, with its window (`Finance.Funds.View`).
 * - «قائمة عملك», two lists whose headings are their figures; one the person may not see is absent:
 *   - the waiting documents: the register's own «تنتظر الترحيل» (`WAITING_VIEW` with the header fund, `…Transactions.View`).
 *     Each has one button (`docStep`, choice 10): «ترحيل» posts at once, and a refusal opens the document with the server's
 *     sentence; «إكمال» opens it at the first missing field;
 *   - the late borrowers: `GET /loans/dashboard` (`…Loans.View` with the loan fund in scope: the readiness read decides).
 * - Every window opens over this page, and every figure and list is read again after it saves.
 */
@Component({
  selector: 'app-finance-dashboard-page',
  imports: [
    AmsAttentionList, AmsButton, AmsCard, AmsIcon, AmsLoadError, AmsLoading, AmsPageFrame, CollectDialog, FundDrawer, LoanDrawer, ReconciliationDrawer, RouterLink,
    TransactionCreateDrawer, TransactionDrawer,
  ],
  templateUrl: './finance-dashboard-page.html',
  styleUrl: './finance-dashboard-page.scss',
})
export class FinanceDashboardPage {
  private readonly api = inject(TransactionsApiService);
  private readonly toast = inject(ToastBus);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly loanReadiness = inject(LoanReadinessStore);
  private readonly financeNames = inject(FinanceNamesStore);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly today = longDateCairo(true);
  protected readonly readinessError = LOAN_READINESS_ERROR;
  protected readonly drawer = drawerParam();
  protected readonly mostRows = ROWS;

  private readonly has = (p: string): boolean => this.permissions.has(p);
  private tabOpen(pageId: string, tabId: string): boolean {
    const t = IA_PAGES.find((p) => p.id === pageId)?.tabs.find((x) => x.id === tabId);
    return !!t && tabAllowed(t, this.has);
  }
  protected readonly canRegister = computed(() => this.tabOpen('ftx', 'register'));
  protected readonly canAccounts = computed(() => this.tabOpen('facc', 'accounts'));
  protected readonly canFunds = computed(() => this.tabOpen('ffund', 'funds'));
  /** Who may count a box or check a bank account. */
  private readonly canCheck = computed(() => this.tabOpen('facc', 'reconciliations') && mayCheckAccounts(this.has));
  private readonly canCollect = computed(() => this.tabOpen('floan', 'loans') && this.has(FinancePermissions.Loans.Collect) && this.loanReadiness.state() === 'ok');

  constructor() {
    this.fundScope.ensureLoaded();
    this.keepFocus('home-docs-h', () => this.docs());
    this.keepFocus('home-late-h', () => safeValue(this.loans));
  }

  // ─── sources ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly dashboard = safeHttpResource<FinanceDashboard>(() => '/api/finance/dashboard');
  protected readonly dashboardError = computed(() => {
    const error = this.dashboard.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly waiting = safeHttpResource<TransactionPage>(() =>
    this.canRegister() && this.fundScope.ready()
      ? {
          url: '/api/finance/transactions',
          params: TransactionsApiService.params({ ...WAITING, ...partyParams(WAITING), needsReview: null, needsAction: null, fundId: this.fundScope.fundIdParam(), page: 1, size: ROWS }),
        }
      : undefined,
  );
  protected readonly loans = safeHttpResource<LoanDashboard>(() => (this.canLoans() && this.loanReadiness.state() === 'ok' ? '/api/finance/loans/dashboard' : undefined));
  /** The accounts to count or check, for the reminders and the window they open. */
  private readonly accounts = accountBalances(
    () => this.canCheck(),
  );

  // ─── the money ───────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly moneyNow = computed(() => moneyNow(safeValue(this.dashboard)));
  protected readonly banksText = computed(() => this.across(countAr(this.moneyNow()?.banks ?? 0, 'حساب واحد', 'حسابان', 'حسابات', 'حسابًا')));
  protected readonly boxesText = computed(() => this.across(countAr(this.moneyNow()?.boxes ?? 0, 'خزينة واحدة', 'خزينتان', 'خزائن', 'خزينة')));
  /** The fund picked in the header, of several: the pages behind show that one only. */
  private readonly headerFund = computed(() => (this.fundScope.funds().length > 1 ? this.fundScope.selectedFund() : null));
  private across(count: string): string {
    return this.headerFund() ? `${count} في كل صناديقك` : count;
  }
  protected readonly below = computed(() => fundsBelowZero(safeValue(this.dashboard)));

  private readonly due = computed<readonly AccountToCheck[]>(() => {
    const d = safeValue(this.dashboard);
    const list = this.accounts.list;
    // Until the accounts answer, the boxes due after 7 days are not known.
    if (!d || !this.canCheck() || (list.isLoading() && !list.hasValue())) return [];
    return accountsToCheck(d.accountsNotReconciled, safeValue(list), todayCairo());
  });
  protected readonly boxDue = computed(() => {
    const r = oldestCheck(this.due(), 'Cash');
    if (!r) return null;
    const last = r.account.lastReconciled;
    return {
      account: r.account,
      text: last ? `آخر جرد ${formatDateOnly(last)}، ${daysAgo(last)}` : 'لم تُجرد من قبل',
      more: r.more ? `و${countAr(r.more, 'خزينة أخرى', 'خزينتان أخريان', 'خزائن أخرى', 'خزينة أخرى')}` : null,
    };
  });
  protected readonly bankDue = computed(() => {
    const r = oldestCheck(this.due(), 'Bank');
    if (!r) return null;
    const last = r.account.lastReconciled;
    return {
      account: r.account,
      text: last ? `آخر مطابقة ${formatDateOnly(last)}، ${daysAgo(last)}` : 'لم يُطابق من قبل',
      more: r.more ? `و${countAr(r.more, 'حساب آخر', 'حسابان آخران', 'حسابات أخرى', 'حسابًا آخر')}` : null,
    };
  });
  /** Where the other accounts due are: the accounts list says when each was last checked. */
  protected readonly checksTab = computed(() => ({ tab: this.canAccounts() ? 'accounts' : 'reconciliations' }));

  // ─── the quick buttons ───────────────────────────────────────────────────────────────────────────────────────────
  protected readonly quick = computed<readonly QuickButton[]>(() => [
    ...(this.canRegister() && this.has(FinancePermissions.Transactions.Create) ? DOCUMENTS : []),
    ...(this.canCollect() ? [COLLECT] : []),
  ]);
  protected pickQuick(id: QuickId): void {
    this.drawer.close();
    if (id === 'collect') this.collect.set({ loanId: null });
    else this.newType.set(id);
  }

  // ─── the waiting documents ───────────────────────────────────────────────────────────────────────────────────────
  /** The register at the same view. */
  protected readonly waitingLink = { tab: 'register', ...Object.fromEntries(Object.entries(filterParams(WAITING)).filter(([, v]) => v !== null)) };
  private readonly docs = computed(() => safeValue(this.waiting)?.items ?? []);
  protected readonly docsCount = computed(() => safeValue(this.waiting)?.totalCount ?? null);
  protected readonly docsState = computed<ListState>(() => this.stateOf(this.waiting, this.docsCount()));
  protected readonly docsNote = computed(() => {
    const fund = this.headerFund();
    return fund ? `مسودات لم يتحرك مالها، في ${fund.nameAr} فقط` : 'مسودات لم يتحرك مالها';
  });
  /** The documents being posted, and those just posted until the list is read again: no second press on either. */
  private readonly pressed = signal<ReadonlySet<string>>(new Set());
  protected readonly docRows = computed<readonly AttentionItem[]>(() =>
    this.docs().map((t) => {
      const missing = missingOf(t);
      const step = docStep(t, this.has);
      const sign = rowSign(t.type);
      const account = t.type === 'Transfer' || t.accountId ? accountCell(t) : null;
      const note = missing.length ? `ينقصه: ${missing.join('، ')}` : t.needsReview ? 'تحتاج مراجعة' : null;
      return {
        id: t.id,
        title: rowTitle(t, t.toFundNameAr ?? null),
        meta: [enumLabel('transactionType', t.type), formatDateOnly(t.date), account, note].filter(Boolean).join(' · '),
        figure: missing.includes('المبلغ') ? 'لم يُحدَّد' : signedMoney(t.amount, sign),
        figureTone: t.amount > 0 && sign !== 0 ? (sign > 0 ? 'in' : 'out') : null,
        busy: this.pressed().has(t.id),
        actions: [{ id: step.action, label: step.label, variant: 'secondary' }],
      };
    }),
  );
  protected actDoc(id: string, action: string): void {
    const doc = this.docs().find((t) => t.id === id);
    if (!doc) return;
    if (action === 'post') void this.post(doc);
    else this.openDoc(id, { atMissing: action === 'complete' });
  }

  /** «ترحيل»: one press, no question. */
  private async post(doc: TransactionSummary): Promise<void> {
    if (this.pressed().has(doc.id)) return;
    this.pressed.update((ids) => new Set(ids).add(doc.id));
    try {
      await firstValueFrom(this.api.submit(doc.id));
      this.toast.show(`رُحِّل ${enumLabel('transactionType', doc.type)} ${doc.number} بمبلغ ${money(doc.amount)}`, 'success');
      this.focusAfter.set('home-docs-h');
    } catch (error) {
      // The document stays as it was: its window opens with the server's sentence.
      this.pressed.update((ids) => new Set([...ids].filter((id) => id !== doc.id)));
      this.openDoc(doc.id, readFundShort(error) ? { refusal: error } : { error: financeErrorMessage(error, this.errorDisplay) });
    } finally {
      this.refresh();
    }
  }

  // ─── the late borrowers ──────────────────────────────────────────────────────────────────────────────────────────
  private readonly canLoans = computed(() => this.tabOpen('floan', 'dashboard') && this.has(FinancePermissions.Loans.View));
  protected readonly showLate = computed(() => this.canLoans() && !['fundInactive', 'noAccess'].includes(this.loanReadiness.state()));
  protected readonly lateCount = computed(() => safeValue(this.loans)?.month.lateBorrowers ?? null);
  protected readonly lateState = computed<ListState>(() => (this.loanReadiness.state() === 'error' ? 'failed' : this.stateOf(this.loans, this.lateCount())));
  /** The page behind lists loans: a borrower with two late loans is there twice. */
  protected readonly lateNote = computed(() => {
    const d = safeValue(this.loans);
    const loans = d ? lateLoans(d) : 0;
    return loans > (this.lateCount() ?? 0) ? `لهم ${countAr(loans, 'قرض متأخر واحد', 'قرضان متأخران', 'قروض متأخرة', 'قرضًا متأخرًا')}` : 'فات موعد قسط أو أكثر';
  });
  protected readonly lateRows = computed<readonly AttentionItem[]>(() => {
    const d = safeValue(this.loans);
    const collects = this.canCollect();
    return (d?.topLate ?? []).slice(0, ROWS).map((l) => ({
      id: l.loanId,
      title: l.borrowerName,
      meta: [
        countAr(l.late, 'قسط متأخر واحد', 'قسطان متأخران', 'أقساط متأخرة', 'قسطًا متأخرًا'),
        l.firstUnpaid ? lateSince(l.firstUnpaid, todayCairo()) : null,
        `الباقي على القرض ${money(l.remaining)}`,
      ]
        .filter(Boolean)
        .join(' · '),
      actions: [collects ? { id: 'collect', label: 'تحصيل قسط', variant: 'secondary' } : { id: 'open', label: 'فتح', variant: 'secondary' }],
    }));
  });
  protected actLate(loanId: string, action: string): void {
    this.drawer.close();
    if (action === 'collect') this.collect.set({ loanId });
    else this.openLoan.set(loanId);
  }
  protected retryLate(): void {
    if (this.loanReadiness.state() === 'error') this.loanReadiness.refresh();
    else this.loans.reload();
  }

  private stateOf(source: { error(): unknown }, count: number | null): ListState {
    if (source.error()) return 'failed';
    if (count === null) return 'loading';
    return count === 0 ? 'none' : 'rows';
  }
  /** Neither a document, a late borrower, a fund below zero nor a check waits for this person. */
  protected readonly nothingWaits = computed(() => {
    const lists = [...(this.canRegister() ? [this.docsState()] : []), ...(this.showLate() ? [this.lateState()] : [])];
    const checksKnown = !this.canCheck() || !this.accounts.list.isLoading() || this.accounts.list.hasValue();
    return this.dashboard.hasValue() && checksKnown && lists.every((s) => s === 'none') && this.below().length === 0 && this.due().length === 0;
  });

  // ─── the windows ─────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly newType = signal<EditableTransactionType | null>(null);
  protected readonly collect = signal<CollectRequest | null>(null);
  protected readonly openLoan = signal<string | null>(null);
  protected readonly openFund = signal<string | null>(null);
  protected readonly check = signal<CheckStart | null>(null);
  /** The accounts list; without it, the accounts the dashboard names. */
  protected readonly checkAccounts = computed<readonly CheckAccount[]>(
    () => safeValue(this.accounts.list) ?? this.due().map((a) => ({ id: a.accountId, number: a.number, nameAr: a.nameAr, type: a.type, lastReconciledOn: a.lastReconciled })),
  );
  protected startCheck(account: AccountToCheck): void {
    this.drawer.close();
    this.check.set({ kind: account.type === 'Cash' ? 'CashCount' : 'BankStatement', accountId: account.accountId });
  }

  /** The document's window: at its first missing field, or with why its posting was refused. */
  protected readonly docAtMissing = signal(false);
  protected readonly docError = signal<string | null>(null);
  /** Refused because the fund is short: the window asks about it. */
  protected readonly docRefusal = signal<unknown>(null);
  protected openDoc(id: string, { atMissing = false, error = null, refusal = null }: { readonly atMissing?: boolean; readonly error?: string | null; readonly refusal?: unknown } = {}): void {
    this.docAtMissing.set(atMissing);
    this.docError.set(error);
    this.docRefusal.set(refusal);
    this.newType.set(null);
    this.drawer.open(id);
  }
  protected closeDoc(): void {
    this.docAtMissing.set(false);
    this.docError.set(null);
    this.docRefusal.set(null);
    this.drawer.close();
  }

  protected onCollected(): void {
    this.collect.set(null);
    this.focusAfter.set('home-late-h');
    this.refresh();
  }
  /** A fund's name or state may have changed too. */
  protected onFundChanged(): void {
    this.fundScope.reload();
    this.financeNames.invalidate();
    this.refresh();
  }
  protected refresh(): void {
    this.dashboard.reload();
    this.waiting.reload();
    this.loans.reload();
    this.accounts.reload();
  }

  /** The heading of the list whose row was just pressed. The row goes when the list is read again, and the focus with it: it
   * then goes to that heading, unless it is somewhere already. */
  private readonly focusAfter = signal<string | null>(null);
  private keepFocus(heading: string, list: () => unknown): void {
    effect(() => {
      list();
      if (untracked(this.focusAfter) !== heading) return;
      afterNextRender(
        () => {
          this.focusAfter.set(null);
          if (document.activeElement && document.activeElement !== document.body) return;
          (this.host.querySelector<HTMLElement>(`#${heading}`) ?? this.host.querySelector<HTMLElement>('#home-work-h'))?.focus();
        },
        { injector: this.injector },
      );
    });
  }
}
