import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { downloadFile } from '@core/http/download';
import type {
  AssetCategoryItem,
  AssetCategoryRequest,
  AssetDetail,
  AssetDisposalResult,
  AssetFilters,
  AssetHistoryItem,
  AssetRegister,
  CreateAssetCommand,
  DepreciationRunResult,
  DisposeRequest,
  UpdateAssetRequest,
} from './models/asset.model';
import { queryParams } from './r2-params';

/**
 * R2W1. `/api/finance/assets` — `AssetEndpoints.cs:26-87`. Reads `Finance.Assets.View` (CSV + Reports.Export); create,
 * update, delete, categories writes `…Manage`; dispose, restore `…Dispose`; run / undo the monthly depreciation
 * `…Depreciate`. Fund-scoped (`fundId` = the header fund). Only completed months run (`Asset.MonthNotClosed`).
 * BR-007: the web never completes a delete in a proof (the asset delete and the run undo are refusal-tested only).
 */
@Injectable({ providedIn: 'root' })
export class AssetsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/finance/assets';

  categories(includeInactive = true) {
    return this.http.get<readonly AssetCategoryItem[]>(`${this.base}/categories`, { params: queryParams({ includeInactive }) });
  }
  createCategory(request: AssetCategoryRequest) {
    return this.http.post<{ id: string }>(`${this.base}/categories`, request);
  }
  updateCategory(id: string, request: AssetCategoryRequest) {
    return this.http.put<void>(`${this.base}/categories/${id}`, request);
  }
  setCategoryActive(id: string, isActive: boolean) {
    return this.http.post<void>(`${this.base}/categories/${id}/status`, { isActive });
  }

  register(filters: AssetFilters) {
    return this.http.get<AssetRegister>(this.base, { params: queryParams(filters), observe: 'response' });
  }
  exportCsv(filters: AssetFilters): Promise<void> {
    return downloadFile(this.http, this.base, { params: queryParams({ ...filters, page: null, pageSize: null, format: 'csv' }), fallbackName: 'assets.csv' });
  }
  get(id: string) {
    return this.http.get<AssetDetail>(`${this.base}/${id}`);
  }
  history(id: string) {
    return this.http.get<readonly AssetHistoryItem[]>(`${this.base}/${id}/history`);
  }
  create(command: CreateAssetCommand) {
    return this.http.post<{ id: string }>(this.base, command);
  }
  update(id: string, request: UpdateAssetRequest) {
    return this.http.put<void>(`${this.base}/${id}`, request);
  }
  remove(id: string) {
    return this.http.delete<void>(`${this.base}/${id}`);
  }
  dispose(id: string, request: DisposeRequest) {
    return this.http.post<AssetDisposalResult>(`${this.base}/${id}/dispose`, request);
  }
  restore(id: string) {
    return this.http.post<void>(`${this.base}/${id}/restore`, {});
  }
  runDepreciation(year: number, month: number) {
    return this.http.post<DepreciationRunResult>(`${this.base}/depreciation`, { year, month });
  }
  undoDepreciation(year: number, month: number) {
    return this.http.delete<{ deleted: number }>(`${this.base}/depreciation/${year}/${month}`);
  }
}
