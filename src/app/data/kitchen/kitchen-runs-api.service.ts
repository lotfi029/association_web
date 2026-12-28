import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { once, query, type Created } from './kitchen-http';
import type {
  CreateKitchenReturnCommand,
  CreateMaterialWriteOffCommand,
  FinishProductionLineRequest,
  KitchenReturnSummary,
  MaterialWriteOffSummary,
  ProductionLineCard,
  ProductionLineSummary,
  ProductionRunSummary,
  MealStockMove,
  MoveMealsToWarehouseRequest,
  ReturnLineLeftoverRequest,
  RunPreview,
} from './models/kv2.model';

/** KW4/KW5: `RunEndpoints.cs` — runs, the line card, close-out / close-short, returns and write-offs. Money is null without
 * `Kitchen.Costing.View` (show «—», never 0). */
@Injectable({ providedIn: 'root' })
export class KitchenRunsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/kitchen';

  runPreview(lineId: string, servings: number | null = null) {
    return this.http.get<RunPreview>(`${this.base}/production-lines/${lineId}/run-preview`, { params: query({ servings }) });
  }
  /** BRD §9.1; a closed line answers its frozen snapshot. */
  card(lineId: string) {
    return this.http.get<ProductionLineCard>(`${this.base}/production-lines/${lineId}/card`);
  }
  /** KPW: «إنتاج» - the line starts (Ready → InProduction). */
  start(lineId: string) {
    return this.http.post<ProductionLineSummary>(`${this.base}/production-lines/${lineId}/start`, {});
  }
  /** KPW: «تم الإنتاج» - servings, materials used, waste; the leftover stays on the line until returned by hand. */
  finish(lineId: string, request: FinishProductionLineRequest) {
    return this.http.post<ProductionLineSummary>(`${this.base}/production-lines/${lineId}/finish`, request);
  }
  /** KPW: «إرجاع للمخزن» (manual, owner decision 1). */
  returnLeftover(lineId: string, request: ReturnLineLeftoverRequest, key: string) {
    return this.http.post<ProductionLineSummary>(`${this.base}/production-lines/${lineId}/return-leftover`, request, once(key));
  }

  /** «نقل إلى مخزن»: ready servings of the line into a warehouse as stock of the meal item. */
  mealsToWarehouse(lineId: string, request: MoveMealsToWarehouseRequest, key: string) {
    return this.http.post<MealStockMove>(`${this.base}/production-lines/${lineId}/meals/to-warehouse`, request, once(key));
  }
  /** «إرجاع للمطبخ»: servings back from the warehouse into the line's batches. */
  mealsFromWarehouse(lineId: string, request: MoveMealsToWarehouseRequest, key: string) {
    return this.http.post<MealStockMove>(`${this.base}/production-lines/${lineId}/meals/from-warehouse`, request, once(key));
  }

  runs(filters: { readonly lineId?: string | null } = {}) {
    return this.http.get<readonly ProductionRunSummary[]>(`${this.base}/production-runs`, { params: query(filters) });
  }
  run(id: string) {
    return this.http.get<ProductionRunSummary>(`${this.base}/production-runs/${id}`);
  }

  returns(filters: { readonly lineId?: string | null } = {}) {
    return this.http.get<readonly KitchenReturnSummary[]>(`${this.base}/returns`, { params: query(filters) });
  }
  /** To an active main warehouse (409 `KitchenStock.ReturnTargetInvalid`). */
  createReturn(command: CreateKitchenReturnCommand, key: string) {
    return this.http.post<KitchenReturnSummary>(`${this.base}/returns`, command, once(key));
  }

  writeOffs(filters: { readonly lineId?: string | null; readonly status?: string | null } = {}) {
    return this.http.get<readonly MaterialWriteOffSummary[]>(`${this.base}/write-offs`, { params: query(filters) });
  }
  writeOff(id: string) {
    return this.http.get<MaterialWriteOffSummary>(`${this.base}/write-offs/${id}`);
  }
  createWriteOff(command: CreateMaterialWriteOffCommand) {
    return this.http.post<Created>(`${this.base}/write-offs`, command);
  }
  confirmWriteOff(id: string) {
    return this.http.post<MaterialWriteOffSummary>(`${this.base}/write-offs/${id}/confirm`, {});
  }
  cancelWriteOff(id: string) {
    return this.http.post<void>(`${this.base}/write-offs/${id}/cancel`, {});
  }
}
