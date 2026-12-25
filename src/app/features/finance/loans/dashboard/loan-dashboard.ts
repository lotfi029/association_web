import { monthNameAr } from '@core/date/date';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanDashboard, LoanGroupRow, LoanRequiredRow } from '@data/finance/models/loan.model';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { telHref, waHref } from '@util/phone';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { AmsTabs, TabItem } from '@ui/tabs/tabs';
import { safeValue } from '../../shared/finance-errors';
import { BorrowerEdit } from '../borrower/borrower-edit';
import { CollectDialog, CollectRequest } from '../collect-dialog/collect-dialog';
import { loanErrorMessage } from '../shared/loan-errors';
import { LOAN_FUND_INACTIVE, LOAN_READINESS_ERROR, NO_LOAN_FUND_ACCESS, displayStatusPill, percent } from '../shared/loan-view';
import { injectLoanSetupHints } from '../shared/inject-loan-setup-hints';
import { LoanStartPanel } from '../start/loan-start-panel';
import { LoanFundSummaryView } from './loan-fund-summary';
import { safeHttpResource } from '@util/safe-resource';

const PAGE = 20;
/** FRD W6: no chart (owner rule) - the months and statuses bars are gone; the centre and the late have their own cards. */
const ANALYTICS: readonly TabItem[] = [
  { id: 'village', label: 'حسب القرية' },
  { id: 'project', label: 'حسب المشروع' },
  { id: 'fund', label: 'صندوق القرض' },
];

/**
 * R2W5 (G2-B, prototype `lndash`): «لوحة القرض الحسن» — `GET /api/finance/loans/dashboard?centerId&villageId`
 * (`Finance.Loans.View`). The center → village filter applies to every block and stays in the URL (`center`, `village`).
 * - The overall KPIs (6) and the month's KPIs (6), `ams-stat-card`; every figure is the API's.
 * - «المطلوب منهم هذا الشهر» (`requiredThisMonth`, client pages of 20): borrower → the loan page; national ID (ltr);
 *   `tel:` and `wa.me` links (C8; «لا يوجد رقم» otherwise); «تحصيل» → the collect dialog (Loans.Collect);
 *   «نتيجة التواصل» → an outcome → `POST /loans/{id}/contacts` (reason Overdue when late, else DueThisMonth), then
 *   «آخر تواصل: …» on the row.
 * - Analytics tabs: by village / project, and «صندوق القرض» (`GET /loans/fund-summary`).
 * FRD W6 (LoansDashC): four tiles (التمويل، المحصل، المتبقي، المتأخرون), «متأخرون يحتاجون تواصلًا» (`topLate` with the
 * centre and village, «تحصيل قسط»), «التحصيل حسب المركز» with «الإنجاز» as a percentage number. No chart.
 */
@Component({
  selector: 'app-loan-dashboard',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsStatCard, AmsTabs, BorrowerEdit, CollectDialog, LoanFundSummaryView, LoanStartPanel, RouterLink],
  templateUrl: './loan-dashboard.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './loan-dashboard.scss'],
})
export class LoanDashboardPage {
  private readonly api = inject(LoansApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly store = inject(LoanSetupStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly telHref = telHref;
  protected readonly waHref = waHref;
  protected readonly displayStatusPill = displayStatusPill;
  protected readonly analyticsTabs = ANALYTICS;
  protected readonly outcomes = enumOptions('contactOutcome');
  protected readonly canCollect = computed(() => this.permissions.has(FinancePermissions.Loans.Collect));
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Loans.Manage));

