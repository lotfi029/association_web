/**
 * W10 (Finance 3). Sponsorships «الكفالات» — read verbatim from
 * `Finance.Contracts/Sponsorships/SponsorshipContracts.cs`; routes in `Finance.Infrastructure/Endpoints/SponsorshipEndpoints.cs`.
 * Enums travel as their names; money is a number with ≤ 2 decimals; dates are `yyyy-MM-dd`.
 *
 * Gates: reads `Finance.Sponsorships.View`; create/edit/workflow and the sponsor settings (read too) `…Manage`; a payment
 * `…RecordPayment`. Fund scope is 404 (`Sponsorship.NotFound`), including a sponsor's settings when any of the sponsor's
 * sponsorships is outside the caller's funds (FIN-FIX-1 C2).
 */

export type SponsorshipStatus = 'Draft' | 'Active' | 'Suspended' | 'Completed' | 'Cancelled';
export type SponsorshipPreset = 'Weekly' | 'Monthly' | 'Quarterly' | 'SemiAnnual' | 'Yearly' | 'Custom';
export type IntervalUnit = 'Day' | 'Week' | 'Month' | 'Year';

/**
 * FR-34 — the same numbers everywhere, from the API's one calculator (BS-A9 P1, `SponsorshipTotalsCalculator.Compute`):
 * - `expected`: every row of a closed-ended sponsorship, the started rows of an open-ended one; `dueToDate`: rows due by today;
 * - `received`: every paid amount, the advance included; `paidToDate`: paid on the rows due by today;
 * - `remaining`: Σ (expected − paid) over the counted rows; `collectionRate` = paidToDate ÷ dueToDate (never above 100);
 * - `advance` «مدفوع مقدمًا»: paid on THIS sponsorship's rows that haven't started, whatever its status — not the
 *   dashboard / R-S2 sponsor row's `advance` (Active sponsorships only, N2): never sum one into the other;
 * - `credit`: pre-BS-A5 credit rows only (history; no new credit is ever created) — not shown.
 */
export interface SponsorshipTotals {
  readonly expected: number;
  readonly dueToDate: number;
  readonly received: number;
  readonly pending: number;
  readonly remaining: number;
  readonly overdue: number;
  readonly overdueCount: number;
  readonly credit: number;
  readonly collectionRate: number;
  readonly advance: number;
  readonly paidToDate: number;
}

/** `state` Open/Suspended/Cancelled/Waived (stored); `paymentStatus` Paid/PartiallyPaid/Unpaid or the stored state (derived).
 * `isOverdue` is the API's one late rule (BS-A9 D1: Open, started, `dueDate + grace <= today`, not fully paid) — the web
 * never recomputes lateness. */
export interface InstallmentItem {
  readonly id: string;
  readonly seqNo: number;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly dueDate: string;
  readonly expectedAmount: number;
  readonly paidAmount: number;
  readonly state: string;
  readonly paymentStatus: string;
  readonly isOverdue: boolean;
}

/** A payment (an income carrying this sponsorship) and how its money was allocated. `status` is the transaction's. BS-A9:
 * `amount − allocatedToInstallments` beyond the whole schedule is plain income; `credit` is pre-BS-A5 history only. */
export interface SponsorshipPaymentItem {
  readonly transactionId: string;
  readonly number: string;
  readonly date: string;
  readonly amount: number;
  readonly status: string;
  readonly reversedByTransactionId: string | null;
  readonly allocatedToInstallments: number;
  readonly credit: number;
}

export interface SponsorshipSummary {
  readonly id: string;
  readonly number: string;
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly familyId: string;
  readonly familyNameAr: string;
  readonly fundId: string;
  readonly amount: number;
  readonly preset: SponsorshipPreset;
  readonly intervalUnit: IntervalUnit;
  readonly intervalCount: number;
  readonly startDate: string;
  /** BS-A5: null = open-ended («مفتوحة المدة»). */
  readonly endDate: string | null;
  readonly status: SponsorshipStatus;
  readonly totals: SponsorshipTotals;
  readonly isOpenEnded: boolean;
  /** FAM-A3: the sponsored member, or null = the whole family. */
  readonly member: SponsorshipMemberRef | null;
  /** FAM-A6: the family's `BEN_` number ('' when the family can't be read). */
  readonly familyNumber: string;
  /** RD2-R1 (M5): this month's state - None / Due / Partial / Paid / Late (one shared rule on the API). */
  readonly thisMonthStatus?: string | null;
  /** SPM (plan §4.3): 1 legacy (installments) / 2 monthly. */
  readonly model?: 1 | 2;
  readonly monthlyAmount?: number | null;
  readonly startMonth?: string | null;
  readonly endMonth?: string | null;
  readonly needLineId?: string | null;
  readonly needCategoryNameAr?: string | null;
  /** The month `thisMonthStatus` is about («نوفمبر 2026» - the sponsor's shown month). */
  readonly thisMonthAr?: string | null;
}

