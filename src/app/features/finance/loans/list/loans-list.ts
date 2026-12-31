import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanListItem } from '@data/finance/models/loan.model';
import type { LoanProductItem } from '@data/finance/models/loan-setup.model';
import { enumOptions } from '@util/enum-labels';
import { PagingQuery } from '@core/paging/paging-query';
import { totalCount } from '@util/server-paging';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { financeErrorMessage, safeValue } from '../../shared/finance-errors';
import { LoanDrawer } from '../drawer/loan-drawer';
import { LoanSummaryWindow } from '../summary/loan-summary-window';
import { NewLoan, type NewLoanResult } from '../new-loan/new-loan';
import { injectLoanSetupHints } from '../shared/inject-loan-setup-hints';
import { CollectDialog, CollectRequest } from '../collect-dialog/collect-dialog';
import { LOAN_FUND_INACTIVE, LOAN_READINESS_ERROR, NO_LOAN_FUND_ACCESS, displayStatusPill, loanStatusPill, percent } from '../shared/loan-view';
import { safeHttpResource } from '@util/safe-resource';
import { AmsSavedViews, normalizeViewQuery, viewFilters, type SavedView } from '@ui/saved-views/saved-views';
import { loanNextStep, type NextStep } from '../../shared/next-step';
import { viewCounts } from '../../shared/view-counts';
import { viewsKey } from '../../shared/views-key';

/** The sheet's columns (prototype `lnlist`); the first 10 are shown by default (the column chooser keeps the rest). */
const ALL_COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'رقم القرض' },
  { key: 'name', label: 'الاسم', stackRole: 'main' },
  { key: 'nid', label: 'الرقم القومي', drops: 3 },
  { key: 'place', label: 'المركز — القرية', drops: 2 },
  { key: 'product', label: 'نوع التمويل', drops: 1 },
  { key: 'netDue', label: 'صافي المستحق', numeric: true },
  { key: 'collected', label: 'المحصل', numeric: true, drops: 4 },
  { key: 'remaining', label: 'المتبقي', numeric: true },
  { key: 'late', label: 'متأخرة', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'project', label: 'المشروع' },
  { key: 'amount', label: 'القيمة', numeric: true },
  { key: 'discount', label: 'الخصم', numeric: true },
  { key: 'installment', label: 'القسط', numeric: true },
  { key: 'execution', label: 'تاريخ التنفيذ' },
  { key: 'paid', label: 'المحصلة', numeric: true },
  { key: 'due', label: 'مستحقة', numeric: true },
  { key: 'required', label: 'مطلوبة الشهر', numeric: true },
  { key: 'monthAmount', label: 'مبلغ الشهر', numeric: true },
  { key: 'firstUnpaid', label: 'أول قسط غير مدفوع' },
  { key: 'lastDate', label: 'آخر قسط' },
  { key: 'lifecycle', label: 'حالة القرض' },
];
const DEFAULT_KEYS = ALL_COLUMNS.slice(0, 10).map((c) => c.key);
const STORAGE_KEY = 'ams.loans.columns';

function storedColumns(): readonly string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const keys = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(keys) && keys.every((k) => typeof k === 'string') && keys.length ? keys : DEFAULT_KEYS;
  } catch {
    return DEFAULT_KEYS;
  }
}

/**
 * R2W2 (G1-B), the tab «القروض» (prototype `lnlist`): `GET /api/finance/loans?centerId&villageId&projectId&
 * productId&status&lifecycle&search&page&pageSize` (`Finance.Loans.View`), server paging (`PagingQuery`, 0-based,
 * `X-Total-Count`). The village filter follows the center. CSV (`?format=csv`) needs `Finance.Reports.Export`.
 * «المزيد» holds «قرض قائم» and what is done with the list: its columns, «ملخص القروض» and the CSV.
 * A row opens the loan's window here (`?open=<id>`), which has «فتح كصفحة». «ملخص القروض» (`?summary=`) sums the loans up by
 * centre, village and project.
 * No access to the loan fund → the access message (R3) instead of an empty list.
 */
