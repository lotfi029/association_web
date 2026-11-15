import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query, type Created } from './kitchen-http';
import type {
  CloseOutRequest,
  CloseShortRequest,
  ConfirmProductionRunCommand,
  CreateKitchenReturnCommand,
  CreateMaterialWriteOffCommand,
  KitchenReturnSummary,
  MaterialWriteOffSummary,
  ProductionLineCard,
  ProductionLineSummary,
  ProductionRunSummary,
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
  closeOut(lineId: string, request: CloseOutRequest) {
    return this.http.post<ProductionLineSummary>(`${this.base}/production-lines/${lineId}/close-out`, request);
  }
  closeShort(lineId: string, request: CloseShortRequest) {
    return this.http.post<ProductionLineSummary>(`${this.base}/production-lines/${lineId}/close-short`, request);
  }

  runs(filters: { readonly kitchenId?: string | null; readonly lineId?: string | null } = {}) {
    return this.http.get<readonly ProductionRunSummary[]>(`${this.base}/production-runs`, { params: query(filters) });
  }
  run(id: string) {
    return this.http.get<ProductionRunSummary>(`${this.base}/production-runs/${id}`);
  }
  /** `servings ≤ maxProducible` (409 `Run.ExceedsMaxProducible`); quantities take 3 decimals. */
  confirmRun(command: ConfirmProductionRunCommand) {
    return this.http.post<ProductionRunSummary>(`${this.base}/production-runs`, command);
  }

  returns(filters: { readonly kitchenId?: string | null; readonly lineId?: string | null } = {}) {
    return this.http.get<readonly KitchenReturnSummary[]>(`${this.base}/returns`, { params: query(filters) });
  }
  /** To an active main warehouse (409 `KitchenStock.ReturnTargetInvalid`). */
  createReturn(command: CreateKitchenReturnCommand) {
    return this.http.post<KitchenReturnSummary>(`${this.base}/returns`, command);
  }

  writeOffs(filters: { readonly kitchenId?: string | null; readonly lineId?: string | null; readonly status?: string | null } = {}) {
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
