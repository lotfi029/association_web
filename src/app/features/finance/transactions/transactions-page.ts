import { PAGE_PARAM, PagingQuery } from '@core/paging/paging-query';
import { openOnNewParam } from '@core/router/new-param';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { monthStartCairo, todayCairo } from '@util/date';
import { RouterLink } from '@angular/router';
import { AmsSavedViews, normalizeViewQuery, viewFilters, type SavedView } from '@ui/saved-views/saved-views';
import { signedMoney, rowSign } from '../shared/effect';
import { transactionNextStep, type NextStep } from '../shared/next-step';
import { viewCounts } from '../shared/view-counts';
import { viewsKey } from '../shared/views-key';
import type { CreatedTransaction } from './transaction-create-drawer';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { CategoryLookupItem } from '@data/finance/models/finance-lookup.model';
import type { TransactionPage, TransactionSummary } from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsPill } from '@ui/pill/pill';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { AccountPicker } from './account-picker';
import { TransactionCreateDrawer } from './transaction-create-drawer';
import { TransactionDrawer } from './transaction-drawer';
import { EditableTransactionType } from './transaction-form';
import { accountCell, fundCell, fundParam, statusPill, typePill } from './transaction-labels';
import { TransactionLinksChips } from '../shared/transaction-links';
import { safeHttpResource } from '@util/safe-resource';
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';
import type { PartyType } from '@data/finance/models/party-account.model';
import { PartyPicker, type PickedParty } from '../shared/party-picker';

const COLUMNS: readonly TableColumn[] = [
  { key: 'title', label: 'الحركة' },
  { key: 'source', label: 'المصدر' },
  { key: 'party', label: 'الطرف والحساب' },
  { key: 'amount', label: 'المبلغ', numeric: true },
  { key: 'status', label: 'الحالة' },
  { key: 'next', label: 'الخطوة التالية' },
];

const TYPES = ['Income', 'Expense', 'Transfer', 'Adjustment', 'Reversal'] as const;
const STATUSES = ['Draft', 'PendingApproval', 'Approved', 'Rejected', 'Cancelled'] as const;
const SOURCES = enumOptions('transactionSource').map((o) => o.value);

/**
 * FRD register (RegisterC): saved views above the list («تحتاج إجراء» = `needsAction=true`, «كل الحركات», «قبض
 * الشهر», «صرف الشهر», plus the user's own, each counted under the same header fund), «الفلاتر» for today's filter
 * bar, the columns الحركة (the statement as the title) · المصدر · الطرف والحساب · المبلغ (signed) · الحالة · الخطوة التالية.
 * «ترحيل» and «أكمل البيانات» open the record window (its «ماذا بعد؟» shows before the post), and so does «مراجعة» on a
 * posted document that is flagged; «طباعة المستند» opens it and prints the voucher from there.
 *
 * W9 (prototype v3.5 `vFTx`) — «الحركات»: `GET /transactions?type&status&source&fundId&accountId&categoryId&from&to&
 * needsReview&search&page&size` (`Finance.Transactions.View`, the route's gate). The header fund is the `fundId`; with
 * «كل الصناديق» a fund filter is offered. The account filter searches the accounts lookup (capped at 50, hence a search-select); the category filter lists the categories lookup. The chip
 * «تحتاج مراجعة» toggles `needsReview` and shows the count. Server paging (`ams-paged-table`, `PagingQuery`). Rows open the drawer
 * (`?open=`, deep-linkable); «قبض / صرف / تحويل» (`…Create`) open the new-document drawer. Initial filters may come
 * from the URL (`?type=&status=&source=&needsReview=true&accountId=&categoryId=`) for the dashboard's links.
 */
