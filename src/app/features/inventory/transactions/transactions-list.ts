import { PagingQuery } from '@core/paging/paging-query';
import { AmsPager } from '@ui/pager/pager';
import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { formatInstantCairo } from '@core/date/date';
import { number } from '@core/format/format';
import type { StockMovementListPage, StockTransactionType } from '@data/inventory/models/transaction.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsTable, TableColumn } from '@ui/table/table';

const COLUMNS: readonly TableColumn[] = [
  { key: 'transactionDate', label: 'التاريخ' },
  { key: 'product', label: 'الصنف' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'transactionType', label: 'نوع الحركة' },
  { key: 'quantity', label: 'الكمية' },
  { key: 'employee', label: 'المستخدم' },
];

/** M0/M5's transaction-type vocabulary — read verbatim from
 * `Inventory.Domain/Enums/StockTransactionType.cs`. */
const TYPE_LABELS: Record<StockTransactionType, string> = {
  Receipt: 'استلام',
  Distribution: 'صرف',
  Transfer: 'تحويل',
  Adjustment: 'تسوية',
  Return: 'مرتجع',
  Reversal: 'عكس حركة',
  KitchenIssue: 'صرف للمطبخ',
  KitchenReturn: 'مرتجع من مطبخ',
};

export function transactionTypeLabel(type: string): string {
  return TYPE_LABELS[type as StockTransactionType] ?? type;
}

/** M5 — `/inventory/transactions` (prototype `dTrx`). `Inventory.Transactions.View`'s own read of
 * the identical ledger `Inventory.Reports.View` exposes as a report — a plain keeper can see their
 * own warehouse's history without the broader Reports grant. */
@Component({
  selector: 'app-transactions-list-page',
  imports: [AmsCard, AmsEmpty, AmsField, AmsPager, AmsTable],
  templateUrl: './transactions-list.html',
  styleUrl: './transactions-list.scss',
})
export class TransactionsListPage {
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly typeLabel = transactionTypeLabel;

  /** Follows the header warehouse; the select below overrides it until the header changes again. */
  protected readonly warehouseId = linkedSignal(() => this.scopeStore.selectedWarehouseId() ?? '');
  protected readonly transactionType = signal('');

  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المخازن' },
    ...[...this.referenceStore.activeWarehouses().values()].map((w) => ({ value: w.id, label: w.nameAr })),
  ]);
  protected readonly typeOptions: readonly FieldOption[] = [
    { value: '', label: 'كل الأنواع' },
    ...(Object.keys(TYPE_LABELS) as StockTransactionType[]).map((t) => ({ value: t, label: TYPE_LABELS[t] })),
  ];

  /** UIA-P: 1-based in the URL (`page`, `pageSize`), 0-based on the wire; a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.warehouseId(), this.transactionType()], { ready: () => this.scopeStore.warehouseScopeLoaded(), total: (): number => this.totalCount() });

  protected readonly transactions = httpResource<StockMovementListPage>(() => {
    const params = new URLSearchParams(this.paging.params());
    if (this.warehouseId()) params.set('warehouseId', this.warehouseId());
    if (this.transactionType()) params.set('transactionType', this.transactionType());
    return `/api/inventory/transactions?${params.toString()}`;
  });

  protected readonly items = computed(() => this.transactions.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.transactions.value()?.totalCount ?? 0);

  constructor() {
    effect(() => {
      const ids = [...new Set(this.items().map((i) => i.employeeId))];
      if (ids.length > 0) this.referenceStore.resolveEmployeeNames(ids);
    });
  }

  protected onWarehouseChange(value: string): void {
    this.warehouseId.set(value);
  }

  protected onTypeChange(value: string): void {
    this.transactionType.set(value);
  }

  protected readonly rowId = (row: StockMovementListPage['items'][number]) => row.id;
  protected readonly cellText = (row: StockMovementListPage['items'][number], key: string): string => {
    switch (key) {
      case 'transactionDate':
        return formatInstantCairo(row.transactionDate);
      case 'product':
        return this.referenceStore.products().get(row.productId)?.nameAr ?? '—'; // R1: never the id (D8)
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'transactionType':
        return transactionTypeLabel(row.transactionType);
      case 'quantity':
        return (row.quantity > 0 ? '+' : '') + number(row.quantity);
      case 'employee':
        return this.referenceStore.employeeNames().get(row.employeeId)?.fullNameAr ?? '—';
      default:
        return '';
    }
  };
}
