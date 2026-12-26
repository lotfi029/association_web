import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateBeneficiaryLookupCommand,
  FamilyLookupItem,
  FamilyLookupKind,
  UpdateBeneficiaryLookupRequest,
} from './models/beneficiary.model';

const SEGMENT: Readonly<Record<FamilyLookupKind, string>> = {
  education: 'education-statuses',
  work: 'work-statuses',
  health: 'health-statuses',
  income: 'income-statuses',
};

/**
 * FAM-W1. The four family lookups (association_api `Endpoints/FamilyLookupEndpoints.cs`): the admin routes
 * (`Beneficiaries.Settings.Manage`, the settings cards only) and the pickers (`Inventory.Beneficiaries.View`, every
 * family / member form). The health picker is only ever read with `Members.Health`.
 */
@Injectable({ providedIn: 'root' })
export class FamilyLookupsApiService {
  private readonly http = inject(HttpClient);

  /** Admin list (`Beneficiaries.Settings.Manage`). */
  list(kind: FamilyLookupKind, includeInactive = true) {
    return this.http.get<readonly FamilyLookupItem[]>(`/api/${SEGMENT[kind]}`, { params: { includeInactive } });
  }

  /** `Beneficiaries.Settings.Manage`. */
  create(kind: FamilyLookupKind, command: CreateBeneficiaryLookupCommand) {
    return this.http.post<{ id: string }>(`/api/${SEGMENT[kind]}`, command);
  }

  /** `Beneficiaries.Settings.Manage` — deactivate with `isActive: false`. */
  update(kind: FamilyLookupKind, id: string, request: UpdateBeneficiaryLookupRequest) {
    return this.http.put<void>(`/api/${SEGMENT[kind]}/${id}`, request);
  }

  /** The picker (`Inventory.Beneficiaries.View`). */
  picker(kind: FamilyLookupKind, includeInactive = false) {
    return this.http.get<readonly FamilyLookupItem[]>(`/api/families/lookups/${SEGMENT[kind]}`, { params: { includeInactive } });
  }
}

/** The admin URL of a lookup (for `httpResource`). */
export function familyLookupAdminUrl(kind: FamilyLookupKind): string {
  return `/api/${SEGMENT[kind]}`;
}

/** The picker URL of a lookup (for `httpResource`). */
export function familyLookupPickerUrl(kind: FamilyLookupKind): string {
  return `/api/families/lookups/${SEGMENT[kind]}`;
}