@Component({
  selector: 'app-loans-list',
  imports: [AmsSavedViews, AmsButton, AmsCard, AmsDialog, AmsField, AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPagedTable, AmsPill, AmsCellTemplateDirective, LoanDrawer, LoanSummaryWindow, NewLoan, CollectDialog, RouterLink],
  templateUrl: './loans-list.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss'],
})
export class LoansListPage {
  private readonly api = inject(LoansApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly store = inject(LoanSetupStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly drawer = drawerParam();
  protected readonly summary = drawerParam('summary');
  protected readonly money = money;
  protected readonly displayStatusPill = displayStatusPill;
  protected readonly loanStatusPill = loanStatusPill;
  protected readonly allColumns = ALL_COLUMNS;
  protected readonly canExport = computed(() => this.permissions.has(FinancePermissions.Reports.Export));
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Loans.Manage));
  protected readonly canCollect = computed(() => this.permissions.has(FinancePermissions.Loans.Collect));
  /** R2W4: the collection dialog (G4-B) — a row's «تحصيل», or the page action with the borrower picker. */
  protected readonly collect = signal<CollectRequest | null>(null);
  /** The window of a new loan; `opening` = «قرض قائم» (I-1, Loans.Setup). */
  protected readonly newOpen = signal(false);
  protected readonly newMode = signal<'new' | 'opening'>('new');
  /** What the loan's window says first, for a loan registered here and not paid out. */
  protected readonly notice = signal<string | null>(null);
  protected readonly refusal = signal<unknown>(null);
  protected readonly canSetup = computed(() =>
    this.permissions.has(FinancePermissions.Loans.Setup),
  );

  // ─── filters ─────────────────────────────────────────────────────────────────────────────
  protected readonly centerId = signal<string | null>(null);
  protected readonly villageId = signal<string | null>(null);
  protected readonly projectId = signal<string | null>(null);
  protected readonly productId = signal<string | null>(null);
  protected readonly status = signal<string | null>(null);
  protected readonly lifecycle = signal<string | null>(null);
  protected readonly searchText = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly paging = new PagingQuery(() => [this.centerId(), this.villageId(), this.projectId(), this.productId(), this.status(), this.lifecycle(), this.search()], { total: (): number => this.total(), fit: true });

