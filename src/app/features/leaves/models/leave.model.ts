/**
 * `LeaveKind` (`Hr.Domain/Enums/LeaveKind.cs:12-17`) — exact PascalCase on the wire, case-sensitive
 * on input (`Enum.TryParse` without `ignoreCase`). Sending `annualvacation` or any other casing
 * is a 400, not a silently-normalized value.
 */
export const LEAVE_KINDS = ['AnnualVacation', 'UnpaidVacation', 'HourlyPermission'] as const;
export type LeaveKind = (typeof LEAVE_KINDS)[number];

export const LEAVE_KIND_LABELS_AR: Record<LeaveKind, string> = {
  AnnualVacation: 'إجازة سنوية',
  UnpaidVacation: 'إجازة بدون أجر',
  HourlyPermission: 'إذن بالساعات',
};

/** `LeaveRequestStatus` (`Hr.Domain/Enums/LeaveRequestStatus.cs:6-12`) — note the British spelling
 * `Cancelled` (two Ls), exact on the wire. */
export const LEAVE_STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled'] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export const LEAVE_STATUS_LABELS_AR: Record<LeaveStatus, string> = {
  Pending: 'قيد المراجعة',
  Approved: 'معتمد',
  Rejected: 'مرفوض',
  Cancelled: 'ملغى',
};

/** `RequestLeaveCommand`/`CreateLeaveForEmployeeCommand` body (`LeaveContracts.cs:27-36`) — both
 * routes take an identical shape. `startTime`/`endTime` are `TimeOnly?` kept as plain
 * `"HH:mm:ss"` strings (or `null`), `startDate`/`endDate` are `DateOnly` as `"YYYY-MM-DD"` —
 * never round-tripped through a JS `Date` (G3's rule; the backend fixed exactly this class of bug
 * for its own "today" computation in FIX-8/`LeaveCalendar.cs`). */
export interface RequestLeaveBody {
  readonly employeeId: string;
  readonly kind: LeaveKind;
  readonly startDate: string;
  readonly endDate: string;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly reason: string | null;
}

/** `LeaveRequestSummary` (`LeaveContracts.cs:6-11`). */
export interface LeaveRequestSummary {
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
  readonly status: string;
  readonly requestedBy: string;
  readonly requestedAt: string;
  readonly decisionReason: string | null;
}

export interface LeaveRequestListPage {
  readonly items: readonly LeaveRequestSummary[];
  readonly totalCount: number;
}

/** `GetLeavesQuery` bounds (`GetLeaves.cs:22-33`) — page zero-based, pageSize 1..200 default 50.
 * Since FIX-7 an invalid `kind`/`status` is a 400, not a silently-ignored filter — send only
 * exact enum names or omit the param entirely. */
export const LEAVES_MAX_PAGE_SIZE = 200;
export const LEAVES_DEFAULT_PAGE_SIZE = 50;

export interface LeaveListQuery {
  readonly employeeId?: string;
  readonly kind?: LeaveKind;
  readonly status?: LeaveStatus;
  readonly from?: string;
  readonly to?: string;
  readonly page: number;
  readonly pageSize: number;
}

/** `LeaveSummaryRow` (`LeaveContracts.cs:56-60`) — `GET /api/leaves/summary` returns a bare
 * array of these, one row per in-scope employee, always "now" (current year/month; no query
 * params). `annualRemaining` can go negative; `pendingCount` is all-time, not year-scoped. */
export interface LeaveSummaryRow {
  readonly employeeId: string;
  readonly employeeNumber: string;
  readonly employeeName: string;
  readonly departmentNameAr: string;
  readonly annualUsed: number;
  readonly annualEntitlement: number;
  readonly annualRemaining: number;
  readonly unpaidDays: number;
  readonly permissionHoursThisMonth: number;
  readonly permissionHoursCap: number;
  readonly pendingCount: number;
  readonly lastRequestDate: string | null;
}

/** `LeavePolicySettings` (`LeaveContracts.cs:87`) — GET returns it, PUT takes the same flat shape
 * (the endpoint wraps it server-side; validation-error keys still come back
 * `Settings.MaxHoursPerRequest` etc., G3's note). Bounds: 1-24 / >= per-request / 0-365. */
export interface LeavePolicySettings {
  readonly maxHoursPerRequest: number;
  readonly maxHoursPerMonth: number;
  readonly defaultAnnualDays: number;
}

export const LEAVE_POLICY_BOUNDS = {
  maxHoursPerRequest: { min: 1, max: 24 },
  defaultAnnualDays: { min: 0, max: 365 },
} as const;

/** `EmployeeLeaveSummaryDetail` (`LeaveContracts.cs:68-72`) — `GET /api/leaves/summary/{employeeId}`,
 * gated `HR.Leaves.View`. Same totals as one `LeaveSummaryRow` plus the full request history; used
 * by W1's request-form fix to fill the `{used}`/`{remaining}` placeholders with real numbers.
 * Declared locally rather than imported from `features/employees` (which has its own copy for the
 * drawer's الإجازات tab) — `features/leaves` may not import `features/employees` (G1's boundary),
 * the same trade `setEntitlement` above already documents. */
export interface EmployeeLeaveSummaryDetail {
  readonly employeeId: string;
  readonly employeeName: string;
  readonly annualUsed: number;
  readonly annualEntitlement: number;
  readonly annualRemaining: number;
  readonly unpaidDays: number;
  readonly permissionHoursThisMonth: number;
  readonly permissionHoursCap: number;
  readonly pendingCount: number;
  readonly history: readonly LeaveRequestSummary[];
}
