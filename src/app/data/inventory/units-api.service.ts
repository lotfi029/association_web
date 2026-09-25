import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateUnitOfMeasureCommand, UnitOfMeasureSummary, UpdateUnitRequest } from './models/inventory.model';

/**
 * M1. `/api/inventory/units-of-measure` (NOT `/units` — the plan prose's own shorthand) — read
 * verbatim from `Inventory.Contracts/Units/UnitOfMeasureContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/UnitOfMeasureEndpoints.cs`. Same "no separate ChangeStatus
 * permission" pattern as Categories.
 */
@Injectable({ providedIn: 'root' })
export class UnitsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Units.View`. */
  list(includeInactive = false) {
    return this.http.get<readonly UnitOfMeasureSummary[]>('/api/inventory/units-of-measure', { params: { includeInactive } });
  }

  /** `Inventory.Units.Create`. */
  create(command: CreateUnitOfMeasureCommand) {
    return this.http.post<{ id: string }>('/api/inventory/units-of-measure', command);
  }

  /** `Inventory.Units.Update`. */
  update(id: string, request: UpdateUnitRequest) {
    return this.http.put<void>(`/api/inventory/units-of-measure/${id}`, request);
  }

  /** `Inventory.Units.Update` (not a separate `ChangeStatus` permission here). */
  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/inventory/units-of-measure/${id}/active`, { isActive });
  }
}
