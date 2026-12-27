/**
 * PTY (party accounts): the shapes of `/api/finance/party-accounts/*` and the three party reports
 * (`association_api` `Finance.Contracts/Parties/PartyReadContracts.cs`; association_docs modules/finance/party-accounts/04-api.md).
 *
 * Money: every amount is `number | null`. A null means the caller may not see money (only
 * `Beneficiaries.Sponsorships.View`, no `Finance.Transactions.View`) — show «—», never 0.
 */

export type PartyType = 'Sponsor' | 'Family' | 'Association';
export type PartyStatus = 'Active' | 'Closed';
export type PartyDirection = 'In' | 'Out';

/** One party of the list. `id` / `number` are null while the party has no account yet (it shows at zero). */
export interface PartyAccountRow {
  readonly id: string | null;
  readonly number: string | null;
  readonly partyType: PartyType;
  readonly partyId: string | null;
  readonly nameAr: string;
  readonly status: PartyStatus;
  readonly partyActive: boolean;
  readonly balance: number | null;
  readonly waiting: number | null;
  readonly hasWaiting: boolean;
  readonly lastMovementOn: string | null;
}

/** `GET …/facets`: counts per facet group (`type`: Sponsor / Family / Association; `hasWaiting`: true / false). */
export interface PartyAccountFacets {
  readonly total: number;
  readonly facets: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** PTY close-out C: the KPI figures of the list with the same filters; null for a reader without Finance.Transactions.View. */
  readonly totals?: PartyAccountTotals | null;
}

export interface PartyAccountTotals {
  readonly sponsors: number;
  readonly association: number;
  readonly waiting: number;
}

export interface PartyAccountDetail {
  readonly id: string | null;
  readonly number: string | null;
  readonly partyType: PartyType;
  readonly partyId: string | null;
  readonly nameAr: string;
  readonly status: PartyStatus;
  readonly partyActive: boolean;
  readonly freeFundId: string | null;
  readonly freeFundNameAr: string | null;
  readonly balance: number | null;
  readonly waiting: number | null;
  readonly totalIn: number | null;
  readonly totalOut: number | null;
  readonly lastMovementOn: string | null;
}

/** One pocket: `sponsorshipId` null = «رصيد حر»; `spendLimit` null = no limit (or no money permission). */
export interface PartyPocket {
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly sponsorshipId: string | null;
  readonly sponsorshipNumber: string | null;
  readonly sponsorshipNameAr: string | null;
  readonly balance: number | null;
  readonly waiting: number | null;
  readonly spendLimit: number | null;
}

export interface PartyStatementRow {
  readonly date: string;
  readonly transactionId: string | null;
  readonly documentNumber: string | null;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly sponsorshipId: string | null;
  readonly sponsorshipNumber: string | null;
  readonly kind: string;
  readonly direction: PartyDirection;
  readonly counterpartNameAr: string | null;
  readonly in: number | null;
  readonly out: number | null;
  readonly running: number | null;
}

export interface PartyStatementWaiting {
  readonly transactionId: string;
  readonly documentNumber: string;
  readonly date: string;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly sponsorshipId: string | null;
  readonly sponsorshipNumber: string | null;
  readonly kind: string;
  readonly direction: PartyDirection;
  readonly amount: number | null;
}

export interface PartyStatement {
  readonly accountId: string;
  readonly number: string;
  readonly partyType: PartyType;
  readonly nameAr: string;
  readonly from: string;
  readonly to: string;
  readonly fundId: string | null;
  readonly sponsorshipId: string | null;
  readonly opening: number | null;
  readonly rows: readonly PartyStatementRow[];
  readonly waiting: readonly PartyStatementWaiting[];
  readonly closing: number | null;
}

/** `POST …/moves` body. A null sponsorship is the free pocket «رصيد حر» of that fund. */
export interface PartyMoveRequest {
  readonly fromFundId: string;
  readonly fromSponsorshipId: string | null;
  readonly toFundId: string;
  readonly toSponsorshipId: string | null;
  readonly amount: number;
  readonly date: string | null;
  readonly fromAccountId: null;
  readonly toAccountId: null;
}

/** A move's answer; `transferId` / `transferNumber` only for a cross-fund move. */
export interface PartyMoveResult {
  readonly moveId: string;
  readonly transferId: string | null;
  readonly transferNumber: string | null;
  readonly fromBalance: number;
  readonly toBalance: number;
}

export interface PartyListParams {
  readonly type?: PartyType | null;
  readonly search?: string | null;
  readonly hasWaiting?: boolean | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

// ---------------- reports ----------------

export interface PartyBalanceLine {
  readonly accountId: string;
  readonly number: string;
  readonly partyId: string | null;
  readonly nameAr: string;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly sponsorshipId: string | null;
  readonly sponsorshipNumber: string | null;
  readonly balance: number;
}

export interface PartyBalancesReport {
  readonly asOf: string;
  readonly type: PartyType;
  readonly fundId: string | null;
  readonly lines: readonly PartyBalanceLine[];
  readonly total: number;
}

export interface FamilyReceivedLine {
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly sponsorshipId: string | null;
  readonly sponsorshipNumber: string | null;
  readonly payerType: 'Program' | 'Sponsor' | 'Association' | 'Mixed';
  readonly payerNameAr: string;
  readonly amount: number;
}

export interface FamilyReceivedReport {
  readonly from: string;
  readonly to: string;
  readonly familyId: string | null;
  readonly lines: readonly FamilyReceivedLine[];
  readonly total: number;
}

export interface AssociationMoneyLine {
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly fundKind: string;
  readonly balance: number;
}

export interface AssociationMoneyReport {
  readonly asOf: string;
  readonly lines: readonly AssociationMoneyLine[];
  readonly total: number;
}

// ---------------- the party on a transaction ----------------

/** The party a register row is about (the sponsor, else the family; absent = the association's only). */
export interface TransactionParty {
  readonly type: PartyType;
  readonly id: string | null;
  readonly nameAr: string;
}

/** One party line of a document - `posted` rows, else the planned lines of a Draft. */
export interface TransactionPartyLine {
  readonly posted: boolean;
  readonly partyType: PartyType;
  readonly partyId: string | null;
  readonly nameAr: string;
  readonly fundId: string;
  readonly sponsorshipId: string | null;
  readonly kind: string;
  readonly direction: PartyDirection;
  readonly amount: number;
  readonly forNameAr: string | null;
}
