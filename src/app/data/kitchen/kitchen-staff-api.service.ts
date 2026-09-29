import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { EmployeeKitchenItem, KitchenStaffDashboard } from './models/kitchen-staff.model';

/** W4 (KS-W1 W5): the kitchen staff dashboard reads (`Kitchen.Infrastructure/Endpoints/KitchenStaffDashboardEndpoints.cs`). */
@Injectable({ providedIn: 'root' })
export class KitchenStaffApiService {
  private readonly http = inject(HttpClient);

  dashboard(kitchenId?: string | null) {
    return this.http.get<KitchenStaffDashboard>('/api/kitchen/staff-dashboard', kitchenId ? { params: { kitchenId } } : {});
  }

  byEmployee(employeeId: string) {
    return this.http.get<readonly EmployeeKitchenItem[]>(`/api/kitchen/staff/by-employee/${employeeId}`);
  }
}
