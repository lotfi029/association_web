import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateKitchenCommand, KitchenStaffItem, KitchenSummary, UpdateKitchenRequest } from './models/kitchen.model';

interface EmployeeLookupItem {
  readonly id: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
}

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

  /** `Kitchen.Kitchens.AssignStaff`. */
  staff(kitchenId: string) {
    return this.http.get<readonly KitchenStaffItem[]>(`/api/kitchens/${kitchenId}/staff`);
  }

  /** `Kitchen.Kitchens.AssignStaff`. */
  staffCandidates(search: string) {
    return this.http.get<readonly EmployeeLookupItem[]>('/api/kitchens/staff-candidates', { params: { search } });
  }

  /** `Kitchen.Kitchens.AssignStaff`. */
  assignStaff(kitchenId: string, employeeId: string) {
    return this.http.post<void>(`/api/kitchens/${kitchenId}/staff`, { employeeId });
  }

  /** `Kitchen.Kitchens.AssignStaff`. */
  removeStaff(kitchenId: string, employeeId: string) {
    return this.http.delete<void>(`/api/kitchens/${kitchenId}/staff/${employeeId}`);
  }
}