@Component({
  selector: 'app-transactions-page',
  imports: [AmsPhoneFilters, PartyPicker, AmsSavedViews, RouterLink,
    TransactionLinksChips,
    AmsButton,
    AmsCard,
    AmsEmpty,
    AmsDateRange,
    AmsField,
    AmsPagedTable,
    AmsPill,
    AmsCellTemplateDirective,
    TransactionCreateDrawer,
    TransactionDrawer,
    AccountPicker,
  ],
  templateUrl: './transactions-page.html',
  styleUrls: ['../shared/finance.scss', './transactions.scss'],
})
export class TransactionsPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly financeNames = inject(FinanceNamesStore);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  protected readonly columns = COLUMNS;
  protected readonly money = money;
  protected readonly typePill = typePill;
  protected readonly statusPill = statusPill;
  protected readonly drawer = drawerParam();
  protected readonly types = TYPES;
  protected readonly enumLabel = enumLabel;
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...enumOptions('transactionStatus')];
  protected readonly sourceOptions: readonly FieldOption[] = [{ value: '', label: 'كل المصادر' }, ...enumOptions('transactionSource')];

  protected readonly canCreate = computed(() => this.permissions.has(FinancePermissions.Transactions.Create));
  protected readonly showFilters = signal(false);

  // ─── filters ─────────────────────────────────────────────────────────────────────────────
  protected readonly type = signal('');
  protected readonly status = signal('');
  protected readonly source = signal('');
  protected readonly fundFilter = signal('');
  protected readonly accountId = signal('');
  protected readonly categoryId = signal('');
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly needsReview = signal(false);
  /** FRD-A2: Draft or PendingApproval, or needs review («تحتاج إجراء»). */
  protected readonly needsAction = signal(false);
  protected readonly searchText = signal('');
  /** PTY P6: the party filter (`partyType` + `partyId` in the URL; the association has no id). */
  protected readonly partyType = signal<PartyType | null>(null);
  protected readonly partyId = signal<string | null>(null);
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  /** UIA-P: page and size in the URL (1-based on the wire, `size`); a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.type(), this.status(), this.source(), this.fundId(), this.accountId(), this.categoryId(), this.from(), this.to(), this.needsReview(), this.needsAction(), this.search(), this.partyType(), this.partyId()], { firstPage: 1, ready: () => this.fundScope.ready(), total: (): number => this.totalCount() });

  constructor() {
    // D7 (header «تسجيل حركة»): `?new=1&kind=Income|Expense|Transfer` opens that document's create drawer.
    // R2W6: `&settles=<entryId>` (from «المستحقات المفتوحة») opens it in settles mode — an expense pays a WeOwe entry,
    // an income collects an OwedToUs one.
    const kind = inject(ActivatedRoute).snapshot.queryParamMap.get('kind');
    const settles = inject(ActivatedRoute).snapshot.queryParamMap.get('settles');
    openOnNewParam(
      () => this.canCreate(),
      () => true,
      () => {
        const type = kind === 'Expense' || kind === 'Transfer' ? kind : 'Income';
        this.settlesEntryId.set(settles && type !== 'Transfer' ? settles : null);
        this.openNew(type, true);
      },
      ['kind', 'settles'],
    );
    this.fundScope.ensureLoaded();
    const q = inject(ActivatedRoute).snapshot.queryParamMap;
    const pick = (key: string, allowed?: readonly string[]) => {
      const v = q.get(key) ?? '';
      return allowed && !allowed.includes(v) ? '' : v;
    };
    this.type.set(pick('type', TYPES));
    this.status.set(pick('status', STATUSES));
    this.source.set(pick('source', SOURCES));
    this.needsReview.set(q.get('needsReview') === 'true');
    this.needsAction.set(q.get('needsAction') === 'true');
    this.from.set(pick('from'));
    this.to.set(pick('to'));
    // FRD home search: `?search=` lands in the register's search box.
    this.searchText.set(pick('search'));
    this.search.set(pick('search'));
    if ([...q.keys].some((k) => ['status', 'source', 'accountId', 'categoryId', 'partyType', 'needsReview'].includes(k))) this.showFilters.set(true);
    this.accountId.set(pick('accountId'));
    this.categoryId.set(pick('categoryId'));
    const partyType = pick('partyType', ['Sponsor', 'Family', 'Association']) as PartyType | '';
    const partyId = pick('partyId');
    if (partyType === 'Association' || (partyType && partyId)) {
      this.partyType.set(partyType);
      this.partyId.set(partyType === 'Association' ? null : partyId);
    }
    this.keepInAddress();
  }

  /** The source and the party stay in the address, so a reload keeps them. One write for both, back on page 1: a second
   * navigation cancels the one before it, and this effect runs after the pager's own (it is made after it). */
  private keepInAddress(): void {
    const route = inject(ActivatedRoute);
    let kept: string | undefined;
    effect(() => {
      const filters = { source: this.source() || null, partyType: this.partyType(), partyId: this.partyId() };
      const previous = kept;
      kept = JSON.stringify(filters);
      if (previous === undefined || previous === kept) return;
      untracked(() => void this.router.navigate([], { relativeTo: route, queryParams: { ...filters, [PAGE_PARAM]: null }, queryParamsHandling: 'merge', replaceUrl: true }));
    });
  }

  protected setParty(p: PickedParty | null): void {
    this.partyType.set(p?.type ?? null);
    this.partyId.set(p?.id ?? null);
  }

  /** The header fund wins; with «كل الصناديق» (or no fund selector) the page's own fund filter applies. */
  protected readonly headerAll = computed(() => this.fundScope.fundIdParam() === null);
  protected readonly fundId = computed(() => this.fundScope.fundIdParam() ?? (this.fundFilter() || null));
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الصناديق' },
    ...this.fundScope.funds().map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

  private readonly categoryLookup = safeHttpResource<readonly CategoryLookupItem[]>(() => {
    if (!this.fundScope.ready()) return undefined;
    const fundId = this.fundId();
    return { url: '/api/finance/lookups/categories', params: fundParam(fundId) };
  });
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل البنود' },
    ...(safeValue(this.categoryLookup) ?? []).map((c) => ({ value: c.id, label: `${c.nameAr} (${enumLabel('categoryDirection', c.direction)})` })),
  ]);

  protected setFilter(target: { set(value: string): void }, value: string | null): void {
    target.set(value ?? '');
  }

  protected setFund(value: string | null): void {
    this.fundFilter.set(value ?? '');
    this.accountId.set('');
    this.categoryId.set('');
  }

  protected toggleNeedsReview(): void {
    this.needsReview.update((v) => !v);
  }

  protected readonly typeOptions: readonly FieldOption[] = [{ value: '', label: 'كل الأنواع' }, ...TYPES.map((t) => ({ value: t, label: enumLabel('transactionType', t) }))];

  protected onSearch(value: string | null): void {
    this.searchText.set(value ?? '');
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.search.set(this.searchText().trim());
    }, 300);
  }

  protected clearFilters(): void {
    for (const s of [this.type, this.status, this.source, this.fundFilter, this.accountId, this.categoryId, this.from, this.to, this.searchText, this.search]) s.set('');
    this.needsReview.set(false);
    this.needsAction.set(false);
    this.setParty(null);
  }

  // ─── saved views (FRD) ───────────────────────────────────────────────────────────────────
  protected readonly views: readonly SavedView[] = [
    { id: 'action', label: 'تحتاج إجراء', query: 'needsAction=true' },
    { id: 'all', label: 'كل الحركات', query: '' },
    { id: 'monthIn', label: 'قبض الشهر', query: `from=${monthStartCairo()}&to=${todayCairo()}&type=Income` },
    { id: 'monthOut', label: 'صرف الشهر', query: `from=${monthStartCairo()}&to=${todayCairo()}&type=Expense` },
  ];
  protected readonly viewsStorage = computed(() => viewsKey(this.permissions.employeeId(), 'ftx', 'register'));
  /** The list's filters as a view query string (paging and the header fund are not part of a view). */
  protected readonly currentQuery = computed(() =>
    normalizeViewQuery(
      new URLSearchParams({
        type: this.type(),
        status: this.status(),
        source: this.source(),
        fundId: this.headerAll() ? this.fundFilter() : '',
        accountId: this.accountId(),
        categoryId: this.categoryId(),
        from: this.from(),
        to: this.to(),
        needsReview: this.needsReview() ? 'true' : '',
        needsAction: this.needsAction() ? 'true' : '',
        search: this.search(),
        partyType: this.partyType() ?? '',
        partyId: this.partyId() ?? '',
      }).toString(),
    ),
  );
  private readonly allViews = signal<readonly SavedView[]>(this.views);
  protected onViewsChanged(views: readonly SavedView[]): void {
    this.allViews.set(views);
  }
  private readonly counter = viewCounts(() =>
    this.fundScope.ready()
      ? { url: '/api/finance/transactions', base: { fundId: this.fundScope.fundIdParam() }, onePage: { page: 1, size: 1 }, views: this.allViews() }
      : undefined,
  );
  protected readonly viewCountsMap = this.counter.counts;

  protected pickView(query: string): void {
    const f = viewFilters(query);
    const pick = (key: string, allowed?: readonly string[]) => {
      const v = f[key] ?? '';
      return allowed && !allowed.includes(v) ? '' : v;
    };
    this.type.set(pick('type', TYPES));
    this.status.set(pick('status', STATUSES));
    this.source.set(pick('source', SOURCES));
    this.fundFilter.set(this.headerAll() ? pick('fundId') : '');
    this.accountId.set(pick('accountId'));
    this.categoryId.set(pick('categoryId'));
    this.from.set(pick('from'));
    this.to.set(pick('to'));
    this.needsReview.set(f['needsReview'] === 'true');
    this.needsAction.set(f['needsAction'] === 'true');
    this.searchText.set(pick('search'));
    this.search.set(pick('search'));
    const partyType = pick('partyType', ['Sponsor', 'Family', 'Association']) as PartyType | '';
    this.partyType.set(partyType || null);
    this.partyId.set(partyType && partyType !== 'Association' ? pick('partyId') || null : null);
  }

  // ─── the register ────────────────────────────────────────────────────────────────────────
  protected readonly register = safeHttpResource<TransactionPage>(() => {
    if (!this.fundScope.ready()) return undefined;
    return {
      url: '/api/finance/transactions',
      params: TransactionsApiService.params({
        type: this.type(),
        status: this.status(),
        source: this.source(),
        fundId: this.fundId(),
        accountId: this.accountId(),
        categoryId: this.categoryId(),
        from: this.from(),
        to: this.to(),
        needsReview: this.needsReview() ? true : null,
        needsAction: this.needsAction() ? true : null,
        search: this.search(),
        partyType: this.partyType(),
        partyId: this.partyId(),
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
  protected readonly toFundName = (row: TransactionSummary): string | null =>
    row.toFundId ? (this.financeNames.funds().get(row.toFundId)?.nameAr ?? null) : null;
  protected readonly accountCell = accountCell;
  protected readonly formatDate = formatDateOnly;
  protected readonly fundCell = fundCell;
  /** The row's title: its statement («البيان»), else the type and number. */
  protected readonly rowTitle = (row: TransactionSummary): string => row.notes?.trim() || `${enumLabel('transactionType', row.type)} ${row.number}`;
  protected readonly rowAmount = (row: TransactionSummary): string => (row.amount > 0 ? signedMoney(row.amount, rowSign(row.type)) : 'لم يُحدَّد');
  protected readonly rowTone = (row: TransactionSummary): string => {
    const sign = rowSign(row.type);
    return sign > 0 ? 'in' : sign < 0 ? 'out' : 'move';
  };
  protected readonly nextStep = (row: TransactionSummary): NextStep | null => transactionNextStep(row, (p) => this.permissions.has(p));
  protected readonly cellText = (row: TransactionSummary, key: string): string => {
    switch (key) {
      case 'title':
        return `${this.rowTitle(row)} · ${row.number} · ${formatDateOnly(row.date)}`;
      case 'source':
        return enumLabel('transactionSource', row.source);
      case 'party':
        return `${row.counterpartyNameAr ?? row.party?.nameAr ?? '—'}${row.party?.nameAr && row.counterpartyNameAr && row.party.nameAr !== row.counterpartyNameAr ? ` (لحساب ${row.party.nameAr})` : ''} · ${accountCell(row)} · ${fundCell(row, this.toFundName(row))}`;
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
    this.createdError.set(null);
    this.printFor.set(step.action === 'print' ? row.id : null);
    this.drawer.open(row.id);
  }

  // ─── new document ────────────────────────────────────────────────────────────────────────
  protected readonly newType = signal<EditableTransactionType | null>(null);
  protected readonly settlesEntryId = signal<string | null>(null);

  protected closeNew(): void {
    this.newType.set(null);
    this.settlesEntryId.set(null);
  }

  protected openNew(type: EditableTransactionType, settles = false): void {
    if (!this.canCreate()) return;
    if (!settles) this.settlesEntryId.set(null);
    this.drawer.close();
    this.newType.set(type);
  }

  /** A «ترحيل الآن» whose submit failed: its Draft's window opens with the message. */
  protected readonly createdError = signal<string | null>(null);

  protected onCreated(created: CreatedTransaction): void {
    this.closeNew();
    this.onChanged();
    this.createdError.set(created.postError);
    this.drawer.open(created.id);
  }

  protected closeDrawer(): void {
    this.createdError.set(null);
    this.printFor.set(null);
    this.drawer.close();
  }

  protected openRow(id: string): void {
    this.createdError.set(null);
    this.printFor.set(null);
    this.drawer.open(id);
  }

  protected onChanged(): void {
    this.register.reload();
    this.counter.reload();
  }
}
