/**
 * SPN - the sponsorship engine (`/api/spn`, API `Beneficiaries.Contracts/Sponsorships/SpnContracts.cs`). Re-declared here,
 * field for field. Enum values cross the boundary as their English names; the Arabic words live in `util/enum-labels.ts`
 * (`spn*` groups, twins of the API's `SpnLabels`). Dates are ISO `yyyy-MM-dd`, instants ISO UTC.
 */

// ---------- masters and settings ----------

export type SpnUnit = 'Day' | 'Week' | 'Month' | 'Year';
export type SpnNeedKind = 'OneTime' | 'Repeating';
export type SpnNature = 'Cash' | 'Goods';
export type SpnPriceSource = 'Manual' | 'Inventory';
export type SpnNeedStatus = 'Draft' | 'PendingApproval' | 'Approved' | 'Sponsored' | 'Ended' | 'Cancelled';
export type SpnCostKind = 'Cost' | 'CashAlternative';
export type SpnCostStatus = 'Proposed' | 'Approved' | 'Rejected';
export type SpnSponsorshipType = 'Direct' | 'Batch';
export type SpnSponsorshipStatus = 'Draft' | 'Active' | 'Suspended' | 'Closed';
export type SpnShare = 'Full' | 'Fixed' | 'Responsible';
export type SpnPaysIn = 'Cash' | 'Goods';
export type SpnPaymentStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
export type SpnOrderStatus = 'Prepared' | 'Approved' | 'Executed' | 'Completed' | 'Cancelled';
export type SpnFunding = 'Member' | 'Pool' | 'Advance' | 'Held';
export type SpnDashboardFilter = 'current' | 'upcoming' | 'late';
export type SpnExportFormat = 'csv' | 'xlsx' | 'pdf' | 'docx';

export interface SpnDurationTypeItem {
  readonly id: string;
  readonly nameAr: string;
  readonly unit: SpnUnit;
  readonly every: number;
  readonly sortOrder: number;
  readonly isActive: boolean;
}

export interface SpnDurationTypeRequest {
  readonly nameAr: string;
  readonly unit: SpnUnit;
  readonly every: number;
  readonly sortOrder: number;
  readonly isActive: boolean;
}

export interface SpnSettings {
  readonly monthSwitchDay: number;
  readonly graceDays: number;
  readonly approvalLimit: number;
  readonly updatedAtUtc: string | null;
}

export interface SpnSponsorItem {
  readonly id: string;
  readonly nameAr: string;
  readonly supplierType: string;
  readonly phone: string | null;
  readonly isActive: boolean;
}

export interface SpnItemRef {
  readonly id: string;
  readonly sku: string;
  readonly nameAr: string;
  readonly unitNameAr: string;
  readonly allowsFractions: boolean;
  readonly isActive: boolean;
}

export interface SpnWarehouseItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

export interface SpnInventoryRate {
  readonly itemId: string;
  readonly warehouseId: string;
  readonly rate: number;
  readonly available: number;
}

// ---------- needs ----------

export interface SpnNeedInput {
  readonly beneficiaryId: string | null;
  readonly titleAr: string;
  readonly kind: SpnNeedKind;
  readonly nature: SpnNature;
  readonly durationTypeId: string | null;
  readonly dueDate: string;
  readonly endDate: string | null;
  readonly itemId: string | null;
  readonly warehouseId: string | null;
  readonly priceSource: SpnPriceSource;
  readonly notes: string | null;
}

export interface SpnCostInput {
  readonly quantity: number | null;
  readonly unitPrice: number | null;
  readonly amount: number | null;
}

/** SPN-R: who a need is for - a family («أسرة») or a sponsor («كفيل»; no number). */
export type SpnRecipientKind = 'Family' | 'Sponsor';

export interface SpnRecipient {
  readonly kind: SpnRecipientKind;
  readonly id: string;
  readonly number: string | null;
  readonly nameAr: string | null;
}

export interface SpnNeedRequest {
  readonly need: SpnNeedInput;
  readonly cost: SpnCostInput | null;
  readonly cashAlternative: SpnCostInput | null;
}

