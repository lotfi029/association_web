/** LR (lending & retirement): the API contracts, mirrored field-for-field from association_api
 * `Inventory.Contracts/Lending/LendingContracts.cs` and `ILendingDirectory.cs`. Enum values travel as names. */

export type UnitStatus =
  'Available' | 'OnLoan' | 'UnderMaintenance' | 'PendingRetirement' | 'Retired' | 'Voided';
export type UnitCondition = 'New' | 'Good' | 'Fair' | 'Poor' | 'Damaged';
export type LendingStatus = 'Draft' | 'Active' | 'PartiallyReturned' | 'Returned' | 'Cancelled';
export type PeriodType = 'Fixed' | 'Open';
export type ReturnOutcome = 'ToStock' | 'ToMaintenance' | 'ToRetirement' | 'Lost';

export interface UnitHolder {
  readonly lendingId: string;
  readonly lendingNumber: string;
  readonly familyId: string;
  readonly beneficiaryId: string | null;
  readonly lentOn: string;
  readonly periodType: PeriodType;
  readonly expectedReturnDate: string | null;
  /** #245: null for who may not read the families (`Inventory.Beneficiaries.View`). */
  readonly familyNumber: string | null;
  readonly familyNameAr: string | null;
  /** The member the loan names; null when it names none. */
  readonly memberNameAr: string | null;
}

export interface LendableUnitSummary {
  readonly id: string;
  readonly unitNumber: string;
  readonly productId: string;
  readonly productNameAr: string;
  /** INV3: the PR or OB that brought the unit in (null for an opening loan). */
  readonly sourceDocumentId: string | null;
  readonly supplierId: string | null;
  readonly warehouseId: string | null;
  readonly serialNumber: string | null;
  readonly status: UnitStatus;
  readonly statusAr: string;
  readonly condition: UnitCondition;
  readonly conditionAr: string;
  readonly acquiredOn: string;
  readonly timesLent: number;
  readonly unitValue: number | null;
  readonly holder: UnitHolder | null;
}

export interface LendableUnitDetail {
  readonly unit: LendableUnitSummary;
  readonly sourceDocumentId: string | null;
  readonly sourceDocumentNumber: string | null;
  readonly notes: string | null;
  /** #245: the retirement request it waits for; null for any other device. */
  readonly retirementRequestId: string | null;
  readonly retirementNumber: string | null;
  /** #245: it was retired as lost, so «عُثر عليه» brings it back. */
  readonly canBeFound: boolean;
}

export interface UnitEventItem {
  readonly id: string;
  readonly occurredAtUtc: string;
  readonly eventType: string;
  readonly eventTypeAr: string;
  readonly statusBefore: UnitStatus | null;
  readonly statusAfter: UnitStatus;
  readonly conditionBefore: UnitCondition | null;
  readonly conditionAfter: UnitCondition;
  readonly warehouseIdBefore: string | null;
  readonly warehouseId: string | null;
  readonly familyId: string | null;
  readonly beneficiaryId: string | null;
  readonly documentType: string | null;
  readonly documentId: string | null;
  readonly documentNumber: string | null;
  readonly note: string | null;
  readonly byEmployeeId: string | null;
  /** #245: as in `UnitHolder`; only the history of one device names it. */
  readonly familyNameAr?: string | null;
}

