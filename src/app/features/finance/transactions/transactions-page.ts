import { PAGE_PARAM, PagingQuery } from '@core/paging/paging-query';
import { openOnNewParam, openOnParam } from '@core/router/new-param';
import { Component, DestroyRef, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { AmsSavedViews, type SavedView, viewFilters } from '@ui/saved-views/saved-views';
import { signedMoney, rowSign } from '../shared/effect';
import { transactionNextStep, type NextStep } from '../shared/next-step';
import { viewCounts } from '../shared/view-counts';
import { viewsKey } from '../shared/views-key';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import type { CategoryLookupItem } from '@data/finance/models/finance-lookup.model';
import type { TransactionPage, TransactionSummary } from '@data/finance/models/transaction.model';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { PHONE_QUERY, mediaSignal } from '@util/media';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFacetChips } from '@ui/facet-panel/facet-chips';
import type { FacetGroup, FacetSelection } from '@ui/facet-panel/facet.model';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { AccountPicker } from './account-picker';
import { NO_FILTERS, TYPES, WAITING_VIEW, filterParams, filtersToView, partyParams, readFilters, viewToFilters, type RegisterFilters } from './register-filters';
import { ChangeFundDialog, type ChangeFundAsk } from './change-fund-dialog';
import { TransactionCreateDrawer } from './transaction-create-drawer';
import { TransactionDrawer } from './transaction-drawer';
import { EditableTransactionType } from './transaction-form';
import { accountCell, fundCell, fundParam, rowTitle, statusPill } from './transaction-labels';
import { TransactionLinksChips } from '../shared/transaction-links';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { PartyPicker, type PickedParty } from '../shared/party-picker';

/** `stackRole`: the place of each in a phone's card. */
const COLUMNS: readonly TableColumn[] = [
  { key: 'title', label: 'المستند', stackRole: 'main' },
  { key: 'type', label: 'النوع', drops: 2 },
  { key: 'source', label: 'المصدر', hideAt: 'tablet', drops: 1 },
  { key: 'place', label: 'الصندوق والحساب', stackRole: 'wide' },
  { key: 'amount', label: 'المبلغ (ج.م)', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'next', label: 'الخطوة التالية', stackRole: 'action' },
];

/** The ready lists. The last one holds the flagged documents of the old «تحتاج إجراء» that are not closed. */
const VIEWS: readonly SavedView[] = [
  { id: 'all', label: 'الكل', query: '' },
  { id: 'waiting', label: 'تنتظر الترحيل', query: WAITING_VIEW },
  { id: 'in', label: 'قبض', query: 'type=Income' },
  { id: 'out', label: 'صرف', query: 'type=Expense' },
  { id: 'move', label: 'تحويل', query: 'type=Transfer' },
  { id: 'funds', label: 'تحويل بين الصناديق', query: 'type=FundTransfer' },
  { id: 'review', label: 'تحتاج مراجعة', query: 'needsAction=true&needsReview=true' },
];

/** One filter in use, as its chip says it. `key`: a filter, or `party` for the two of the party. */
interface ChosenFilter {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly text: string;
}

/**
 * «الحركات» on the shared list layout (`ams-list-frame`): one search (a name, a number or an amount), the ready lists with
 * their counts and the user's own saved views in one row, the filters in the side window «تصفية», and the rows.
 *
 * - `GET /transactions?type&status&source&fundId&accountId&categoryId&from&to&needsReview&needsAction&search&partyType&
 *   partyId&page&size` (`Finance.Transactions.View`, the route's gate). Every filter stays in the address under these names
 *   (`register-filters.ts`), so a reload, a link from another page and an old saved view give the same list.
 * - A supplier (`partyType=Supplier` in the address) is asked for as the endpoint's `supplierId`.
 * - The header fund is the `fundId`; with «كل الصناديق» the window offers a fund of its own, from the user's funds only.
 *   Each count follows the header fund, as its list does.
 * - A row, two lines high: the other party (a transfer: from and to) over the number, the date, the loan and the statement, cut on one line; the type; the source; the fund over the account (both
 *   sides of a transfer); the signed amount; the status; «الخطوة التالية». «ترحيل», «أكمل البيانات» and «مراجعة» open the record's
 *   window (`?open=`), as the row does; «طباعة المستند» opens it and prints the voucher from there. A card per row on a phone.
 * - Rows are chosen to move their fund (`…Create` or `Finance.Funds.Manage`): «تغيير الصندوق» over the list. The choice is of the
 *   page on screen: another page or filter starts it again.
 * - «قبض / صرف / تحويل» (`…Create`) open the new-document drawer.
 */
