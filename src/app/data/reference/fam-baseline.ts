/**
 * FAM-W0/W1 (families, FAMILIES-PLAN option C): the API commit the family screens are built and proved against, set from
 * that commit's route table (`BeneficiaryEndpoints.cs`, `FamilyMemberEndpoints.cs`, `FamilyRestructureEndpoints.cs`,
 * `FamilyLookupEndpoints.cs`, `SponsorshipEndpoints.cs`), never from a branch name.
 * API: association_api `claude/relaxed-gates-rnwsiy` @ `c08a0a6` (draft PR #34, FAM-A0…A6). Proved by
 * `e2e/cloud/famw1.mjs` … `famw3.mjs` (PROGRESS `## FAM-W1` … `## FAM-W4`). The web release is coupled to that PR: merge and deploy together.
 */
export const FAM_BASELINE = {
  apiCommit: 'c08a0a6',
  /** Routes that answer at that commit. */
  routes: [
    'GET /api/beneficiaries/{familyId}/members',
    'POST /api/beneficiaries/{familyId}/members',
    'PUT /api/beneficiaries/{familyId}/members/{memberId}',
    'POST /api/beneficiaries/{familyId}/members/{memberId}/status',
    'DELETE /api/beneficiaries/{familyId}/members/{memberId}',
    'POST /api/beneficiaries/{familyId}/head',
    'POST /api/beneficiaries/{familyId}/members/move',
    'POST /api/beneficiaries/{familyId}/merge',
    'GET /api/beneficiaries/{familyId}/restructure-blockers',
    'GET /api/beneficiaries/{familyId}/events',
    'GET /api/education-statuses',
    'GET /api/work-statuses',
    'GET /api/health-statuses',
    'GET /api/income-statuses',
    'GET /api/beneficiaries/lookups/education-statuses',
    'GET /api/beneficiaries/lookups/work-statuses',
    'GET /api/beneficiaries/lookups/health-statuses',
    'GET /api/beneficiaries/lookups/income-statuses',
    // FAM-A6: the sponsorship form's member picker (`Finance.Sponsorships.Manage`).
    'GET /api/finance/lookups/beneficiaries/{familyId}/members',
  ],
  /** The permission catalog size (FAM-A2): +2 `Inventory.Beneficiaries.Restructure` / `.Members.Health`. */
  catalog: 203,
  /** `GET /api/beneficiaries` pages 0-based with `pageSize` and `X-Total-Count` (RV6 optional paging). */
  familiesFirstPage: 0,
} as const;