export interface UnitFacets {
  readonly total: number;
  readonly facets: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

export interface LendingSummary {
  readonly id: string;
  readonly number: string;
  readonly familyId: string;
  readonly beneficiaryId: string | null;
  readonly warehouseId: string;
  readonly purpose: string;
  readonly periodType: PeriodType;
  readonly periodTypeAr: string;
  readonly lentOn: string;
  readonly expectedReturnDate: string | null;
  readonly actualEndDate: string | null;
  readonly status: LendingStatus;
  readonly statusAr: string;
  readonly unitCount: number;
  readonly openUnitCount: number;
  readonly isOverdue: boolean;
  readonly isDueSoon: boolean;
  readonly isOpenFollowUp: boolean;
  readonly daysOut: number | null;
  readonly isHistorical: boolean;
  readonly receiverName: string;
  readonly receiverPhone: string | null;
  /** LR-FIX-1 «قرض قائم». */
  readonly isOpening?: boolean;
  readonly handedOverAtUtc: string | null;
  readonly createdByEmployeeId?: string | null;
  readonly createdAtUtc?: string | null;
  /** #243: null for who may not read the families (`Inventory.Beneficiaries.View`). */
  readonly familyNumber: string | null;
  readonly familyNameAr: string | null;
  readonly familyPhone: string | null;
  /** The member the loan names; null when it names none. */
  readonly memberNameAr: string | null;
  /** What did not come back yet, or waits in the draft; empty when all came back. */
  readonly devices: readonly LendingDevice[];
}

/** The devices of one item on a loan. */
export interface LendingDevice {
  readonly nameAr: string;
  readonly count: number;
}

export interface LendingItemDetail {
  readonly id: string;
  readonly unitId: string;
  readonly unitNumber: string;
  readonly productId: string;
  readonly productNameAr: string;
  readonly serialNumber: string | null;
  readonly conditionOut: UnitCondition;
  readonly conditionOutAr: string;
  readonly notesOut: string | null;
  readonly returnedOn: string | null;
  readonly outcome: string | null;
  readonly outcomeAr: string | null;
  readonly returnId: string | null;
  readonly returnNumber: string | null;
  readonly conditionIn: UnitCondition | null;
  readonly conditionInAr: string | null;
  readonly unitStatus: UnitStatus;
  readonly unitStatusAr: string;
  readonly isOpen: boolean;
}

export interface PeriodChangeItem {
  readonly id: string;
  readonly changeType: string;
  readonly changeTypeAr: string;
  readonly oldPeriodType: PeriodType;
  readonly oldDate: string | null;
  readonly newPeriodType: PeriodType;
  readonly newDate: string | null;
  readonly reason: string;
  readonly byEmployeeId: string;
  readonly atUtc: string;
}

export interface LendingReturnSummary {
  readonly id: string;
  readonly number: string;
  readonly returnedOn: string;
  readonly returnedByName: string;
  readonly warehouseId: string;
  readonly lines: number;
}

export interface LendingAttachmentItem {
  readonly id: string;
  readonly kind: string;
  readonly originalName: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly uploadedAtUtc: string;
}

export interface LendingDetail {
  readonly lending: LendingSummary;
  readonly receiverNationalId: string | null;
  readonly pledgeAttachmentId: string | null;
  readonly createdByEmployeeId: string;
  readonly handedOverByEmployeeId: string | null;
  readonly cancelReason: string | null;
  readonly notes: string | null;
  readonly mergedFromFamilyId: string | null;
  readonly items: readonly LendingItemDetail[];
  readonly periodChanges: readonly PeriodChangeItem[];
  readonly returns: readonly LendingReturnSummary[];
  readonly attachments: readonly LendingAttachmentItem[];
  /** NWF N3: the need a lending was made for (a hidden one has no id or number). */
  readonly needs?: readonly { readonly id: string | null; readonly number: string | null; readonly hidden: boolean }[] | null;
}

export interface LendingTimelineItem {
  readonly atUtc: string;
  readonly kind: string;
  readonly kindAr: string;
  readonly unitNumber: string | null;
  readonly documentNumber: string | null;
  readonly note: string | null;
  readonly byEmployeeId: string | null;
}

export interface CreateLendingCommand {
  readonly familyId: string;
  readonly beneficiaryId: string | null;
  readonly warehouseId: string;
  readonly purpose: string;
  readonly periodType: PeriodType;
  readonly lentOn: string | null;
  readonly expectedReturnDate: string | null;
  readonly receiverName: string;
  readonly receiverNationalId: string | null;
  readonly receiverPhone: string | null;
  readonly isHistorical: boolean;
  readonly notes: string | null;
  readonly unitIds: readonly string[];
}

export interface LendingCreated {
  readonly id: string;
  readonly number: string;
  readonly warnings: readonly string[];
}

export interface LendingPeriodDefault {
  readonly days: number;
  readonly dueSoonDays: number;
  readonly pledgeRequired: boolean;
}

export interface ReturnLineInput {
  readonly lendingItemId: string;
  readonly conditionIn: UnitCondition;
  readonly outcome: ReturnOutcome;
  readonly note: string | null;
}

export interface LendingReturnCreated {
  readonly id: string;
  readonly number: string;
  readonly lendingStatus: LendingStatus;
  readonly retirementRequestId: string | null;
  readonly retirementNumber: string | null;
}

export interface RetirementSummary {
  readonly id: string;
  readonly number: string;
  readonly warehouseId: string;
  readonly reason: string;
  readonly reasonAr: string;
  readonly disposalMethod: string | null;
  readonly disposalMethodAr: string | null;
  readonly status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
  readonly statusAr: string;
  readonly requestedByEmployeeId: string;
  readonly requestedAtUtc: string;
  readonly decidedByEmployeeId: string | null;
  readonly decidedAtUtc: string | null;
  readonly lines: number;
  readonly totalValue: number | null;
  readonly sourceReturnId: string | null;
  readonly canDecide: boolean;
  /** LR-FIX-1: a lost device's line is final (approve only); the request was raised by the caller. */
  readonly hasLostLines?: boolean;
  readonly isMine?: boolean;
  readonly details: string | null;
  /** #245: what it takes out, by item. */
  readonly items: readonly RetirementItemCount[];
}

export interface RetirementItemCount {
  readonly nameAr: string;
  readonly quantity: number;
}

export interface RetirementLineDetail {
  readonly id: string;
  readonly unitId: string | null;
  readonly unitNumber: string | null;
  readonly productId: string;
  readonly productNameAr: string;
  readonly quantity: number;
  readonly previousUnitStatus: string | null;
  readonly unitValueSnapshot: number | null;
  readonly isLost?: boolean;
  /** #245: the device as it is now; null on a quantity line. */
  readonly serialNumber: string | null;
  readonly unitStatus: UnitStatus | null;
  readonly unitStatusAr: string | null;
  readonly condition: UnitCondition | null;
  readonly conditionAr: string | null;
}

export interface RetirementDetail {
  readonly request: RetirementSummary;
  readonly details: string | null;
  readonly decisionNote: string | null;
  readonly lines: readonly RetirementLineDetail[];
  /** #245: the loan whose return raised it. */
  readonly sourceLendingId: string | null;
  readonly sourceLendingNumber: string | null;
  readonly attachments: readonly LendingAttachmentItem[];
}

export interface LendingDashboardRow {
  readonly lendingId: string;
  readonly number: string;
  readonly familyId: string;
  readonly familyNumber: string | null;
  readonly familyNameAr: string | null;
  readonly receiverName: string;
  readonly receiverPhone: string | null;
  readonly lentOn: string;
  readonly expectedReturnDate: string | null;
  readonly openUnits: number;
  readonly daysOut: number;
  /** LR-FIX-1: the household's phone, and the number to call (household first, else the receiver). */
  readonly familyPhone?: string | null;
  readonly contactPhone?: string | null;
}

export interface LendingDashboard {
  readonly available: number;
  readonly onLoan: number;
  readonly openEnded: number;
  readonly overdue: number;
  readonly dueSoon: number;
  readonly underMaintenance: number;
  readonly pendingRetirementRequests: number;
  readonly overdueList: readonly LendingDashboardRow[];
  readonly dueSoonList: readonly LendingDashboardRow[];
  readonly openFollowUpList: readonly LendingDashboardRow[];
  /** #243: loans, where `overdue` and `dueSoon` count devices. */
  readonly overdueLoans: number;
  readonly dueSoonLoans: number;
  readonly openFollowUpLoans: number;
}

export interface SupplierLendingUnits {
  readonly units: number;
  readonly available: number;
  readonly onLoan: number;
  readonly totalLoans: number;
  readonly householdsServed: number;
  readonly retired: number;
  readonly byProduct: readonly {
    readonly productId: string;
    readonly productNameAr: string;
    readonly units: number;
    readonly onLoan: number;
    readonly retired: number;
    readonly timesLent: number;
  }[];
}

// ─── the beneficiary pages (B1) ─────────────────────────────────────────────────────────────────

export interface FamilyLendingSummary {
  readonly openUnits: number;
  readonly overdueUnits: number;
  readonly openEndedUnits: number;
  readonly dueSoonUnits: number;
  readonly totalUnitsEverLent: number;
  readonly returnedOnTime: number;
  readonly returnedLate: number;
  readonly lost: number;
  readonly returnedDamaged: number;
  readonly lastLentOn: string | null;
  readonly lastReturnedOn: string | null;
}

export interface FamilyLendingItem {
  readonly lendingId: string;
  readonly lendingNumber: string;
  readonly lendingStatus: LendingStatus;
  readonly lendingItemId: string;
  readonly unitId: string;
  readonly unitNumber: string;
  readonly productId: string;
  readonly productNameAr: string;
  readonly serialNumber: string | null;
  readonly beneficiaryId: string | null;
  readonly purpose: string;
  readonly warehouseId: string;
  readonly lentOn: string;
  readonly periodType: PeriodType;
  readonly periodTypeAr: string;
  readonly expectedReturnDate: string | null;
  readonly actualEndDate: string | null;
  readonly daysWithFamily: number;
  readonly conditionOut: UnitCondition;
  readonly conditionOutAr: string;
  readonly conditionIn: UnitCondition | null;
  readonly conditionInAr: string | null;
  readonly state: 'open' | 'closed';
  readonly outcome: string | null;
  readonly outcomeAr: string | null;
  readonly returnId: string | null;
  readonly returnNumber: string | null;
  readonly isOverdue: boolean;
  readonly isDueSoon: boolean;
  readonly isOpenFollowUp: boolean;
  readonly returnedLate: boolean;
  readonly canManage: boolean;
  readonly familyId: string;
}

export interface FamilyLendingEvent {
  readonly id: string;
  readonly atUtc: string;
  readonly eventType: string;
  readonly eventTypeAr: string;
  readonly unitNumber: string;
  readonly productNameAr: string;
  readonly documentType: string | null;
  readonly documentId: string | null;
  readonly documentNumber: string | null;
  readonly beneficiaryId: string | null;
  readonly note: string | null;
}

export interface FamilyPledge {
  readonly attachmentId: string;
  readonly lendingId: string;
  readonly lendingNumber: string;
  readonly originalName: string;
  readonly uploadedAtUtc: string;
}

/** «سجل إعارات الصنف» (`GET /api/inventory/items/{id}/lending/history`, the item page's «العُهدة»). */
export interface ProductLendingHistoryRow {
  readonly lendingId: string;
  readonly lendingNumber: string;
  readonly unitId: string;
  readonly unitNumber: string;
  readonly familyId: string;
  readonly lentOn: string;
  readonly returnedOn: string | null;
  readonly days: number;
  readonly conditionOut: UnitCondition;
  readonly conditionOutAr: string;
  readonly conditionIn: UnitCondition | null;
  readonly conditionInAr: string | null;
  readonly outcome: string | null;
  readonly outcomeAr: string | null;
}

/** RP4 «استخدام الأجهزة» (`GET /api/inventory/lendings/reports/utilisation`). */
export interface LendingUtilisationRow {
  readonly productId: string;
  readonly productNameAr: string;
  readonly units: number;
  readonly available: number;
  readonly onLoan: number;
  readonly underMaintenance: number;
  readonly retired: number;
  readonly onLoanPercent: number;
  readonly timesLent: number;
  readonly loansInRange: number;
  readonly averageLoanDays: number | null;
}

/** RP6 «الأجهزة حسب المتبرع» (`GET /api/inventory/lendings/reports/by-donor`); a null supplier = units with no donor. */
export interface LendingByDonorRow {
  readonly supplierId: string | null;
  readonly supplierNameAr: string | null;
  readonly units: number;
  readonly available: number;
  readonly onLoan: number;
  readonly retired: number;
  readonly timesLent: number;
  readonly householdsServed: number;
}

/** INV3 (`LendingItemPageContracts.cs`): the lending item page («العُهدة» on the item page). */
export interface LendingItemHeader {
  readonly itemId: string;
  readonly code: string;
  readonly nameAr: string;
  readonly itemGroupId: string;
  readonly itemGroupNameAr: string | null;
  readonly variantValuesAr: readonly string[];
  readonly defaultLoanDays: number | null;
  /** Null for a reader without `Inventory.Reports.View` (association_docs#249). */
  readonly totalValue: number | null;
}

export interface LendingItemKpis {
  readonly total: number;
  readonly available: number;
  readonly onLoan: number;
  readonly overdue: number;
  readonly dueSoon: number;
  readonly openEnded: number;
  readonly underMaintenance: number;
  readonly pendingRetirement: number;
  readonly retired: number;
  readonly lost: number;
  readonly timesLent: number;
  readonly averageLoanDays: number | null;
}

export interface LendingItemRetirement {
  readonly id: string;
  readonly number: string;
  readonly status: string;
  readonly statusAr: string;
  readonly reason: string;
  readonly reasonAr: string;
  readonly units: number;
  readonly requestedAtUtc: string;
  readonly decidedAtUtc: string | null;
}

export interface LendingItemDonor {
  readonly supplierId: string | null;
  readonly supplierNameAr: string | null;
  readonly units: number;
  readonly byStatus: Readonly<Record<string, number>>;
}

export interface LendingItemOverview {
  readonly header: LendingItemHeader;
  readonly kpis: LendingItemKpis;
  readonly retirements: readonly LendingItemRetirement[];
  readonly donors: readonly LendingItemDonor[];
}

export interface LendingItemEvent {
  readonly unitId: string;
  readonly unitNumber: string;
  readonly event: UnitEventItem;
}

/** D18: one (item, warehouse) whose balance differs from its in-warehouse units. */
export interface LendingReconcileRow {
  readonly itemId: string;
  readonly itemCode: string;
  readonly warehouseId: string;
  readonly balance: number;
  readonly units: number;
}