export interface SpnNeedSummary {
  readonly id: string;
  readonly number: string;
  readonly familyId: string | null;
  readonly familyNumber: string | null;
  readonly familyNameAr: string | null;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly titleAr: string;
  readonly kind: SpnNeedKind;
  readonly nature: SpnNature;
  readonly durationTypeId: string | null;
  readonly durationNameAr: string | null;
  readonly dueDate: string;
  readonly endDate: string | null;
  readonly itemId: string | null;
  readonly warehouseId: string | null;
  readonly quantity: number | null;
  readonly status: SpnNeedStatus;
  readonly currentAmount: number | null;
  readonly cashAlternativeAmount: number | null;
  readonly hasPendingCost: boolean;
  readonly sponsorshipId: string | null;
  readonly sponsorshipNumber: string | null;
  readonly sponsorshipNameAr: string | null;
  readonly recipient: SpnRecipient;
}

export interface SpnCostItem {
  readonly id: string;
  readonly kind: SpnCostKind;
  readonly quantity: number | null;
  readonly unitPrice: number | null;
  readonly amount: number;
  readonly priceSource: SpnPriceSource;
  readonly effectiveFrom: string;
  readonly status: SpnCostStatus;
  readonly reason: string | null;
  readonly proposedBy: string;
  readonly proposedAtUtc: string;
  readonly decidedBy: string | null;
  readonly decidedAtUtc: string | null;
  readonly decisionNote: string | null;
}

export interface SpnEventItem {
  readonly id: string;
  readonly subject: string;
  readonly subjectId: string;
  readonly kind: string;
  readonly noteAr: string | null;
  readonly employeeId: string | null;
  readonly atUtc: string;
}

export interface SpnAssignmentItem {
  readonly id: string;
  readonly needId: string;
  readonly needNumber: string;
  readonly titleAr: string;
  readonly nature: SpnNature;
  readonly sponsorshipId: string;
  readonly sponsorshipNumber: string;
  readonly familyId: string | null;
  readonly familyNumber: string | null;
  readonly familyNameAr: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly memberId: string | null;
  readonly memberNameAr: string | null;
  readonly fromDate: string;
  readonly toDate: string | null;
  readonly source: string;
  readonly status: 'Active' | 'Ended';
  readonly endReason: string | null;
  readonly currentAmount: number | null;
  readonly recipient: SpnRecipient;
}

export interface SpnNeedDetail {
  readonly need: SpnNeedSummary;
  readonly priceSource: SpnPriceSource;
  readonly notes: string | null;
  readonly createdBy: string;
  readonly submittedBy: string | null;
  readonly approvedBy: string | null;
  readonly approvedAtUtc: string | null;
  readonly endReason: string | null;
  readonly endedOn: string | null;
  readonly costs: readonly SpnCostItem[];
  readonly assignments: readonly SpnAssignmentItem[];
  readonly events: readonly SpnEventItem[];
  readonly canActivate: boolean;
}

export interface SpnPendingItem {
  readonly needId: string;
  readonly needNumber: string;
  readonly familyNameAr: string | null;
  readonly titleAr: string;
  readonly costId: string | null;
  readonly costKind: SpnCostKind | null;
  readonly amount: number | null;
  readonly effectiveFrom: string | null;
  readonly reason: string | null;
  readonly proposedBy: string;
  readonly proposedAtUtc: string;
  readonly canDecide: boolean;
  readonly recipient: SpnRecipient;
}

// ---------- sponsorships ----------

export interface SpnSponsorshipInput {
  readonly nameAr: string;
  readonly targetFamilies: number | null;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly notes: string | null;
}

export interface SpnMemberInput {
  readonly supplierId: string;
  readonly share: SpnShare;
  readonly paysIn: SpnPaysIn;
  readonly durationTypeId: string | null;
  readonly amount: number | null;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly notes: string | null;
}

export interface SpnSponsorshipRequest {
  readonly type: SpnSponsorshipType;
  readonly sponsorship: SpnSponsorshipInput;
  readonly sponsor: SpnMemberInput | null;
}

