import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query, type Created } from './kitchen-http';
import type {
  CreateProductionExtraCommand,
  CreateProductionRequestCommand,
  KitchenBoard,
  KitchenFundSummary,
  KitchenStoreView,
  KitchenStoreItemMovements,
  KitchenTransferItem,
  LineReasonRequest,
  LineSupplyPlan,
  MaterialRequestSummary,
  NewProductionLine,
  ProductionExtraBadge,
  ProductionExtraCreated,
  ProductionExtraPreview,
  ProductionExtraSummary,
  ProductionLineDetail,
  ProductionLineFacets,
  ProductionLineName,
  ProductionLineSummary,
  ProductionRequestDetail,
  ProductionRequestSummary,
  ReceivePurchaseRequest,
  ReceiveTransferRequest,
  RequestCostSheet,
  ReceiveTransferResult,
  RequestLineMaterialsRequest,
  OtherCostRequest,
  LineOtherCostRequest,
  CreateRequestPurchaseOrderRequest,
  RequestPurchaseResult,
  RequestMaterials,
  RequestOtherCost,
  RequestTimeline,
  RenameProductionLineRequest,
  SetLineSponsorRequest,
  SetRequestPriceRequest,
  UpdateProductionLineRequest,
  UpdateProductionRequestRequest,
} from './models/kv2.model';

/** KW3/KW4/KW5: `ProductionEndpoints.cs` — production requests and lines, supply, material requests, transfers into the store,
 * the store view and the extras. Kitchen lists are unpaged on the API (≤ 500 rows) - screens page on the client. */
/** The lines list's filters (K-R0 adds `search`, `page`, `pageSize`). */
export interface LineFilters {
  readonly kitchenId?: string | null;
  readonly seasonId?: string | null;
  readonly mealId?: string | null;
  readonly operationalPlanId?: string | null;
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

