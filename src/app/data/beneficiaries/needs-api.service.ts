import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { FamilyTotals } from '@data/reference/models/master-data.model';
import type {
  ExpenseToNeedLine,
  NeedCategoryNode,
  NeedCategoryRequest,
  NeedCreated,
  NeedDefaults,
  NeedDetail,
  NeedDto,
  NeedFacets,
  NeedBoardFilter,
  NeedInput,
  NeedKind,
  NeedUndoResult,
  NeedItemStock,
  NeedPressChoices,
  NeedPressKind,
  NeedPressPreview,
  NeedPressResult,
  NeedStatus,
  WaitingCounts,
} from './models/need.model';

/**
 * NWF (association_api `Endpoints/NeedEndpoints.cs`, `CaseDataEndpoints.cs`; association_docs needs-workflow 04-api). Health is
 * decided by the server: without `Members.Health` a medical need is simply absent (lists, by-id 404, under an expense line).
 */
const undoRoute = (kind: NeedKind): string => (kind === 'Finance' ? '/api/finance/expenses/undo-need' : '/api/inventory/stock-issues/undo-need');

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

  /** `Inventory.Beneficiaries.View`: the default warehouse, account and expense category of a new need. */
  defaults() {
    return this.http.get<NeedDefaults>('/api/needs/defaults');
  }

  /** `Inventory.Beneficiaries.View` or `Inventory.Stock.View`: the free stock of items, per warehouse. */
  stock(itemIds: readonly string[]) {
    return this.http.get<readonly NeedItemStock[]>('/api/inventory/needs/supply', { params: { itemIds: [...itemIds] } });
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

  /** N4 `Inventory.Beneficiaries.View`: the needs page (Priority → created → id), `X-Total-Count`; page 0-based. */
  board(filter: NeedBoardFilter, page: number, pageSize: number) {
    return this.http.get<readonly NeedDto[]>('/api/needs', { params: { ...boardParams(filter), page, pageSize }, observe: 'response' });
  }

  /** N4 `Inventory.Beneficiaries.View`: the board's tiles (the list's own filters, less status and tag). */
  facets(filter: NeedBoardFilter) {
    return this.http.get<NeedFacets>('/api/needs/facets', { params: boardParams(filter) });
  }

  /** N2/N3 one-press documents (1-200 ids): «تنفيذ» issue (`StockEntries.Create`), lending (`Lending.Manage`), «شراء»
   *  (`PurchaseOrders.Manage`), «تنفيذ» money (`Finance.Transactions.Create`) - each also needs `Inventory.Beneficiaries.View`. */
  press(kind: NeedPressKind, needIds: readonly string[], choices: NeedPressChoices = {}) {
    return this.http.post<NeedPressResult>(PRESS_ROUTES[kind], { needIds, ...choices });
  }

  /** What `press` would make with the same ids and choices; writes nothing. */
  preview(kind: NeedPressKind, needIds: readonly string[], choices: NeedPressChoices = {}) {
    return this.http.post<NeedPressPreview>(`${PRESS_ROUTES[kind]}/preview`, { needIds, ...choices });
  }

  /** «عكس»: reverses the need's finished documents and every need they serve, all or nothing (`StockEntries.Cancel`, or
   *  `Transactions.Reverse` for a money need). */
  undo(kind: NeedKind, needId: string, reason: string) {
    return this.http.post<NeedUndoResult>(undoRoute(kind), { needId, reason });
  }

  /** What `undo` would reverse; writes nothing. */
  undoPreview(kind: NeedKind, needId: string) {
    return this.http.post<NeedUndoResult>(`${undoRoute(kind)}/preview`, { needId });
  }

  waitingCounts() {
    return this.http.get<WaitingCounts>('/api/waiting-list/counts');
  }
}

export const PRESS_ROUTES: Readonly<Record<NeedPressKind, string>> = {
  issue: '/api/inventory/stock-issues/from-needs',
  lend: '/api/inventory/lendings/from-needs',
  buy: '/api/inventory/purchase-orders/from-needs',
  spend: '/api/finance/expenses/from-needs',
};

/** The board's query string (empty values left out). */
export function boardParams(filter: NeedBoardFilter): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(filter)) if (v !== null && v !== undefined && v !== '') out[k] = String(v);
  return out;
}