export interface SpnSponsorshipUpdateRequest {
  readonly nameAr: string;
  readonly targetFamilies: number | null;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly notes: string | null;
}

export interface SpnSponsorshipSummary {
  readonly id: string;
  readonly number: string;
  readonly type: SpnSponsorshipType;
  readonly nameAr: string;
  readonly fundId: string;
  readonly fundNameAr: string | null;
  readonly status: SpnSponsorshipStatus;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly targetFamilies: number | null;
  readonly activeFamilies: number;
  readonly activeNeeds: number;
  readonly activeMembers: number;
  readonly sponsorsAr: string | null;
}

export interface SpnMemberAmountItem {
  readonly id: string;
  readonly amount: number;
  readonly effectiveFrom: string;
  readonly reason: string | null;
  readonly createdAtUtc: string;
}

export interface SpnMemberItem {
  readonly id: string;
  readonly supplierId: string;
  readonly supplierNameAr: string | null;
  readonly phone: string | null;
  readonly share: SpnShare;
  readonly paysIn: SpnPaysIn;
  readonly durationTypeId: string | null;
  readonly durationNameAr: string | null;
  readonly currentAmount: number | null;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly status: 'Active' | 'Ended';
  readonly endReason: string | null;
  readonly notes: string | null;
  readonly activeNeeds: number;
  readonly amounts: readonly SpnMemberAmountItem[];
}

export interface SpnSponsorshipDetail {
  readonly sponsorship: SpnSponsorshipSummary;
  readonly notes: string | null;
  readonly closeReason: string | null;
  readonly closedOn: string | null;
  readonly members: readonly SpnMemberItem[];
  readonly assignments: readonly SpnAssignmentItem[];
  readonly events: readonly SpnEventItem[];
}

// ---------- payments and money ----------

export interface SpnPaymentRequest {
  readonly memberId: string;
  readonly amount: number;
  readonly paidOn: string;
  readonly reference: string | null;
  readonly notes: string | null;
}

export interface SpnPaymentItem {
  readonly id: string;
  readonly number: string;
  readonly sponsorshipId: string;
  readonly sponsorshipNumber: string;
  readonly sponsorshipNameAr: string;
  readonly memberId: string;
  readonly supplierId: string;
  readonly supplierNameAr: string | null;
  readonly fundId: string;
  readonly fundNameAr: string | null;
  readonly amount: number;
  readonly paidOn: string;
  readonly status: SpnPaymentStatus;
  readonly reference: string | null;
  readonly notes: string | null;
  readonly recordedBy: string;
  readonly recordedAtUtc: string;
  readonly decidedBy: string | null;
  readonly decidedAtUtc: string | null;
  readonly decisionNote: string | null;
  readonly canDecide: boolean;
  /** PTY: Posted / Waiting / Rejected / Cancelled / Reversed - the income in Finance; null before the confirm. */
  readonly financeState?: string | null;
}

export interface SpnFundMoney {
  readonly fundId: string;
  readonly fundNameAr: string | null;
  readonly received: number;
  readonly spent: number;
  readonly pending: number;
  /** Received − spent across the fund's sponsorships: «المتبقي من المحصّل». */
  readonly balance: number;
  /** What the fund itself holds; null for whoever may not see it. */
  readonly realBalance?: number | null;
}

export interface SpnMemberMoney {
  readonly memberId: string;
  readonly supplierId: string;
  readonly supplierNameAr: string | null;
  readonly share: SpnShare;
  readonly status: string;
  readonly required: number;
  readonly paid: number;
  readonly pending: number;
  readonly late: number;
  readonly lateCount: number;
  readonly advance: number;
  readonly nextDue: string | null;
  readonly nextAmount: number | null;
}

export interface SpnSponsorshipMoney {
  readonly sponsorshipId: string;
  readonly asOf: string;
  readonly received: number;
  readonly spent: number;
  readonly pending: number;
  readonly poolDue: number;
  readonly fund: SpnFundMoney;
  readonly members: readonly SpnMemberMoney[];
  /** Orders whose money is not posted yet. */
  readonly waiting?: number;
}

