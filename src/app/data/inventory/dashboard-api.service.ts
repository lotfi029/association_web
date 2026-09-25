import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { InventoryDashboard } from './models/dashboard.model';

/** M5. `/api/inventory/dashboard` — `Inventory.Dashboard.View`. */
@Injectable({ providedIn: 'root' })
export class DashboardApiService {
  private readonly http = inject(HttpClient);

  get() {
    return this.http.get<InventoryDashboard>('/api/inventory/dashboard');
  }
}
