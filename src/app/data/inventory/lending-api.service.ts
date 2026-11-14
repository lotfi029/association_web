import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { totalCount } from '@util/server-paging';
import type {
  CreateLendingCommand,
  FamilyLendingEvent,
  FamilyLendingItem,
  FamilyLendingSummary,
  FamilyPledge,
  LendableUnitDetail,
  LendableUnitSummary,
  LendingCreated,
  LendingDashboard,
  LendingDetail,
  LendingItemEvent,
  LendingItemOverview,
  LendingPeriodDefault,
  LendingReconcileRow,
  LendingReturnCreated,
  LendingSummary,
  LendingTimelineItem,
  NeedLineLendingLink,
  ProductLendingHistoryRow,
  RetirementDetail,
  RetirementSummary,
  ReturnLineInput,
  SupplierLendingUnits,
  UnitEventItem,
  UnitFacets,
} from './models/lending.model';

export interface Page<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
}

type Params = Readonly<Record<string, string | number | boolean | null | undefined>>;

function toParams(p: Params): HttpParams {
  let params = new HttpParams();
  for (const [k, v] of Object.entries(p))
    if (v !== null && v !== undefined && v !== '') params = params.set(k, String(v));
  return params;
}

/**
 * LR (lending & retirement): `/api/inventory/lendable-units|lendings|lending-returns|retirement-requests` and the
 * beneficiary reads under `/api/families/{id}/lendings`. Lists page 0-based with `X-Total-Count` (≤ 200 a page).
 * Gates: reads `Inventory.Lending.View`; writes `Inventory.Lending.Manage`; retirement its own pair; the household reads
 * `Inventory.Beneficiaries.View` (the CSV `Inventory.Beneficiaries.Export`).
 */
@Injectable({ providedIn: 'root' })
export class LendingApiService {
  private readonly http = inject(HttpClient);

  private page<T>(url: string, p: Params): Observable<Page<T>> {
    return this.http
      .get<T[]>(url, { params: toParams(p), observe: 'response' })
      .pipe(
        map((res: HttpResponse<T[]>) => ({
          items: res.body ?? [],
          totalCount: totalCount(res.headers, (res.body ?? []).length),
        })),
      );
  }

  // ─── units ───
  units(p: Params): Observable<Page<LendableUnitSummary>> {
    return this.page('/api/inventory/lendable-units', p);
  }
  unitFacets(p: Params): Observable<UnitFacets> {
    return this.http.get<UnitFacets>('/api/inventory/lendable-units/facets', {
      params: toParams(p),
    });
  }
  unit(id: string): Observable<LendableUnitDetail> {
    return this.http.get<LendableUnitDetail>(`/api/inventory/lendable-units/${id}`);
  }
  unitHistory(id: string): Observable<Page<UnitEventItem>> {
    return this.page(`/api/inventory/lendable-units/${id}/history`, { page: 0, pageSize: 200 });
  }
  registerUnits(body: {
    productId: string;
    warehouseId: string;
    count: number;
    condition: string;
    serialNumbers: readonly string[] | null;
    notes: string | null;
    acquiredOn?: string | null;
    /** INV3: the OB rate (default 0). */
    unitValue?: number | null;
  }): Observable<{ ids: string[] }> {
    return this.http.post<{ ids: string[] }>('/api/inventory/lendable-units/register', body);
  }
  setMaintenance(id: string, underMaintenance: boolean, note: string): Observable<void> {
    return this.http.put<void>(`/api/inventory/lendable-units/${id}/maintenance`, {
      underMaintenance,
      note,
    });
  }
  /** LR-FIX-1 «عُثر عليه»: a device retired as lost comes back to a warehouse (Retirement.Approve). */
  markFound(
    id: string,
    body: { warehouseId: string; condition: string; note: string },
  ): Observable<void> {
    return this.http.post<void>(`/api/inventory/lendable-units/${id}/found`, body);
  }
  setCondition(id: string, condition: string, note: string): Observable<void> {
    return this.http.put<void>(`/api/inventory/lendable-units/${id}/condition`, {
      condition,
      note,
    });
  }
  // ─── INV3: the lending item page (`/items/{id}/lending/*`, Lending.View) and the D18 check ───
  itemOverview(itemId: string): Observable<LendingItemOverview> {
    return this.http.get<LendingItemOverview>(`/api/inventory/items/${itemId}/lending/overview`);
  }
  itemUnits(itemId: string, p: Params): Observable<Page<LendableUnitSummary>> {
    return this.page(`/api/inventory/items/${itemId}/lending/units`, p);
  }
  itemLendings(itemId: string, p: Params): Observable<Page<LendingSummary>> {
    return this.page(`/api/inventory/items/${itemId}/lending/lendings`, p);
  }
  itemEvents(itemId: string, p: Params): Observable<Page<LendingItemEvent>> {
    return this.page(`/api/inventory/items/${itemId}/lending/events`, p);
  }
  itemHistory(itemId: string, p: Params): Observable<Page<ProductLendingHistoryRow>> {
    return this.page(`/api/inventory/items/${itemId}/lending/history`, p);
  }
  /** D18 (`Stock.ViewAllWarehouses`): empty while every lending item's balance equals its in-warehouse units. */
  reconcile(): Observable<readonly LendingReconcileRow[]> {
    return this.http.get<readonly LendingReconcileRow[]>('/api/inventory/lending/reconcile');
  }