export interface SpnStatementDue {
  readonly day: string;
  readonly needId: string | null;
  readonly needNumber: string | null;
  readonly titleAr: string;
  readonly amount: number;
  readonly covered: number;
  readonly isLate: boolean;
}

export interface SpnStatementPayment {
  readonly id: string;
  readonly number: string;
  readonly paidOn: string;
  readonly amount: number;
  readonly status: SpnPaymentStatus;
  readonly reference: string | null;
}

export interface SpnMemberStatement {
  readonly member: SpnMemberMoney;
  readonly sponsorshipId: string;
  readonly sponsorshipNumber: string;
  readonly sponsorshipNameAr: string;
  readonly from: string;
  readonly to: string;
  readonly dues: readonly SpnStatementDue[];
  readonly payments: readonly SpnStatementPayment[];
}

// ---------- disbursement ----------

export interface SpnDueRow {
  readonly sponsorshipId: string;
  readonly sponsorshipNumber: string;
  readonly sponsorshipNameAr: string;
  readonly fundId: string;
  readonly assignmentId: string;
  readonly needId: string;
  readonly needNumber: string | null;
  readonly titleAr: string;
  readonly familyId: string | null;
  readonly familyNumber: string | null;
  readonly familyNameAr: string | null;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly day: string;
  readonly kind: SpnNature;
  readonly amount: number;
  readonly quantity: number | null;
  readonly itemId: string | null;
  readonly warehouseId: string | null;
  readonly memberId: string | null;
  readonly memberNameAr: string | null;
  readonly funding: SpnFunding;
  readonly isCashAlternative: boolean;
  readonly recipient: SpnRecipient;
}

export interface SpnDueList {
  readonly to: string;
  /** How many due rows there are (not money); `rows` holds the first 10,000 of them. */
  readonly total: number;
  readonly cashTotal: number;
  readonly heldTotal: number;
  /** The money of every due row, also those past the first 10,000: cash and goods, held or not. An older API does not send it. */
  readonly dueTotal?: number;
  readonly rows: readonly SpnDueRow[];
}

export interface SpnDuePick {
  readonly assignmentId: string;
  readonly day: string;
}

export interface SpnCreateOrderRequest {
  readonly sponsorshipId: string;
  readonly kind: SpnNature;
  readonly rows: readonly SpnDuePick[];
  readonly notes: string | null;
}

/** PTY: an account a sponsorship document can be posted to at once; `available` = balance − what waiting expenses hold. */
export interface SpnPostAccount {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly balance: number;
  readonly available: number;
}

/** PTY decision 14: `GET /api/spn/payments/{id}/post-options` - may the caller post at once, and to which accounts. */
export interface SpnPostOptions {
  readonly canPost: boolean;
  readonly accounts: readonly SpnPostAccount[];
}

/** `GET /api/spn/orders/{id}/execute-check`: the order's total, and whether the caller may post its money at once, from which accounts. */
export interface SpnExecuteCheck {
  readonly total: number;
  readonly canPost: boolean;
  readonly accounts: readonly SpnPostAccount[];
}

/** The execute body: with `accountId` the money is paid at once; without it the order waits for whoever may post. */
export interface SpnExecuteRequest {
  readonly accountId: string | null;
  /** The answer to a short pocket (409 `Finance.FundShort`, association_docs#157). */
  readonly consent?: { readonly missing: number; readonly fromGeneral: boolean; readonly generalBelowZero?: boolean } | null;
}

/** `GET /api/spn/sponsorships/{id}/close-check`: what is left in the program's pocket. The figures are null / empty for a caller who may
 * not see money; `canMove`: the caller may take it out; `waiting`: the pocket's documents not posted yet, which stop the closing. */
export interface SpnCloseCheck {
  readonly hasMoney: boolean;
  readonly waiting: number;
  readonly canMove: boolean;
  readonly balance: number | null;
  readonly parts: readonly { readonly accountNameAr: string; readonly amount: number }[];
}

