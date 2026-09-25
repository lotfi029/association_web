import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddMaterialReturnLineRequest,
  CreateMaterialReturnCommand,
  MaterialReturnDetail,
  MaterialReturnSummary,
} from './models/material-return.model';

/** M6. `/api/material-returns` — read verbatim from
 * `Kitchen.Contracts/Returns/KitchenMaterialReturnContracts.cs`. */
@Injectable({ providedIn: 'root' })
export class MaterialReturnsApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.MaterialReturns.View`. */
  list(filters: { readonly kitchenId?: string; readonly status?: string } = {}) {
    const params: Record<string, string> = {};
    if (filters.kitchenId) params['kitchenId'] = filters.kitchenId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly MaterialReturnSummary[]>('/api/material-returns', { params });
  }

  /** `Kitchen.MaterialReturns.View`. */
  get(id: string) {
    return this.http.get<MaterialReturnDetail>(`/api/material-returns/${id}`);
  }

  /** `Kitchen.MaterialReturns.Create`. */
  create(command: CreateMaterialReturnCommand) {
    return this.http.post<{ id: string }>('/api/material-returns', command);
  }

  /** `Kitchen.MaterialReturns.Create`. */
  addLine(returnId: string, request: AddMaterialReturnLineRequest) {
    return this.http.post<{ id: string }>(`/api/material-returns/${returnId}/lines`, request);
  }

  /** `Kitchen.MaterialReturns.Create`. */
  removeLine(lineId: string) {
    return this.http.delete<void>(`/api/material-returns/lines/${lineId}`);
  }

  /** `Kitchen.MaterialReturns.Confirm`. */
  confirm(id: string) {
    return this.http.put<void>(`/api/material-returns/${id}/confirm`, {});
  }

  /** `Kitchen.MaterialReturns.Cancel` — Draft-only. */
  cancel(id: string) {
    return this.http.put<void>(`/api/material-returns/${id}/cancel`, {});
  }
}
