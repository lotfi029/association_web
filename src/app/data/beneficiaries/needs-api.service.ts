import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddNeedLineResult,
  Need,
  NeedCategoryNode,
  NeedCategoryRequest,
  NeedLineEdit,
  NeedLineInput,
  NeedLineStatusRequest,
  WaitingCounts,
  WaitingItem,
  WaitingKind,
} from './models/need.model';

/**
 * FC W3 (association_api `Endpoints/NeedEndpoints.cs`). Health is decided by the server: without `Members.Health` the
 * medical root and its needs, lines, documents and waiting lines are simply absent (never requested, never shown).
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

  familyNeeds(familyId: string) {
    return this.http.get<readonly Need[]>(`/api/families/${familyId}/needs`);
  }

  addLine(familyId: string, input: NeedLineInput) {
    return this.http.post<AddNeedLineResult>(`/api/families/${familyId}/need-lines`, input);
  }

  updateLine(lineId: string, edit: NeedLineEdit) {
    return this.http.put<void>(`/api/need-lines/${lineId}`, edit);
  }

  changeLineStatus(lineId: string, request: NeedLineStatusRequest) {
    return this.http.post<void>(`/api/need-lines/${lineId}/status`, request);
  }

  deleteLine(lineId: string) {
    return this.http.delete<void>(`/api/need-lines/${lineId}`);
  }

  updateNeed(needId: string, priority: string, notes: string | null) {
    return this.http.put<void>(`/api/needs/${needId}`, { priority, notes });
  }

  uploadDocument(needId: string, form: FormData) {
    return this.http.post<{ id: string }>(`/api/needs/${needId}/documents`, form);
  }

  deleteDocument(needId: string, documentId: string) {
    return this.http.delete<void>(`/api/needs/${needId}/documents/${documentId}`);
  }

  waiting(kind: WaitingKind, page: number, pageSize: number, searchText: string | null) {
    let params = new HttpParams().set('kind', kind).set('page', page).set('pageSize', pageSize);
    if (searchText) params = params.set('searchText', searchText);
    return this.http.get<readonly WaitingItem[]>('/api/waiting-list', { params, observe: 'response' });
  }

  waitingCounts() {
    return this.http.get<WaitingCounts>('/api/waiting-list/counts');
  }
}