export interface SpnOrderSummary {
  readonly id: string;
  readonly number: string;
  readonly sponsorshipId: string;
  readonly sponsorshipNumber: string;
  readonly sponsorshipNameAr: string;
  readonly fundId: string;
  readonly fundNameAr: string | null;
  readonly kind: SpnNature;
  readonly status: SpnOrderStatus;
  readonly total: number;
  readonly lineCount: number;
  readonly confirmedCount: number;
  readonly preparedBy: string;
  readonly createdAtUtc: string;
  readonly approvedBy: string | null;
  readonly approvedAtUtc: string | null;
  readonly executedBy: string | null;
  readonly executedAtUtc: string | null;
  readonly cancelReason: string | null;
  readonly canExecute: boolean;
  /** PTY: the executed cash order's expense in Finance (as on a payment); null before the execute / a goods order. */
  readonly financeState?: string | null;
}

export interface SpnOrderLineItem {
  readonly id: string;
  readonly assignmentId: string;
  readonly needId: string;
  readonly needNumber: string | null;
  readonly needTitleAr: string | null;
  readonly familyId: string | null;
  readonly familyNumber: string | null;
  readonly familyNameAr: string | null;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly dueDate: string;
  readonly amount: number;
  readonly quantity: number | null;
  readonly itemId: string | null;
  readonly itemNameAr: string | null;
  readonly warehouseId: string | null;
  readonly warehouseNameAr: string | null;
  readonly fundedBy: SpnFunding;
  readonly memberId: string | null;
  readonly memberNameAr: string | null;
  readonly delivery: 'Pending' | 'Delivered' | 'NotReceived';
  readonly proofFileName: string | null;
  readonly deliveryNote: string | null;
  readonly confirmedBy: string | null;
  readonly confirmedAtUtc: string | null;
  readonly issueNumber: string | null;
  readonly issueStatus: string | null;
  readonly recipient: SpnRecipient;
}

export interface SpnOrderDetail {
  readonly order: SpnOrderSummary;
  readonly notes: string | null;
  readonly fundBalanceAtExecution: number | null;
  readonly lines: readonly SpnOrderLineItem[];
}

// ---------- dashboard and reports ----------

export interface SpnDashboardRow {
  readonly sponsorshipId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: SpnSponsorshipType;
  readonly status: SpnSponsorshipStatus;
  readonly fundId: string;
  readonly fundNameAr: string | null;
  readonly families: number;
  readonly activeNeeds: number;
  readonly required: number;
  readonly collected: number;
  readonly late: number;
  readonly lateCount: number;
  readonly nextDueOn: string | null;
  readonly nextDueAmount: number | null;
}

export interface SpnDashboard {
  readonly today: string;
  readonly filter: SpnDashboardFilter;
  readonly days: number;
  readonly sponsorships: number;
  readonly required: number;
  readonly collected: number;
  readonly late: number;
  readonly upcoming: number;
  readonly pendingApprovals: number;
  readonly unassignedNeeds: number;
  readonly pendingPayments: number;
  readonly openOrders: number;
  readonly rows: readonly SpnDashboardRow[];
}

export interface SpnReportMember {
  readonly memberId: string;
  readonly sponsorNameAr: string | null;
  readonly share: SpnShare;
  readonly status: string;
  readonly required: number;
  readonly paid: number;
  readonly late: number;
  readonly advance: number;
  readonly balance: number;
}

export interface SpnReportNeedRow {
  readonly familyId: string | null;
  readonly familyNumber: string | null;
  readonly familyNameAr: string | null;
  readonly needId: string;
  readonly needNumber: string;
  readonly titleAr: string;
  readonly nature: SpnNature;
  readonly due: number;
  readonly spentCash: number;
  readonly goodsQuantity: number;
  readonly goodsValue: number;
  readonly recipient: SpnRecipient;
}

export interface SpnSponsorshipReport {
  readonly from: string;
  readonly to: string;
  readonly sponsorshipId: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: SpnSponsorshipType;
  readonly status: SpnSponsorshipStatus;
  readonly fundId: string;
  readonly fundNameAr: string | null;
  readonly required: number;
  readonly collected: number;
  readonly spentCash: number;
  readonly spentGoodsValue: number;
  /** «المتبقي من المحصّل», as in `SpnFundMoney.balance`. */
  readonly fundBalance: number;
  readonly realBalance?: number | null;
  readonly deficit: number;
  readonly members: readonly SpnReportMember[];
  readonly needs: readonly SpnReportNeedRow[];
}

