import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { StockMovementListPage } from './models/transaction.model';

/** M5. `/api/inventory/transactions` — `Inventory.Transactions.View`. */
@Injectable({ providedIn: 'root' })
export class TransactionsApiService {
  private readonly http = inject(HttpClient);

  list(
    filters: {
      readonly fromDate?: string;
      readonly toDate?: string;
      readonly warehouseId?: string;
      readonly supplierId?: string;
      readonly productId?: string;
      readonly transactionType?: string;
      readonly page?: number;
      readonly pageSize?: number;
    } = {},
  ) {
    const params: Record<string, string> = {};
    if (filters.fromDate) params['fromDate'] = filters.fromDate;
    if (filters.toDate) params['toDate'] = filters.toDate;
    if (filters.warehouseId) params['warehouseId'] = filters.warehouseId;
    if (filters.supplierId) params['supplierId'] = filters.supplierId;
    if (filters.productId) params['productId'] = filters.productId;
    if (filters.transactionType) params['transactionType'] = filters.transactionType;
    params['page'] = String(filters.page ?? 0);
    params['pageSize'] = String(filters.pageSize ?? 50);
    return this.http.get<StockMovementListPage>('/api/inventory/transactions', { params });
  }
}