/** FAM-A3 `SponsorshipMemberRef` — the sponsored member of the family. */
export interface SponsorshipMemberRef {
  readonly id: string;
  readonly number: string;
  readonly fullNameAr: string;
  readonly relationAr: string;
  readonly isOrphan: boolean;
}

/** FAM-A4 `SponsorshipHistoryItem` — the sponsorship followed a member (`MemberMoved`) or a merge (`FamilyMerged`):
 * `Applied` moved it from one family to the other, `Skipped` left it (the `note` says why). */
export interface SponsorshipHistoryItem {
  readonly kind: 'MemberMoved' | 'FamilyMerged' | string;
  readonly kindAr: string;
  readonly outcome: 'Applied' | 'Skipped' | string;
  readonly fromBeneficiaryId: string;
  readonly fromNameAr: string;
  readonly toBeneficiaryId: string;
  readonly toNameAr: string;
  readonly beneficiaryId: string | null;
  readonly note: string | null;
  readonly atUtc: string;
}

export interface SponsorshipDetail {
  readonly id: string;
  readonly number: string;
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly familyId: string;
  readonly familyNameAr: string;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly categoryId: string;
  readonly categoryNameAr: string;
  readonly amount: number;
  readonly preset: SponsorshipPreset;
  readonly intervalUnit: IntervalUnit;
  readonly intervalCount: number;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly status: SponsorshipStatus;
  readonly purpose: string | null;
  readonly notes: string | null;
  readonly suspendedFrom: string | null;
  readonly cancelReason: string | null;
  readonly completeReason: string | null;
  readonly graceDays: number;
  readonly totals: SponsorshipTotals;
  readonly installments: readonly InstallmentItem[];
  readonly payments: readonly SponsorshipPaymentItem[];
  readonly isOpenEnded: boolean;
  readonly member: SponsorshipMemberRef | null;
  /** FAM-A4: the family moves this sponsorship went through; absent before FAM-A4. */
  readonly history?: readonly SponsorshipHistoryItem[] | null;
  /** SPM: the monthly model's fields (API `SponsorshipDetail`, appended). */
  readonly model?: 1 | 2;
  readonly monthlyAmount?: number | null;
  readonly startMonth?: string | null;
  readonly endMonth?: string | null;
  readonly needLineId?: string | null;
  readonly needCategoryNameAr?: string | null;
  readonly thisMonthStatus?: string | null;
  readonly thisMonthAr?: string | null;
  /** FAM-A6: the family's `BEN_` number (last field). */
  readonly familyNumber?: string | null;
}

/**
 * FU-1 (API CSV-1 A-2). The list's totals over the whole filter, not the page — read verbatim from
 * `Finance.Contracts/Sponsorships/SponsorshipContracts.cs` (`SponsorshipListTotals`), computed in
 * `Finance.Application/Features/Sponsorships/GetSponsorships.cs` from each row's `SponsorshipTotalsCalculator` figures.
 * `overdueCount` counts sponsorships with at least one overdue installment (not the installments).
 */
export interface SponsorshipListTotals {
  readonly count: number;
  readonly active: number;
  readonly received: number;
  readonly remaining: number;
  readonly overdue: number;
  readonly overdueCount: number;
}

