import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { totalCount } from '@util/server-paging';
import { map, type Observable } from 'rxjs';
import type { FamilyAidItem } from './models/family-aid.model';
import type { BeneficiaryListQuery, BeneficiarySummary, CreateBeneficiaryCommand, FamilyStatusRequest, UpdateBeneficiaryRequest } from './models/beneficiary.model';

/** FAM-W1: the list's query string — only the filters that are set (a `false` boolean filter is "any", never sent). */
export function beneficiaryListParams(q: BeneficiaryListQuery): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = { includeInactive: q.includeInactive ?? false };
  if (q.searchText?.trim()) params['searchText'] = q.searchText.trim();
  if (q.caseTypeId) params['caseTypeId'] = q.caseTypeId;
  if (q.priorityId) params['priorityId'] = q.priorityId;
  if (q.sort) params['sort'] = q.sort;
  if (q.incomeStatusId) params['incomeStatusId'] = q.incomeStatusId;
  if (q.hasOrphans) params['hasOrphans'] = true;
  if (q.hasDisabledMember) params['hasDisabledMember'] = true;
  if (q.educationStatusId) params['educationStatusId'] = q.educationStatusId;
  if (q.mergedIntoId) params['mergedIntoId'] = q.mergedIntoId;
  if (q.status) params['status'] = q.status;
  if (q.missingIdentity !== undefined) params['missingIdentity'] = q.missingIdentity;
  if (q.governorateId) params['governorateId'] = q.governorateId;
  if (q.needRootId) params['needRootId'] = q.needRootId;
  if (q.hasOpenNeeds) params['hasOpenNeeds'] = true;
  if (q.hasWaitingLines) params['hasWaitingLines'] = true;
  if (q.researcherOpinion) params['researcherOpinion'] = q.researcherOpinion;
  if (q.centerId) params['centerId'] = q.centerId;
  if (q.villageId) params['villageId'] = q.villageId;
  if (q.noStandardAddress) params['noStandardAddress'] = true;
  if (q.netIncomeMin != null) params['netIncomeMin'] = q.netIncomeMin;
  if (q.netIncomeMax != null) params['netIncomeMax'] = q.netIncomeMax;
  if (q.incomePerCapitaMin != null) params['incomePerCapitaMin'] = q.incomePerCapitaMin;
  if (q.incomePerCapitaMax != null) params['incomePerCapitaMax'] = q.incomePerCapitaMax;
  if (q.needCategoryId) params['needCategoryId'] = q.needCategoryId;
  if (q.hasOpenMarriageNeed) params['hasOpenMarriageNeed'] = true;
  if (q.page != null) params['page'] = q.page;
  if (q.pageSize != null) params['pageSize'] = q.pageSize;
  return params;
}

/**
 * M2. `/api/families` — read verbatim from
 * `Beneficiaries.Contracts/Beneficiaries/BeneficiaryContracts.cs` and
 * `Beneficiaries.Infrastructure/Endpoints/BeneficiaryEndpoints.cs`.
 */
/** RD2-R1: `GET /api/families/facets` - the filtered total and, per group, value → count. */
export interface FamilyFacets {
  readonly total: number;
  readonly facets: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

@Injectable({ providedIn: 'root' })
export class BeneficiariesApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Beneficiaries.View`. */
  list(includeInactive = false, searchText?: string) {
    const params: Record<string, string | boolean> = { includeInactive };
    if (searchText) params['searchText'] = searchText;
    return this.http.get<readonly BeneficiarySummary[]>('/api/families', { params });
  }

  /** FAM-W1: one page of the list (`page` 0-based) and the filtered total from `X-Total-Count`. */
  page(query: BeneficiaryListQuery): Observable<{ items: readonly BeneficiarySummary[]; totalCount: number }> {
    return this.http
      .get<readonly BeneficiarySummary[]>('/api/families', { params: beneficiaryListParams(query), observe: 'response' })
      .pipe(map((res) => ({ items: res.body ?? [], totalCount: totalCount(res.headers, res.body?.length ?? 0) })));
  }

  /** RD2 (A2, M3): one page with raw params (the facet groups as comma lists) and its total. */
  pageWith(params: Readonly<Record<string, string | number | boolean>>): Observable<{ items: readonly BeneficiarySummary[]; totalCount: number }> {
    return this.http
      .get<readonly BeneficiarySummary[]>('/api/families', { params: { ...params }, observe: 'response' })
      .pipe(map((res) => ({ items: res.body ?? [], totalCount: totalCount(res.headers, res.body?.length ?? 0) })));
  }

  /** RD2-R1 (P2, M3): the facet counts for EXACTLY the list's query (the same binder on the API) - each group counted
   * with every other filter applied. Without `Members.Health` the needs/income groups leave out medical rows (M4). */
  facets(params: Readonly<Record<string, string | number | boolean>>): Observable<FamilyFacets> {
    return this.http.get<FamilyFacets>('/api/families/facets', { params: { ...params } });
  }

  /** `Inventory.Beneficiaries.View`. */
  get(id: string) {
    return this.http.get<BeneficiarySummary>(`/api/families/${id}`);
  }

  /** `Inventory.Beneficiaries.View`: everything given to the family, newest first (`page` 0-based) and its total. */
  aid(id: string, page: number, pageSize: number): Observable<{ items: readonly FamilyAidItem[]; totalCount: number }> {
    return this.http
      .get<readonly FamilyAidItem[]>(`/api/families/${id}/aid`, { params: { page, pageSize }, observe: 'response' })
      .pipe(map((res) => ({ items: res.body ?? [], totalCount: totalCount(res.headers, res.body?.length ?? 0) })));
  }

  /** `Inventory.Beneficiaries.Create`. */
  create(command: CreateBeneficiaryCommand) {
    return this.http.post<{ id: string }>('/api/families', command);
  }

  /** `Inventory.Beneficiaries.Update`. */
  update(id: string, request: UpdateBeneficiaryRequest) {
    return this.http.put<void>(`/api/families/${id}`, request);
  }

  /** FC A1 (rule 12) — `Inventory.Beneficiaries.ChangeStatus`: Active · Waiting · Suspended · Inactive, a reason for all
   * but Active. */
  setStatus(id: string, request: FamilyStatusRequest) {
    return this.http.post<void>(`/api/families/${id}/status`, request);
  }

  /** `Inventory.Beneficiaries.ChangeStatus`. */
  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/families/${id}/active`, { isActive });
  }

  /** BS-A4 — `Inventory.Beneficiaries.Delete` (Admin only), BR-007 exception #1: an INACTIVE beneficiary nothing links to
   * is deleted with its case-type links and attachments (204). 409 `Beneficiary.Active` while active; 409
   * `Beneficiary.InUse` with the usage list (its `detail` and a top-level `usages` array, see `beneficiaryUsages`). */
  delete(id: string) {
    return this.http.delete<void>(`/api/families/${id}`);
  }
}