  // ─── the filter, kept in the URL ──────────────────────────────────────────────────────────
  protected readonly centerId = signal<string | null>(this.route.snapshot.queryParamMap.get('center'));
  protected readonly villageId = signal<string | null>(this.route.snapshot.queryParamMap.get('village'));
  protected readonly centerOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...this.store.centers().map((c) => ({ value: c.id, label: c.nameAr }))]);
  protected readonly villageOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...this.store.villagesOf(this.centerId()).map((v) => ({ value: v.id, label: v.nameAr }))]);

  protected setCenter(value: string | null): void {
    this.centerId.set(value || null);
    this.villageId.set(null);
    this.syncUrl();
  }
  protected setVillage(value: string | null): void {
    this.villageId.set(value || null);
    this.syncUrl();
  }
  private syncUrl(): void {
    void this.router.navigate([], { queryParams: { center: this.centerId(), village: this.villageId() }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected readonly dashboard = safeHttpResource<LoanDashboard>(() => {
    const params: Record<string, string> = {};
    if (this.centerId()) params['centerId'] = this.centerId()!;
    if (this.villageId()) params['villageId'] = this.villageId()!;
    return { url: '/api/finance/loans/dashboard', params };
  });
  protected readonly d = computed(() => safeValue(this.dashboard) ?? null);
  /** W-1 / C-5: the readiness read decides; never an empty account lookup. Re-read on entry (C-4). */
  protected readonly readiness = inject(LoanReadinessStore);
  protected readonly readinessError = LOAN_READINESS_ERROR;
  /** LD-4: «ابدأ هنا» — the five readiness lines (shown in scope with a ⚠️ line). */
  protected readonly hints = injectLoanSetupHints();
  protected readonly blocked = computed(() => {
    const s = this.readiness.state();
    return s === 'fundInactive' ? { testId: 'loan-fund-inactive', text: LOAN_FUND_INACTIVE } : s === 'noAccess' ? { testId: 'no-loan-access', text: NO_LOAN_FUND_ACCESS } : null;
  });

  // ─── the worklist (client pages of 20) ─────────────────────────────────────────────────────
  protected readonly page = signal(0);
  protected readonly required = computed(() => this.d()?.requiredThisMonth ?? []);
  protected readonly pageRows = computed(() => this.required().slice(this.page() * PAGE, this.page() * PAGE + PAGE));
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.required().length / PAGE)));
  protected readonly lastContact = signal<Readonly<Record<string, string>>>({});
  protected readonly contactMenu = signal<string | null>(null);
  protected readonly collect = signal<CollectRequest | null>(null);

  protected openCollect(row: LoanRequiredRow): void {
    if (this.canCollect()) this.collect.set({ loanId: row.loanId, prefillAmount: row.amountThisMonth - row.paidThisMonth > 0 ? row.amountThisMonth - row.paidThisMonth : row.amountThisMonth });
  }
  protected onCollected(): void {
    this.collect.set(null);
    this.readiness.refresh();
    this.dashboard.reload();
  }

  protected async contact(row: LoanRequiredRow, outcome: string): Promise<void> {
    this.contactMenu.set(null);
    if (!this.canCollect()) return;
    try {
      // the reason follows the row: overdue when it has late installments, else due this month
      await firstValueFrom(this.api.addContact(row.loanId, { reason: row.late > 0 ? 'Overdue' : 'DueThisMonth', outcome, followUpOn: null, note: null }));
      this.lastContact.update((m) => ({ ...m, [row.loanId]: enumLabel('contactOutcome', outcome) }));
      this.toast.show('سُجّلت نتيجة التواصل', 'success');
    } catch (error: unknown) {
      this.toast.show(loanErrorMessage(error, this.errorDisplay), 'danger');
    }
  }

  /** «تعديل المستفيد» on a row with no phone. The row does not carry the borrower's id, so it is read from the loan. */
  protected readonly borrowerEdit = signal<string | null>(null);
  private readingBorrower = false;
  protected async editBorrower(loanId: string): Promise<void> {
    if (!this.canManage() || this.readingBorrower) return;
    this.readingBorrower = true;
    try {
      this.borrowerEdit.set((await firstValueFrom(this.api.get(loanId))).loan.borrowerId);
    } catch (error: unknown) {
      this.toast.show(loanErrorMessage(error, this.errorDisplay), 'danger');
    } finally {
      this.readingBorrower = false;
    }
  }

  // ─── analytics ─────────────────────────────────────────────────────────────────────────────
  protected readonly analytics = signal('village');
  protected readonly groups = computed<readonly LoanGroupRow[]>(() => {
    const d = this.d();
    if (!d) return [];
    return this.analytics() === 'project' ? d.byProject : d.byVillage;
  });

  // ─── FRD: the head, the tiles, the centre table ──────────────────────────────────────────────
  /** «ديسمبر 2026» from the API's `today` (Cairo). */
  protected readonly monthLabel = computed(() => {
    const t = this.d()?.today;
    return t ? `${monthNameAr(Number(t.slice(5, 7)))} ${t.slice(0, 4)}` : '';
  });
  /** The centre rows' total line: the overall figures (the API's own sums), «الإنجاز» = collected ÷ net due. */
  protected readonly centerTotal = computed(() => {
    const rows = this.d()?.byCenter ?? [];
    return {
      count: rows.reduce((t, r) => t + r.count, 0),
      netDue: rows.reduce((t, r) => t + r.netDue, 0),
      collected: rows.reduce((t, r) => t + r.collected, 0),
      rate: this.d()?.overall.collectionRate ?? null,
    };
  });
  protected collectLate(loanId: string): void {
    if (this.canCollect()) this.collect.set({ loanId });
  }
  /** The head's «تحصيل قسط»: the collection form with the borrower picker. */
  protected collectAny(): void {
    if (this.canCollect()) this.collect.set({ loanId: null });
  }

  constructor() {
    void this.store.ensureLoaded();
    this.readiness.refresh();
  }
}
