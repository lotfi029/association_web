import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { downloadFile } from '@core/http/download';
import { pageThrough } from '@util/page-through';
import { totalCount } from '@util/server-paging';
import { Observable, finalize, firstValueFrom, map, shareReplay } from 'rxjs';
import type {
  CreateProductionExtraCommand,
  ExtraListFilters,
  ExtrasBadge,
  ExtrasReportFilters,
  ExtrasReportPage,
  PreviewProductionExtraRequest,
  ProductionExtraCreated,
  ProductionExtraDetail,
  ProductionExtraPreview,
  ProductionExtraSummary,
  ProductionMealItem,
} from './models/production-extra.model';

/**
 * KXW-0 (FR-017). `Kitchen.Infrastructure/Endpoints/ProductionExtraEndpoints.cs` and `ReportEndpoints.cs` at API `f646be4`.
 * Route permission (403) → kitchen scope (404; an approver's is org-wide) → state (409). Every caller gates its button
 * on the same permission as the call (R2).
 *
 * The list pages only when `page` is sent: **0-based**, `pageSize` ≤ 500, the total in `X-Total-Count` (KXW-0 proof).
 */
@Injectable({ providedIn: 'root' })
export class ProductionExtrasApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/kitchen/extras';
  /** W-D7/W5: the two nav badges share one `/badge` read per refresh burst (both keys are invalidated together). */
  private badgeInFlight: Observable<ExtrasBadge> | null = null;

  /** `Kitchen.Extras.Create`. The split, value, per-meal impact and whether it needs approval — writes nothing. */
  preview(request: PreviewProductionExtraRequest) {
    return this.http.post<ProductionExtraPreview>(`${this.base}/preview`, request);
  }

  /** `Kitchen.Extras.Create`. 201 `{ id, number, status }` — Approved at once when within the limits. */
  create(command: CreateProductionExtraCommand) {
    return this.http.post<ProductionExtraCreated>(this.base, command);
  }

  /** `Kitchen.Extras.View`. One page (0-based) with its `X-Total-Count`. */
  page(filters: ExtraListFilters, page: number, pageSize: number): Observable<{ items: readonly ProductionExtraSummary[]; totalCount: number }> {
    return this.http
      .get<readonly ProductionExtraSummary[]>(this.base, { params: queryParams({ ...filters, page, pageSize }), observe: 'response' })
      .pipe(map((res) => ({ items: res.body ?? [], totalCount: totalCount(res.headers, res.body?.length ?? 0) })));
  }

  /** `Kitchen.Extras.View`. Every row (an order's or a plan's extras), paged through at the verified base 0. */
  async listAll(filters: ExtraListFilters): Promise<ProductionExtraSummary[]> {
    const { items } = await pageThrough((page, size) => firstValueFrom(this.page(filters, page, size)), { firstPage: 0 });
    return items;
  }

  /** `Kitchen.Extras.View`. */
  get(id: string) {
    return this.http.get<ProductionExtraDetail>(`${this.base}/${id}`);
  }

  /** `Kitchen.Extras.View`: `pendingApproval` (an approver's, own requests left out) and `needsAction` (kitchen-scoped). */
  badge(): Observable<ExtrasBadge> {
    this.badgeInFlight ??= this.http.get<ExtrasBadge>(`${this.base}/badge`).pipe(
      finalize(() => (this.badgeInFlight = null)),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    return this.badgeInFlight;
  }

  /** `Kitchen.Extras.Approve`. Note ≤ 500. */
  approve(id: string, note: string | null, storeWarehouseId?: string | null) {
    return this.http.put<ProductionExtraCreated>(`${this.base}/${id}/approve`, { note, storeWarehouseId: storeWarehouseId ?? null });
  }

  /** `Kitchen.Extras.Approve`. The note is required. */
  reject(id: string, note: string) {
    return this.http.put<void>(`${this.base}/${id}/reject`, { note });
  }

  /** `Kitchen.Extras.Cancel`. PendingApproval or Approved. */
  cancel(id: string, reason: string) {
    return this.http.put<void>(`${this.base}/${id}/cancel`, { reason });
  }

  /** `Kitchen.Extras.Cancel`. Approved, order open; 409 `Extra.ReduceInvalid` carries Args `[minimum, maximum]`. */
  reduce(id: string, quantity: number, note: string) {
    return this.http.put<void>(`${this.base}/${id}/reduce`, { quantity, note });
  }

  /** `Kitchen.Extras.View`. The open orders of a plan, or the one order — the meals of the current production. */
  productionMeals(by: { readonly planId: string } | { readonly productionOrderId: string }) {
    return this.http.get<readonly ProductionMealItem[]>('/api/kitchen/lookups/production-meals', { params: { ...by } });
  }

  /** `Kitchen.Reports.View`. 0-based `page`. */
  report(filters: ExtrasReportFilters, page: number, pageSize: number) {
    return this.http.get<ExtrasReportPage>('/api/kitchen-reports/extras', { params: queryParams({ ...filters, page, pageSize }) });
  }

  /** `Kitchen.Reports.Export` (403 without it — gate the button). */
  exportCsv(filters: ExtrasReportFilters): Promise<void> {
    return downloadFile(this.http, '/api/kitchen-reports/extras', {
      params: queryParams({ ...filters, format: 'csv', export: true }),
      fallbackName: 'extras.csv',
    });
  }
}

/** A query string from a filter object — `null`, `undefined` and `''` are left out. */
function queryParams(filters: object): HttpParams {
  let params = new HttpParams();
  for (const [key, raw] of Object.entries(filters) as [string, unknown][]) {
    if (raw === null || raw === undefined || raw === '') continue;
    params = params.set(key, String(raw));
  }
  return params;
}
