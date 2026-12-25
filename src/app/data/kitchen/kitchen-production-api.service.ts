import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query, type Created } from './kitchen-http';
import type {
  CreateLinePurchaseOrderRequest,
  CreateProductionExtraCommand,
  CreateProductionLineCommand,
  KitchenBoard,
  KitchenStoreItemMovements,
  KitchenStoreView,
  KitchenTransferItem,
  LineMaterialsView,
  LineOtherCost,
  LineOtherCostRequest,
  LineReasonRequest,
  LineSupplyPlan,
  MaterialRequestSummary,
  AddKitchenWarehouseRequest,
  EditProductionExtraRequest,
  KitchenWarehouseItem,
  LineLeftover,
  StoreRetirementStatus,
  ProductionLinePreview,
  ProductionExtraCreated,
  ProductionExtraPreview,
  ProductionExtraSummary,
  ProductionLineDetail,
  ProductionLineFacets,
  ProductionLineName,
  ProductionLineSummary,
  ProductionSettings,
  ReceivePurchaseRequest,
  ReceiveTransferRequest,
  ReceiveTransferResult,
  RenameProductionLineRequest,
  RequestPurchaseResult,
  SetLineSponsorRequest,
  UpdateProductionLineRequest,
  UpdateProductionSettingsRequest,
} from './models/kv2.model';

/** `ProductionEndpoints.cs` — standalone production lines, supply, material requests, transfers into the store,
 * the store view and the extras. Kitchen lists are unpaged on the API (≤ 500 rows) - screens page on the client. */
/** The lines list's filters (K-R0 adds `search`, `page`, `pageSize`). */
export interface LineFilters {
  readonly fundId?: string | null;
  readonly warehouseId?: string | null;
  readonly mealId?: string | null;
  readonly status?: string | null;
  readonly from?: string | null;
  readonly to?: string | null;
  readonly search?: string | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

@Injectable({ providedIn: 'root' })
export class KitchenProductionApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/kitchen';

  // ─── production settings, purchase orders, other costs ─────────────────────────────────────
  /** The default production fund and warehouse a new line starts with. */
  settings() {
    return this.http.get<ProductionSettings>(`${this.base}/settings`);
  }
  /** The fund as sent (null clears it); a warehouse becomes the kitchen's default, and null leaves the default as it is. This
   * is the one call that sets the default warehouse. */
  updateSettings(request: UpdateProductionSettingsRequest) {
    return this.http.put<ProductionSettings>(`${this.base}/settings`, request);
  }
  /** Buy what the chosen lines lack - a new Draft PO, or lines appended to `purchaseOrderId` (a Draft PO). */
  createLinesPurchaseOrder(request: CreateLinePurchaseOrderRequest) {
    return this.http.post<RequestPurchaseResult>(`${this.base}/production-lines/purchase-order`, request);
  }
  createLinePurchaseOrder(lineId: string, request: CreateLinePurchaseOrderRequest) {
    return this.http.post<RequestPurchaseResult>(`${this.base}/production-lines/${lineId}/purchase-order`, request);
  }
  /** A line's other costs, each with its expense's payment status. Money null without `Kitchen.Costing.View`. */
  lineOtherCosts(lineId: string) {
    return this.http.get<readonly LineOtherCost[]>(`${this.base}/production-lines/${lineId}/other-costs`);
  }
  addLineOtherCost(lineId: string, request: LineOtherCostRequest) {
    return this.http.post<Created>(`${this.base}/production-lines/${lineId}/other-costs`, request);
  }
  updateLineOtherCost(lineId: string, costId: string, request: LineOtherCostRequest) {
    return this.http.put<void>(`${this.base}/production-lines/${lineId}/other-costs/${costId}`, request);
  }
  removeLineOtherCost(lineId: string, costId: string, reason: string | null) {
    return this.http.delete<void>(`${this.base}/production-lines/${lineId}/other-costs/${costId}`, { params: query({ reason }) });
  }
  /** Names used before, most used first (the add window's suggestions). */
  otherCostNames(search: string | null = null) {
    return this.http.get<readonly string[]>(`${this.base}/other-cost-names`, { params: query({ search }) });
  }
  /** The kitchen receives a purchase order - real prices per line and an optional invoice file. */
  receivePurchase(purchaseOrderId: string, request: ReceivePurchaseRequest, invoice: File | null = null) {
    const url = `${this.base}/purchase-orders/${purchaseOrderId}/receive`;
    if (!invoice) return this.http.post<ReceiveTransferResult>(url, request);
    const form = new FormData();
    form.append('payload', JSON.stringify(request));
    form.append('file', invoice, invoice.name);
    return this.http.post<ReceiveTransferResult>(url, form);
  }

