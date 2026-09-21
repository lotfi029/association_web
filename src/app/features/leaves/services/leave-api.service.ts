import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  EmployeeLeaveSummaryDetail,
  LeaveListQuery,
  LeavePolicySettings,
  RequestLeaveBody,
} from '../models/leave.model';

/**
 * Every leaves route this session builds, read verbatim from `LeaveEndpoints.cs`. There is
 * deliberately no GET-by-id (`LeaveContracts.cs:13-17`) — the `Location` header `POST` returns
 * points at a route that does not exist; do not add a "view one request" screen expecting it.
 */
@Injectable({ providedIn: 'root' })
export class LeaveApiService {
  private readonly http = inject(HttpClient);

  /** Self-only — `employeeId !== currentUser` is `Leave.RequestOwnOnly` (403). */
  requestLeave(body: RequestLeaveBody) {
    return this.http.post<{ id: string }>('/api/leaves/requests', body);
  }

  /** The HR/manager variant — scope-checked but allows self too. */
  createForEmployee(body: RequestLeaveBody) {
    return this.http.post<{ id: string }>('/api/leaves/requests/for-employee', body);
  }

  list(query: LeaveListQuery) {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.employeeId) params = params.set('employeeId', query.employeeId);
    if (query.kind) params = params.set('kind', query.kind);
    if (query.status) params = params.set('status', query.status);
    if (query.from) params = params.set('from', query.from);
    if (query.to) params = params.set('to', query.to);
    return this.http.get<import('../models/leave.model').LeaveRequestListPage>('/api/leaves/requests', { params });
  }

  /** Bare array, no params. */
  mine() {
    return this.http.get<readonly import('../models/leave.model').LeaveRequestSummary[]>('/api/leaves/requests/mine');
  }

  approve(id: string) {
    return this.http.post<void>(`/api/leaves/requests/${id}/approve`, {});
  }

  /** Reason is required — `Leave.RejectReasonRequired`. */
  reject(id: string, reason: string) {
    return this.http.post<void>(`/api/leaves/requests/${id}/reject`, { reason });
  }

  /** Reason is optional, but the body object itself is still required — send `{}` when empty. */
  cancel(id: string, reason: string | null) {
    return this.http.post<void>(`/api/leaves/requests/${id}/cancel`, { reason });
  }

  /** Bare array, no params — always "now" server-side. */
  summary() {
    return this.http.get<readonly import('../models/leave.model').LeaveSummaryRow[]>('/api/leaves/summary');
  }

  /** `GET /api/leaves/summary/{employeeId}` — `HR.Leaves.View`. Same totals as one
   * `LeaveSummaryRow` plus this employee's full history (`EmployeeLeaveSummaryDetail`). W1 uses
   * this, not `summary()`, to fill the `{used}`/`{remaining}` placeholders — R1: a plain Employee
   * lacks `HR.Leaves.View`, so this 403s for them exactly like `getPolicy()` already does; both
   * gaps are the same known, owner-flagged limit (decision 1's family), not two separate bugs. */
  summaryFor(employeeId: string) {
    return this.http.get<EmployeeLeaveSummaryDetail>(`/api/leaves/summary/${employeeId}`);
  }

  getPolicy() {
    return this.http.get<LeavePolicySettings>('/api/leaves/policy');
  }

  updatePolicy(settings: LeavePolicySettings) {
    return this.http.put<void>('/api/leaves/policy', settings);
  }

  /** `PUT /api/employees/{id}/leave-entitlement` — lives here, not on the employee endpoints
   * `EmployeeApiService` in `features/employees/`, deliberately: the control this backs sits on
   * the leaves balances row (`LeavesPage`), and `features/leaves` may not import
   * `features/employees` (G1's boundary). One small, justified duplication of a single HTTP call
   * rather than a cross-feature import — the same trade this session already made for the
   * Leave-related DTOs living in both features' own `models/`. `SetLeaveEntitlementCommand`
   * (`LeaveContracts.cs:83`), reason mandatory, refuses self (`Leave.CannotSetOwnEntitlement`). */
  setEntitlement(employeeId: string, year: number, days: number, reason: string) {
    return this.http.put<void>(`/api/employees/${employeeId}/leave-entitlement`, { year, days, reason });
  }
}
