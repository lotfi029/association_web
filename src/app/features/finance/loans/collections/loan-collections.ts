import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanCollectionPage, LoanCollectionRow } from '@data/finance/models/loan.model';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { PagingQuery } from '@core/paging/paging-query';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { financeErrorMessage, safeValue } from '../../shared/finance-errors';
import { statusPill } from '../../transactions/transaction-labels';
import { safeHttpResource } from '@util/safe-resource';
import { monthStartCairo, todayCairo } from '@util/date';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsSavedViews, normalizeViewQuery, viewFilters, type SavedView } from '@ui/saved-views/saved-views';
import type { LoanDashboard } from '@data/finance/models/loan.model';
import type { TransactionStatus } from '@data/finance/models/transaction.model';
import { CollectDialog } from '../collect-dialog/collect-dialog';
import { loanErrorMessage } from '../shared/loan-errors';
import { collectionNextStep, type NextStep } from '../../shared/next-step';
import { viewCounts } from '../../shared/view-counts';
import { viewsKey } from '../../shared/views-key';

/** «المطابقة» is the widest column and says what differs and what to review, so with too little room it is the last to go. */
const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'رقم المستند', drops: 6 },
  { key: 'date', label: 'التاريخ', drops: 5 },
  { key: 'borrower', label: 'المستفيد', stackRole: 'main' },
  { key: 'loan', label: 'رقم القرض', drops: 3 },
  { key: 'village', label: 'القرية', drops: 1 },
  { key: 'installmentNo', label: 'القسط', numeric: true, drops: 4 },
  { key: 'amount', label: 'المبلغ', numeric: true, drops: 7 },
  { key: 'scheduled', label: 'قيمة القسط', numeric: true, drops: 2 },
  { key: 'check', label: 'المطابقة', drops: 8 },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'next', label: 'الخطوة التالية', stackRole: 'action' },
];

/**
 * R2W-FU2 (A-3, tab «التحصيلات» on `floan`): the collections register — `GET /api/finance/loans/collections?from&to&
 * status&needsReview&centerId&villageId&search&page&pageSize` (`Finance.Loans.View`, the tab's own gate). The API pages
 * **from 1** (`PagingQuery` with `firstPage: 1`), `pageSize` ≤ 200, and writes `X-Total-Count` (= `totalCount`).
 * Newest first (the server's order). Each row links to its document (`/finance/transactions?open=`, with Transactions.View)
 * and its loan page;
 * the check pill is `loanPaymentCheck` (`Ok` / `AmountDiffers`, R2-FIX-2 F-5); a reversed document reads «معكوس».
 * FRD W6 (CollectionsC): tiles «محصل اليوم» (the approved collections dated today, one page of 200), «محصل هذا الشهر»
 * (the dashboard's month figure, «من» collected + still required), «مسودات تحصيل» (the drafts view's count); saved views
 * كل التحصيلات / هذا الشهر / مسودات / تحتاج مراجعة; «الخطوة التالية» «ترحيل» opens the document's window (it posts there,
 * after «ماذا بعد؟»); a narrow or a low window shows the tiles over the rows, in the list; the head's «تحصيل قسط» opens the collection form in the side window. A row flagged for review shows
 * «تحتاج مراجعة» and, once posted and with `Finance.Loans.Manage`, «تمت المراجعة», which clears the flag in place.
 */
