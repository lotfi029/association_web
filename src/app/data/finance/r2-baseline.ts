/**
 * R2W0 (docs/FINANCE-R2-WEB-BASELINE.md): which Finance rev. 2 reads the API target serves. Set from the route list
 * (`GET /openapi/v1.json` + `grep MapGet|MapPost`), never from the branch name — the run's fallback choices are in code,
 * not guessed at runtime. API: association_api `finance-r2` @ e761607 (no `finance-r2-fix1` on the remote).
 *
 * Every flag false = the fallback column of the plan's §6; R2W-FU (PROGRESS) flips them once R2-FIX-1 is pushed.
 */
export const R2_BASELINE = {
  /** A-1: `LoanId`/`LoanNumber`/`BorrowerName`/`SettlesEntryId`/`PayrollPostingId` on transaction rows. */
  a1TransactionLinks: false,
  /** A-2: `GET /api/finance/loans/pending` (+ `/count`). */
  a2LoansPending: false,
  /** A-3: `GET /api/finance/loans/collections`. */
  a3LoanCollections: false,
  /** A-4: `GET /api/finance/assets/purchase-candidates`. */
  a4PurchaseCandidates: false,
  /** A-5: `GET /api/finance/payroll/{id}/accounts`. */
  a5PayrollAccounts: false,
  /** A-6: `GET /api/finance/lookups/employees` for the Accountant (403 on the target). */
  a6EmployeeLookupForAccountant: false,
  /** I-1: `POST /api/finance/loans/opening`. */
  i1OpeningLoans: false,
  /** I-5: `CoverageLineItem.PaidBefore`. */
  i5CoveragePaidBefore: false,
} as const;
