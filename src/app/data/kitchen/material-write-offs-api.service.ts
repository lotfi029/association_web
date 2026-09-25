import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddMaterialWriteOffLineRequest,
  CreateMaterialWriteOffCommand,
  MaterialWriteOffDetail,
  MaterialWriteOffSummary,
} from './models/material-write-off.model';

/** M6. `/api/material-write-offs` — read verbatim from
 * `Kitchen.Contracts/WriteOffs/MaterialWriteOffContracts.cs`. */
@Injectable({ providedIn: 'root' })
export class MaterialWriteOffsApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.MaterialWriteOffs.View`. */
  list(filters: { readonly kitchenId?: string; readonly status?: string } = {}) {
    const params: Record<string, string> = {};
    if (filters.kitchenId) params['kitchenId'] = filters.kitchenId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly MaterialWriteOffSummary[]>('/api/material-write-offs', { params });
  }

  /** `Kitchen.MaterialWriteOffs.View`. */
  get(id: string) {
    return this.http.get<MaterialWriteOffDetail>(`/api/material-write-offs/${id}`);
  }

  /** `Kitchen.MaterialWriteOffs.Create`. */
  create(command: CreateMaterialWriteOffCommand) {
    return this.http.post<{ id: string }>('/api/material-write-offs', command);
  }

  /** `Kitchen.MaterialWriteOffs.Create`. */
  addLine(writeOffId: string, request: AddMaterialWriteOffLineRequest) {
    return this.http.post<{ id: string }>(`/api/material-write-offs/${writeOffId}/lines`, request);
  }

  /** `Kitchen.MaterialWriteOffs.Create`. */
  removeLine(lineId: string) {
    return this.http.delete<void>(`/api/material-write-offs/lines/${lineId}`);
  }

  /** `Kitchen.MaterialWriteOffs.Confirm`. */
  confirm(id: string) {
    return this.http.put<void>(`/api/material-write-offs/${id}/confirm`, {});
  }

  /** `Kitchen.MaterialWriteOffs.Create` — Draft-only, no dedicated `.Cancel` permission. */
  cancel(id: string) {
    return this.http.put<void>(`/api/material-write-offs/${id}/cancel`, {});
  }
}
