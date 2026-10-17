/**
 * BS-W0 (beneficiary and sponsorship changes): the API commit the BS screens are built and proved against, set from
 * that commit's route table (`BeneficiaryEndpoints.cs`, `BeneficiaryAttachmentEndpoints.cs`,
 * `BeneficiaryLookupEndpoints.cs`, `SponsorshipEndpoints.cs`, `FinanceReportEndpoints.cs`), never from a branch name.
 * API: association_api `ben-sponsor-changes` @ `7f2cadd` (PR #30, BS-A0…A9). Proved by `e2e/cloud/bsw0.mjs` (PROGRESS
 * `## BS-W0`). The web release is coupled to that PR (R1): merge and deploy together.
 */
export const BS_BASELINE = {
  apiCommit: '7f2cadd',
  /** Routes that answer at that commit (each non-404 for Admin). */
  routes: [
    'GET /api/beneficiaries/lookups/priorities',
    'GET /api/beneficiary-priorities',
    'GET /api/beneficiaries/{id}/attachments',
    'DELETE /api/beneficiaries/{id}',
    'GET /api/finance/sponsorships/dashboard',
    'GET /api/finance/reports/sponsorships/monthly',
    'GET /api/finance/reports/sponsorships/sponsors-due',
    'GET /api/finance/reports/sponsorships/paid-out',
    'GET /api/finance/reports/overdue-aging',
  ],
  /** Routes removed at that commit (404): Needs (BS-A1). */
  removed: ['GET /api/needs', 'GET /api/beneficiaries/{id}/needs', 'GET /api/inventory/reports/needs-fulfilment'],
  /** The permission catalog size (BS-A7): −6 Needs/OverrideEntitlement, +3 attachments/delete. */
  catalog: 201,
  /** R-S2/R-S3/R-S4 page 0-based with `pageSize`; R-S1 is not paged (K2). */
  sponsorReportsFirstPage: 0,
} as const;
