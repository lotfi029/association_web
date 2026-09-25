import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ContributionKindSummary, CreateContributionKindCommand, UpdateContributionKindRequest } from './models/inventory.model';

/**
 * M1. `/api/inventory/contribution-kinds` — read verbatim from
 * `Inventory.Contracts/ContributionKinds/ContributionKindContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/ContributionKindEndpoints.cs`. No dedicated
 * `InventoryPermissions.ContributionKinds` group exists — gated on the borrowed
 * `Settings.View`/`Settings.Update` strings (`SettingsPermissions` client-side), same as the
 * Settings screen. No separate activate/deactivate route either — `isActive` travels directly on
 * the `update` body.
 */
@Injectable({ providedIn: 'root' })
export class ContributionKindsApiService {
  private readonly http = inject(HttpClient);

  /** `Settings.View`. */
  list(includeInactive = false) {
    return this.http.get<readonly ContributionKindSummary[]>('/api/inventory/contribution-kinds', { params: { includeInactive } });
  }

  /** `Settings.Update`. */
  create(command: CreateContributionKindCommand) {
    return this.http.post<{ id: string }>('/api/inventory/contribution-kinds', command);
  }

  /** `Settings.Update`. */
  update(id: string, request: UpdateContributionKindRequest) {
    return this.http.put<void>(`/api/inventory/contribution-kinds/${id}`, request);
  }
}
