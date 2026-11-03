/** SPM (plan §1): a «بند كفالة» - `Beneficiaries.Contracts.SponsorshipNeedLine`. `status`: Open (مفتوح) · Waiting (انتظار) ·
 * InProgress (مكفول, M1) · Fulfilled · Cancelled (ملغى). */
export interface SponsorshipNeedLine {
  readonly id: string;
  readonly needId: string;
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly villageNameAr: string | null;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly categoryId: string;
  readonly categoryNameAr: string;
  readonly rootId: string;
  readonly rootNameAr: string;
  readonly monthlyAmount: number;
  readonly status: string;
  readonly priority: string;
  readonly statusDate: string;
  readonly requestedOn: string;
  readonly isSensitive: boolean;
}

export interface LinkedSponsorship {
  readonly sponsorshipId: string;
  readonly number: string;
  readonly sponsorSupplierId: string;
  readonly sponsorNameAr: string;
  readonly monthlyAmount: number;
  readonly activeInMonth: boolean;
  readonly status: string;
}

/** Money (`covered`, `uncovered`, linked amounts) is null / 0 without `Finance.Sponsorships.View`. */
export interface FamilySponsorshipNeed {
  readonly line: SponsorshipNeedLine;
  readonly covered: number | null;
  readonly uncovered: number | null;
  readonly sponsorships: readonly LinkedSponsorship[];
}

export interface AddSponsorshipNeedRequest {
  readonly categoryId: string;
  readonly beneficiaryId: string | null;
  readonly monthlyAmount: number;
  readonly priority: 'Normal' | 'Urgent';
}
