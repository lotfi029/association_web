import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddMaterialRequestLineRequest,
  CreateMaterialRequestCommand,
  MaterialRequestDetail,
  MaterialRequestSummary,
} from './models/material-request.model';

/**
 * M6. `/api/material-requests` — read verbatim from
 * `Kitchen.Contracts/Requests/MaterialRequestContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/MaterialRequestEndpoints.cs`. `reject` is unscoped by kitchen
 * (K0 disagreement 7) — an Inventory-staff action.
 */
@Injectable({ providedIn: 'root' })
export class MaterialRequestsApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.MaterialRequests.View`. */
  list(kitchenId?: string) {
    const params: Record<string, string> = {};
    if (kitchenId) params['kitchenId'] = kitchenId;
    return this.http.get<readonly MaterialRequestSummary[]>('/api/material-requests', { params });
  }

  /** `Kitchen.MaterialRequests.View`. */
  get(id: string) {
    return this.http.get<MaterialRequestDetail>(`/api/material-requests/${id}`);
  }

  /** `Kitchen.MaterialRequests.Create`. */
  create(command: CreateMaterialRequestCommand) {
    return this.http.post<{ id: string }>('/api/material-requests', command);
  }

  /** `Kitchen.MaterialRequests.Create`. */
  addLine(requestId: string, request: AddMaterialRequestLineRequest) {
    return this.http.post<{ id: string }>(`/api/material-requests/${requestId}/lines`, request);
  }

  /** `Kitchen.MaterialRequests.Create`. */
  removeLine(lineId: string) {
    return this.http.delete<void>(`/api/material-requests/lines/${lineId}`);
  }

  /** `Kitchen.MaterialRequests.Submit`. Draft only. */
  submit(id: string) {
    return this.http.put<void>(`/api/material-requests/${id}/submit`, {});
  }

  /** `Kitchen.MaterialRequests.Cancel`. Draft or Submitted only. */
  cancel(id: string) {
    return this.http.put<void>(`/api/material-requests/${id}/cancel`, {});
  }

  /** `Kitchen.MaterialRequests.Cancel`. PartiallyIssued only — accepts partial fulfilment as final. */
  close(id: string) {
    return this.http.put<void>(`/api/material-requests/${id}/close`, {});
  }

  /** `Kitchen.MaterialRequests.Reject`. Submitted only; unscoped by kitchen (Inventory-staff action). */
  reject(id: string, reason: string) {
    return this.http.put<void>(`/api/material-requests/${id}/reject`, { reason });
  }
}
