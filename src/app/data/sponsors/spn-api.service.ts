import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, type Observable } from 'rxjs';
import { downloadFile } from '@core/http/download';
import { totalCount } from '@util/server-paging';
import type {
  SpnExecuteCheck,
  SpnExecuteRequest,
  SpnPostOptions,
  SpnCostInput,
  SpnCostKind,
  SpnCreateOrderRequest,
  SpnDashboard,
  SpnDueList,
  SpnDurationTypeItem,
  SpnDurationTypeRequest,
  SpnExportFormat,
  SpnFamilyReport,
  SpnFundItem,
  SpnFundMoney,
  SpnInventoryRate,
  SpnItemRef,
  SpnMemberInput,
  SpnMemberStatement,
  SpnNeedDetail,
  SpnNeedRequest,
  SpnNeedSummary,
  SpnOrderDetail,
  SpnOrderSummary,
  SpnOverallReport,
  SpnParams,
  SpnPaymentItem,
  SpnPaymentRequest,
  SpnPendingItem,
  SpnSettings,
  SpnSponsorItem,
  SpnSponsorReport,
  SpnSponsorStatement,
  SpnSponsorshipDetail,
  SpnSponsorshipMoney,
  SpnSponsorshipReport,
  SpnSponsorshipRequest,
  SpnSponsorshipSummary,
  SpnSponsorshipUpdateRequest,
  SpnWarehouseItem,
} from './models/spn.model';

export interface SpnPage<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
}

/** The reports that export (`?format=csv|xlsx|pdf|docx`, `Beneficiaries.Sponsorships.Export`). */
export type SpnReportKind = 'dashboard' | 'sponsorship' | 'sponsor' | 'family' | 'overall' | 'statement';

const BASE = '/api/spn';

/** Drops null / undefined / '' so a filter left empty never reaches the query string. */
export function spnParams(values: SpnParams | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(values ?? {})) {
    if (value === null || value === undefined || value === '') continue;
    out[key] = value;
  }
  return out;
}

/**
 * SPN - the sponsorship engine (`/api/spn/*`, API `SpnEndpoints.cs`): masters and settings, needs and their costs,
 * sponsorships (members, amounts, assignments), sponsor payments, the due list and disbursement orders, the dashboard and
 * the five reports with their exports. Every route is listed here once; the screens call nothing else.
 */
@Injectable({ providedIn: 'root' })
export class SpnApiService {
  private readonly http = inject(HttpClient);

  // ---------- masters and settings ----------

  durationTypes(includeInactive = false): Observable<readonly SpnDurationTypeItem[]> {
    return this.http.get<readonly SpnDurationTypeItem[]>(`${BASE}/duration-types`, { params: spnParams({ includeInactive }) });
  }

