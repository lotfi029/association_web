import { PagingQuery } from '@core/paging/paging-query';
import { openOnNewParam } from '@core/router/new-param';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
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
  { key: 'number', label: 'الرقم' },
  { key: 'type', label: 'النوع' },
  { key: 'date', label: 'التاريخ' },
  { key: 'account', label: 'الحساب / الصندوق' },
  { key: 'category', label: 'البند' },
  { key: 'party', label: 'الطرف' },
  { key: 'amount', label: 'المبلغ', numeric: true },
  { key: 'status', label: 'الحالة' },
];

const TYPES = ['Income', 'Expense', 'Transfer', 'Adjustment', 'Reversal'] as const;
const STATUSES = ['Draft', 'PendingApproval', 'Approved', 'Rejected', 'Cancelled'] as const;

/**
 * W9 (prototype v3.5 `vFTx`) — «الحركات المالية»: `GET /transactions?type&status&fundId&accountId&categoryId&from&to&
 * needsReview&search&page&size` (`Finance.Transactions.View`, the route's gate). The header fund is the `fundId`; with
 * «كل الصناديق» a fund filter is offered. The account filter searches the accounts lookup (capped at 50, hence a search-select); the category filter lists the categories lookup. The chip
 * «تحتاج مراجعة» toggles `needsReview` and shows the count. Server paging (`ams-paged-table`, `PagingQuery`). Rows open the drawer
 * (`?open=`, deep-linkable); «إيراد / مصروف / تحويل» (`…Create`) open the new-document drawer. Initial filters may come
 * from the URL (`?type=&status=&needsReview=true&accountId=&categoryId=`) for the dashboard's links.
 */
@Component({
  selector: 'app-transactions-page',
  imports: [AmsPhoneFilters, PartyPicker,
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

  protected readonly canCreate = computed(() => this.permissions.has(FinancePermissions.Transactions.Create));

  // ─── filters ─────────────────────────────────────────────────────────────────────────────
  protected readonly type = signal('');
  protected readonly status = signal('');
  protected readonly fundFilter = signal('');
  protected readonly accountId = signal('');
  protected readonly categoryId = signal('');
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly needsReview = signal(false);
  protected readonly searchText = signal('');
  /** PTY P6: the party filter (`partyType` + `partyId` in the URL; the association has no id). */
  protected readonly partyType = signal<PartyType | null>(null);
  protected readonly partyId = signal<string | null>(null);
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  /** UIA-P: page and size in the URL (1-based on the wire, `size`); a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.type(), this.status(), this.fundId(), this.accountId(), this.categoryId(), this.from(), this.to(), this.needsReview(), this.search(), this.partyType(), this.partyId()], { firstPage: 1, ready: () => this.fundScope.ready(), total: (): number => this.totalCount() });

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
    this.needsReview.set(q.get('needsReview') === 'true');
    this.accountId.set(pick('accountId'));
    this.categoryId.set(pick('categoryId'));
    const partyType = pick('partyType', ['Sponsor', 'Family', 'Association']) as PartyType | '';
    const partyId = pick('partyId');
    if (partyType === 'Association' || (partyType && partyId)) {
      this.partyType.set(partyType);
      this.partyId.set(partyType === 'Association' ? null : partyId);
    }
  }

  protected setParty(p: PickedParty | null): void {
    this.partyType.set(p?.type ?? null);
    this.partyId.set(p?.id ?? null);
    void this.router.navigate([], { queryParams: { partyType: p?.type ?? null, partyId: p?.id ?? null }, queryParamsHandling: 'merge', replaceUrl: true });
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

  protected onSearch(value: string | null): void {
    this.searchText.set(value ?? '');
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.search.set(this.searchText().trim());
    }, 300);
  }

  protected clearFilters(): void {
    for (const s of [this.type, this.status, this.fundFilter, this.accountId, this.categoryId, this.from, this.to, this.searchText, this.search]) s.set('');
    this.needsReview.set(false);
    this.setParty(null);
  }

  // ─── the register ────────────────────────────────────────────────────────────────────────
  protected readonly register = safeHttpResource<TransactionPage>(() => {
    if (!this.fundScope.ready()) return undefined;
    return {
      url: '/api/finance/transactions',
      params: TransactionsApiService.params({
        type: this.type(),
        status: this.status(),
        fundId: this.fundId(),
        accountId: this.accountId(),
        categoryId: this.categoryId(),
        from: this.from(),
        to: this.to(),
        needsReview: this.needsReview() ? true : null,
        search: this.search(),
        partyType: this.partyType(),
        partyId: this.partyId(),
        page: this.paging.page(),
        size: this.paging.pageSize(),
      }),
    };
  });
  /** «تحتاج مراجعة (N)»: the count in the current fund. */
  private readonly reviewCount = safeHttpResource<TransactionPage>(() => {
    if (!this.fundScope.ready()) return undefined;
    return { url: '/api/finance/transactions', params: TransactionsApiService.params({ fundId: this.fundId(), needsReview: true, size: 1 }) };
  });
  protected readonly needsReviewCount = computed(() => safeValue(this.reviewCount)?.totalCount ?? null);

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
  protected readonly fundCell = fundCell;
  protected readonly cellText = (row: TransactionSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'type':
        return enumLabel('transactionType', row.type);
      case 'date':
        return formatDateOnly(row.date);
      case 'account':
        return accountCell(row);
      case 'category':
        return row.categoryNameAr ?? '—';
      case 'party':
        return row.party?.nameAr ?? '—';
      case 'amount':
        return row.amount > 0 ? money(row.amount) : 'بلا سعر';
      case 'status':
        return enumLabel('transactionStatus', row.status);
      default:
        return '';
    }
  };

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

  protected onCreated(id: string): void {
    this.closeNew();
    this.onChanged();
    this.drawer.open(id);
  }

  protected onChanged(): void {
    this.register.reload();
    this.reviewCount.reload();
  }
}
