import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AllocationPreview,
  AllocationPreviewQuery,
  AvailableStockRow,
  CreateStockEntryRequest,
  FamilyIssueHistoryItem,
  ReceiveStockEntryRequest,
  StockEntryAttachmentKind,
  StockEntryCreated,
  StockEntryDetail,
  StockEntryFilters,
  StockEntryPage,
  StockSourceItem,
  UpdateStockEntryRequest,
} from './models/stock-entry.model';

const BASE = '/api/inventory/stock-entries';

/** Drops empty values — the API reads an absent parameter as "no filter". */
function params(
  source: Readonly<Record<string, string | number | null | undefined>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(source))
    if (value !== null && value !== undefined && value !== '') out[key] = String(value);
  return out;
}

/**
 * INV2-S7. `/api/inventory/stock-entries` — read verbatim from `Inventory.Contracts/StockEntries/StockEntryContracts.cs`
 * and `Inventory.Infrastructure/Endpoints/StockEntryEndpoints.cs` (INV2 plan §2.7). Every write route also admits
 * `Kitchen.Store.Operate` (the handler narrows it to the kitchen side of a kitchen store); reads admit
 * `Kitchen.Store.View`. Warehouse scope narrows every read server side. The detail's `allowedActions` decides the
 * buttons, never a guess from the status.
 */
@Injectable({ providedIn: 'root' })
export class StockEntriesApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.StockEntries.View` or `Kitchen.Store.View`. 1-based `page`, `pageSize` ≤ 200. */
  list(filters: StockEntryFilters = {}) {
    return this.http.get<StockEntryPage>(BASE, { params: params({ ...filters }) });
  }

  /** `Inventory.StockEntries.View` or `Kitchen.Store.View`. */
  get(id: string) {
    return this.http.get<StockEntryDetail>(`${BASE}/${id}`);
  }

  /** `Inventory.StockEntries.Create` (+ `.Submit` when `submit`) or `Kitchen.Store.Operate`. 201. */
  create(request: CreateStockEntryRequest) {
    return this.http.post<StockEntryCreated>(BASE, request);
  }

  /** `Inventory.StockEntries.Create` or `Kitchen.Store.Operate`. Draft only. 204. */
  update(id: string, request: UpdateStockEntryRequest) {
    return this.http.put<void>(`${BASE}/${id}`, request);
  }

  /** `Inventory.StockEntries.Create` or `Kitchen.Store.Operate`. Discards a Draft (a soft delete). 204. */
  delete(id: string) {
    return this.http.delete<void>(`${BASE}/${id}`);
  }

  /** `Inventory.StockEntries.Submit` or `Kitchen.Store.Operate`. */
  submit(id: string) {
    return this.http.post<StockEntryCreated>(`${BASE}/${id}/submit`, {});
  }

  /** `Inventory.StockEntries.Receive` or `Kitchen.Store.Operate`. An InTransit transfer or a Draft kitchen return. */
  receive(id: string, request: ReceiveStockEntryRequest) {
    return this.http.post<void>(`${BASE}/${id}/receive`, request);
  }

  /** `Inventory.StockEntries.Cancel` or `Kitchen.Store.Operate`. Submitted / InTransit; reason required. */
  cancel(id: string, reason: string) {
    return this.http.post<void>(`${BASE}/${id}/cancel`, { reason });
  }

  /** `Inventory.StockEntries.Create` or `Kitchen.Store.Operate`. A Cancelled entry → a new Draft copy. */
  amend(id: string) {
    return this.http.post<StockEntryCreated>(`${BASE}/${id}/amend`, {});
  }

  /** `Inventory.StockEntries.Attach` or `Kitchen.Store.Operate`. Multipart `file` + form field `kind`. */
  uploadAttachment(id: string, file: File, kind: StockEntryAttachmentKind) {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('kind', kind);
    return this.http.post<{ id: string }>(`${BASE}/${id}/attachments`, form);
  }

  /** `Inventory.StockEntries.Attach` or `Kitchen.Store.Operate`. */
  removeAttachment(id: string, attachmentId: string) {
    return this.http.delete<void>(`${BASE}/${id}/attachments/${attachmentId}`);
  }

  /** `Inventory.StockEntries.View` or `Kitchen.Store.View`. An authenticated blob. */
  downloadAttachment(id: string, attachmentId: string) {
    return this.http.get(`${BASE}/${id}/attachments/${attachmentId}/download`, {
      responseType: 'blob',
    });
  }

  /** `Inventory.StockEntries.View` or `Kitchen.Store.View`. The FEFO rows a quantity would draw now. */
  allocationPreview(query: AllocationPreviewQuery) {
    return this.http.get<AllocationPreview>(`${BASE}/allocation-preview`, {
      params: params({ ...query }),
    });
  }

  /** `Inventory.StockEntries.View`. The Family issue's stock sources (a kitchen store → 400). */
  sources(warehouseId: string) {
    return this.http.get<readonly StockSourceItem[]>(`${BASE}/sources`, {
      params: { warehouseId },
    });
  }

  /** `Inventory.StockEntries.View`. Batch rows a source allows, FEFO-ordered (the explicit-batch options). */
  availableStock(query: {
    readonly warehouseId: string;
    readonly source?: string | null;
    readonly supplierId?: string | null;
    readonly productId?: string | null;
  }) {
    return this.http.get<readonly AvailableStockRow[]>(`${BASE}/available-stock`, {
      params: params({ ...query }),
    });
  }

  /** `Inventory.StockEntries.View`. A family's org-wide Family issue history (optional page/pageSize). */
  byFamily(familyId: string, page?: number, pageSize?: number) {
    return this.http.get<readonly FamilyIssueHistoryItem[]>(`${BASE}/by-family/${familyId}`, {
      params: params({ page, pageSize }),
    });
  }
}