  createDurationType(body: SpnDurationTypeRequest): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/duration-types`, body);
  }

  updateDurationType(id: string, body: SpnDurationTypeRequest): Observable<void> {
    return this.http.put<void>(`${BASE}/duration-types/${id}`, body);
  }

  settings(): Observable<SpnSettings> {
    return this.http.get<SpnSettings>(`${BASE}/settings`);
  }

  updateSettings(body: { monthSwitchDay: number; graceDays: number; approvalLimit: number }): Observable<void> {
    return this.http.put<void>(`${BASE}/settings`, body);
  }

  funds(activeOnly = true): Observable<readonly SpnFundItem[]> {
    return this.http.get<readonly SpnFundItem[]>(`${BASE}/lookups/funds`, { params: spnParams({ activeOnly }) });
  }

  sponsorLookup(search: string | null, ids: readonly string[] = [], activeOnly = true): Observable<readonly SpnSponsorItem[]> {
    let params = new HttpParams({ fromObject: spnParams({ search, activeOnly }) });
    for (const id of ids) params = params.append('ids', id);
    return this.http.get<readonly SpnSponsorItem[]>(`${BASE}/lookups/sponsors`, { params });
  }

  items(search: string | null, ids: readonly string[] = []): Observable<readonly SpnItemRef[]> {
    let params = new HttpParams({ fromObject: spnParams({ search }) });
    for (const id of ids) params = params.append('ids', id);
    return this.http.get<readonly SpnItemRef[]>(`${BASE}/lookups/items`, { params });
  }

  warehouses(): Observable<readonly SpnWarehouseItem[]> {
    return this.http.get<readonly SpnWarehouseItem[]>(`${BASE}/lookups/warehouses`);
  }

  inventoryRate(itemId: string, warehouseId: string): Observable<SpnInventoryRate> {
    return this.http.get<SpnInventoryRate>(`${BASE}/lookups/inventory-rate`, { params: { itemId, warehouseId } });
  }

  // ---------- needs ----------

  needs(params: SpnParams): Observable<SpnPage<SpnNeedSummary>> {
    return this.page<SpnNeedSummary>(`${BASE}/needs`, params);
  }

  pending(): Observable<readonly SpnPendingItem[]> {
    return this.http.get<readonly SpnPendingItem[]>(`${BASE}/needs/pending`);
  }

  need(id: string): Observable<SpnNeedDetail> {
    return this.http.get<SpnNeedDetail>(`${BASE}/needs/${id}`);
  }

  createNeed(familyId: string, body: SpnNeedRequest): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/families/${familyId}/needs`, body);
  }

  /** SPN-R: a need for a sponsor (a donor) - no person and no need line. */
  createSponsorNeed(supplierId: string, body: SpnNeedRequest): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/sponsors/${supplierId}/needs`, body);
  }

  updateNeed(id: string, body: SpnNeedRequest): Observable<void> {
    return this.http.put<void>(`${BASE}/needs/${id}`, body);
  }

  submitNeed(id: string): Observable<{ status: string }> {
    return this.http.post<{ status: string }>(`${BASE}/needs/${id}/submit`, {});
  }

  returnNeed(id: string, reason: string): Observable<void> {
    return this.http.post<void>(`${BASE}/needs/${id}/return`, { reason });
  }

  endNeed(id: string, on: string, reason: string): Observable<void> {
    return this.http.post<void>(`${BASE}/needs/${id}/end`, { on, reason });
  }

  proposeCost(id: string, body: { kind: SpnCostKind; cost: SpnCostInput; effectiveFrom: string; reason: string | null }): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/needs/${id}/costs`, body);
  }

  /** NOAPP: a proposed cost is applied in one step (Manage), or withdrawn with a reason. */
  applyCost(costId: string): Observable<void> {
    return this.http.post<void>(`${BASE}/costs/${costId}/apply`, {});
  }

  withdrawCost(costId: string, reason: string): Observable<void> {
    return this.http.post<void>(`${BASE}/costs/${costId}/withdraw`, { reason });
  }

  // ---------- sponsorships ----------

  sponsorships(params: SpnParams): Observable<SpnPage<SpnSponsorshipSummary>> {
    return this.page<SpnSponsorshipSummary>(`${BASE}/sponsorships`, params);
  }

  sponsorship(id: string): Observable<SpnSponsorshipDetail> {
    return this.http.get<SpnSponsorshipDetail>(`${BASE}/sponsorships/${id}`);
  }

  createSponsorship(body: SpnSponsorshipRequest): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/sponsorships`, body);
  }

  updateSponsorship(id: string, body: SpnSponsorshipUpdateRequest): Observable<void> {
    return this.http.put<void>(`${BASE}/sponsorships/${id}`, body);
  }

  activate(id: string): Observable<void> {
    return this.http.post<void>(`${BASE}/sponsorships/${id}/activate`, {});
  }

  suspend(id: string): Observable<void> {
    return this.http.post<void>(`${BASE}/sponsorships/${id}/suspend`, {});
  }

  resume(id: string): Observable<void> {
    return this.http.post<void>(`${BASE}/sponsorships/${id}/resume`, {});
  }

  close(id: string, on: string, reason: string): Observable<void> {
    return this.http.post<void>(`${BASE}/sponsorships/${id}/close`, { on, reason });
  }

  addMember(id: string, body: SpnMemberInput): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/sponsorships/${id}/members`, body);
  }

  updateMember(memberId: string, body: { paysIn: string; endDate: string | null; notes: string | null }): Observable<void> {
    return this.http.put<void>(`${BASE}/members/${memberId}`, body);
  }

  endMember(memberId: string, on: string, reason: string): Observable<void> {
    return this.http.post<void>(`${BASE}/members/${memberId}/end`, { on, reason });
  }

  changeAmount(memberId: string, body: { amount: number; effectiveFrom: string; reason: string | null }): Observable<void> {
    return this.http.post<void>(`${BASE}/members/${memberId}/amounts`, body);
  }

  assign(sponsorshipId: string, body: { needId: string; memberId: string | null; fromDate: string }): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/sponsorships/${sponsorshipId}/assignments`, body);
  }

  reassign(assignmentId: string, memberId: string | null): Observable<void> {
    return this.http.put<void>(`${BASE}/assignments/${assignmentId}`, { memberId });
  }

  endAssignment(assignmentId: string, on: string, reason: string): Observable<void> {
    return this.http.post<void>(`${BASE}/assignments/${assignmentId}/end`, { on, reason });
  }

  // ---------- payments and money ----------

  recordPayment(sponsorshipId: string, body: SpnPaymentRequest): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/sponsorships/${sponsorshipId}/payments`, body);
  }

  /** NOAPP: a recorded payment is confirmed in one step (`SponsorPayments.Record`). PTY decision 14: with an `accountId`
   * (and Finance.Transactions.Submit) its income is posted at once - or kept as a Finance Draft when the sponsor can't
   * take new money; without one Finance gets a Draft. */
  confirmPayment(id: string, accountId: string | null = null): Observable<void> {
    return this.http.post<void>(`${BASE}/payments/${id}/confirm`, accountId ? { accountId } : {});
  }

  /** PTY decision 14: whether the caller may post the payment at once, and the fund's accounts (`SponsorPayments.Record`). */
  paymentPostOptions(id: string): Observable<SpnPostOptions> {
    return this.http.get<SpnPostOptions>(`${BASE}/payments/${id}/post-options`);
  }

  cancelPayment(id: string, reason: string): Observable<void> {
    return this.http.post<void>(`${BASE}/payments/${id}/cancel`, { reason });
  }

  payments(params: SpnParams): Observable<SpnPage<SpnPaymentItem>> {
    return this.page<SpnPaymentItem>(`${BASE}/payments`, params);
  }

  sponsorshipMoney(id: string): Observable<SpnSponsorshipMoney> {
    return this.http.get<SpnSponsorshipMoney>(`${BASE}/sponsorships/${id}/money`);
  }

  fundMoney(fundId: string): Observable<SpnFundMoney> {
    return this.http.get<SpnFundMoney>(`${BASE}/funds/${fundId}/money`);
  }

  memberStatement(memberId: string, from: string | null, to: string | null): Observable<SpnMemberStatement> {
    return this.http.get<SpnMemberStatement>(`${BASE}/members/${memberId}/statement`, { params: spnParams({ from, to }) });
  }

  // ---------- disbursement ----------

  due(params: SpnParams): Observable<SpnDueList> {
    return this.http.get<SpnDueList>(`${BASE}/due`, { params: spnParams(params) });
  }

  createOrder(body: SpnCreateOrderRequest): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/orders`, body);
  }

  orders(params: SpnParams): Observable<SpnPage<SpnOrderSummary>> {
    return this.page<SpnOrderSummary>(`${BASE}/orders`, params);
  }

  order(id: string): Observable<SpnOrderDetail> {
    return this.http.get<SpnOrderDetail>(`${BASE}/orders/${id}`);
  }

  /** PTY: the execute body - the short-balance choice, its reason and the account to post at once (`SponsorOrders.Prepare`;
   * AssociationPaysRest also needs `SponsorOrders.ChargeAssociation`, posting `Finance.Transactions.Submit`). */
  executeOrder(id: string, body: SpnExecuteRequest = { choice: 'Own', reason: null, accountId: null }): Observable<void> {
    return this.http.post<void>(`${BASE}/orders/${id}/execute`, body);
  }

  /** PTY phase 3: the execute window's figures (`SponsorOrders.Prepare`). */
  executeCheck(id: string): Observable<SpnExecuteCheck> {
    return this.http.get<SpnExecuteCheck>(`${BASE}/orders/${id}/execute-check`);
  }

  cancelOrder(id: string, reason: string): Observable<void> {
    return this.http.post<void>(`${BASE}/orders/${id}/cancel`, { reason });
  }

  /** Delivered needs a proof file (.jpg/.jpeg/.png/.pdf, ≤ 10 MB); not received needs a note. */
  confirmLine(orderId: string, lineId: string, delivered: boolean, note: string | null, file: File | null): Observable<void> {
    const form = new FormData();
    form.append('delivered', String(delivered));
    if (note) form.append('note', note);
    if (file) form.append('file', file, file.name);
    return this.http.post<void>(`${BASE}/orders/${orderId}/lines/${lineId}/confirm`, form);
  }

  downloadProof(orderId: string, lineId: string, fallbackName: string): Promise<void> {
    return downloadFile(this.http, `${BASE}/orders/${orderId}/lines/${lineId}/proof`, { fallbackName });
  }

  // ---------- dashboard and reports ----------

  dashboard(params: SpnParams): Observable<SpnDashboard> {
    return this.http.get<SpnDashboard>(`${BASE}/dashboard`, { params: spnParams(params) });
  }

  sponsorshipReport(id: string, params: SpnParams): Observable<SpnSponsorshipReport> {
    return this.http.get<SpnSponsorshipReport>(`${BASE}/reports/sponsorships/${id}`, { params: spnParams(params) });
  }

  sponsorReport(supplierId: string, params: SpnParams): Observable<SpnSponsorReport> {
    return this.http.get<SpnSponsorReport>(`${BASE}/reports/sponsors/${supplierId}`, { params: spnParams(params) });
  }

  familyReport(familyId: string, params: SpnParams): Observable<SpnFamilyReport> {
    return this.http.get<SpnFamilyReport>(`${BASE}/reports/families/${familyId}`, { params: spnParams(params) });
  }

  overallReport(params: SpnParams): Observable<SpnOverallReport> {
    return this.http.get<SpnOverallReport>(`${BASE}/reports/overall`, { params: spnParams(params) });
  }

  statement(params: SpnParams): Observable<SpnSponsorStatement> {
    return this.http.get<SpnSponsorStatement>(`${BASE}/sponsor-statement`, { params: spnParams(params) });
  }

  /** The file of one report in `format`, saved under the server's name. `id` is the sponsorship, sponsor or family. */
  export(kind: SpnReportKind, format: SpnExportFormat, params: SpnParams, id: string | null = null): Promise<void> {
    const url =
      kind === 'dashboard' ? `${BASE}/dashboard`
      : kind === 'overall' ? `${BASE}/reports/overall`
      : kind === 'statement' ? `${BASE}/sponsor-statement`
      : `${BASE}/reports/${kind === 'sponsorship' ? 'sponsorships' : kind === 'sponsor' ? 'sponsors' : 'families'}/${id}`;
    return downloadFile(this.http, url, { params: { ...spnParams(params), format }, fallbackName: `kafalat.${format}` });
  }

  private page<T>(url: string, params: SpnParams): Observable<SpnPage<T>> {
    return this.http
      .get<readonly T[]>(url, { params: spnParams(params), observe: 'response' })
      .pipe(map((res) => ({ items: res.body ?? [], totalCount: totalCount(res.headers, res.body?.length ?? 0) })));
  }
}
