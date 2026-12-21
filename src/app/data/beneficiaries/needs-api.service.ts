import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { FamilyTotals } from '@data/reference/models/master-data.model';
import type {
  ExpenseToNeedLine,
  NeedCategoryNode,
  NeedCategoryRequest,
  NeedCreated,
  NeedDetail,
  NeedDto,
  NeedInput,
  NeedStatus,
  WaitingCounts,
} from './models/need.model';

/**
 * NWF (association_api `Endpoints/NeedEndpoints.cs`, `CaseDataEndpoints.cs`; association_docs needs-workflow 04-api). Health is
 * decided by the server: without `Members.Health` a medical need is simply absent (lists, by-id 404, under an expense line).
 */
@Injectable({ providedIn: 'root' })
export class NeedsApiService {
  private readonly http = inject(HttpClient);

  /** Settings (`Settings.View`): the whole tree, inactive nodes included. */
  tree() {
    return this.http.get<readonly NeedCategoryNode[]>('/api/need-categories/tree');
  }

  /** The picker (`Inventory.Beneficiaries.View`): active nodes only. */
  pickerTree() {
    return this.http.get<readonly NeedCategoryNode[]>('/api/families/lookups/need-tree');
  }

  createCategory(request: NeedCategoryRequest) {
    return this.http.post<{ id: string }>('/api/need-categories', request);
  }

  updateCategory(id: string, request: NeedCategoryRequest) {
    return this.http.put<void>(`/api/need-categories/${id}`, request);
  }

  setCategoryActive(id: string, isActive: boolean) {
    return this.http.post<void>(`/api/need-categories/${id}/active`, { isActive });
  }

  /** `Inventory.Beneficiaries.View`: a family's needs, newest first. */
  familyNeeds(familyId: string, status?: NeedStatus) {
    const params: Record<string, string> = status ? { status } : {};
    return this.http.get<readonly NeedDto[]>(`/api/families/${familyId}/needs`, { params });
  }

  /** `Inventory.Beneficiaries.View`: one need and its documents (404 for a hidden one). */
  need(needId: string) {
    return this.http.get<NeedDetail>(`/api/needs/${needId}`);
  }

  /** `Inventory.Beneficiaries.Update`: a Draft need. */
  create(familyId: string, input: NeedInput) {
    return this.http.post<NeedCreated>(`/api/families/${familyId}/needs`, input);
  }

  /** `Inventory.Beneficiaries.Update`: every field of a Draft; only the notes of a final need. */
  edit(needId: string, input: NeedInput) {
    return this.http.put<void>(`/api/needs/${needId}`, input);
  }

  /** `Inventory.Beneficiaries.Update`: Draft → Cancelled, with a reason. */
  cancel(needId: string, reason: string) {
    return this.http.post<void>(`/api/needs/${needId}/cancel`, { reason });
  }

  /** `Inventory.Beneficiaries.Needs.Delete`: refused with `Need.InUse` (the server's sentence) while something points at it. */
  delete(needId: string) {
    return this.http.delete<void>(`/api/needs/${needId}`);
  }

  uploadDocument(needId: string, form: FormData) {
    return this.http.post<{ id: string }>(`/api/needs/${needId}/documents`, form);
  }

  deleteDocument(needId: string, documentId: string) {
    return this.http.delete<void>(`/api/needs/${needId}/documents/${documentId}`);
  }

  /** D26 `Inventory.Beneficiaries.Update`: 1-50 expense lines → needs, all or nothing (refusals in `extensions.rows`). */
  convertExpenses(familyId: string, lines: readonly ExpenseToNeedLine[]) {
    return this.http.post<readonly NeedCreated[]>(`/api/families/${familyId}/expenses/to-needs`, { lines });
  }

  /** D28: a completed expense line no longer counts in the family's expenses. */
  completeExpense(familyId: string, lineId: string) {
    return this.http.post<FamilyTotals>(`/api/families/${familyId}/expenses/${lineId}/complete`, {});
  }

  reopenExpense(familyId: string, lineId: string) {
    return this.http.post<FamilyTotals>(`/api/families/${familyId}/expenses/${lineId}/reopen`, {});
  }

  waitingCounts() {
    return this.http.get<WaitingCounts>('/api/waiting-list/counts');
  }
}
