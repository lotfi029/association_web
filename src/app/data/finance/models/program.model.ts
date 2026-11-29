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