@Component({
  selector: 'app-loan-collections',
  imports: [
    AmsKpiRow,
    AmsSavedViews,
    CollectDialog,
    AmsButton,
    AmsDialog,
    AmsListFrame,
    AmsMenuButton,
    AmsPageFrame,
    AmsDateRange,
    AmsField,
    AmsPagedTable,
    AmsPill,
    AmsCellTemplateDirective,
    RouterLink,
  ],
  templateUrl: './loan-collections.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss'],
})
export class LoanCollectionsPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly store = inject(LoanSetupStore);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly enumLabel = enumLabel;
  protected readonly statusPill = statusPill;
  protected readonly columns = COLUMNS;
  private readonly permissions = inject(PermissionService);
  /** The document link opens «الحركات» — only for a role that may read it (the LoansOfficer sees the number). */
  protected readonly canViewTransactions = computed(() => this.permissions.has(FinancePermissions.Transactions.View));

  protected readonly from = signal<string | null>(null);
  protected readonly to = signal<string | null>(null);
  protected readonly status = signal<string | null>(null);
  protected readonly needsReview = signal(false);
  protected readonly centerId = signal<string | null>(null);
  protected readonly villageId = signal<string | null>(null);
  protected readonly searchText = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly paging = new PagingQuery(
    () => [
      this.from(),
      this.to(),
      this.status(),
      this.needsReview(),
      this.centerId(),
      this.villageId(),
      this.search(),
    ],
    { firstPage: 1, total: (): number => this.total(), fit: true },
  );

  protected readonly centerOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'الكل' },
    ...this.store.centers().map((c) => ({ value: c.id, label: c.nameAr })),
  ]);
  protected readonly villageOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'الكل' },
    ...this.store.villagesOf(this.centerId()).map((v) => ({ value: v.id, label: v.nameAr })),
  ]);
  protected readonly statusOptions: readonly FieldOption[] = [
    { value: '', label: 'الكل' },
    ...enumOptions('transactionStatus'),
  ];

  /** The «تصفية» side window, and how many of its filters are set. */
  protected readonly filtersOpen = signal(false);
  protected readonly chosen = computed(() => [this.from(), this.to(), this.status(), this.needsReview(), this.centerId(), this.villageId()].filter(Boolean).length);

  protected readonly result = safeHttpResource<LoanCollectionPage>(() => {
    if (!this.paging.sizeReady()) return undefined;
    const params: Record<string, string> = { ...this.paging.params() };
    const add = (k: string, v: string | null) => {
      if (v) params[k] = v;
    };
    add('from', this.from());
    add('to', this.to());
    add('status', this.status());
    add('centerId', this.centerId());
    add('villageId', this.villageId());
    add('search', this.search());
    if (this.needsReview()) params['needsReview'] = 'true';
    return { url: '/api/finance/loans/collections', params };
  });
  protected readonly page = computed(() => safeValue(this.result));
  protected readonly rows = computed(() => this.page()?.items ?? []);
  protected readonly total = computed(() => this.page()?.totalCount ?? 0);
  protected readonly listError = computed(() => {
    const e = this.result.error();
    return e ? financeErrorMessage(e, this.errorDisplay) : null;
  });

  constructor() {
    void this.store.ensureLoaded();
  }

  private readonly router = inject(Router);
  protected readonly canCollect = computed(() => this.permissions.has(FinancePermissions.Loans.Collect));
  protected readonly collect = signal<{ loanId: string | null } | null>(null);
  protected onCollected(): void {
    this.collect.set(null);
    this.result.reload();
    this.counter.reload();
    this.today.reload();
    this.dashboard.reload();
  }

  // ─── FRD saved views ─────────────────────────────────────────────────────────────────────
  protected readonly views: readonly SavedView[] = [
    { id: 'all', label: 'كل التحصيلات', query: '' },
    { id: 'month', label: 'هذا الشهر', query: `from=${monthStartCairo()}&to=${todayCairo()}` },
    { id: 'drafts', label: 'مسودات', query: 'status=Draft' },
    { id: 'review', label: 'تحتاج مراجعة', query: 'needsReview=true' },
  ];
  protected readonly viewsStorage = computed(() => viewsKey(this.permissions.employeeId(), 'floan', 'collections'));
  /** EXP-F: «تصدير» of the ticked rows; another page or filter starts the choice again. */
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.currentQuery(), this.search(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  /** A collection is a document of «الحركات»: its file is for who reads them. */
  protected readonly exporting = injectDocumentsExport('transactions');

  protected readonly currentQuery = computed(() =>
    normalizeViewQuery(new URLSearchParams({
      from: this.from() ?? '', to: this.to() ?? '', status: this.status() ?? '', needsReview: this.needsReview() ? 'true' : '',
      centerId: this.centerId() ?? '', villageId: this.villageId() ?? '',
    }).toString()),
  );
  private readonly allViews = signal<readonly SavedView[]>(this.views);
  protected onViewsChanged(views: readonly SavedView[]): void {
    this.allViews.set(views);
  }
  private readonly counter = viewCounts(() => ({ url: '/api/finance/loans/collections', base: {}, onePage: { page: 1, pageSize: 1 }, views: this.allViews() }));
  protected readonly viewCountsMap = computed(() => this.counter.counts());
  protected pickView(query: string): void {
    const f = viewFilters(query);
    const v = (k: string): string | null => f[k] || null;
    this.from.set(v('from'));
    this.to.set(v('to'));
    this.status.set(v('status'));
    this.needsReview.set(f['needsReview'] === 'true');
    this.centerId.set(v('centerId'));
    this.villageId.set(v('villageId'));
  }

  // ─── FRD tiles ───────────────────────────────────────────────────────────────────────────
  private readonly today = safeHttpResource<LoanCollectionPage>(() => ({
    url: '/api/finance/loans/collections',
    params: { from: todayCairo(), to: todayCairo(), status: 'Approved', page: '1', pageSize: '200' },
  }));
  private readonly dashboard = safeHttpResource<LoanDashboard>(() => ({ url: '/api/finance/loans/dashboard' }));
  protected readonly tiles = computed<readonly KpiItem[]>(() => {
    const t = safeValue(this.today);
    // A reversed collection stays Approved; it is no money collected today (FRD review R5, as the loans dashboard counts).
    const todaySum = t && t.totalCount <= t.items.length ? t.items.filter((r) => !r.reversed).reduce((sum, r) => sum + r.amount, 0) : null;
    const m = safeValue(this.dashboard)?.month ?? null;
    const drafts = this.viewCountsMap()['drafts'];
    return [
      { key: 'today', label: 'محصل اليوم', value: money(todaySum) },
      { key: 'month', label: 'محصل هذا الشهر', value: money(m?.collectedThisMonth ?? null), detail: m ? `من ${money(m.collectedThisMonth + m.amountRequired)}` : null, tone: 'accent' },
      { key: 'drafts', label: 'مسودات تحصيل', value: drafts === null || drafts === undefined ? '—' : String(drafts), tone: drafts ? 'warn' : null },
    ];
  });

  // ─── «الخطوة التالية» ──────────────────────────────────────────────────────────────────────
  protected nextStep(row: LoanCollectionRow): NextStep | null {
    return collectionNextStep({ status: row.status as TransactionStatus, reversed: row.reversed }, (p) => this.permissions.has(p));
  }
  /** «ترحيل» opens the document's record window in the register, where it posts after «ماذا بعد؟». */
  protected act(row: LoanCollectionRow): void {
    void this.router.navigate(['/finance/transactions'], { queryParams: { tab: 'register', open: row.transactionId } });
  }

  // ─── «تمت المراجعة» ──────────────────────────────────────────────────────────────────────
  private readonly loansApi = inject(LoansApiService);
  private readonly toast = inject(ToastBus);
  protected readonly canReview = computed(() => this.permissions.has(FinancePermissions.Loans.Manage));
  /** The collection whose review is being saved. */
  protected readonly reviewing = signal<string | null>(null);
  protected async review(row: LoanCollectionRow): Promise<void> {
    if (!this.canReview() || this.reviewing() !== null) return;
    this.reviewing.set(row.transactionId);
    try {
      await firstValueFrom(this.loansApi.reviewCollection(row.transactionId));
      this.toast.show('تمت مراجعة المستند', 'success');
      this.result.reload();
      this.counter.reload();
    } catch (error: unknown) {
      this.toast.show(loanErrorMessage(error, this.errorDisplay), 'danger');
    } finally {
      this.reviewing.set(null);
    }
  }

  protected setCenter(value: string | null): void {
    this.centerId.set(value || null);
    this.villageId.set(null);
  }

  protected onSearch(value: string | null): void {
    this.searchText.set(value ?? '');
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(this.searchText().trim()), 300);
  }

  /** Everything but the search, which stays written in its box. */
  protected clear(): void {
    for (const s of [this.from, this.to, this.status, this.centerId, this.villageId]) s.set(null);
    this.needsReview.set(false);
  }

  protected readonly rowId = (row: LoanCollectionRow) => row.transactionId;
  protected readonly cellText = (row: LoanCollectionRow, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'date':
        return formatDateOnly(row.date);
      case 'borrower':
        return row.borrowerName;
      case 'loan':
        return row.loanNumber;
      case 'village':
        return row.villageNameAr;
      case 'installmentNo':
        return row.installmentNo === null ? '—' : String(row.installmentNo);
      case 'amount':
        return money(row.amount);
      case 'scheduled':
        return money(row.scheduledInstallment);
      case 'check':
        return enumLabel('loanPaymentCheck', row.check);
      case 'status':
        return row.reversed ? 'معكوس' : enumLabel('transactionStatus', row.status);
      default:
        return '';
    }
  };
}
