import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { FamilyTotals } from '@data/reference/models/master-data.model';
import type {
  CaseLookupItem,
  CaseLookupKind,
  CaseLookupRequest,
  FamilyMoney,
  AddressPlace,
  Housing,
  HousingRequest,
  MoneyKind,
  MoneyLineInput,
  Research,
  ResearchRequest,
} from './models/case-data.model';

/** The admin route per kind (`Beneficiaries.Settings.Manage`); centres and villages filter by their parent. */
const ADMIN: Readonly<Record<CaseLookupKind, { readonly route: string; readonly parent: string | null }>> = {
  governorates: { route: 'governorates', parent: null },
  centers: { route: 'centers', parent: 'governorateId' },
  villages: { route: 'villages', parent: 'centerId' },
  'income-types': { route: 'income-types', parent: null },
  'expense-types': { route: 'expense-types', parent: null },
  'document-types': { route: 'document-types', parent: null },
};

/**
 * FC W2 (association_api `Endpoints/CaseDataEndpoints.cs`): the case-study lookups (admin + the role-safe picker
 * `/api/families/lookups/case/{kind}`, `Inventory.Beneficiaries.View`), the money lists, housing and research.
 */
@Injectable({ providedIn: 'root' })
export class CaseDataApiService {
  private readonly http = inject(HttpClient);

  /** Settings list, inactive rows included (`Beneficiaries.Settings.Manage`). */
  adminList(kind: CaseLookupKind, parentId: string | null = null) {
    const { route, parent } = ADMIN[kind];
    const params: Record<string, string> = { includeInactive: 'true' };
    if (parent && parentId) params[parent] = parentId;
    return this.http.get<readonly CaseLookupItem[]>(`/api/${route}`, { params });
  }

  create(kind: CaseLookupKind, request: CaseLookupRequest) {
    return this.http.post<{ id: string }>(`/api/${ADMIN[kind].route}`, request);
  }

  update(kind: CaseLookupKind, id: string, request: CaseLookupRequest) {
    return this.http.put<void>(`/api/${ADMIN[kind].route}/${id}`, request);
  }

  /** The picker: active rows only (`Inventory.Beneficiaries.View`). */
  picker(kind: CaseLookupKind, parentId: string | null = null) {
    return this.http.get<readonly CaseLookupItem[]>(`/api/families/lookups/case/${kind}`, { params: parentId ? { parentId } : {} });
  }

  /** BRD: a village, a centre or a governorate by part of its name, with the levels above it (at most 20, active only). */
  places(search: string) {
    return this.http.get<readonly AddressPlace[]>('/api/families/lookups/places', { params: { search } });
  }

  money(familyId: string, kind: MoneyKind) {
    return this.http.get<FamilyMoney>(`/api/families/${familyId}/${kind}`);
  }

  /** Replaces the list; returns the recomputed totals. */
  saveMoney(familyId: string, kind: MoneyKind, lines: readonly MoneyLineInput[]) {
    return this.http.put<FamilyTotals>(`/api/families/${familyId}/${kind}`, { lines });
  }

  housing(familyId: string) {
    return this.http.get<Housing>(`/api/families/${familyId}/housing`);
  }

  saveHousing(familyId: string, request: HousingRequest) {
    return this.http.put<void>(`/api/families/${familyId}/housing`, request);
  }

  research(familyId: string) {
    return this.http.get<Research>(`/api/families/${familyId}/research`);
  }

  saveResearch(familyId: string, request: ResearchRequest) {
    return this.http.put<void>(`/api/families/${familyId}/research`, request);
  }
}