  // ─── lines ────────────────────────────────────────────────────────────────────────────────
  /** Newest planned date first. No `page` = the newest 500 rows; a page is 0-based (K-R0). `status` takes a comma list. */
  lines(filters: LineFilters = {}) {
    return this.http.get<readonly ProductionLineSummary[]>(`${this.base}/production-lines`, { params: query({ ...filters }) });
  }
  /** K-R0: one page with its `X-Total-Count`. */
  linesPage(filters: LineFilters & { readonly page: number; readonly pageSize: number }) {
    return this.http.get<readonly ProductionLineSummary[]>(`${this.base}/production-lines`, { params: query({ ...filters }), observe: 'response' });
  }
  /** K-R0: the status chips' counts over the list's own filters, its status filter left out. */
  lineFacets(filters: LineFilters = {}) {
    return this.http.get<ProductionLineFacets>(`${this.base}/production-lines/facets`, { params: query({ ...filters }) });
  }
  /** K-R0 (dashboard B): the production board of one day (default today); every line, no warehouse filter (KL). */
  board(date: string | null = null, search: string | null = null) {
    return this.http.get<KitchenBoard>(`${this.base}/board`, { params: query({ date, search }) });
  }
  /** KL-A3: what a new line needs, what the store and its warehouse hold, and the estimate (Production.Create). */
  linePreview(mealId: string, servings: number, recipeVersionId: string | null, warehouseId: string | null) {
    return this.http.get<ProductionLinePreview>(`${this.base}/production-lines/preview`, {
      params: query({ mealId, servings, recipeVersionId, warehouseId }),
    });
  }

  // ─── kitchen warehouses (KL-A6) ───────────────────────────────────────────────────────────
  /** «مخازن المطبخ»: the warehouses a line may use, one default (Settings.View or Production.Create). */
  kitchenWarehouses() {
    return this.http.get<readonly KitchenWarehouseItem[]>(`${this.base}/warehouses`);
  }
  addKitchenWarehouse(request: AddKitchenWarehouseRequest) {
    return this.http.post<Created>(`${this.base}/warehouses`, request);
  }
  /** 409 while open lines use the warehouse or it is the default. */
  removeKitchenWarehouse(id: string) {
    return this.http.delete<void>(`${this.base}/warehouses/${id}`);
  }
  /** KLF: the old hidden kitchen store's retirement (Settings.View); `None` / `Done` = nothing to do. */
  storeRetirement() {
    return this.http.get<StoreRetirementStatus>(`${this.base}/warehouses/store-retirement`);
  }
  /** KLF: run the retirement now (Settings.Update); a refusal is the server's ProblemDetails. */
  runStoreRetirement() {
    return this.http.post<StoreRetirementStatus>(`${this.base}/warehouses/store-retirement/run`, {});
  }
  /** KLF (H3): closed lines (Produced / ClosedShort) that still hold materials, until returned by hand (Production.View). */
  lineLeftovers() {
    return this.http.get<readonly LineLeftover[]>(`${this.base}/production-lines/leftovers`);
  }
  line(id: string) {
    return this.http.get<ProductionLineDetail>(`${this.base}/production-lines/${id}`);
  }
  /** A new standalone line (Draft); fund and warehouse default from the production settings. */
  createLine(command: CreateProductionLineCommand) {
    return this.http.post<Created>(`${this.base}/production-lines`, command);
  }
  /** Freezes the recipe version and estimates; answers the line's supply plan (store shares only). */
  /** NOAPP: «تفعيل» - the line is activated in one step (was approve). */
  activateLine(id: string) {
    return this.http.post<LineSupplyPlan>(`${this.base}/production-lines/${id}/activate`, {});
  }
  /** Needed / from the store / from the warehouse / consumed / on order / to buy, priced. */
  lineMaterials(id: string) {
    return this.http.get<LineMaterialsView>(`${this.base}/production-lines/${id}/materials`);
  }
  /** KD-N: the line's own name, any status; null or blank clears it (the meal's name shows again). */
  renameLine(id: string, request: RenameProductionLineRequest) {
    return this.http.put<void>(`${this.base}/production-lines/${id}/name`, request);
  }
  /** KD-N: names for line ids (≤ 200, kitchen scope); callers chunk through `LineNamesStore`. */
  lineNames(ids: readonly string[]) {
    return this.http.get<readonly ProductionLineName[]>(`${this.base}/production-lines/names`, { params: { ids: [...ids] } });
  }
  updateLine(id: string, request: UpdateProductionLineRequest) {
    return this.http.put<void>(`${this.base}/production-lines/${id}`, request);
  }
  setLineSponsor(id: string, request: SetLineSponsorRequest) {
    return this.http.put<void>(`${this.base}/production-lines/${id}/sponsor`, request);
  }
  /** Also cancels the line's requests that can still be stopped; later arrivals go to shared stock. */
  cancelLine(id: string, request: LineReasonRequest) {
    return this.http.post<void>(`${this.base}/production-lines/${id}/cancel`, request);
  }
  /** KD-8: from the kitchen store only, the rest to buy. */
  supplyPlan(id: string) {
    return this.http.get<LineSupplyPlan>(`${this.base}/production-lines/${id}/supply-plan`);
  }

