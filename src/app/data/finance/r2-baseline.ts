/**
 * R2W0 / R2W-FU0 (docs/FINANCE-R2-WEB-BASELINE.md): which Finance rev. 2 reads the API target serves. Set from the
 * route list (`GET /openapi/v1.json` + `grep MapGet|MapPost`), never from the branch name. API: association_api
 * `master` @ f8110ac (R2-FIX-1 #19 + R2-FIX-2 #22) — every read is served, so every flag is true and the R2W-FU steps
 * remove the fallback code paths. A-6's route did not change; its flag follows the API commit (R2-FIX-2 F-1 adds
 * `Finance.Assets.Manage` to the lookup's gate) and one read-only `GET` as the Accountant (200).
 */
export const R2_BASELINE = {
  /** A-1: `LoanId`/`LoanNumber`/`BorrowerName`/`SettlesEntryId`/`PayrollPostingId` on transaction rows. */
  a1TransactionLinks: true,
  /** A-2: `GET /api/finance/loans/pending` (+ `/count`). */
  a2LoansPending: true,
  /** A-3: `GET /api/finance/loans/collections`. */
  a3LoanCollections: true,
  /** A-4: `GET /api/finance/assets/purchase-candidates`. */
  a4PurchaseCandidates: true,
  /** A-5: `GET /api/finance/payroll/{id}/accounts`. */
  a5PayrollAccounts: true,
  /** A-6: `GET /api/finance/lookups/employees` for the Accountant (`Finance.Assets.Manage`, R2-FIX-2). */
  a6EmployeeLookupForAccountant: true,
  /** I-1: `POST /api/finance/loans/opening` + `PUT /{id}/opening`. */
  i1OpeningLoans: true,
  /** I-5: `CoverageLineItem.PaidBefore`. */
  i5CoveragePaidBefore: true,
} as const;
