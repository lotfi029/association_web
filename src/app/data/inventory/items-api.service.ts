import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateItemCommand,
  ItemDetail,
  ItemListQuery,
  ItemSummary,
  ReorderLevelItem,
  ResolvableUom,
  UpdateItemRequest,
  VariantPreviewRow, ItemConnection, ItemStockLevel } from './models/item.model';
import { toParams } from './query-params';

/**
 * INV3-W1. `/api/inventory/items` - API `ItemEndpoints.cs` (V3 P2). Reads need `Inventory.Products.View`; create
 * `Products.Create`; edit, item units and the lending flag `Products.Update`; the active toggle `Products.ChangeStatus`;
 * reorder levels `Products.SetStockLevel`.
 */
@Injectable({ providedIn: 'root' })
export class ItemsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/inventory/items';

  /** Bare array + `X-Total-Count` when paged (0-based `page`). */
  list(query: ItemListQuery = {}) {
    return this.http.get<readonly ItemSummary[]>(this.base, {
      params: toParams(query),
      observe: 'response',
    });
  }

  get(id: string) {
    return this.http.get<ItemDetail>(`${this.base}/${id}`);
  }

  /** J (R2): per-warehouse levels (Stock.View or Reports.View; warehouse-scoped). */
  stockLevels(id: string) {
    return this.http.get<readonly ItemStockLevel[]>(`${this.base}/${id}/stock-levels`);
  }

  /** J (R4): counts of what is linked to the item (Products.View; warehouse-scoped). */
  connections(id: string) {
    return this.http.get<readonly ItemConnection[]>(`${this.base}/${id}/connections`);
  }

  create(command: CreateItemCommand) {
    return this.http.post<{ id: string }>(this.base, command);
  }

  update(id: string, request: UpdateItemRequest) {
    return this.http.put<void>(`${this.base}/${id}`, request);
  }

  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`${this.base}/${id}/active`, { isActive });
  }

  /** The usual loan days of a lending item, 1..3650; its variants take them too. They change at any time, the lending flag never here. */
  setLoanDays(id: string, defaultLoanDays: number) {
    return this.http.put<void>(`${this.base}/${id}/lendable`, { isLendable: true, defaultLoanDays });
  }

  /**
   * ITEM-ATTR: an attribute is added at any time, stock on hand included (the item then has variants); removed only
   * while no variant uses it (`Item.AttributeInUse`). The lending flag is chosen at create only (no item-page switch).
   */
  addAttribute(id: string, attributeId: string) {
    return this.http.post<void>(`${this.base}/${id}/attributes`, { attributeId });
  }

  removeAttribute(id: string, attributeId: string) {
    return this.http.delete<void>(`${this.base}/${id}/attributes/${attributeId}`);
  }

  /** The units a line may use for the item, each with its factor to the stock unit and its source. */
  uoms(id: string) {
    return this.http.get<readonly ResolvableUom[]>(`${this.base}/${id}/uoms`);
  }

  addUom(id: string, uomId: string, factor: number) {
    return this.http.post<void>(`${this.base}/${id}/uoms`, { uomId, factor });
  }

  removeUom(id: string, uomId: string) {
    return this.http.delete<void>(`${this.base}/${id}/uoms/${uomId}`);
  }

  /** Every template attribute needs at least one picked value; existing combinations come back `exists`. */
  previewVariants(templateId: string, valueIds: readonly string[]) {
    return this.http.post<readonly VariantPreviewRow[]>(
      `${this.base}/${templateId}/variants/preview`,
      { valueIds },
    );
  }

  createVariants(templateId: string, combos: readonly (readonly string[])[]) {
    return this.http.post<{ ids: readonly string[] }>(`${this.base}/${templateId}/variants`, {
      combos,
    });
  }

  reorderLevels(id: string) {
    return this.http.get<readonly ReorderLevelItem[]>(`${this.base}/${id}/reorder-levels`);
  }

  setReorderLevel(id: string, warehouseId: string, minQty: number) {
    return this.http.put<void>(`${this.base}/${id}/reorder-levels`, { warehouseId, minQty });
  }
}