  // ─── requests ─────────────────────────────────────────────────────────────────────────────
  requests(filters: { readonly kitchenId?: string | null; readonly seasonId?: string | null; readonly status?: string | null } = {}) {
    return this.http.get<readonly ProductionRequestSummary[]>(`${this.base}/production-requests`, { params: query({ ...filters }) });
  }
  request(id: string) {
    return this.http.get<ProductionRequestDetail>(`${this.base}/production-requests/${id}`);
  }
  createRequest(command: CreateProductionRequestCommand) {
    return this.http.post<Created>(`${this.base}/production-requests`, command);
  }
  updateRequest(id: string, request: UpdateProductionRequestRequest) {
    return this.http.put<void>(`${this.base}/production-requests/${id}`, request);
  }
  addLine(requestId: string, line: NewProductionLine) {
    return this.http.post<Created>(`${this.base}/production-requests/${requestId}/lines`, line);
  }
  /** Freezes each line's recipe version and estimates; answers each line's supply plan. KD-2: with `supply` (the default)
   * approval also asks for the materials - a transfer per warehouse and one purchase order for what is missing. */
  /** KPW: approval only gives store shares; buying is «إنشاء أمر شراء». */
  approveRequest(id: string) {
    return this.http.post<readonly LineSupplyPlan[]>(`${this.base}/production-requests/${id}/approve`, {});
  }
  /** KPW: buy what the chosen lines lack - a new Draft PO, or lines appended to `purchaseOrderId` (a Draft PO of the store). */
  createPurchaseOrder(id: string, request: CreateRequestPurchaseOrderRequest) {
    return this.http.post<RequestPurchaseResult>(`${this.base}/production-requests/${id}/purchase-order`, request);
  }
  /** KD-1: what the request needs, what the store and the warehouses cover, what is to buy, priced (any status). */
  requestMaterialPlan(id: string) {
    return this.http.get<RequestMaterials>(`${this.base}/production-requests/${id}/materials`);
  }
  /** KD-5: the request's own price for one item (costing only; `Kitchen.Costing.Manage`). */
  setRequestPrice(id: string, itemId: string, request: SetRequestPriceRequest) {
    return this.http.put<void>(`${this.base}/production-requests/${id}/prices/${itemId}`, request);
  }
  removeRequestPrice(id: string, itemId: string) {
    return this.http.delete<void>(`${this.base}/production-requests/${id}/prices/${itemId}`);
  }
  /** KOC: the request's other costs (labour, gas, …), each with its Kitchen-fund expense's payment status. Money null
   * without `Kitchen.Costing.View`. */
  requestOtherCosts(id: string) {
    return this.http.get<readonly RequestOtherCost[]>(`${this.base}/production-requests/${id}/other-costs`);
  }
  /** KOC: add one (`Kitchen.Costing.Manage`) - it becomes a Draft expense on the Kitchen fund. */
  addRequestOtherCost(id: string, request: OtherCostRequest) {
    return this.http.post<Created>(`${this.base}/production-requests/${id}/other-costs`, request);
  }
  /** KOC: edit one while its expense is still a Draft (or after it was rejected - a fresh Draft is sent). */
  updateRequestOtherCost(id: string, costId: string, request: OtherCostRequest) {
    return this.http.put<void>(`${this.base}/production-requests/${id}/other-costs/${costId}`, request);
  }
  /** KOC: remove one (its Draft or pending expense is cancelled). */
  removeRequestOtherCost(id: string, costId: string, reason: string | null) {
    return this.http.delete<void>(`${this.base}/production-requests/${id}/other-costs/${costId}`, { params: query({ reason }) });
  }
  /** KPW-10: a line's own costs (and its share of older request-wide ones). */
  lineOtherCosts(lineId: string) {
    return this.http.get<readonly RequestOtherCost[]>(`${this.base}/production-lines/${lineId}/other-costs`);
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
  /** KOC: names used before, most used first (the add window's suggestions). */
  otherCostNames(kitchenId: string | null, search: string | null = null) {
    return this.http.get<readonly string[]>(`${this.base}/other-cost-names`, { params: query({ kitchenId, search }) });
  }
  /** KD-5: the cost sheet - live until every line is closed, then frozen. */
  requestCostSheet(id: string) {
    return this.http.get<RequestCostSheet>(`${this.base}/production-requests/${id}/cost-sheet`);
  }
  /** KD-6: everything that happened to the request, oldest first. */
  requestTimeline(id: string) {
    return this.http.get<RequestTimeline>(`${this.base}/production-requests/${id}/timeline`);
  }
  /** KD-6: the Kitchen fund for one kitchen (and what a season spent). */
  fund(kitchenId: string, seasonId: string | null = null) {
    return this.http.get<KitchenFundSummary>(`${this.base}/fund`, { params: query({ kitchenId, seasonId }) });
  }
  /** KD-4: the kitchen receives its own purchase order - real prices per line and an optional invoice file. */
  receivePurchase(purchaseOrderId: string, request: ReceivePurchaseRequest, invoice: File | null = null) {
    const url = `${this.base}/purchase-orders/${purchaseOrderId}/receive`;
    if (!invoice) return this.http.post<ReceiveTransferResult>(url, request);
    const form = new FormData();
    form.append('payload', JSON.stringify(request));
    form.append('file', invoice, invoice.name);
    return this.http.post<ReceiveTransferResult>(url, form);
  }
  requestMaterialsForRequest(id: string, request: RequestLineMaterialsRequest) {
    return this.http.post<readonly MaterialRequestSummary[]>(`${this.base}/production-requests/${id}/request-materials`, request);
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
  /** K-R0 (dashboard B): the production board of one day (default today). */
  board(kitchenId: string | null, date: string | null = null) {
    return this.http.get<KitchenBoard>(`${this.base}/board`, { params: query({ kitchenId, date }) });
  }
  line(id: string) {
    return this.http.get<ProductionLineDetail>(`${this.base}/production-lines/${id}`);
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
  requestMaterials(lineId: string, request: RequestLineMaterialsRequest) {
    return this.http.post<MaterialRequestSummary>(`${this.base}/production-lines/${lineId}/request-materials`, request);
  }

  // ─── material requests, transfers, store ──────────────────────────────────────────────────
  materialRequests(
    filters: { readonly kitchenId?: string | null; readonly seasonId?: string | null; readonly lineId?: string | null; readonly status?: string | null } = {},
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
  transfers(filters: { readonly kitchenId?: string | null; readonly lineId?: string | null } = {}) {
    return this.http.get<readonly KitchenTransferItem[]>(`${this.base}/transfers`, { params: query({ ...filters }) });
  }
  receiveTransfer(documentId: string, request: ReceiveTransferRequest) {
    return this.http.post<ReceiveTransferResult>(`${this.base}/transfers/${documentId}/receive`, request);
  }
  store(kitchenId: string) {
    return this.http.get<KitchenStoreView>(`${this.base}/store`, { params: query({ kitchenId }) });
  }
  /** K-R3 (store A): one item's line movements in the kitchen store (newest first, ≤ 200). */
  storeItem(kitchenId: string, itemId: string) {
    return this.http.get<KitchenStoreItemMovements>(`${this.base}/store/items/${itemId}`, { params: query({ kitchenId }) });
  }

  // ─── extras ───────────────────────────────────────────────────────────────────────────────
  extras(filters: { readonly kitchenId?: string | null; readonly lineId?: string | null; readonly status?: string | null } = {}) {
    return this.http.get<readonly ProductionExtraSummary[]>(`${this.base}/extras`, { params: query({ ...filters }) });
  }
  extra(id: string) {
    return this.http.get<ProductionExtraSummary>(`${this.base}/extras/${id}`);
  }
  extrasBadge() {
    return this.http.get<ProductionExtraBadge>(`${this.base}/extras/badge`);
  }
  previewExtra(lineId: string, itemId: string, quantity: number) {
    return this.http.get<ProductionExtraPreview>(`${this.base}/extras/preview`, { params: query({ lineId, itemId, quantity }) });
  }
  createExtra(command: CreateProductionExtraCommand) {
    return this.http.post<ProductionExtraCreated>(`${this.base}/extras`, command);
  }
  approveExtra(id: string, note: string | null) {
    return this.http.post<void>(`${this.base}/extras/${id}/approve`, { note });
  }
  rejectExtra(id: string, note: string | null) {
    return this.http.post<void>(`${this.base}/extras/${id}/reject`, { note });
  }
  cancelExtra(id: string, reason: string | null) {
    return this.http.post<void>(`${this.base}/extras/${id}/cancel`, { reason });
  }
}
