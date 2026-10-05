import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  LoanAccountLookupItem,
  LoanCenterItem,
  LoanProductItem,
  LoanProductLookupItem,
  LoanProjectItem,
  LoanSettings,
  LoanVillageItem,
  ProductRequest,
} from './models/loan-setup.model';
import { queryParams } from './r2-params';

/**
 * R2W1. Loan setup — `LoanSetupEndpoints.cs:33-142`: centers, villages, projects, funding types (products), settings
 * and the loan lookups. Reads `Finance.Loans.View`; every write `Finance.Loans.Setup`. A locked product (`isLocked`)
 * can't be edited (`409 Loan.ProductLocked`) — copy it to a new type. The officer's account picker is
 * `/loans/lookups/accounts` (the loan-fund accounts in its FundAccess), never `/api/finance/accounts` (403 for it).
 */
@Injectable({ providedIn: 'root' })
export class LoanSetupApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/finance/loans';

  centers(includeInactive = true) {
    return this.http.get<readonly LoanCenterItem[]>(`${this.base}/centers`, { params: queryParams({ includeInactive }) });
  }
  createCenter(nameAr: string) {
    return this.http.post<{ id: string }>(`${this.base}/centers`, { nameAr });
  }
  updateCenter(id: string, nameAr: string) {
    return this.http.put<void>(`${this.base}/centers/${id}`, { nameAr });
  }
  setCenterActive(id: string, isActive: boolean) {
    return this.http.post<void>(`${this.base}/centers/${id}/status`, { isActive });
  }

  villages(centerId: string | null, includeInactive = true) {
    return this.http.get<readonly LoanVillageItem[]>(`${this.base}/villages`, { params: queryParams({ centerId, includeInactive }) });
  }
  createVillage(centerId: string, nameAr: string) {
    return this.http.post<{ id: string }>(`${this.base}/villages`, { centerId, nameAr });
  }
  updateVillage(id: string, centerId: string, nameAr: string) {
    return this.http.put<void>(`${this.base}/villages/${id}`, { centerId, nameAr });
  }
  setVillageActive(id: string, isActive: boolean) {
    return this.http.post<void>(`${this.base}/villages/${id}/status`, { isActive });
  }

  projects(includeInactive = true) {
    return this.http.get<readonly LoanProjectItem[]>(`${this.base}/projects`, { params: queryParams({ includeInactive }) });
  }
  createProject(nameAr: string) {
    return this.http.post<{ id: string }>(`${this.base}/projects`, { nameAr });
  }
  updateProject(id: string, nameAr: string) {
    return this.http.put<void>(`${this.base}/projects/${id}`, { nameAr });
  }
  setProjectActive(id: string, isActive: boolean) {
    return this.http.post<void>(`${this.base}/projects/${id}/status`, { isActive });
  }

  products(includeInactive = true) {
    return this.http.get<readonly LoanProductItem[]>(`${this.base}/products`, { params: queryParams({ includeInactive }) });
  }
  product(id: string) {
    return this.http.get<LoanProductItem>(`${this.base}/products/${id}`);
  }
  createProduct(request: ProductRequest) {
    return this.http.post<{ id: string }>(`${this.base}/products`, request);
  }
  updateProduct(id: string, request: ProductRequest) {
    return this.http.put<void>(`${this.base}/products/${id}`, request);
  }
  setProductActive(id: string, isActive: boolean) {
    return this.http.post<void>(`${this.base}/products/${id}/status`, { isActive });
  }

  settings() {
    return this.http.get<LoanSettings>(`${this.base}/settings`);
  }
  updateSettings(settings: LoanSettings) {
    return this.http.put<void>(`${this.base}/settings`, settings);
  }

  /** The loan-fund accounts the caller may use (FundAccess). */
  accountLookup() {
    return this.http.get<readonly LoanAccountLookupItem[]>(`${this.base}/lookups/accounts`);
  }
  centerLookup() {
    return this.http.get<readonly LoanCenterItem[]>(`${this.base}/lookups/centers`);
  }
  villageLookup(centerId: string | null) {
    return this.http.get<readonly LoanVillageItem[]>(`${this.base}/lookups/villages`, { params: queryParams({ centerId }) });
  }
  projectLookup() {
    return this.http.get<readonly LoanProjectItem[]>(`${this.base}/lookups/projects`);
  }
  productLookup() {
    return this.http.get<readonly LoanProductLookupItem[]>(`${this.base}/lookups/products`);
  }
}