export interface SpnSponsorMonth {
  readonly month: string;
  readonly required: number;
  readonly paid: number;
  readonly late: number;
}

export interface SpnSponsorFamily {
  readonly familyId: string | null;
  readonly label: string;
  readonly familyNumber: string | null;
  readonly sponsorshipNumber: string;
  readonly needs: number;
  readonly due: number;
}

export interface SpnSponsorReport {
  readonly supplierId: string;
  readonly sponsorNameAr: string | null;
  readonly from: string;
  readonly to: string;
  readonly hideNames: boolean;
  readonly required: number;
  readonly paid: number;
  readonly late: number;
  readonly advance: number;
  readonly months: readonly SpnSponsorMonth[];
  readonly families: readonly SpnSponsorFamily[];
  readonly dues: readonly SpnStatementDue[];
  readonly payments: readonly SpnStatementPayment[];
}

export interface SpnFamilyNeedRow {
  readonly needId: string;
  readonly needNumber: string;
  readonly titleAr: string;
  readonly nature: SpnNature;
  readonly status: SpnNeedStatus;
  readonly beneficiaryNameAr: string | null;
  readonly sponsorshipNumber: string | null;
  readonly sponsorNameAr: string | null;
  readonly due: number;
  readonly receivedCash: number;
  readonly receivedGoodsQuantity: number;
  readonly receivedGoodsValue: number;
  readonly uncovered: number;
}

export interface SpnFamilyReport {
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly from: string;
  readonly to: string;
  readonly due: number;
  readonly received: number;
  readonly uncovered: number;
  readonly needs: readonly SpnFamilyNeedRow[];
}

export interface SpnOverallFund {
  readonly fundId: string;
  readonly fundNameAr: string | null;
  readonly sponsorships: number;
  readonly required: number;
  readonly collected: number;
  readonly late: number;
  readonly spentCash: number;
  readonly balance: number;
}

export interface SpnOverallReport {
  readonly from: string;
  readonly to: string;
  readonly required: number;
  readonly collected: number;
  readonly collectionRate: number;
  readonly late: number;
  readonly spentCash: number;
  readonly spentGoodsValue: number;
  readonly activeSponsorships: number;
  readonly sponsoredFamilies: number;
  readonly unsponsoredNeeds: number;
  readonly funds: readonly SpnOverallFund[];
  readonly topSponsors: readonly { readonly supplierId: string; readonly nameAr: string | null; readonly paid: number; readonly late: number }[];
  readonly forecast: readonly { readonly month: string; readonly due: number }[];
  readonly unsponsored: readonly SpnNeedSummary[];
}

export interface SpnStatementLine {
  readonly familyId: string | null;
  readonly familyLabel: string;
  readonly needNumber: string | null;
  readonly titleAr: string;
  readonly quantity: number | null;
  readonly unitPrice: number | null;
  readonly amount: number;
  readonly occurrences: number;
}

export interface SpnStatementMember {
  readonly memberId: string;
  readonly sponsorNameAr: string | null;
  readonly share: SpnShare;
  readonly sponsorshipId: string;
  readonly sponsorshipNumber: string;
  readonly sponsorshipNameAr: string;
  readonly fixedAmount: number | null;
  readonly total: number;
  readonly lines: readonly SpnStatementLine[];
}

export interface SpnStatementChange {
  readonly kind: 'Added' | 'Ended' | 'CostChanged' | 'AmountChanged';
  readonly textAr: string;
  readonly on: string;
  readonly old: number | null;
  readonly new: number | null;
  readonly reason: string | null;
}

export interface SpnSponsorStatement {
  readonly from: string;
  readonly to: string;
  readonly previousFrom: string;
  readonly hideNames: boolean;
  readonly total: number;
  readonly members: readonly SpnStatementMember[];
  readonly changes: readonly SpnStatementChange[];
}

export type SpnParams = Readonly<Record<string, string | number | boolean | null | undefined>>;
