import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

/** The fields of `LeaveRequestSummary` (`Hr.Contracts/Leaves/LeaveContracts.cs`) «الرئيسية» shows. */
export interface PendingLeave {
  readonly id: string;
  readonly employeeId: string;
  readonly employeeName: string;
  readonly kind: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly days: number;
  readonly hours: number;
  readonly reason: string | null;
  readonly requestedBy: string;
}

interface PendingLeavePage {
  readonly items: readonly PendingLeave[];
  readonly totalCount: number;
}

/**
 * D2 (design v2): the HR leave queue as «الرئيسية» needs it — the pending requests (`GET /api/leaves/requests?status=Pending`,
 * `HR.Leaves.View`; scope applied by the API) and the approve / reject decisions (`HR.Leaves.Approve` /
 * `HR.Leaves.Reject`) — the same endpoints as `features/leaves` (`LeaveApiService`), here in `data/` because a feature
 * may not import another feature (the boundary rule).
 */
@Injectable({ providedIn: 'root' })
export class LeaveQueueApiService {
  private readonly http = inject(HttpClient);

  pending(pageSize = 5) {
    return this.http.get<PendingLeavePage>('/api/leaves/requests', { params: { status: 'Pending', page: 0, pageSize } });
  }

  approve(id: string) {
    return this.http.post<void>(`/api/leaves/requests/${id}/approve`, {});
  }

  /** The reason is required (`Leave.RejectReasonRequired`). */
  reject(id: string, reason: string) {
    return this.http.post<void>(`/api/leaves/requests/${id}/reject`, { reason });
  }
}
