import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { InventorySettingItem } from './models/inventory.model';

/**
 * M1. `/api/inventory/settings` — read verbatim from
 * `Inventory.Contracts/Settings/InventorySettingsContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/InventorySettingsEndpoints.cs`. `value` is always a plain
 * string on the wire; the server validates/normalizes per-key (see `INVENTORY_SETTING_KEYS` in
 * `models/inventory.model.ts` for the 7 keys and their logical types) and rejects an invalid one
 * with `SettingErrors.InvalidValue` (400).
 */
@Injectable({ providedIn: 'root' })
export class InventorySettingsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Settings.Manage`. */
  list() {
    return this.http.get<readonly InventorySettingItem[]>('/api/inventory/settings');
  }

  /** `Inventory.Settings.Manage`. `key` is the route param (e.g. `Inventory.RequireDistributionProof`). */
  update(key: string, value: string) {
    return this.http.put<void>(`/api/inventory/settings/${encodeURIComponent(key)}`, { value });
  }
}
