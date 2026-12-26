// R2W1 — copied from association_api `Finance.Contracts/Entries/EntryContracts.cs` (finance-r2 @ e761607). Enums travel
// as names: `template` = EntryTemplate, places = EntryPlace, `status` = EntryStatus.

/** The body of `POST /entries`, `PUT /entries/{id}` and `POST /entries/preview`. */
export interface EntryInput {
  readonly template: string;
  readonly date: string;
  readonly amount: number;
  readonly fundId: string;
  readonly fromPlace: string | null;
  readonly toPlace: string | null;
  readonly fromCategoryId: string | null;
  readonly toCategoryId: string | null;
  readonly partySupplierId: string | null;
  readonly partyText: string | null;
  readonly relatedTransactionId: string | null;
  readonly sourceEntryId: string | null;
  readonly description: string;
  readonly reason: string | null;
  readonly reference: string | null;
}

export interface EntryPreview {
  readonly sentence: string;
}

export interface EntryItem {
  readonly id: string;
  readonly number: string;
  readonly template: string;
  readonly date: string;
  readonly amount: number;
  readonly fromPlace: string;
  readonly toPlace: string;
  readonly fromCategoryId: string | null;
  readonly fromCategoryNameAr: string | null;
  readonly toCategoryId: string | null;
  readonly toCategoryNameAr: string | null;
  readonly partySupplierId: string | null;
  readonly partyName: string | null;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly relatedTransactionId: string | null;
  readonly sourceEntryId: string | null;
  readonly loanId: string | null;
  readonly payrollPostingId: string | null;
  readonly openAmount: number | null;
  readonly description: string;
  readonly reason: string | null;
  readonly reference: string | null;
  readonly status: string;
  readonly reversalOfId: string | null;
  readonly reversedByEntryId: string | null;
  readonly isSystemGenerated: boolean;
  readonly hasAttachment: boolean;
  readonly attachmentFileName: string | null;
  readonly createdBy: string | null;
  readonly approvedBy: string | null;
  readonly approvedAtUtc: string | null;
  readonly rejectReason: string | null;
  readonly sentence: string;
}

export interface EntryFilters {
  readonly template?: string | null;
  readonly status?: string | null;
  readonly fundId?: string | null;
  readonly from?: string | null;
  readonly to?: string | null;
  /** FRD-A5: only the entries with an open amount left (the rows of `GET /entries/open`, both sides). */
  readonly open?: boolean | null;
  /** Only what the caller created. */
  readonly createdByMe?: boolean | null;
  /** 0-based. */
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

/** `GET /entries/open?side=weOwe|owedToUs&fundId`. */
export interface OpenAmountItem {
  readonly entryId: string;
  readonly number: string;
  readonly template: string;
  readonly date: string;
  readonly partySupplierId: string | null;
  readonly partyName: string;
  readonly amount: number;
  readonly openAmount: number;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly description: string;
  readonly payrollPostingId: string | null;
  readonly loanId: string | null;
}
