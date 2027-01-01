import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnParam } from '@core/router/new-param';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanListItem } from '@data/finance/models/loan.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsSavedViews, type SavedView } from '@ui/saved-views/saved-views';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { pageThrough } from '@util/page-through';
import { telHref, waHref } from '@util/phone';
import { safeResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { ToastBus } from '@util/toast-bus';
import { financeErrorMessage } from '../../shared/finance-errors';
import { loanNextStep, type NextStep } from '../../shared/next-step';
import { BorrowerEdit } from '../borrower/borrower-edit';
import { CollectDialog, CollectRequest } from '../collect-dialog/collect-dialog';
import { LoanDrawer } from '../drawer/loan-drawer';
import { injectLoanSetupHints } from '../shared/inject-loan-setup-hints';
import { loanErrorMessage } from '../shared/loan-errors';
import { LOAN_FUND_INACTIVE, LOAN_READINESS_ERROR, NO_LOAN_FUND_ACCESS, displayStatusPill, loanStatusPill } from '../shared/loan-view';
import { WAITING_STATUSES, dueText, loansNow, requiredNow, type NowGroup, type NowRow } from '../shared/loans-now';
import { LoanStartPanel } from '../start/loan-start-panel';

type Row = NowRow<LoanListItem>;

const OUTCOMES: readonly MenuItem[] = enumOptions('contactOutcome').map(({ value, label }) => ({ id: value, label, path: null, query: null, group: 'نتيجة التواصل' }));
const EDIT_BORROWER: MenuItem = { id: 'edit', label: 'تعديل المستفيد', path: null, query: null };
const COLUMNS: readonly TableColumn[] = [
  { key: 'borrower', label: 'المستفيد', stackRole: 'main' },
  { key: 'place', label: 'المركز — القرية', drops: 3 },
  { key: 'product', label: 'نوع التمويل', drops: 1 },
  { key: 'required', label: 'المطلوب', numeric: true, drops: 6 },
  { key: 'due', label: 'الموعد', drops: 5 },
  { key: 'paidMonth', label: 'مدفوع الشهر', numeric: true, drops: 2 },
  { key: 'remaining', label: 'الباقي على القرض', numeric: true, drops: 4 },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'contact', label: 'تواصل', drops: 7 },
  { key: 'next', label: 'الخطوة التالية', stackRole: 'action' },
];
/** The ready lists; the query is this page's own `show`. */
const VIEWS: readonly SavedView[] = [
  { id: 'all', label: 'الكل', query: '' },
  { id: 'late', label: 'متأخر', query: 'show=late' },
  { id: 'soon', label: 'مستحق قريبًا', query: 'show=soon' },
  { id: 'wait', label: 'ينتظر الصرف أو التفعيل', query: 'show=wait' },
];

/**
 * «المطلوب الآن» (the loans page's first list, tab `dashboard`): the officer's day. What is late or due soon (the
 * days of the notification of installments), the most late first, then the loans that wait for their payout or for «تفعيل القرض».
 *
 * - `GET /api/finance/loans?lifecycle=` (`Finance.Loans.View`), every page of the active and the waiting loans: an
 *   installment due next week may fall in the next month, which `/loans/dashboard` leaves out. The rules are in
 *   `shared/loans-now.ts`; every figure is the API's.
 * - The list, the centre and the village (in «تصفية») stay in the URL (`show`, `center`, `village`); the search does not.
 * - While the setup is not complete its steps scroll with the rows (`ownCards`), before them for who may do one of them.
 * - A row: the loan's window (`?open=`); in «تواصل», the last column to leave a narrow table, `tel:` and `wa.me` links (C8) or
 *   «لا يوجد رقم», and «آخر تواصل: …»; its next step (`loanNextStep`), and beside it «المزيد»: «نتيجة التواصل» →
 *   `POST /loans/{id}/contacts` (Loans.Collect; reason Overdue when late, else DueThisMonth), and «تعديل المستفيد» for a borrower with no
 *   phone (Loans.Manage).
 */
@Component({
  selector: 'app-loans-now',
  imports: [
    AmsButton, AmsCard, AmsCellTemplateDirective, AmsDialog, AmsEmpty, AmsField, AmsListFrame, AmsLoading, AmsMenuButton, AmsPageFrame, AmsPager, AmsPill, AmsSavedViews, AmsTable,
    BorrowerEdit, CollectDialog, LoanDrawer, LoanStartPanel, NgTemplateOutlet, RouterLink,
  ],
  templateUrl: './loans-now-page.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './loans-now-page.scss'],
})
export class LoansNowPage {
  private readonly api = inject(LoansApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly store = inject(LoanSetupStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly drawer = drawerParam();
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly telHref = telHref;
  protected readonly waHref = waHref;
  protected readonly views = VIEWS;
  protected readonly canCollect = computed(() => this.permissions.has(FinancePermissions.Loans.Collect));
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Loans.Manage));