@Component({
  selector: 'app-transactions-page',
  imports: [
    PartyPicker,
    AmsSavedViews,
    TransactionLinksChips,
    AmsButton,
    AmsDialog,
    AmsFacetChips,
    AmsDateRange,
    AmsField,
    AmsListFrame,
    AmsMenuButton,
    AmsPageFrame,
    AmsPagedTable,
    AmsPill,
    AmsCellTemplateDirective,
    ChangeFundDialog,
    TransactionCreateDrawer,
    TransactionDrawer,
    AccountPicker,
  ],
  templateUrl: './transactions-page.html',
  styleUrls: ['../shared/finance.scss', './transactions-page.scss'],
})
export class TransactionsPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly financeNames = inject(FinanceNamesStore);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly reference = inject(ReferenceStore);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly columns = COLUMNS;
  protected readonly statusPill = statusPill;
  protected readonly drawer = drawerParam();
  /** The document that `?open=<document>&do=next` asked for at what it still lacks (the notification of an automatic document). */
  protected readonly atMissing = signal<string | null>(null);
  protected readonly phone = mediaSignal(PHONE_QUERY);
  protected readonly typeOptions: readonly FieldOption[] = [{ value: '', label: 'كل الأنواع' }, ...TYPES.map((t) => ({ value: t, label: enumLabel('transactionType', t) }))];
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...enumOptions('transactionStatus')];
  protected readonly sourceOptions: readonly FieldOption[] = [{ value: '', label: 'كل المصادر' }, ...enumOptions('transactionSource')];

  protected readonly canCreate = computed(() => this.permissions.has(FinancePermissions.Transactions.Create));
  /** The «تصفية» side window. */
  protected readonly filtersOpen = signal(false);

  // ─── filters ─────────────────────────────────────────────────────────────────────────────
  protected readonly filters = signal<RegisterFilters>(NO_FILTERS);
  /** What is in the search box; `filters().search` is what is searched for once the typing stops. */
  protected readonly searchText = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  /** The header fund wins; with «كل الصناديق» (or no fund selector) the page's own fund filter applies. */
  private readonly headerAll = computed(() => this.fundScope.fundIdParam() === null);
  protected readonly fundId = computed(() => this.fundScope.fundIdParam() ?? (this.filters().fundId || null));
  /** The filters that are the page's own: without its fund while the header names one. */
  private readonly ownFilters = computed<RegisterFilters>(() => (this.headerAll() ? this.filters() : { ...this.filters(), fundId: '' }));
  /** UIA-P: page and size in the URL (1-based on the wire, `size`); a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.filters(), this.fundId()], { firstPage: 1, ready: () => this.fundScope.ready(), total: (): number => this.totalCount(), fit: true });

  constructor() {
    openOnParam('do', (step) => this.atMissing.set(step === 'next' ? this.drawer.id() : null));
    useResolvedNames(computed(() => { const id = this.supplierId(); return id ? [id] : []; }), 'supplier');
    // D7 (header «تسجيل حركة»): `?new=1&kind=Income|Expense|Transfer|FundTransfer` opens that document's create drawer.
    const query = inject(ActivatedRoute).snapshot.queryParamMap;
    const kind = query.get('kind');
    openOnNewParam(
      () => this.canCreate(),
      () => true,
      () => {
        const type = kind === 'Expense' || kind === 'Transfer' || kind === 'FundTransfer' ? kind : 'Income';
        this.openNew(type);
      },
      ['kind'],
    );
    this.fundScope.ensureLoaded();
    this.show(readFilters((key) => query.get(key)));
    this.keepInAddress();
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
  }

  /** Every filter stays in the address, so a reload or a shared link gives the same list. One write for all of them, back on
   * page 1: a second navigation cancels the one before it, and this effect runs after the pager's own (it is made after it). */
  private keepInAddress(): void {
    const route = inject(ActivatedRoute);
    let kept = JSON.stringify(filterParams(this.filters()));
    effect(() => {
      const params = filterParams(this.ownFilters());
      const previous = kept;
      kept = JSON.stringify(params);
      if (previous === kept) return;
      untracked(() => void this.router.navigate([], { relativeTo: route, queryParams: { ...params, [PAGE_PARAM]: null }, queryParamsHandling: 'merge', replaceUrl: true }));
    });
  }

  /** Puts a whole set of filters on the page; a search still being typed is dropped. */
  private show(filters: RegisterFilters): void {
    clearTimeout(this.searchTimer);
    this.searchText.set(filters.search);
    this.filters.set(filters);
  }

  private change(changes: Partial<RegisterFilters>): void {
    this.filters.update((f) => ({ ...f, ...changes }));
  }

  protected setFilter(key: 'type' | 'status' | 'source' | 'accountId' | 'categoryId' | 'from' | 'to', value: string | null): void {
    this.change({ [key]: value ?? '' });
  }

  protected setFund(value: string | null): void {
    this.change({ fundId: value ?? '', categoryId: '' });
  }

  protected setParty(p: PickedParty | null): void {
    this.change({ partyType: p?.type ?? null, partyId: p?.id ?? null });
  }

  protected onSearch(value: string): void {
    this.searchText.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.change({ search: value.trim() }), 300);
  }

  /** Everything but the search, which stays written in its box. */
  protected clearFilters(): void {
    this.change({ ...NO_FILTERS, search: this.filters().search });
  }

  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الصناديق' },
    ...this.fundScope.funds().map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

  private readonly categoryLookup = safeHttpResource<readonly CategoryLookupItem[]>(() => {
    if (!this.fundScope.ready() || !this.filtersOpen()) return undefined;
    return { url: '/api/finance/lookups/categories', params: fundParam(this.fundId()) };
  });
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل البنود' },
    ...(safeValue(this.categoryLookup) ?? []).map((c) => ({ value: c.id, label: `${c.nameAr} (${enumLabel('categoryDirection', c.direction)})` })),
  ]);

  // ─── the filters in use, by name ─────────────────────────────────────────────────────────
  /** The chosen account's name, null while it is loading. */
  protected readonly accountName = computed(() => {
    const id = this.filters().accountId;
    return id ? (this.financeNames.accounts().get(id)?.nameAr ?? null) : null;
  });
  private readonly family = safeRxResource({
    params: () => (this.filters().partyType === 'Family' ? (this.filters().partyId ?? undefined) : undefined),
    stream: ({ params }) => this.lookups.beneficiaries({ ids: [params] }).pipe(map((rows) => rows[0]?.fullNameAr ?? null)),
  });
  /** A sponsor is a supplier too. */
  private readonly supplierId = computed(() => (this.filters().partyType === 'Family' ? null : this.filters().partyId));
  /** The chosen party's name; for who may not look a sponsor up, as the rows on screen have it. */
  protected readonly partyName = computed<string | null>(() => {
    const id = this.filters().partyId;
    if (!id) return null;
    const known = this.supplierId() ? this.reference.suppliers().get(id)?.nameAr : safeValue(this.family);
    return known ?? this.rows().find((r) => r.party?.id === id)?.party?.nameAr ?? null;
  });

  /** Nothing on a ready list: its button says what is on. The search is in its own box. */
  protected readonly chosen = computed<readonly ChosenFilter[]>(() => {
    if (VIEWS.some((v) => filtersToView(viewToFilters(v.query)) === this.currentQuery())) return [];
    const f = this.ownFilters();
    const out: ChosenFilter[] = [];
    const add = (key: string, label: string, value: string, text: () => string | null | undefined): void => {
      if (value) out.push({ key, label, value, text: text() ?? '—' });
    };
    add('source', 'المصدر', f.source, () => enumLabel('transactionSource', f.source));
    add('fundId', 'الصندوق', f.fundId, () => this.fundScope.funds().find((x) => x.id === f.fundId)?.nameAr);
    add('accountId', 'الحساب', f.accountId, () => this.accountName());
    add('categoryId', 'البند', f.categoryId, () => this.financeNames.categories().get(f.categoryId)?.nameAr);
    add('type', 'النوع', f.type, () => enumLabel('transactionType', f.type));
    add('status', 'الحالة', f.status, () => enumLabel('transactionStatus', f.status));
    add('from', 'من تاريخ', f.from, () => formatDateOnly(f.from));
    add('to', 'إلى تاريخ', f.to, () => formatDateOnly(f.to));
    add('party', 'الطرف', f.partyType ?? '', () => this.partyName());
    add('needsAction', 'المطلوب', f.needsAction ? 'true' : '', () => 'تحتاج إجراء');
    add('needsReview', 'المراجعة', f.needsReview ? 'true' : '', () => 'تحتاج مراجعة');
    return out;
  });
  protected readonly chosenGroups = computed<readonly FacetGroup[]>(() => this.chosen().map((c) => ({ key: c.key, label: c.label, options: [{ value: c.value, label: c.text }] })));
  protected readonly chosenSelection = computed<FacetSelection>(() => Object.fromEntries(this.chosen().map((c) => [c.key, [c.value]])));

  /** A chip was taken off, or all of them: only the filters `kept` names stay. */
  protected keepChosen(kept: FacetSelection): void {
    const off = new Set(this.chosen().map((c) => c.key).filter((key) => !kept[key]?.length));
    const gone = (key: string): boolean => off.has(key) || (off.has('party') && (key === 'partyType' || key === 'partyId'));
    this.change(Object.fromEntries(Object.entries(NO_FILTERS).filter(([key]) => gone(key))));
  }

  protected readonly emptyHint = computed(() =>
    this.filters().search || this.chosen().length ? 'غيّر البحث أو امسح التصفية.' : 'اختر قائمة جاهزة أخرى.',
  );

  // ─── saved views (FRD) ───────────────────────────────────────────────────────────────────
  protected readonly views = VIEWS;
  protected readonly viewsStorage = computed(() => viewsKey(this.permissions.employeeId(), 'ftx', 'register'));
  /** The list's filters as a view query string (paging and the header fund are not part of a view). */
  protected readonly currentQuery = computed(() => filtersToView(this.ownFilters()));
  private readonly allViews = signal<readonly SavedView[]>(this.views);
  protected onViewsChanged(views: readonly SavedView[]): void {
    this.allViews.set(views);
  }
  private readonly counter = viewCounts(() =>
    this.fundScope.ready()
      ? { url: '/api/finance/transactions', base: { fundId: this.fundScope.fundIdParam() }, onePage: { page: 1, size: 1 }, views: this.allViews(),
          filtersOf: (query) => ({ ...viewFilters(query), ...partyParams(viewToFilters(query)) }) }
      : undefined,
  );
  protected readonly viewCountsMap = this.counter.counts;

  protected pickView(query: string): void {
    const filters = viewToFilters(query);
    this.show(this.headerAll() ? filters : { ...filters, fundId: '' });
  }

  // ─── the register ────────────────────────────────────────────────────────────────────────
  protected readonly register = safeHttpResource<TransactionPage>(() => {
    if (!this.fundScope.ready() || !this.paging.sizeReady()) return undefined;
    const f = this.filters();
    return {
      url: '/api/finance/transactions',
      params: TransactionsApiService.params({
        ...f,
        ...partyParams(f),
        fundId: this.fundId(),
        needsReview: f.needsReview || null,
        needsAction: f.needsAction || null,
        page: this.paging.page(),
        size: this.paging.pageSize(),
      }),
    };
  });
  protected readonly rows = computed(() => safeValue(this.register)?.items ?? []);
  protected readonly totalCount = computed(() => safeValue(this.register)?.totalCount ?? 0);
  protected readonly listError = computed(() => {
    const error = this.register.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  protected readonly rowId = (row: TransactionSummary) => row.id;
  protected readonly title = (row: TransactionSummary): string => rowTitle(row, this.toFundName(row));
  /** An API from before `toFundNameAr` leaves it out: the name is looked up among the user's funds then. */
  protected readonly toFundName = (row: TransactionSummary): string | null =>
    row.toFundNameAr ?? (row.toFundNameAr === undefined && row.toFundId ? (this.financeNames.funds().get(row.toFundId)?.nameAr ?? null) : null);
  protected readonly accountCell = accountCell;
  /** The whole second line of a row, which is cut on one line. */
  protected readonly subTitle = (row: TransactionSummary): string => {
    const party = row.party?.nameAr;
    const loan = row.loanNumber ? ['قرض', row.loanNumber, row.borrowerName].filter(Boolean).join(' ') : null;
    return [row.number, formatDateOnly(row.date), loan, party && party !== this.title(row) ? `لحساب ${party}` : null, row.notes?.trim()].filter(Boolean).join(' · ');
  };
  protected readonly formatDate = formatDateOnly;
  protected readonly fundCell = fundCell;
  /** A draft with no amount yet; a null is an amount the caller may not see («—»). */
  protected readonly amountUnset = (row: TransactionSummary): boolean => row.amount !== null && !(row.amount > 0);
  protected readonly rowAmount = (row: TransactionSummary): string => (this.amountUnset(row) ? 'لم يُحدَّد' : signedMoney(row.amount, rowSign(row.type)));
  protected readonly rowTone = (row: TransactionSummary): string => {
    const sign = rowSign(row.type);
    return sign > 0 ? 'in' : sign < 0 ? 'out' : 'move';
  };
  protected readonly nextStep = (row: TransactionSummary): NextStep | null => transactionNextStep(row, (p) => this.permissions.has(p));
  protected readonly cellText = (row: TransactionSummary, key: string): string => {
    switch (key) {
      case 'title':
        return `${this.title(row)} · ${row.number} · ${formatDateOnly(row.date)}`;
      case 'type':
        return enumLabel('transactionType', row.type);
      case 'source':
        return enumLabel('transactionSource', row.source);
      case 'place':
        return `${fundCell(row, this.toFundName(row))} · ${accountCell(row)}`;
      case 'amount':
        return this.rowAmount(row);
      case 'status':
        return enumLabel('transactionStatus', row.status);
      case 'next':
        return this.nextStep(row)?.label ?? '';
      default:
        return '';
    }
  };

  // ─── «الخطوة التالية» ────────────────────────────────────────────────────────────────────
  /** The document whose voucher prints once its window has loaded it. */
  protected readonly printFor = signal<string | null>(null);
  protected act(row: TransactionSummary, step: NextStep, event: Event): void {
    event.stopPropagation();
    this.printFor.set(step.action === 'print' ? row.id : null);
    this.drawer.open(row.id);
  }

  // ─── «تغيير الصندوق» ─────────────────────────────────────────────────────────────────────
  protected readonly canChangeFund = computed(
    () => this.permissions.has(FinancePermissions.Funds.View) && (this.canCreate() || this.permissions.has(FinancePermissions.Funds.Manage)),
  );
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({
    source: () => [this.filters(), this.fundId(), this.paging.page(), this.paging.pageSize()],
    computation: () => new Set<string>(),
  });
  protected readonly exporting = injectDocumentsExport('transactions');
  protected readonly moving = signal<ChangeFundAsk | null>(null);
  protected changeFund(): void {
    const rows = this.rows().filter((r) => this.selected().has(r.id));
    const funds = new Set(rows.map((r) => r.fundId));
    if (rows.length) this.moving.set({ what: { transactionIds: rows.map((r) => r.id) }, count: rows.length, leaving: funds.size === 1 ? rows[0].fundId : null });
  }
  protected onFundChanged(): void {
    this.selected.set(new Set());
    this.onChanged();
  }

  // ─── new document ────────────────────────────────────────────────────────────────────────
  protected readonly newType = signal<EditableTransactionType | null>(null);

  protected closeNew(): void {
    this.newType.set(null);
  }

  protected openNew(type: EditableTransactionType): void {
    if (!this.canCreate()) return;
    this.drawer.close();
    this.newType.set(type);
  }

  protected closeDrawer(): void {
    this.printFor.set(null);
    this.atMissing.set(null);
    this.drawer.close();
  }

  protected openRow(id: string): void {
    this.printFor.set(null);
    this.drawer.open(id);
  }

  protected onChanged(): void {
    this.register.reload();
    this.counter.reload();
  }
}