export interface SponsorshipPage {
  readonly items: readonly SponsorshipSummary[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
  /** CSV-1: absent from an API before it — the tiles then sum the page shown. */
  readonly totals?: SponsorshipListTotals;
}

export interface SponsorshipListQuery {
  readonly status?: string | null;
  readonly sponsorId?: string | null;
  readonly familyId?: string | null;
  /** FAM-A3: one member's sponsorships (`?beneficiaryId=`). */
  readonly beneficiaryId?: string | null;
  readonly overdueOnly?: boolean;
  readonly page?: number;
  readonly size?: number;
}

/** `POST /sponsorships` and `PUT /sponsorships/{id}` (Draft only) share this body. `intervalUnit`/`intervalCount` are read
 * for Custom only; `fundId` defaults to the General fund, `categoryId` to «كفالات». */
export interface SponsorshipRequest {
  readonly sponsorSupplierId: string;
  readonly familyId: string;
  readonly fundId: string | null;
  readonly categoryId: string | null;
  readonly amount: number;
  readonly preset: SponsorshipPreset;
  readonly intervalUnit: IntervalUnit | null;
  readonly intervalCount: number | null;
  readonly startDate: string;
  /** BS-A5: a new sponsorship is open-ended (null); a Draft that already has an end date resends it unchanged. */
  readonly endDate: string | null;
  readonly purpose: string | null;
  readonly notes: string | null;
  /** FAM-A3: an active member of the family, or null = the whole family (`Sponsorship.MemberNotInFamily` /
   * `MemberInactive` otherwise). */
  readonly beneficiaryId: string | null;
}

/** BS-A5: a new amount from `effectiveDate` — the API re-prices only installments with nothing paid, so a month already
 * paid in advance keeps its old price — and `makeOpenEnded: true` turns a closed-ended sponsorship open-ended (never back). */
export interface AmendSponsorshipRequest {
  readonly amount: number;
  readonly effectiveDate: string;
  readonly makeOpenEnded?: boolean;
}

/** `waiveRemaining` must be true when installments are unpaid (409 `HasUnpaid`). */
export interface CompleteSponsorshipRequest {
  readonly reason: string;
  readonly waiveRemaining: boolean;
}

/** A payment: an Income (PendingApproval) in the sponsorship's fund and category. At approval (never before — a pending
 * payment does not clear a late month) it pays the oldest unpaid installments first, then the coming ones (an advance); an
 * Active open-ended sponsorship grows up to 60 periods ahead to absorb it; the rest stays plain income. The money always
 * stays in the account. A date after today → 400 `Finance.FutureDate`. */
export interface RecordSponsorshipPaymentRequest {
  readonly amount: number;
  readonly date: string;
  readonly accountId: string;
  readonly paymentMethod: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
}

/** O4: the sponsor's effective settings; `isDefault` when the sponsor has no row of its own (the global grace applies,
 * 0 since BS-A9). BS-A5: the overpayment policy is gone. */
export interface SponsorSettingsItem {
  readonly supplierId: string;
  readonly graceDays: number;
  readonly isDefault: boolean;
}

export interface SponsorSettingsRequest {
  /** RVF-LOW (W4): null removes the sponsor's own value - the default applies again. */
  readonly graceDays: number | null;
}

// ─── BS-A9: the sponsorship dashboard (`GET /api/finance/sponsorships/dashboard?from&to&fundId`) ─────────────────────

export interface DateRange {
  readonly from: string;
  readonly to: string;
}

/** D2: a month's money — paid out to sponsored beneficiaries and collected from sponsors (each reversal on its own date). */
export interface MonthMoney {
  readonly monthStart: string;
  readonly monthEnd: string;
  readonly paidOut: number;
  readonly collected: number;
}

/** D3: the installments due in the current month (Open rows of Active / Suspended / Cancelled sponsorships, P3);
 * `collected` includes what was paid in advance for this month; `sponsorships` / `sponsors` count those with a row due. */
export interface CurrentMonthFigures {
  readonly monthStart: string;
  readonly monthEnd: string;
  readonly required: number;
  readonly collected: number;
  readonly remaining: number;
  readonly sponsorships: number;
  readonly sponsors: number;
}

/** D6: one sponsor (the dashboard's first 20 owing ones, and every row of R-S2). `totalDue` = remaining this month + late
 * earlier months. `advance` covers the sponsor's ACTIVE sponsorships only (N2) — never the sum of their detail screens.
 * `email` only in R-S2. */
export interface SponsorDueRow {
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly phone: string | null;
  readonly sponsorships: number;
  readonly requiredThisMonth: number;
  readonly paidThisMonth: number;
  readonly remainingThisMonth: number;
  readonly lateEarlierMonths: number;
  readonly totalDue: number;
  readonly advance: number;
  readonly lastPaymentDate: string | null;
  readonly email?: string | null;
  /** FIX-S1 (R-S2): 1 = the sponsor's legacy installments, 2 = his Monthly sponsorships (a row each). */
  readonly model?: number;
}

/** `from` / `to` default to 1 January → today; 400 `Finance.ReportRangeInvalid` (from > to) or `…RangeTooLong` (> 120
 * months). `sponsors` = the first 20 OWING sponsors (`totalDue > 0`), `sponsorsTotal` = how many owe (Q1 (a)). */
export interface SponsorshipDashboard {
  readonly range: DateRange;
  readonly paidOutInRange: number;
  readonly collectedInRange: number;
  readonly lastMonth: MonthMoney;
  readonly currentMonth: CurrentMonthFigures;
  readonly lateEarlierMonths: number;
  readonly sponsors: readonly SponsorDueRow[];
  readonly sponsorsTotal: number;
}
