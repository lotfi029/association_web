// R2W1 — copied from association_api `Finance.Contracts/Payroll/PayrollContracts.cs` (finance-r2 @ e761607). Department
// totals only — no employee id or name anywhere (SR-8.5). `status` = PayrollStatus, document `kind` = Payment|Owed.

export interface PayrollLineInput {
  readonly departmentId: string;
  readonly gross: number;
  readonly insurance: number;
  readonly tax: number;
  readonly other: number;
  readonly employerShare: number;
  readonly fundId: string;
}

export interface PayrollAccountInput {
  readonly fundId: string;
  readonly accountId: string;
}

export interface PayrollPostDocument {
  readonly transactionId: string;
  readonly number: string;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly amount: number;
}

export interface PayrollPostEntry {
  readonly entryId: string;
  readonly number: string;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly partyText: string;
  readonly amount: number;
}

export interface PayrollPostResult {
  readonly payments: readonly PayrollPostDocument[];
  readonly owed: readonly PayrollPostEntry[];
}

export interface PayrollLineItem {
  readonly id: string;
  readonly departmentId: string;
  readonly departmentName: string;
  readonly headcount: number;
  readonly gross: number;
  readonly insurance: number;
  readonly tax: number;
  readonly other: number;
  readonly employerShare: number;
  readonly net: number;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly transactionId: string | null;
}

export interface PayrollDocumentItem {
  readonly id: string;
  readonly number: string;
  readonly kind: string;
  readonly fundId: string;
  readonly amount: number;
  readonly status: string;
  readonly partyText: string | null;
}

export interface PayrollItem {
  readonly id: string;
  readonly number: string;
  readonly year: number;
  readonly month: number;
  readonly noPayroll: boolean;
  readonly gross: number;
  readonly insurance: number;
  readonly tax: number;
  readonly other: number;
  readonly employerShare: number;
  readonly net: number;
  readonly status: string;
  readonly postedAtUtc: string | null;
  readonly reversedAtUtc: string | null;
  readonly reverseReason: string | null;
  readonly lines: readonly PayrollLineItem[];
  readonly documents: readonly PayrollDocumentItem[];
}

/** R2-FIX-1 A-5 `GET /payroll/{id}/accounts` (Payroll.Post): per paying fund, its active accounts; `available` = the
 * balance less the outflow of the account's pending documents. */
export interface PayrollAccountOption {
  readonly id: string;
  readonly nameAr: string;
  readonly type: string;
  readonly balance: number;
  readonly available: number;
}

export interface PayrollFundAccounts {
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly net: number;
  readonly accounts: readonly PayrollAccountOption[];
}
