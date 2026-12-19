/**
 * R2W0 / R2W-FU0 (docs/FINANCE-R2-WEB-BASELINE.md): which Finance rev. 2 reads the API target serves. Set from the
 * route list (`GET /openapi/v1.json` + `grep MapGet|MapPost`), never from the branch name. API: association_api
 * `master` @ f8110ac (R2-FIX-1 #19 + R2-FIX-2 #22) — every read is served, so every flag is true and the R2W-FU steps
 * remove the fallback code paths. A-6's route did not change; its flag follows the API commit (R2-FIX-2 F-1) and one
 * read-only `GET` as the Accountant (200).
 * RAP (2026-12): A-4 and A-5 left with fixed assets and payroll posting, and the Accountant lost A-6 with
 * `Finance.Assets.Manage` (the route is `Funds.AssignAccess` / `Accounts.Manage` only, like the pickers that call it).
 */
export const R2_BASELINE = {
  /** A-1: `LoanId`/`LoanNumber`/`BorrowerName`/`SettlesEntryId`/`PayrollPostingId` on transaction rows. */
  a1TransactionLinks: true,
  /** A-2: `GET /api/finance/loans/pending` (+ `/count`). */
  a2LoansPending: true,
  /** A-3: `GET /api/finance/loans/collections`. */
  a3LoanCollections: true,
  /** A-6: `GET /api/finance/lookups/employees` — RAP: no longer for the Accountant (see above). */
  a6EmployeeLookupForAccountant: false,
  /** I-1: `POST /api/finance/loans/opening` + `PUT /{id}/opening`. */
  i1OpeningLoans: true,
  /** I-5: `CoverageLineItem.PaidBefore`. */
  i5CoveragePaidBefore: true,
} as const;
