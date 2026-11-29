/** SE-1 (sponsorship engine) — `Finance.Contracts/Programs/ProgramContracts.cs`. Dates are ISO `yyyy-MM-dd`, money numbers. */

export interface ProgramSummary {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly fundId: string;
  readonly fundNameAr: string;
  /** `programStatus` */
  readonly status: string;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly supportsCash: boolean;
  readonly supportsGoods: boolean;
  readonly isDefault: boolean;
  readonly targetFamilies: number | null;
  readonly monthlyBudget: number | null;
  readonly activeEnrollments: number;
  readonly waitingEnrollments: number;
  readonly activeSponsors: number;
  /** What the active commitments pledge this month. */
  readonly monthlyCommitted: number;
}

export interface ProgramItem {
  readonly id: string;
  readonly itemId: string;
  readonly itemNameAr: string;
  readonly itemSku: string | null;
  readonly price: number | null;
  readonly warehouseId: string;
  readonly warehouseNameAr: string;
}

export interface ProgramDetail extends ProgramSummary {
  readonly description: string | null;
  readonly allowsCashSubstitution: boolean;
  readonly leadTimeDays: number;
  readonly eligibleCaseTypeIds: readonly string[];
  readonly eligiblePriorityIds: readonly string[];
  readonly maxMonthlyIncome: number | null;
  readonly notes: string | null;
  readonly createdAtUtc: string;
  readonly activatedAtUtc: string | null;
  readonly closedAtUtc: string | null;
  readonly closeReason: string | null;
  /** The fund can't change once the program has commitments or enrollments. */
  readonly fundLocked: boolean;
  readonly items: readonly ProgramItem[];
}

export interface ProgramSponsor {
  readonly id: string;
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  /** `commitmentKind` */
  readonly kind: string;
  readonly monthlyAmount: number;
  readonly startMonth: string;
  readonly endMonth: string | null;
  readonly isEarmarked: boolean;
  /** `commitmentStatus` */
  readonly status: string;
  /** Set when the commitment belongs to a monthly sponsorship (changed only from it). */
  readonly sponsorshipId: string | null;
  readonly sharedEnrollments: number;
  readonly requiredThisMonth: number;
  readonly notes: string | null;
}

export interface EnrollmentShare {
  readonly programSponsorId: string;
  readonly sponsorNameAr: string;
  readonly percent: number;
}

export interface ProgramEnrollment {
  readonly id: string;
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly needLineId: string | null;
  /** `enrollmentStatus` */
  readonly status: string;
  readonly joinedOn: string | null;
  readonly waitingSince: string | null;
  readonly exitedOn: string | null;
  readonly exitReason: string | null;
  /** `exitSettlement` */
  readonly exitSettlement: string | null;
  readonly sponsorshipId: string | null;
  readonly shares: readonly EnrollmentShare[];
  /** 100 − Σ live shares: what the program's own balance covers. */
  readonly poolPercent: number;
  readonly notes: string | null;
}

export interface ProgramEvent {
  readonly id: string;
  /** `programEventKind` */
  readonly kind: string;
  readonly subjectId: string | null;
  readonly note: string | null;
  readonly byEmployeeId: string | null;
  readonly byNameAr: string | null;
  readonly atUtc: string;
}

export interface ProgramRequest {
  readonly nameAr: string;
  readonly description: string | null;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly supportsCash: boolean;
  readonly supportsGoods: boolean;
  readonly allowsCashSubstitution: boolean;
  readonly leadTimeDays: number | null;
  readonly targetFamilies: number | null;
  readonly monthlyBudget: number | null;
  readonly eligibleCaseTypeIds: readonly string[] | null;
  readonly eligiblePriorityIds: readonly string[] | null;
  readonly maxMonthlyIncome: number | null;
  readonly notes: string | null;
}

export interface CreateProgramRequest extends ProgramRequest {
  readonly fundId: string;
}

export interface SponsorCommitmentRequest {
  readonly monthlyAmount: number;
  readonly startMonth: string;
  readonly endMonth: string | null;
  readonly isEarmarked: boolean;
  readonly notes: string | null;
}

export interface AddSponsorRequest extends SponsorCommitmentRequest {
  readonly sponsorSupplierId: string;
  readonly kind: string;
}

