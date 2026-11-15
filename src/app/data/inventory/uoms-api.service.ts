import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  UnitOfMeasureSummary,
  UomConversionItem,
  UomConversionTest,
  ReorderItem,
} from './models/item.model';

/** INV3-W1. `/api/inventory/uoms` (units) and `/api/inventory/uom-conversions` (global conversions). Units read:
 * `Units.View`, `StockEntries.View` or `StockCounts.View`; write `Units.Create` / `Update`. Conversions: list `Units.View`, create
 * `Units.Create`, edit and delete `Units.Update`; the «جرّب التحويل» test admits `Units.View` or `Products.View`. */
@Injectable({ providedIn: 'root' })
export class UomsApiService {
  private readonly http = inject(HttpClient);

  list(includeInactive = false) {
    return this.http.get<readonly UnitOfMeasureSummary[]>('/api/inventory/uoms', {
      params: { includeInactive },
    });
  }

  create(nameAr: string, symbol: string | null, allowsFractions: boolean) {
    return this.http.post<{ id: string }>('/api/inventory/uoms', {
      nameAr,
      symbol,
      allowsFractions,
    });
  }

  update(id: string, nameAr: string, symbol: string | null, allowsFractions: boolean) {
    return this.http.put<void>(`/api/inventory/uoms/${id}`, { nameAr, symbol, allowsFractions });
  }

  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/inventory/uoms/${id}/active`, { isActive });
  }

  /** J (D-7): the new display order in one transaction (`Units.Update`). */
  reorder(items: readonly ReorderItem[]) {
    return this.http.put<void>('/api/inventory/uoms/reorder', items);
  }

  conversions() {
    return this.http.get<readonly UomConversionItem[]>('/api/inventory/uom-conversions');
  }

  /** A pair is unique in either direction (the API refuses a duplicate). */
  createConversion(fromUomId: string, toUomId: string, factor: number) {
    return this.http.post<{ id: string }>('/api/inventory/uom-conversions', {
      fromUomId,
      toUomId,
      factor,
    });
  }

  updateConversion(id: string, factor: number) {
    return this.http.put<void>(`/api/inventory/uom-conversions/${id}`, { factor });
  }

  deleteConversion(id: string) {
    return this.http.delete<void>(`/api/inventory/uom-conversions/${id}`);
  }

  /** The resolver for one item: stock → item unit → global → reverse (`Uom.NoConversion` otherwise). */
  test(itemId: string, uomId: string, qty?: number) {
    const params: Record<string, string> = { itemId, uomId };
    if (qty !== undefined) params['qty'] = String(qty);
    return this.http.get<UomConversionTest>('/api/inventory/uom-conversions/test', { params });
  }
}
