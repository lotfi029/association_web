import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  KitchenReturnReceiptDetail,
  KitchenReturnReceiptSummary,
  ReceiveKitchenReturnReceiptRequest,
} from './models/kitchen-return-receipt.model';

/** M5. `/api/inventory/kitchen-return-receipts` — read verbatim from
 * `Inventory.Contracts/KitchenReturns/KitchenReturnReceiptContracts.cs`. No create — receipts are
 * created by Kitchen's own confirmed material return (M6). */
@Injectable({ providedIn: 'root' })
export class KitchenReturnReceiptsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.KitchenReturns.View`. */
  list(filters: { readonly warehouseId?: string; readonly kitchenId?: string; readonly status?: string } = {}) {
    const params: Record<string, string> = {};
    if (filters.warehouseId) params['warehouseId'] = filters.warehouseId;
    if (filters.kitchenId) params['kitchenId'] = filters.kitchenId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly KitchenReturnReceiptSummary[]>('/api/inventory/kitchen-return-receipts', { params });
  }

  /** `Inventory.KitchenReturns.View`. */
  get(id: string) {
    return this.http.get<KitchenReturnReceiptDetail>(`/api/inventory/kitchen-return-receipts/${id}`);
  }

  /** `Inventory.KitchenReturns.Receive`. */
  receive(id: string, request: ReceiveKitchenReturnReceiptRequest) {
    return this.http.put<void>(`/api/inventory/kitchen-return-receipts/${id}/receive`, request);
  }
}
