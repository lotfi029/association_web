import { PagingQuery } from '@core/paging/paging-query';
import { AmsPager } from '@ui/pager/pager';
import { Component, computed, inject, signal } from '@angular/core';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { ReconciliationKind, ReconciliationPage, ReconciliationSummary } from '@data/finance/models/reconciliation.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { ActivatedRoute } from '@angular/router';
import { openOnNewParam } from '@core/router/new-param';
import { AmsSavedViews, normalizeViewQuery, viewFilters, type SavedView } from '@ui/saved-views/saved-views';
import { reconciliationNextStep, reconciliationResult, type NextStep } from '../shared/next-step';
import { viewCounts } from '../shared/view-counts';
import { matchesReconciliation, pageOf } from '../shared/reconciliation-filter';
import { viewsKey } from '../shared/views-key';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { ReconciliationDrawer, type CheckStart } from './reconciliation-drawer';
import { reconciliationPill } from './reconciliation-pill';
import { safeHttpResource } from '@util/safe-resource';

/** «بفرق» / «بلا فرق» read the approved reconciliations in one page this long; past it their counts show nothing. */
const DERIVED_MAX = 200;
/** FRD review R3: a header fund's reconciliations, read in one page (GetReconciliationsValidator's maximum, 200). Past it
 * the fund's counts show nothing rather than a wrong number, like the derived views'. */
const FUND_MAX = 200;

const COLUMNS: readonly TableColumn[] = [
  { key: 'account', label: 'الحساب' },
  { key: 'asOf', label: 'حتى تاريخ' },
  { key: 'system', label: 'رصيد السجل', numeric: true },
  { key: 'actual', label: 'الفعلي / الكشف', numeric: true },
  { key: 'difference', label: 'الفرق', numeric: true },
  { key: 'status', label: 'الحالة' },
  { key: 'next', label: 'الخطوة التالية' },
];

/** The wire fields the account pickers read (`AccountSummary` of `GET /accounts`, or `AccountLookupItem`). */
interface AccountOptionRow {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly fundId: string;
  readonly isActive?: boolean;
  readonly balance: number;
  readonly lastReconciledOn?: string | null;
}

/**
 * W11 (prototype v3.5 `vFRec`) — «الجرد والمطابقة»: `GET /reconciliations?accountId&status&page&size`
 * (`Finance.Reconciliation.View`), filtered by the header fund on the rows' `fundId` (the endpoint takes no `fundId`).
 * «جرد خزينة» / «مطابقة بنك» (`…Prepare`) and a row (`?open=`) open the one window (`ReconciliationDrawer`): a new check from
 * start to end, or the check of that row.
 */
