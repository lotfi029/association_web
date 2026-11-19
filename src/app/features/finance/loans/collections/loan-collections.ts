import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import type { LoanCollectionPage, LoanCollectionRow } from '@data/finance/models/loan.model';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { PagingQuery } from '@core/paging/paging-query';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { financeErrorMessage, safeValue } from '../../shared/finance-errors';
import { statusPill } from '../../transactions/transaction-labels';
import { safeHttpResource } from '@util/safe-resource';
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'رقم السند' },
  { key: 'date', label: 'التاريخ' },
  { key: 'borrower', label: 'المستفيد' },
  { key: 'loan', label: 'رقم القرض' },
  { key: 'village', label: 'القرية' },
  { key: 'installmentNo', label: 'القسط', numeric: true },
  { key: 'amount', label: 'المبلغ', numeric: true },
  { key: 'scheduled', label: 'قيمة القسط', numeric: true },
  { key: 'check', label: 'المطابقة' },
  { key: 'status', label: 'الحالة' },
];

/**
 * R2W-FU2 (A-3, tab «التحصيلات» on `floan`): the collections register — `GET /api/finance/loans/collections?from&to&
 * status&needsReview&centerId&villageId&search&page&pageSize` (`Finance.Loans.View`, the tab's own gate). The API pages
 * **from 1** (`PagingQuery` with `firstPage: 1`), `pageSize` ≤ 200, and writes `X-Total-Count` (= `totalCount`).
 * Newest first (the server's order). Each row links to its document (`/finance/transactions?open=`, with Transactions.View)
 * and its loan page;
 * the check pill is `loanPaymentCheck` (`Ok` / `AmountDiffers`, R2-FIX-2 F-5); a reversed document reads «معكوس».
 */
@Component({
  selector: 'app-loan-collections',
  imports: [AmsPhoneFilters, 
    AmsButton,
    AmsCard,
    AmsEmpty,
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
  /** The document link opens «الحركات المالية» — only for a role that may read it (the LoansOfficer sees the number). */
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
    { firstPage: 1, total: (): number => this.total() },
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

  protected readonly result = safeHttpResource<LoanCollectionPage>(() => {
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

  protected setCenter(value: string | null): void {
    this.centerId.set(value || null);
    this.villageId.set(null);
  }

  protected onSearch(value: string | null): void {
    this.searchText.set(value ?? '');
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(this.searchText().trim()), 300);
  }

  protected clear(): void {
    for (const s of [this.from, this.to, this.status, this.centerId, this.villageId]) s.set(null);
    this.needsReview.set(false);
    this.searchText.set('');
    this.search.set('');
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