  // ─── material requests, transfers, store ──────────────────────────────────────────────────
  materialRequests(
    filters: { readonly lineId?: string | null; readonly status?: string | null } = {},
  ) {
    return this.http.get<readonly MaterialRequestSummary[]>(`${this.base}/material-requests`, { params: query({ ...filters }) });
  }
  materialRequest(id: string) {
    return this.http.get<MaterialRequestSummary>(`${this.base}/material-requests/${id}`);
  }
  /** 409 `Request.PurchaseLive` once its purchase order was sent. */
  cancelMaterialRequest(id: string, request: LineReasonRequest) {
    return this.http.post<void>(`${this.base}/material-requests/${id}/cancel`, request);
  }
  transfers(filters: { readonly lineId?: string | null } = {}) {
    return this.http.get<readonly KitchenTransferItem[]>(`${this.base}/transfers`, { params: query({ ...filters }) });
  }
  receiveTransfer(documentId: string, request: ReceiveTransferRequest) {
    return this.http.post<ReceiveTransferResult>(`${this.base}/transfers/${documentId}/receive`, request);
  }
  /** KL-A6: one kitchen warehouse (null = the default). */
  store(warehouseId: string | null = null) {
    return this.http.get<KitchenStoreView>(`${this.base}/store`, { params: query({ warehouseId }) });
  }
  /** K-R3 (store A): one item's line movements in a kitchen warehouse (newest first, ≤ 200). */
  storeItem(itemId: string, warehouseId: string | null = null) {
    return this.http.get<KitchenStoreItemMovements>(`${this.base}/store/items/${itemId}`, { params: query({ warehouseId }) });
  }

  // ─── extras ───────────────────────────────────────────────────────────────────────────────
  extras(filters: { readonly lineId?: string | null; readonly status?: string | null } = {}) {
    return this.http.get<readonly ProductionExtraSummary[]>(`${this.base}/extras`, { params: query({ ...filters }) });
  }
  extra(id: string) {
    return this.http.get<ProductionExtraSummary>(`${this.base}/extras/${id}`);
  }
  previewExtra(lineId: string, itemId: string, quantity: number) {
    return this.http.get<ProductionExtraPreview>(`${this.base}/extras/preview`, { params: query({ lineId, itemId, quantity }) });
  }
  createExtra(command: CreateProductionExtraCommand) {
    return this.http.post<ProductionExtraCreated>(`${this.base}/extras`, command);
  }
  /** KL-A1: an extra is edited in place until its line is produced (no approval step). */
  editExtra(id: string, request: EditProductionExtraRequest) {
    return this.http.put<void>(`${this.base}/extras/${id}`, request);
  }
  /** Removes the extra from its line; the reason is optional. */
  cancelExtra(id: string, reason: string | null = null) {
    return this.http.post<void>(`${this.base}/extras/${id}/cancel`, { reason });
  }
}