@Component({
  selector: 'app-reconciliations-page',
  imports: [AmsSavedViews, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPager, AmsPill, AmsTable, AmsCellTemplateDirective, ReconciliationDrawer],
  templateUrl: './reconciliations-page.html',
  styleUrls: ['../shared/finance.scss', './reconciliations.scss'],
})
export class ReconciliationsPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly columns = COLUMNS;
  protected readonly money = money;
  protected readonly pill = reconciliationPill;
  protected readonly enumLabel = enumLabel;
  protected readonly drawer = drawerParam();
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...enumOptions('reconciliationStatus')];

  protected readonly accountFilter = signal('');
  protected readonly statusFilter = signal('');
  /** FRD «بفرق» / «مطابقة»: derived from `difference` on approved rows, so the list reads the approved ones (up to
   * `DERIVED_MAX`) and filters them here. */
  protected readonly resultFilter = signal<'' | 'WithDifference' | 'Matched'>('');
  /** UIA-P: page and size in the URL (1-based on the wire, `size`); a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.accountFilter(), this.statusFilter(), this.resultFilter()], { firstPage: 1, total: (): number => this.totalCount() });

  constructor() {
    this.fundScope.ensureLoaded();
    // «جرد خزينة» / «مطابقة بنك» on the finance home: `?new=1&account=<id>` opens the window for that account, a cash count
    // for a cash box and a bank statement for a bank (Reconciliation.Prepare, the button's gate).
    const account = inject(ActivatedRoute).snapshot.queryParamMap.get('account');
    openOnNewParam(
      () => this.canPrepare(),
      () => this.accounts.status() !== 'loading',
      () => {
        const row = (safeValue(this.accounts) ?? []).find((a) => a.id === account);
        this.startCreate(row?.type === 'Bank' ? 'BankStatement' : 'CashCount', row?.id);
      },
      ['account'],
    );
  }

  protected readonly canPrepare = computed(() => this.permissions.has(FinancePermissions.Reconciliation.Prepare));

  // ─── accounts (filter + create) — `GET /accounts` with Accounts.View, else the finance lookup (never a 403) ───────────
  protected readonly accounts = safeHttpResource<readonly AccountOptionRow[]>(() => {
    if (this.permissions.has(FinancePermissions.Accounts.View)) return { url: '/api/finance/accounts' };
    if (this.permissions.has(FinancePermissions.Transactions.View)) {
      return { url: '/api/finance/lookups/accounts' };
    }
    return undefined;
  });
  protected readonly scopedAccounts = computed(() => {
    const fundId = this.fundScope.fundIdParam();
    return (safeValue(this.accounts) ?? []).filter((a) => !fundId || a.fundId === fundId);
  });
  protected readonly accountFilterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الحسابات' },
    ...this.scopedAccounts().map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` })),
  ]);

  // ─── list ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly list = safeHttpResource<ReconciliationPage>(() => {
    if (this.resultFilter() || this.fundClient()) return undefined;
    const params: Record<string, string | number> = { page: this.paging.page(), size: this.paging.pageSize() };
    if (this.accountFilter()) params['accountId'] = this.accountFilter();
    if (this.statusFilter()) params['status'] = this.statusFilter();
    return { url: '/api/finance/reconciliations', params };
  });
  /** The approved reconciliations (one page of `DERIVED_MAX`): the «بفرق» / «مطابقة» rows and counts. */
  private readonly approved = safeHttpResource<ReconciliationPage>(() => {
    const params: Record<string, string | number> = { status: 'Approved', page: 1, size: DERIVED_MAX };
    if (this.accountFilter()) params['accountId'] = this.accountFilter();
    return { url: '/api/finance/reconciliations', params };
  });
  /** FRD review R3: with a header fund picked the API (no `fundId`) can neither page nor count that fund, so its rows
   * load once (`FUND_MAX`) and the list, its pager and the views' counts are worked out here from them. */
  private readonly fundRows = safeHttpResource<ReconciliationPage>(() =>
    this.fundScope.fundIdParam() ? { url: '/api/finance/reconciliations', params: { page: 1, size: FUND_MAX } } : undefined,
  );
  /** More rows than one read: the list falls back to the server's pages (filtered by fund per page, as before R3). */
  private readonly fundCapped = computed(() => (safeValue(this.fundRows)?.totalCount ?? 0) > FUND_MAX);
  /** The list, its pager and the counts come from the fund's rows read here. */
  private readonly fundClient = computed(() => !!this.fundScope.fundIdParam() && !this.fundCapped());
  private readonly fundScoped = computed(() => {
    const fundId = this.fundScope.fundIdParam();
    return (safeValue(this.fundRows)?.items ?? []).filter((r) => matchesReconciliation(r, { fundId }));
  });
  private readonly fundPage = computed(() => {
    const rows = this.fundScoped().filter((r) => matchesReconciliation(r, { accountId: this.accountFilter(), status: this.statusFilter() }));
    return pageOf(rows, this.paging.page(), this.paging.pageSize());
  });
  private readonly derivedRows = computed(() => {
    const fundId = this.fundScope.fundIdParam();
    return (safeValue(this.approved)?.items ?? []).filter((r) => !fundId || r.fundId === fundId);
  });
  protected readonly listError = computed(() => {
    const error = this.list.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  private readonly derivedPage = computed(() => {
    const result = this.resultFilter();
    return pageOf(this.derivedRows().filter((r) => reconciliationResult(r) === result), this.paging.page(), this.paging.pageSize());
  });
  protected readonly rows = computed<readonly ReconciliationSummary[]>(() => {
    if (this.resultFilter()) return this.derivedPage().items;
    if (this.fundClient()) return this.fundPage().items;
    const fundId = this.fundScope.fundIdParam();
    return (safeValue(this.list)?.items ?? []).filter((r) => matchesReconciliation(r, { fundId }));
  });
  protected readonly totalCount = computed(() => {
    if (this.resultFilter()) return this.derivedPage().total;
    if (this.fundClient()) return this.fundPage().total;
    return safeValue(this.list)?.totalCount ?? 0;
  });
  protected readonly listLoading = computed(() => {
    if (this.resultFilter()) return this.approved.isLoading() && !this.approved.hasValue();
    const source = this.fundClient() ? this.fundRows : this.list;
    return source.isLoading() && !source.hasValue();
  });

  // ─── saved views (FRD ReconC) ───────────────────────────────────────────────────────────────
  protected readonly views: readonly SavedView[] = [
    { id: 'all', label: 'الكل', query: '' },
    { id: 'drafts', label: 'مسودات', query: 'status=Draft' },
    { id: 'diff', label: 'بفرق', query: 'result=WithDifference' },
    { id: 'matched', label: 'بلا فرق', query: 'result=Matched' },
  ];
  protected readonly viewsStorage = computed(() => viewsKey(this.permissions.employeeId(), 'facc', 'reconciliations'));
  protected readonly currentQuery = computed(() =>
    normalizeViewQuery(new URLSearchParams({ accountId: this.accountFilter(), status: this.statusFilter(), result: this.resultFilter() }).toString()),
  );
  private readonly allViews = signal<readonly SavedView[]>(this.views);
  protected onViewsChanged(views: readonly SavedView[]): void {
    this.allViews.set(views);
  }
  /** Server views count with `totalCount` (like the list) when no header fund is picked; with one, on that fund's rows,
   * like the list (R3). Derived ones count on the approved rows, like their list. */
  private readonly counter = viewCounts(() => ({
    url: '/api/finance/reconciliations',
    base: {},
    onePage: { page: 1, size: 1 },
    views: this.fundScope.fundIdParam() ? [] : this.allViews().filter((v) => !viewFilters(v.query)['result']),
  }));
  protected readonly viewCountsMap = computed<Record<string, number | null>>(() => {
    const counts: Record<string, number | null> = { ...this.counter.counts() };
    if (this.fundScope.fundIdParam()) {
      const loaded = this.fundRows.hasValue();
      for (const v of this.allViews()) {
        const f = viewFilters(v.query);
        if (f['result']) continue;
        // capped: the server can't count one fund, so the chip shows nothing rather than the whole scope's number
        counts[v.id] = !loaded || this.fundCapped() ? null : this.fundScoped().filter((r) => matchesReconciliation(r, { accountId: f['accountId'], status: f['status'] })).length;
      }
    }
    const capped = (safeValue(this.approved)?.totalCount ?? 0) > DERIVED_MAX;
    for (const v of this.allViews()) {
      const f = viewFilters(v.query);
      if (!f['result']) continue;
      counts[v.id] = capped
        ? null
        : this.derivedRows().filter((r) => reconciliationResult(r) === f['result'] && (!f['accountId'] || r.accountId === f['accountId'])).length;
    }
    return counts;
  });
  protected pickView(query: string): void {
    const f = viewFilters(query);
    const pick = (k: string) => (typeof f[k] === 'string' ? (f[k] as string) : '');
    this.accountFilter.set(pick('accountId'));
    this.statusFilter.set(pick('status'));
    const r = pick('result');
    this.resultFilter.set(r === 'WithDifference' || r === 'Matched' ? r : '');
  }
  protected readonly resultLabel = (row: ReconciliationSummary): string | null => {
    const r = reconciliationResult(row);
    return r ? enumLabel('frdState', r) : null;
  };
  private readonly has = (p: string): boolean => this.permissions.has(p);
  protected nextStep(row: ReconciliationSummary): NextStep | null {
    return reconciliationNextStep(row, this.has);
  }
  protected act(row: ReconciliationSummary, event: Event): void {
    event.stopPropagation();
    this.drawer.open(row.id);
  }

  protected setAccountFilter(value: string): void {
    this.accountFilter.set(value);
  }
  protected setStatusFilter(value: string): void {
    this.statusFilter.set(value);
    this.resultFilter.set('');
  }

  protected readonly rowId = (row: ReconciliationSummary) => row.id;
  protected readonly cellText = (row: ReconciliationSummary, key: string): string => {
    switch (key) {
      case 'account':
        return `${row.accountNameAr} ${enumLabel('reconciliationKind', row.kind)} ${row.number}`;
      case 'asOf':
        return formatDateOnly(row.asOfDate);
      case 'system':
        return money(row.systemBalance);
      case 'actual':
        return money(row.kind === 'CashCount' ? row.countedBalance : row.statementBalance);
      case 'difference':
        return money(row.difference);
      case 'status':
        return this.resultLabel(row) ?? reconciliationPill(row.status).label;
      case 'next':
        return this.nextStep(row)?.label ?? '';
      default:
        return '';
    }
  };
  protected diffVariant(value: number | null): PillVariant {
    return value !== null && value < 0 ? 'danger' : 'warning';
  }

  // ─── create ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly start = signal<CheckStart | null>(null);

  protected startCreate(kind: ReconciliationKind, accountId = ''): void {
    this.start.set({ kind, accountId });
  }

  protected closeWindow(): void {
    this.start.set(null);
    if (this.drawer.id()) this.drawer.close();
  }

  protected onChanged(): void {
    this.accounts.reload();
    this.list.reload();
    this.approved.reload();
    this.fundRows.reload();
    this.counter.reload();
  }
}