  private readonly products = safeHttpResource<readonly LoanProductItem[]>(() => ({ url: '/api/finance/loans/products', params: { includeInactive: true } }));
  protected readonly centerOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...this.store.centers().map((c) => ({ value: c.id, label: c.nameAr }))]);
  protected readonly villageOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...this.store.villagesOf(this.centerId()).map((v) => ({ value: v.id, label: v.nameAr }))]);
  protected readonly projectOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...this.store.projects().map((p) => ({ value: p.id, label: p.nameAr }))]);
  protected readonly productOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...(safeValue(this.products) ?? []).map((p) => ({ value: p.id, label: p.nameAr }))]);
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...enumOptions('loanDisplayStatus')];
  protected readonly lifecycleOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...enumOptions('loanStatus')];

  private readonly filters = computed(() => ({
    centerId: this.centerId(),
    villageId: this.villageId(),
    projectId: this.projectId(),
    productId: this.productId(),
    status: this.status(),
    lifecycle: this.lifecycle(),
    search: this.search(),
  }));

  /** The «تصفية» side window, and how many of its filters are set. */
  protected readonly filtersOpen = signal(false);
  protected readonly chosen = computed(() => [this.centerId(), this.villageId(), this.projectId(), this.productId(), this.status(), this.lifecycle()].filter(Boolean).length);

  protected readonly loans = safeHttpResource<readonly LoanListItem[]>(() => {
    if (!this.paging.sizeReady()) return undefined;
    const f = this.filters();
    const params: Record<string, string> = { ...this.paging.params() };
    for (const [k, v] of Object.entries(f)) if (v) params[k] = v;
    return { url: '/api/finance/loans', params };
  });
  protected readonly rows = computed(() => safeValue(this.loans) ?? []);
  protected readonly total = computed(() => totalCount(this.loans.headers(), this.rows().length));
  /** W-1 / C-5 (R3): the readiness read decides — the access message only when the loan fund exists and the caller
   * is out of its scope; never an inference from an empty account lookup. Re-read on entry (C-4). */
  protected readonly readiness = inject(LoanReadinessStore);
  protected readonly readinessError = LOAN_READINESS_ERROR;
  /** Why the page's buttons wait. */
  protected readonly notReady = computed(() => (this.readiness.state() === 'error' ? this.readinessError : null));
  /** LD-4: one-line banner when a «ابدأ هنا» line is ⚠️ (links to the dashboard tab, C-8). */
  protected readonly hints = injectLoanSetupHints();
  protected readonly blocked = computed(() => {
    const s = this.readiness.state();
    return s === 'fundInactive' ? { testId: 'loan-fund-inactive', text: LOAN_FUND_INACTIVE } : s === 'noAccess' ? { testId: 'no-loan-access', text: NO_LOAN_FUND_ACCESS } : null;
  });
  protected readonly listError = computed(() => {
    const e = this.loans.error();
    return e ? financeErrorMessage(e, this.errorDisplay) : null;
  });

  // ─── columns ─────────────────────────────────────────────────────────────────────────────
  protected readonly shown = signal<readonly string[]>(storedColumns());
  protected readonly columns = computed(() => [
    ...ALL_COLUMNS.filter((c) => this.shown().includes(c.key)),
    ...(this.canCollect() || this.canManage() || this.canSetup() ? [{ key: 'act', label: 'الخطوة التالية', stackRole: 'action' } as TableColumn] : []),
  ]);
  /** The person chose the columns: all of them show, in cards where the table has no room. */
  protected readonly choseColumns = computed(() => this.shown().join() !== DEFAULT_KEYS.join());
  protected readonly chooserOpen = signal(false);
  protected toggleColumn(key: string): void {
    const next = this.shown().includes(key) ? this.shown().filter((k) => k !== key) : [...this.shown(), key];
    if (next.length === 0) return;
    this.shown.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // per-viewer convenience only
    }
  }

  /** «المزيد»: «قرض قائم» (Loans.Setup), a loan that began before the system, then what is done with the list. */
  protected readonly more = computed<readonly MenuItem[]>(() => {
    const item = (id: string, label: string): MenuItem => ({ id, label, path: null, query: null });
    return [
      ...(this.canSetup() ? [{ ...item('existing', 'قرض قائم'), disabled: this.readiness.state() !== 'ok' }] : []),
      item('columns', `الأعمدة (${this.shown().length})`),
      ...(this.readiness.state() === 'ok' ? [item('summary', 'ملخص القروض')] : []),
      ...(this.canExport() ? [{ ...item('csv', 'تصدير CSV'), disabled: this.exporting() }] : []),
    ];
  });
  protected chooseMore(id: string): void {
    if (id === 'existing') this.pressExisting();
    else if (id === 'columns') this.chooserOpen.set(true);
    else if (id === 'summary') this.summary.open('center');
    else if (id === 'csv') void this.exportCsv();
  }
  protected pressNew(): void {
    if (this.readiness.state() === 'ok') this.openNew('new');
  }
  private pressExisting(): void {
    if (this.readiness.state() === 'ok') this.openNew('opening');
  }
  protected pressCollect(): void {
    if (this.readiness.state() === 'ok') this.collect.set({ loanId: null });
  }

  // ─── the ready lists: مفتوحة، متأخرة، مسدَّدة، الكل + the user's own ─────────────────────────────────────────
  // The API takes one `lifecycle`, so «مفتوحة» is the active loans; what waits for its payout or «تفعيل القرض» is a list of
  // «المطلوب الآن», named under the filters. The page opens on «الكل», so a loan just registered is in it.
  protected readonly views: readonly SavedView[] = [
    { id: 'open', label: 'مفتوحة', query: 'lifecycle=Active' },
    { id: 'late', label: 'متأخرة', query: 'status=Late' },
    { id: 'paid', label: 'مسدَّدة', query: 'status=Paid' },
    { id: 'all', label: 'الكل', query: '' },
  ];
  protected readonly openView = computed(() => this.currentQuery() === 'lifecycle=Active');
  protected readonly viewsStorage = computed(() => viewsKey(this.permissions.employeeId(), 'floan', 'loans'));
  /** EXP-F: «تصدير» of the ticked rows; another page or filter starts the choice again. */
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.filters(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly toFile = injectDocumentsExport('loans');

  protected readonly currentQuery = computed(() => {
    const f = this.filters();
    return normalizeViewQuery(new URLSearchParams({
      centerId: f.centerId ?? '', villageId: f.villageId ?? '', projectId: f.projectId ?? '', productId: f.productId ?? '',
      status: f.status ?? '', lifecycle: f.lifecycle ?? '',
    }).toString());
  });
  private readonly allViews = signal<readonly SavedView[]>(this.views);
  protected onViewsChanged(views: readonly SavedView[]): void {
    this.allViews.set(views);
  }
  /** One count call per view (`page=0&pageSize=1`, `X-Total-Count`), only once the readiness says the fund is readable. */
  private readonly counter = viewCounts(() =>
    this.readiness.state() === 'ok'
      ? { url: '/api/finance/loans', base: {}, onePage: { page: 0, pageSize: 1 }, views: this.allViews() }
      : undefined,
  );
  protected readonly viewCountsMap = computed(() => this.counter.counts());
  protected pickView(query: string): void {
    const f = viewFilters(query);
    const v = (k: string): string | null => f[k] || null;
    this.centerId.set(v('centerId'));
    this.villageId.set(v('villageId'));
    this.projectId.set(v('projectId'));
    this.productId.set(v('productId'));
    this.status.set(v('status'));
    this.lifecycle.set(v('lifecycle'));
  }

  // ─── «الخطوة التالية» ──────────────────────────────────────────────────────────────────────
  protected nextStep(row: LoanListItem): NextStep | null {
    return loanNextStep(row, (p) => this.permissions.has(p));
  }
  protected act(row: LoanListItem, step: NextStep, event: Event): void {
    event.stopPropagation();
    if (step.action === 'collect') this.openCollect(row, event);
    else this.open(row);
  }

  constructor() {
    void this.store.ensureLoaded();
    this.readiness.refresh();
    // An old link to the late loans lands here with `?status=Late`.
    const initial = inject(ActivatedRoute).snapshot.queryParamMap.get('status');
    if (initial && ['NotStarted', 'Regular', 'Late', 'Paid', 'WrittenOff', 'Cancelled'].includes(initial)) this.status.set(initial);
    // «قرض جديد» (`?new=1`) opens its window; `kind=collect` is the collection dialog (R2W4).
    // R2W-FU4: `mode=opening` is «قرض قائم» (Loans.Setup).
    const query = inject(ActivatedRoute).snapshot.queryParamMap;
    const kind = query.get('kind');
    // As the page's own buttons: only where loans can be made. Where they cannot, the page says why (`blocked`, `readinessError`).
    // The page has just asked again: an earlier answer does not count.
    const known = (): boolean => !this.readiness.reading();
    const ok = (): boolean => this.readiness.state() === 'ok';
    if (kind === 'collect')
      openOnNewParam(
        () => this.canCollect() && ok(),
        known,
        () => this.collect.set({ loanId: null }),
        ['kind'],
      );
    else if (query.get('mode') === 'opening')
      openOnNewParam(
        () => this.canSetup() && ok(),
        known,
        () => this.openNew('opening'),
        ['mode'],
      );
    else
      openOnNewParam(
        () => this.canManage() && ok(),
        known,
        () => this.openNew('new'),
        ['kind'],
      );
  }

  protected openNew(mode: 'new' | 'opening'): void {
    this.newMode.set(mode);
    this.newOpen.set(true);
  }

  /** The new loan's window gives way to the loan's own, which says why it was not paid out. */
  protected onRegistered({ id, notice, refusal }: NewLoanResult): void {
    this.newOpen.set(false);
    this.refresh();
    this.notice.set(notice);
    this.refusal.set(refusal);
    this.drawer.open(id);
  }

  protected closeLoan(): void {
    this.notice.set(null);
    this.refusal.set(null);
    this.drawer.close();
  }

  protected onLoanChanged(): void {
    this.loans.reload();
    this.counter.reload();
  }

  private refresh(): void {
    this.loans.reload();
    this.counter.reload();
    this.readiness.refresh();
  }

  protected openCollect(row: LoanListItem, event: Event): void {
    event.stopPropagation();
    if (this.canCollect() && row.status === 'Active') this.collect.set({ loanId: row.id });
  }

  /** The loan's window then shows what the collection made of it. */
  protected onCollected(loanId: string): void {
    this.collect.set(null);
    this.refresh();
    this.drawer.open(loanId);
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
    for (const s of [this.centerId, this.villageId, this.projectId, this.productId, this.status, this.lifecycle]) s.set(null);
  }

  protected readonly exporting = signal(false);
  protected async exportCsv(): Promise<void> {
    if (!this.canExport()) return;
    this.exporting.set(true);
    try {
      await this.api.exportCsv(this.filters());
    } catch (error: unknown) {
      this.errorDisplay.toastFor(error as HttpErrorResponse);
    } finally {
      this.exporting.set(false);
    }
  }

  protected open(row: LoanListItem): void {
    this.drawer.open(row.id);
  }

  protected readonly rowId = (row: LoanListItem) => row.id;
  protected readonly cellText = (row: LoanListItem, key: string): string => {
    const f = row.figures;
    switch (key) {
      case 'number':
        return row.number;
      case 'name':
        return row.borrowerName;
      case 'nid':
        return row.nationalId;
      case 'place':
        return `${row.centerNameAr} — ${row.villageNameAr}`;
      case 'product':
        return row.productNameAr;
      case 'netDue':
        return money(row.netDue);
      case 'collected':
        return money(f.collected);
      case 'remaining':
        return money(f.remaining);
      case 'late':
        return String(f.late);
      case 'status':
        return displayStatusPill(f.displayStatus).label;
      case 'project':
        return row.projectNameAr;
      case 'amount':
        return money(row.amount);
      case 'discount':
        return percent(row.discountRate);
      case 'installment':
        return money(row.installmentAmount);
      case 'execution':
        return formatDateOnly(row.executionDate) + (row.executionDateOverride ? ' ✎' : '');
      case 'paid':
        return `${f.paidCount} / ${row.installmentCount}`;
      case 'due':
        return String(f.dueToDate);
      case 'required':
        return String(f.requiredThisMonth);
      case 'monthAmount':
        return money(f.amountThisMonth);
      case 'firstUnpaid':
        return formatDateOnly(f.firstUnpaid);
      case 'lastDate':
        return formatDateOnly(f.lastInstallmentDate);
      case 'lifecycle':
        return loanStatusPill(row.status).label;
      case 'act':
        return '';
      default:
        return '';
    }
  };
}