  // ─── the filters, kept in the URL ─────────────────────────────────────────────────────────
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  protected readonly centerId = computed(() => this.query().get('center') || null);
  protected readonly villageId = computed(() => this.query().get('village') || null);
  protected readonly show = computed<NowGroup | null>(() => {
    const show = this.query().get('show');
    return show === 'late' || show === 'soon' || show === 'wait' ? show : null;
  });
  protected readonly currentQuery = computed(() => (this.show() ? `show=${this.show()}` : ''));
  protected readonly searchText = signal('');
  /** The «تصفية» side window. */
  protected readonly filtersOpen = signal(false);
  protected readonly centerOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...this.store.centers().map((c) => ({ value: c.id, label: c.nameAr }))]);
  protected readonly villageOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...this.store.villagesOf(this.centerId()).map((v) => ({ value: v.id, label: v.nameAr }))]);

  protected setCenter(value: string | null): void {
    this.setUrl({ center: value || null, village: null });
  }
  protected setVillage(value: string | null): void {
    this.setUrl({ village: value || null });
  }
  protected pickView(query: string): void {
    this.setUrl({ show: new URLSearchParams(query).get('show') });
  }
  /** One navigation per change, back on the first page: two at once would drop one of them. */
  private setUrl(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { ...queryParams, page: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  // ─── the rows ─────────────────────────────────────────────────────────────────────────────
  protected readonly loans = safeResource({
    params: () => ({ centerId: this.centerId(), villageId: this.villageId() }),
    loader: async ({ params }) => {
      const read = (lifecycle: string) =>
        pageThrough<LoanListItem>(
          async (page, pageSize) => {
            const res = await firstValueFrom(this.api.list({ ...params, lifecycle, page, pageSize }));
            const items = res.body ?? [];
            return { items, totalCount: totalCount(res.headers, items.length) };
          },
          { firstPage: 0 },
        );
      return (await Promise.all(['Active', ...WAITING_STATUSES].map(read))).flatMap((r) => r.items);
    },
  });
  protected readonly today = todayCairo();
  /** Before the search and the chosen list. */
  private readonly requiredRows = computed<readonly Row[]>(() => loansNow(this.loans.value() ?? [], this.today));
  private readonly found = computed<readonly Row[]>(() => {
    const q = this.searchText().trim();
    const rows = this.requiredRows();
    return q ? rows.filter(({ loan }) => [loan.borrowerName, loan.number, loan.nationalId, loan.phone ?? ''].some((text) => text.toLowerCase().includes(q.toLowerCase()))) : rows;
  });
  protected readonly counts = computed((): Readonly<Record<string, number>> => {
    if (!this.loans.hasValue()) return {};
    const rows = this.found();
    const of = (group: NowGroup): number => rows.filter((r) => r.group === group).length;
    return { all: rows.length, late: of('late'), soon: of('soon'), wait: of('wait') };
  });
  protected readonly rows = computed(() => {
    const show = this.show();
    return show ? this.found().filter((r) => r.group === show) : this.found();
  });
  protected readonly paging = new PagingQuery(() => this.searchText(), { total: (): number => this.rows().length, fit: true });
  protected readonly pageRows = computed(() => {
    const from = (this.paging.page() - 1) * this.paging.pageSize();
    return this.rows().slice(from, from + this.paging.pageSize());
  });
  protected readonly listError = computed(() => {
    const e = this.loans.error();
    return e ? financeErrorMessage(e, this.errorDisplay) : null;
  });

  protected readonly loading = computed(() => this.readiness.state() === 'loading' || (this.loans.isLoading() && !this.loans.hasValue()));
  protected readonly nothing = 'لا شيء مطلوب بهذه التصفية.';

  protected readonly columns = COLUMNS;
  protected readonly rowId = (row: Row): string => row.loan.id;
  protected readonly cellText = ({ loan, group }: Row, key: string): string => {
    switch (key) {
      case 'place':
        return `${loan.centerNameAr} — ${loan.villageNameAr}`;
      case 'product':
        return loan.productNameAr;
      case 'paidMonth':
        return group === 'wait' ? '—' : money(loan.figures.paidThisMonth);
      case 'remaining':
        return money(loan.figures.remaining);
      default:
        return '';
    }
  };
  protected readonly required = requiredNow;
  protected due(loan: LoanListItem): string {
    return dueText(loan, this.today);
  }
  protected pill(row: Row) {
    return row.group === 'wait' ? loanStatusPill(row.loan.status) : displayStatusPill(row.loan.figures.displayStatus);
  }

  /** W-1 / C-5: the readiness read decides; never an empty account lookup. Re-read on entry (C-4). */
  protected readonly readiness = inject(LoanReadinessStore);
  protected readonly readinessError = LOAN_READINESS_ERROR;
  /** Why the page's buttons wait. */
  protected readonly notReady = computed(() => (this.readiness.state() === 'error' ? this.readinessError : null));
  /** LD-4: «ابدأ هنا» — the five readiness lines (shown in scope with a ⚠️ line). */
  protected readonly hints = injectLoanSetupHints();
  /** A step has a link only for who may do it; the others read whom to ask, and it must not push the loans out of sight (association_docs#232).
   * Not by what is filtered: the steps would jump over the list while someone types. */
  protected readonly stepsFirst = computed(() => this.requiredRows().length === 0 || this.hints().lines.some((l) => l.link));
  protected readonly blocked = computed(() => {
    const s = this.readiness.state();
    return s === 'fundInactive' ? { testId: 'loan-fund-inactive', text: LOAN_FUND_INACTIVE } : s === 'noAccess' ? { testId: 'no-loan-access', text: NO_LOAN_FUND_ACCESS } : null;
  });

  // ─── the row's button ─────────────────────────────────────────────────────────────────────
  protected nextStep(loan: LoanListItem): NextStep | null {
    return loanNextStep(loan, (p) => this.permissions.has(p));
  }
  protected act(loan: LoanListItem, step: NextStep): void {
    if (step.action === 'collect') this.collect.set({ loanId: loan.id });
    else this.drawer.open(loan.id);
  }
  protected readonly collect = signal<CollectRequest | null>(null);
  /** The head's «تحصيل قسط»: the collection form with the borrower picker. */
  protected collectAny(): void {
    if (this.canCollect() && this.readiness.state() === 'ok') this.collect.set({ loanId: null });
  }
  /** The head's «قرض جديد»: the registration form is on «القروض». */
  protected newLoan(): void {
    if (this.readiness.state() === 'ok') void this.router.navigate(['/finance/loans'], { queryParams: { tab: 'loans', new: '1' } });
  }
  /** The loan's window then shows what the collection made of it. */
  protected onCollected(loanId: string): void {
    this.collect.set(null);
    this.refresh();
    this.drawer.open(loanId);
  }
  protected refresh(): void {
    this.readiness.refresh();
    this.loans.reload();
  }

  // ─── «نتيجة التواصل» ──────────────────────────────────────────────────────────────────────
  protected readonly lastContact = signal<Readonly<Record<string, string>>>({});
  /** «المزيد»: the outcomes on a loan that is due, «تعديل المستفيد» on a row with no phone; null when it would hold nothing. */
  protected more(row: Row): readonly MenuItem[] | null {
    const items = [...(this.canCollect() && row.group !== 'wait' ? OUTCOMES : []), ...(this.canManage() && !telHref(row.loan.phone) ? [EDIT_BORROWER] : [])];
    return items.length ? items : null;
  }
  protected chooseMore(row: Row, id: string): void {
    if (id === EDIT_BORROWER.id) this.borrowerEdit.set(row.loan.borrowerId);
    else void this.contact(row, id);
  }

  protected async contact(row: Row, outcome: string): Promise<void> {
    if (!this.canCollect()) return;
    try {
      // the reason follows the row: overdue when it has late installments, else due this month
      await firstValueFrom(this.api.addContact(row.loan.id, { reason: row.group === 'late' ? 'Overdue' : 'DueThisMonth', outcome, followUpOn: null, note: null }));
      this.lastContact.update((m) => ({ ...m, [row.loan.id]: enumLabel('contactOutcome', outcome) }));
      this.toast.show('سُجّلت نتيجة التواصل', 'success');
    } catch (error: unknown) {
      this.toast.show(loanErrorMessage(error as HttpErrorResponse, this.errorDisplay), 'danger');
    }
  }

  /** «تعديل المستفيد» on a row with no phone. */
  protected readonly borrowerEdit = signal<string | null>(null);

  constructor() {
    void this.store.ensureLoaded();
    this.readiness.refresh();
    // `?collect=<loan>`: its collection window over this list (the notification of an installment opens it).
    openOnParam('collect', (loanId) => {
      if (this.canCollect()) this.collect.set({ loanId });
    });
  }
}