  // ─── lendings ───
  lendings(p: Params): Observable<Page<LendingSummary>> {
    return this.page('/api/inventory/lendings', p);
  }
  lending(id: string): Observable<LendingDetail> {
    return this.http.get<LendingDetail>(`/api/inventory/lendings/${id}`);
  }
  timeline(id: string): Observable<readonly LendingTimelineItem[]> {
    return this.http.get<readonly LendingTimelineItem[]>(`/api/inventory/lendings/${id}/timeline`);
  }
  periodDefault(productIds: readonly string[]): Observable<LendingPeriodDefault> {
    return this.http.get<LendingPeriodDefault>('/api/inventory/lendings/period-default', {
      params: toParams({ productIds: productIds.join(',') }),
    });
  }
  dashboard(p: Params): Observable<LendingDashboard> {
    return this.http.get<LendingDashboard>('/api/inventory/lendings/dashboard', {
      params: toParams(p),
    });
  }
  supplierUnits(supplierId: string): Observable<SupplierLendingUnits> {
    return this.http.get<SupplierLendingUnits>(
      `/api/inventory/lendings/suppliers/${supplierId}/units`,
    );
  }
  create(cmd: CreateLendingCommand): Observable<LendingCreated> {
    return this.http.post<LendingCreated>('/api/inventory/lendings', cmd);
  }
  cancel(id: string, reason: string): Observable<void> {
    return this.http.put<void>(`/api/inventory/lendings/${id}/cancel`, { reason });
  }
  handOver(id: string, lentOn: string | null): Observable<void> {
    return this.http.put<void>(`/api/inventory/lendings/${id}/handover`, { lentOn });
  }
  changePeriod(
    id: string,
    changeType: string,
    newDate: string | null,
    reason: string,
  ): Observable<void> {
    return this.http.put<void>(`/api/inventory/lendings/${id}/period`, {
      changeType,
      newDate,
      reason,
    });
  }
  /** LR-FIX-1 «قرض قائم»: units created directly on loan, no stock movement (manager only). */
  createOpeningLending(body: {
    familyId: string;
    beneficiaryId: string | null;
    needLineId: string | null;
    warehouseId: string;
    productId: string;
    supplierId: string | null;
    count: number;
    serialNumbers: readonly string[] | null;
    condition: string;
    unitValue: number | null;
    purpose: string;
    periodType: string;
    lentOn: string;
    expectedReturnDate: string | null;
    receiverName: string;
    receiverNationalId: string | null;
    receiverPhone: string | null;
    notes: string | null;
  }): Observable<{ id: string; number: string; warnings: readonly string[] }> {
    return this.http.post<{ id: string; number: string; warnings: readonly string[] }>(
      '/api/inventory/lendings/opening',
      body,
    );
  }
  /** Photos or minutes of a retirement request (plan §5). */
  uploadRetirementFile(
    id: string,
    file: File,
    kind: 'Photo' | 'Minutes',
  ): Observable<{ id: string }> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<{ id: string }>(
      `/api/inventory/retirement-requests/${id}/attachments`,
      form,
      { params: toParams({ kind }) },
    );
  }
  uploadPledge(id: string, file: File): Observable<{ id: string }> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<{ id: string }>(`/api/inventory/lendings/${id}/attachments`, form, {
      params: toParams({ kind: 'Pledge' }),
    });
  }
  recordReturn(
    id: string,
    body: {
      returnedOn: string;
      returnedByName: string;
      warehouseId: string;
      notes: string | null;
      lines: readonly ReturnLineInput[];
    },
  ): Observable<LendingReturnCreated> {
    return this.http.post<LendingReturnCreated>(`/api/inventory/lendings/${id}/returns`, body);
  }
  file(url: string): Observable<Blob> {
    return this.http.get(url, { responseType: 'blob' });
  }

  // ─── retirement ───
  retirements(p: Params): Observable<Page<RetirementSummary>> {
    return this.page('/api/inventory/retirement-requests', p);
  }
  retirement(id: string): Observable<RetirementDetail> {
    return this.http.get<RetirementDetail>(`/api/inventory/retirement-requests/${id}`);
  }
  requestRetirement(body: {
    warehouseId: string;
    reason: string;
    details: string | null;
    disposalMethod: string | null;
    unitIds: readonly string[];
    lines: readonly { productId: string; quantity: number }[];
  }): Observable<{ id: string }> {
    return this.http.post<{ id: string }>('/api/inventory/retirement-requests', body);
  }
  approveRetirement(
    id: string,
    note: string | null,
    disposalMethod: string | null,
  ): Observable<void> {
    return this.http.put<void>(`/api/inventory/retirement-requests/${id}/approve`, {
      note,
      disposalMethod,
    });
  }
  rejectRetirement(id: string, note: string): Observable<void> {
    return this.http.put<void>(`/api/inventory/retirement-requests/${id}/reject`, {
      note,
      disposalMethod: null,
    });
  }
  cancelRetirement(id: string): Observable<void> {
    return this.http.put<void>(`/api/inventory/retirement-requests/${id}/cancel`, {});
  }

  // ─── the beneficiary pages (B1) ───
  familySummary(familyId: string): Observable<FamilyLendingSummary> {
    return this.http.get<FamilyLendingSummary>(`/api/families/${familyId}/lendings/summary`);
  }
  familyItems(familyId: string, p: Params): Observable<Page<FamilyLendingItem>> {
    return this.page(`/api/families/${familyId}/lendings`, p);
  }
  familyEvents(familyId: string, p: Params): Observable<Page<FamilyLendingEvent>> {
    return this.page(`/api/families/${familyId}/lendings/events`, p);
  }
  familyPledges(familyId: string): Observable<readonly FamilyPledge[]> {
    return this.http.get<readonly FamilyPledge[]>(`/api/families/${familyId}/lendings/attachments`);
  }
  familyNeedLinks(familyId: string): Observable<readonly NeedLineLendingLink[]> {
    return this.http.get<readonly NeedLineLendingLink[]>(
      `/api/families/${familyId}/lendings/need-links`,
    );
  }
  familyMemberCounts(familyId: string): Observable<Readonly<Record<string, number>>> {
    return this.http.get<Readonly<Record<string, number>>>(
      `/api/families/${familyId}/lendings/member-counts`,
    );
  }
}

/** Opens a downloaded PDF / CSV (authenticated blob) in a new tab, or saves it when the browser blocks the tab. */
export function openBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
