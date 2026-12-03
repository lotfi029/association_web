import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateKitchenCommand, KitchenSummary, UpdateKitchenRequest } from './models/kitchen.model';

/** M6. `/api/kitchens` — read verbatim from `Kitchen.Contracts/Kitchens/KitchenContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/KitchenEndpoints.cs`. */
@Injectable({ providedIn: 'root' })
export class KitchensApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.Kitchens.View`. */
  list(includeInactive = false) {
    return this.http.get<readonly KitchenSummary[]>('/api/kitchens', { params: { includeInactive } });
  }

  /** `Kitchen.Kitchens.Create`. */
  create(command: CreateKitchenCommand) {
    return this.http.post<{ id: string }>('/api/kitchens', command);
  }

  /** `Kitchen.Kitchens.Update`. */
  update(id: string, request: UpdateKitchenRequest) {
    return this.http.put<void>(`/api/kitchens/${id}`, request);
  }

  /** `Kitchen.Kitchens.ChangeStatus`. */
  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/kitchens/${id}/active`, { isActive });
  }
}