export interface ShareInput {
  readonly programSponsorId: string;
  readonly percent: number;
}

export interface EnrollRequest {
  readonly familyId: string;
  readonly beneficiaryId: string | null;
  readonly needLineId: string | null;
  readonly waiting: boolean;
  readonly notes: string | null;
  readonly shares: readonly ShareInput[] | null;
}

export interface ProgramItemLookup {
  readonly id: string;
  readonly sku: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

export interface ProgramWarehouseLookup {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

/** SE-2: what one enrollment receives. Cash = `amount`; Goods = `quantity` of `programItemId` (the item's stock unit). */
export interface SupportEntry {
  readonly id: string;
  readonly enrollmentId: string;
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly needLineId: string | null;
  readonly needNumber: string | null;
  readonly needCategoryNameAr: string | null;
  /** `supportKind` */
  readonly kind: string;
  readonly amount: number | null;
  readonly programItemId: string | null;
  readonly itemId: string | null;
  readonly itemNameAr: string | null;
  readonly quantity: number | null;
  readonly startDate: string;
  readonly endDate: string | null;
  /** `supportFrequency` */
  readonly frequency: string;
  /** `supportEntryStatus` */
  readonly status: string;
  /** The first occurrence on or after today (null when none is left). */
  readonly nextDue: string | null;
  readonly notes: string | null;
}

export interface SupportEntryRequest {
  readonly needLineId: string | null;
  readonly amount: number | null;
  readonly programItemId: string | null;
  readonly quantity: number | null;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly frequency: string;
  readonly notes: string | null;
}

export interface AddSupportEntryRequest extends SupportEntryRequest {
  readonly enrollmentId: string;
  readonly kind: string;
}

/** SE-2: one due occurrence. `available` / `shortage` run down the list in its order (priority, urgent, date). */
export interface DueRow {
  readonly entryId: string;
  readonly dueDate: string;
  readonly listedFrom: string;
  readonly isListed: boolean;
  readonly isOverdue: boolean;
  readonly enrollmentId: string;
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly needLineId: string | null;
  readonly needNumber: string | null;
  readonly needCategoryNameAr: string | null;
  readonly isUrgent: boolean;
  readonly priorityId: string | null;
  readonly priorityNameAr: string | null;
  readonly priorityRank: number | null;
  readonly priorityColorToken: string | null;
  readonly kind: string;
  readonly frequency: string;
  readonly amount: number | null;
  readonly programItemId: string | null;
  readonly itemId: string | null;
  readonly itemNameAr: string | null;
  readonly warehouseId: string | null;
  readonly warehouseNameAr: string | null;
  readonly quantity: number | null;
  readonly unitValue: number | null;
  readonly value: number;
  readonly available: number;
  readonly shortage: number;
  /** SE-3 `lineFunding`: Sponsor / Pool / PoolAdvance / Stock / Held. */
  readonly funding: string;
}

export interface DueGoodsTotal {
  readonly itemId: string;
  readonly itemNameAr: string;
  readonly warehouseId: string;
  readonly warehouseNameAr: string;
  readonly required: number;
  readonly available: number;
  readonly shortage: number;
  readonly value: number;
}

/** SE-2: `GET /api/finance/programs/{id}/due?from&to&listedOnly` (≤ 366 days). */
export interface ProgramDueList {
  readonly programId: string;
  readonly from: string;
  readonly to: string;
  readonly today: string;
  readonly leadTimeDays: number;
  readonly cashRequired: number;
  readonly cashAvailable: number;
  readonly cashShortage: number;
  readonly goodsValue: number;
  readonly goods: readonly DueGoodsTotal[];
  readonly rows: readonly DueRow[];
}

/** SE-2: `GET …/enrollments/{id}/need-lines` - the family's open lines (Health applied). */
export interface ProgramNeedLineOption {
  readonly id: string;
  readonly needNumber: string;
  readonly categoryNameAr: string | null;
  readonly beneficiaryId: string | null;
  /** `needLineStatus` */
  readonly status: string;
  readonly isUrgent: boolean;
}

/** SE-3: one sponsor's money on a program. `balance` = contributed − charged (negative = he owes); `debt` = what the pool
 * advanced for him. */
export interface ProgramSponsorFunding {
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly isEarmarked: boolean;
  readonly contributed: number;
  readonly charged: number;
  readonly balance: number;
  readonly debt: number;
}

/** SE-3: `GET …/funding`. `pool` = money in − money out − what earmarked sponsors still hold. */
export interface ProgramFunding {
  readonly programId: string;
  readonly moneyIn: number;
  readonly moneyOut: number;
  readonly pool: number;
  readonly sponsors: readonly ProgramSponsorFunding[];
}

export interface ProgramContributionRequest {
  readonly supplierId: string;
  readonly accountId: string;
  readonly amount: number;
  readonly date: string;
  readonly paymentMethod: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
}

export interface OrderRowInput {
  readonly entryId: string;
  readonly dueDate: string;
}

export interface EmergencyOrderRequest {
  readonly enrollmentId: string;
  readonly kind: string;
  readonly amount: number | null;
  readonly programItemId: string | null;
  readonly quantity: number | null;
  readonly needLineId: string | null;
  readonly reason: string;
}

export interface ApproveOrderRequest {
  readonly accountId: string | null;
  readonly categoryId: string | null;
  readonly paymentMethod: string | null;
  readonly unitValues: readonly { readonly lineId: string; readonly unitValue: number }[] | null;
}

/** SE-3: «أمر صرف». `status` = `programOrderStatus`. */
export interface ProgramOrderSummary {
  readonly id: string;
  readonly number: string;
  readonly kind: string;
  readonly isEmergency: boolean;
  readonly reason: string | null;
  readonly status: string;
  readonly lineCount: number;
  readonly confirmedCount: number;
  readonly value: number;
  readonly quantity: number | null;
  readonly preparedBy: string;
  readonly preparedByNameAr: string | null;
  readonly preparedAtUtc: string;
  readonly approvedBy: string | null;
  readonly approvedByNameAr: string | null;
  readonly approvedAtUtc: string | null;
  readonly cancelReason: string | null;
  readonly completedAtUtc: string | null;
}

export interface OrderCharge {
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly amount: number;
  readonly debtAmount: number;
}

export interface ProgramOrderLine {
  readonly id: string;
  readonly enrollmentId: string;
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly entryId: string | null;
  readonly dueDate: string | null;
  readonly needLineId: string | null;
  readonly needNumber: string | null;
  readonly kind: string;
  readonly amount: number | null;
  readonly itemId: string | null;
  readonly itemNameAr: string | null;
  readonly warehouseId: string | null;
  readonly warehouseNameAr: string | null;
  readonly quantity: number | null;
  readonly unitValue: number | null;
  readonly value: number;
  readonly funding: string;
  readonly poolPart: number;
  readonly debtAmount: number;
  readonly transactionId: string | null;
  readonly transactionNumber: string | null;
  /** `transactionStatus` */
  readonly transactionStatus: string | null;
  readonly issueDocumentId: string | null;
  readonly issueNumber: string | null;
  /** V3 document status */
  readonly issueStatus: string | null;
  /** `deliveryState` */
  readonly delivery: string;
  readonly deliveryNote: string | null;
  readonly deliveredAtUtc: string | null;
  readonly proofFileName: string | null;
  readonly charges: readonly OrderCharge[];
}

export interface ProgramOrderDetail {
  readonly order: ProgramOrderSummary;
  readonly lines: readonly ProgramOrderLine[];
}

// SE-4: in-kind supply, the sponsor statement, reminders, forecast, dashboard and the family timeline.

export interface GoodsContributionRequest {
  readonly supplierId: string;
  readonly programItemId: string;
  readonly quantity: number;
  /** null = the program price, else the item's stock value. */
  readonly unitValue: number | null;
  readonly date: string;
  readonly notes: string | null;
}

/** `status`: Pending (the receipt is not submitted yet), Counted (submitted) or Void (cancelled). */
export interface GoodsContribution {
  readonly id: string;
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly itemId: string;
  readonly itemNameAr: string;
  readonly warehouseId: string;
  readonly warehouseNameAr: string;
  readonly quantity: number;
  readonly unitValue: number;
  readonly value: number;
  readonly receivedOn: string;
  readonly notes: string | null;
  readonly status: string;
  readonly receiptId: string | null;
  readonly receiptNumber: string | null;
  readonly createdAtUtc: string;
}

export interface StatementMonth {
  readonly month: string;
  readonly required: number;
  readonly cash: number;
  readonly goods: number;
  readonly paid: number;
  readonly difference: number;
  readonly running: number;
}

/** `kind` Cash or Goods. */
export interface StatementPayment {
  readonly date: string;
  readonly kind: string;
  readonly number: string | null;
  readonly amount: number;
  readonly detail: string | null;
}

export interface StatementFamily {
  readonly label: string;
  readonly familyId: string | null;
  readonly familyNumber: string | null;
  readonly percent: number;
  readonly isActive: boolean;
  readonly received: number;
}

export interface SponsorStatement {
  readonly programId: string;
  readonly programNumber: string;
  readonly programNameAr: string;
  readonly commitmentId: string;
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly sponsorPhone: string | null;
  readonly kind: string;
  readonly monthlyAmount: number;
  readonly startMonth: string;
  readonly endMonth: string | null;
  readonly status: string;
  readonly isEarmarked: boolean;
  readonly from: string;
  readonly to: string;
  readonly namesHidden: boolean;
  readonly totalRequired: number;
  readonly totalCash: number;
  readonly totalGoods: number;
  readonly totalPaid: number;
  readonly remaining: number;
  readonly balance: number;
  readonly debt: number;
  readonly months: readonly StatementMonth[];
  readonly payments: readonly StatementPayment[];
  readonly families: readonly StatementFamily[];
}

export interface SponsorReminder {
  readonly commitmentId: string;
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly phone: string | null;
  readonly thisMonthRequired: number;
  readonly thisMonthPaid: number;
  readonly requiredToDate: number;
  readonly paidToDate: number;
  readonly remaining: number;
  readonly monthsBehind: number;
}

export interface SponsorReminderList {
  readonly programId: string;
  readonly programNameAr: string;
  readonly month: string;
  readonly sponsors: readonly SponsorReminder[];
}

export interface ForecastMonth {
  readonly month: string;
  readonly cashRequired: number;
  readonly goodsValue: number;
  readonly rows: number;
  readonly committed: number;
  /** committed − cash required (negative = short). */
  readonly gap: number;
  readonly projectedPool: number;
}

export interface ProgramForecast {
  readonly programId: string;
  readonly today: string;
  readonly pool: number;
  readonly months: readonly ForecastMonth[];
}

export interface DashboardDue {
  readonly rows: number;
  readonly heldRows: number;
  readonly cashRequired: number;
  readonly cashShortage: number;
  readonly goodsValue: number;
}

export interface ProgramDashboard {
  readonly programId: string;
  readonly today: string;
  readonly activeEnrollments: number;
  readonly waitingEnrollments: number;
  readonly pausedEnrollments: number;
  readonly exitedEnrollments: number;
  readonly targetFamilies: number | null;
  readonly activeSponsors: number;
  readonly committedThisMonth: number;
  readonly cashThisMonth: number;
  readonly goodsThisMonth: number;
  readonly collectedThisMonth: number;
  readonly moneyIn: number;
  readonly moneyOut: number;
  readonly pool: number;
  readonly earmarkedHeld: number;
  readonly sponsorsOwe: number;
  readonly pendingGoodsValue: number;
  readonly preparedOrders: number;
  readonly approvedOrders: number;
  readonly pendingDeliveries: number;
  readonly deliveredThisMonth: number;
  readonly overdueRows: number;
  readonly next30: DashboardDue;
}

/** `kind`: Enrolled, Waitlisted, Exited, EntryStarted, EntryEnded, Support (`state` Pending / Delivered / NotReceived). */
export interface FamilyTimelineEvent {
  readonly date: string;
  readonly kind: string;
  readonly programId: string;
  readonly programNumber: string;
  readonly programNameAr: string;
  readonly supportKind: string | null;
  readonly amount: number | null;
  readonly itemNameAr: string | null;
  readonly quantity: number | null;
  readonly value: number | null;
  readonly reference: string | null;
  readonly state: string | null;
  readonly note: string | null;
}
