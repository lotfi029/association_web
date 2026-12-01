import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query, type Created } from './kitchen-http';
import type {
  CreateProductionExtraCommand,
  CreateProductionRequestCommand,
  KitchenBoard,
  KitchenStoreView,
  KitchenStoreItemMovements,
  KitchenTransferItem,
  LineReasonRequest,
  LineSupplyPlan,
  MaterialRequestSummary,
  NewProductionLine,
  PlanSuggestion,
  ProductionExtraBadge,
  ProductionExtraCreated,
  ProductionExtraPreview,
  ProductionExtraSummary,
  ProductionLineDetail,
  ProductionLineFacets,
  ProductionLineSummary,
  ProductionRequestDetail,
  ProductionRequestSummary,
  ReceiveTransferRequest,
  ReceiveTransferResult,
  RequestLineMaterialsRequest,
  SetLinePlanRequest,
  SetLineSponsorRequest,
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
  /** Freezes each line's recipe version and estimates; answers each line's supply plan. */
  approveRequest(id: string) {
    return this.http.post<readonly LineSupplyPlan[]>(`${this.base}/production-requests/${id}/approve`, {});
  }
  requestMaterialsForRequest(id: string, request: RequestLineMaterialsRequest) {
    return this.http.post<readonly MaterialRequestSummary[]>(`${this.base}/production-requests/${id}/request-materials`, request);
  }
  planSuggestions(seasonId: string, mealId: string, date: string) {
    return this.http.get<readonly PlanSuggestion[]>(`${this.base}/plan-suggestions`, { params: query({ seasonId, mealId, date }) });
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
  updateLine(id: string, request: UpdateProductionLineRequest) {
    return this.http.put<void>(`${this.base}/production-lines/${id}`, request);
  }
  setLinePlan(id: string, request: SetLinePlanRequest) {
    return this.http.put<void>(`${this.base}/production-lines/${id}/plan`, request);
  }
  setLineSponsor(id: string, request: SetLineSponsorRequest) {
    return this.http.put<void>(`${this.base}/production-lines/${id}/sponsor`, request);
  }
  /** Also cancels the line's requests that can still be stopped; later arrivals go to shared stock. */
  cancelLine(id: string, request: LineReasonRequest) {
    return this.http.post<void>(`${this.base}/production-lines/${id}/cancel`, request);
  }
  supplyPlan(id: string, sourceWarehouseId: string | null = null) {
    return this.http.get<LineSupplyPlan>(`${this.base}/production-lines/${id}/supply-plan`, { params: query({ sourceWarehouseId }) });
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
