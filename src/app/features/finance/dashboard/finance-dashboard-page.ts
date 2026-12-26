import { Component, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { IA_PAGES, tabAllowed } from '@core/nav/ia';
import { drawerParam } from '@core/router/drawer-param';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import type { FinanceDashboard } from '@data/finance/models/finance-dashboard.model';
import type { LoanDashboard } from '@data/finance/models/loan.model';
import type { TransactionSummary } from '@data/finance/models/transaction.model';
import { AmsActionTiles, type ActionTile } from '@ui/action-tiles/action-tiles';
import { AmsAttentionList, type AttentionItem } from '@ui/attention-list/attention-list';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsEffectBox } from '@ui/effect-box/effect-box';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { addDays, daysAgo, formatDateOnly, longDateCairo, todayCairo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { accountBalances, documentLegs, effectLines, plainMoney, rowSign, signedMoney } from '../shared/effect';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { accountsToCheck, transactionNextStep } from '../shared/next-step';
import { CreatedTransaction, TransactionCreateDrawer } from '../transactions/transaction-create-drawer';
import { TransactionDrawer } from '../transactions/transaction-drawer';
import type { EditableTransactionType } from '../transactions/transaction-form';

/** «قائمة عملك» shows at most this many rows; «كل الحركات» opens the rest. */
const QUEUE_ROWS = 6;
/** The waiting documents read for the queue (the register's «تحتاج إجراء» view, newest first). */
const QUEUE_DOCS = 5;

/**
 * «قائمة عملك»: each kind that has work keeps a row (the first stale account, the late-loans row), documents fill the
 * rest, and any rows left go to more accounts. Shown in the order documents → accounts → loans.
 */
export function fairQueue<T>(docs: readonly T[], accounts: readonly T[], loans: readonly T[], max: number): T[] {
  const reserved = (accounts.length ? 1 : 0) + (loans.length ? 1 : 0);
  const shownDocs = docs.slice(0, Math.max(0, max - reserved));
  const shownLoans = loans.slice(0, Math.max(0, max - shownDocs.length));
  const shownAccounts = accounts.slice(0, Math.max(0, max - shownDocs.length - shownLoans.length));
  return [...shownDocs, ...shownAccounts, ...shownLoans];
}

interface GoLink {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
}

/**
 * FRD home (HomeC / PhoneC) «ماذا تريد أن تسجّل؟», `/finance` (`Finance.Dashboard.View`):
 * - action tiles: «قبض» / «صرف» / «تحويل» (`Finance.Transactions.Create`, the register tab open) open the side create
 *   window here; «تسوية بسيطة» (`Finance.Entries.Create`) opens the entry form on its tab (`?new=1`);
 * - «قائمة عملك»: the register's «تحتاج إجراء» documents (`GET /transactions?needsAction=true`, `…View`); «ترحيل» asks a
 *   confirm in a side window with the «ماذا بعد؟» lines from one `GET /accounts` (`…Accounts.View`); «أكمل البيانات» / «مراجعة» /
 *   «فتح» open the record window here. Cash boxes not counted for 7 days (the same accounts list) and banks not checked for
 *   30 (the dashboard), `accountsToCheck`: «جرد خزينة» / «مطابقة بنك» (`Finance.Reconciliation.Prepare`). Late instalments (`GET /loans/dashboard` only with `Finance.Loans.View` and the
 *   loan fund in scope): «تحصيل قسط» (`Finance.Loans.Collect`). Every source and button is gated, so no 403;
 * - «الأرصدة الآن»: the dashboard's funds, then cash / bank. «اذهب إلى»: the Finance tabs the user may open.
 * NOAPP: the pending-approvals metric is gone. The search box opens the register with `?search=`.
 */
@Component({
  selector: 'app-finance-dashboard-page',
  imports: [RouterLink, AmsActionTiles, AmsAttentionList, AmsCard, AmsConfirmDialog, AmsEffectBox, AmsEmpty, AmsField, AmsIcon, TransactionCreateDrawer, TransactionDrawer],
  templateUrl: './finance-dashboard-page.html',
  styleUrls: ['../shared/finance.scss', './finance-dashboard-page.scss'],
})
export class FinanceDashboardPage {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastBus);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly loanReadiness = inject(LoanReadinessStore);
  protected readonly plainMoney = plainMoney;
  protected readonly number = number;
  protected readonly today = longDateCairo(true);
  protected readonly drawer = drawerParam();

  private readonly has = (p: string): boolean => this.permissions.has(p);
  private tabOpen(pageId: string, tabId: string): boolean {
    const t = IA_PAGES.find((p) => p.id === pageId)?.tabs.find((x) => x.id === tabId);
    return !!t && tabAllowed(t, this.has);
  }
  protected readonly canRegister = computed(() => this.tabOpen('ftx', 'register'));

  // ─── sources ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly dashboard = safeHttpResource<FinanceDashboard>(() => '/api/finance/dashboard');
  protected readonly errorMessage = computed(() => {
    const error = this.dashboard.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  private readonly waiting = safeHttpResource<{ readonly items: readonly TransactionSummary[]; readonly totalCount: number }>(() =>
    this.canRegister() ? { url: '/api/finance/transactions', params: { needsAction: true, page: 1, size: QUEUE_DOCS } } : undefined,
  );
  /** Late instalments: only with Loans.View and the loan fund in scope (the readiness read decides; never a 403). */
  private readonly loans = safeHttpResource<LoanDashboard>(() =>
    this.has(FinancePermissions.Loans.View) && this.loanReadiness.state() === 'ok' ? '/api/finance/loans/dashboard' : undefined,
  );
  /** Who may count a box or check a bank account. */
  private readonly canCheck = computed(() => this.tabOpen('facc', 'reconciliations') && this.has(FinancePermissions.Reconciliation.Prepare));
  /** One accounts list: every «ترحيل» confirm on the page, and the cash boxes to count. */
  private readonly balances = accountBalances(
    () => null,
    () => this.has(FinancePermissions.Accounts.View) && (this.has(FinancePermissions.Transactions.Submit) || this.canCheck()),
  );

  // ─── «ماذا تريد أن تسجّل؟» ───────────────────────────────────────────────────────────────────────────────────────
  protected readonly tiles = computed<readonly ActionTile[]>(() => {
    const tiles: ActionTile[] = [];
    if (this.canRegister() && this.has(FinancePermissions.Transactions.Create)) {
      tiles.push(
        { id: 'Income', icon: 'arrowDown', title: 'قبض', line: 'تبرع، زكاة، كفالة، أو أي مال يدخل حسابًا.', tone: 'in' },
        { id: 'Expense', icon: 'arrowUp', title: 'صرف', line: 'فاتورة، شراء، صرف كفالة لأسرة.', tone: 'out' },
        { id: 'Transfer', icon: 'repeat', title: 'تحويل', line: 'إيداع نقدية في البنك، أو نقل بين صندوقين.', tone: 'move' },
      );
    }
    if (this.tabOpen('ftx', 'entries') && this.has(FinancePermissions.Entries.Create)) {
      tiles.push({ id: 'entry', icon: 'scale', title: 'تسوية بسيطة', line: 'بلا حركة فلوس: فاتورة لم تُدفع بعد، أو مستحق لنا.', tone: 'none' });
    }
    return tiles;
  });
  protected readonly newType = signal<EditableTransactionType | null>(null);
  protected pickTile(id: string): void {
    if (id === 'entry') {
      void this.router.navigate(['/finance/transactions'], { queryParams: { tab: 'entries', new: '1' } });
      return;
    }
    this.drawer.close();
    this.newType.set(id as EditableTransactionType);
  }
  protected readonly createdError = signal<string | null>(null);
  protected onCreated(created: CreatedTransaction): void {
    this.newType.set(null);
    this.refresh();
    this.createdError.set(created.postError);
    this.drawer.open(created.id);
  }

  protected readonly searchText = signal('');
  protected search(): void {
    const text = this.searchText().trim();
    void this.router.navigate(['/finance/transactions'], { queryParams: { tab: 'register', ...(text ? { search: text } : {}) } });
  }

  // ─── «قائمة عملك» ──────────────────────────────────────────────────────────────────────────────────────────────
  private readonly docs = computed(() => safeValue(this.waiting)?.items ?? []);
  private readonly stale = computed(() => {
    const d = safeValue(this.dashboard);
    return d && this.canCheck() ? accountsToCheck(d.accountsNotReconciled, safeValue(this.balances.list), todayCairo()) : [];
  });
  private readonly late = computed(() => safeValue(this.loans)?.topLate ?? []);

  protected readonly queue = computed<readonly AttentionItem[]>(() => {
    const docs: AttentionItem[] = [];
    for (const t of this.docs()) {
      const step = transactionNextStep(t, this.has);
      const missing = step?.action === 'open';
      const sign = rowSign(t.type);
      docs.push({
        id: `tx:${t.id}`,
        icon: t.type === 'Income' ? 'arrowDown' : t.type === 'Transfer' ? 'repeat' : 'arrowUp',
        title: `${t.status === 'Draft' ? 'مسودة' : enumLabel('transactionStatus', t.status)} ${enumLabel('transactionType', t.type)}: ${t.notes?.trim() || t.number}`,
        meta: [
          t.type === 'Transfer' ? `${t.fromAccountNameAr ?? '—'} ← ${t.toAccountNameAr ?? '—'}` : (t.accountNameAr ?? 'الحساب لم يُحدَّد'),
          missing ? (t.needsReview ? 'تحتاج مراجعة' : 'تنقصها بيانات') : 'جاهزة للترحيل',
        ].join(' · '),
        figure: t.amount > 0 ? signedMoney(t.amount, sign) : 'لم يُحدَّد',
        figureTone: t.amount > 0 && sign !== 0 ? (sign > 0 ? 'in' : 'out') : null,
        actions: step
          ? [...(step.action === 'post' ? [{ id: 'open', label: 'فتح', variant: 'secondary' as const }] : []), { id: step.action, label: step.label, variant: 'primary' as const }]
          : [{ id: 'open', label: 'فتح', variant: 'secondary' as const }],
      });
    }
    const accounts: AttentionItem[] = [];
    for (const a of this.stale()) {
      accounts.push({
        id: `acc:${a.accountId}`,
        icon: 'landmark',
        title: `${a.nameAr} ${a.type === 'Cash' ? 'لم تُجرد' : 'لم يُطابق'} ${a.lastReconciled ? daysAgo(a.lastReconciled) : 'من قبل'}`,
        meta: [enumLabel('accountType', a.type), a.number, ...(a.lastReconciled ? [`${a.type === 'Cash' ? 'آخر جرد' : 'آخر مطابقة'} ${formatDateOnly(a.lastReconciled)}`] : [])].join(' · '),
        actions: [{ id: 'recon', label: a.type === 'Cash' ? 'جرد خزينة' : 'مطابقة بنك', variant: 'primary' }],
      });
    }
    const loans: AttentionItem[] = [];
    const late = this.late();
    if (late.length) {
      const oldest = late.map((l) => l.firstUnpaid).filter((d): d is string => !!d).sort()[0] ?? null;
      const days = oldest ? daysSince(oldest) : 0;
      const canCollect = this.tabOpen('floan', 'loans') && this.has(FinancePermissions.Loans.Collect);
      loans.push({
        id: 'loans',
        icon: 'handCoins',
        title: `${number(late.reduce((n, l) => n + l.late, 0))} أقساط قرض حسن متأخرة`,
        meta: days > 0 ? `أقدمها منذ ${number(days)} يومًا · ${number(late.length)} مستفيدين` : `${number(late.length)} مستفيدين`,
        actions: canCollect ? [{ id: 'collect', label: 'تحصيل قسط', variant: 'primary' }] : undefined,
        link: this.tabOpen('floan', 'dashboard') ? '/finance/loans' : null,
        linkQuery: { tab: 'dashboard' },
      });
    }
    return fairQueue(docs, accounts, loans, QUEUE_ROWS);
  });
  protected readonly queueCount = computed(() => (safeValue(this.waiting)?.totalCount ?? 0) + this.stale().length + (this.late().length ? 1 : 0));

  protected act(e: { item: AttentionItem; action: string }): void {
    const [kind, id] = e.item.id.split(':');
    if (kind === 'tx') {
      const doc = this.docs().find((t) => t.id === id);
      if (!doc) return;
      // An adjustment or a reversal needs its detail (and the original) for «ماذا بعد؟»: the record window shows it.
      if (e.action === 'post' && (doc.type === 'Income' || doc.type === 'Expense' || doc.type === 'Transfer')) this.confirming.set(doc);
      else this.openDoc(doc.id);
    } else if (kind === 'acc') {
      void this.router.navigate(['/finance/accounts'], { queryParams: { tab: 'reconciliations', new: '1', account: id } });
    } else if (e.action === 'collect') {
      void this.router.navigate(['/finance/loans'], { queryParams: { tab: 'loans', new: '1', kind: 'collect' } });
    }
  }
  protected openDoc(id: string): void {
    this.createdError.set(null);
    this.newType.set(null);
    this.drawer.open(id);
  }

  // ─── «ترحيل» confirm ───────────────────────────────────────────────────────────────────────────────────────────
  protected readonly confirming = signal<TransactionSummary | null>(null);
  protected readonly posting = signal(false);
  protected readonly confirmEffect = computed(() => {
    const doc = this.confirming();
    return doc ? effectLines(documentLegs(doc), doc.amount, this.balances.map()) : null;
  });
  protected readonly confirmTitle = computed(() => {
    const doc = this.confirming();
    return doc ? `ترحيل ${enumLabel('transactionType', doc.type)} ${doc.number}؟` : '';
  });
  protected async post(): Promise<void> {
    const doc = this.confirming();
    if (!doc || this.posting()) return;
    this.posting.set(true);
    try {
      await firstValueFrom(this.http.post(`/api/finance/transactions/${doc.id}/submit`, null));
      this.toast.show(`رُحِّل المستند ${doc.number}.`, 'success');
      this.confirming.set(null);
    } catch (error) {
      // The document stays a Draft: its window opens with the server's sentence.
      this.confirming.set(null);
      this.createdError.set(financeErrorMessage(error, this.errorDisplay));
      this.drawer.open(doc.id);
    } finally {
      this.posting.set(false);
      this.refresh();
    }
  }
  protected closeConfirm(): void {
    if (!this.posting()) this.confirming.set(null);
  }

  protected refresh(): void {
    this.dashboard.reload();
    this.waiting.reload();
    this.balances.reload();
  }
  protected closeDrawer(): void {
    this.createdError.set(null);
    this.drawer.close();
  }

  // ─── «الأرصدة الآن» and «اذهب إلى» ─────────────────────────────────────────────────────────────────────────────
  protected readonly total = computed(() => (safeValue(this.dashboard)?.funds ?? []).reduce((n, f) => n + f.total, 0));

  protected readonly goTo = computed<readonly GoLink[]>(() =>
    (
      [
      { id: 'register', page: 'ftx', tab: 'register', label: 'الحركات', path: '/finance/transactions', query: { tab: 'register' } },
      { id: 'entries', page: 'ftx', tab: 'entries', label: 'التسويات البسيطة والمستحقات', path: '/finance/transactions', query: { tab: 'entries' } },
      { id: 'parties', page: 'ftx', tab: 'parties', label: 'حسابات الكفلاء والمستفيدين', path: '/finance/transactions', query: { tab: 'parties' } },
      { id: 'accounts', page: 'facc', tab: 'accounts', label: 'الخزائن والبنوك', path: '/finance/accounts', query: { tab: 'accounts' } },
      { id: 'funds', page: 'ffund', tab: 'funds', label: 'الصناديق', path: '/finance/funds', query: { tab: 'funds' } },
      { id: 'loans', page: 'floan', tab: 'dashboard', label: 'القرض الحسن', path: '/finance/loans', query: { tab: 'dashboard' } },
      { id: 'reports', page: 'reports', tab: 'finance', label: 'تقارير الحسابات', path: '/reports', query: { m: 'finance' } },
      ] as readonly (GoLink & { readonly page: string; readonly tab: string })[]
    )
      .filter((g) => this.tabOpen(g.page, g.tab))
      .map(({ id, label, path, query }) => ({ id, label, path, query })),
  );
}

/** Whole days from `iso` (a Cairo date) to today. */
function daysSince(iso: string): number {
  const today = todayCairo();
  let days = 0;
  for (let d = iso; d < today && days < 3660; d = addDays(d, 1)) days++;
  return days;
}
