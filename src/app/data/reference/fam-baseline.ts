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
    'GET /api/families/{familyId}/members',
    'POST /api/families/{familyId}/members',
    'PUT /api/families/{familyId}/members/{beneficiaryId}',
    'POST /api/families/{familyId}/members/{beneficiaryId}/status',
    'DELETE /api/families/{familyId}/members/{beneficiaryId}',
    'POST /api/families/{familyId}/head',
    'POST /api/families/{familyId}/members/move',
    'POST /api/families/{familyId}/merge',
    'GET /api/families/{familyId}/restructure-blockers',
    'GET /api/families/{familyId}/events',
    'GET /api/education-statuses',
    'GET /api/work-statuses',
    'GET /api/health-statuses',
    'GET /api/income-statuses',
    'GET /api/families/lookups/education-statuses',
    'GET /api/families/lookups/work-statuses',
    'GET /api/families/lookups/health-statuses',
    'GET /api/families/lookups/income-statuses',
    // FAM-A6: the sponsorship form's member picker (`Finance.Sponsorships.Manage`).
    'GET /api/finance/lookups/beneficiaries/{familyId}/members',
  ],
  /** The permission catalog size (FAM-A2): +2 `Inventory.Beneficiaries.Restructure` / `.Members.Health`. */
  catalog: 203,
  /** `GET /api/families` pages 0-based with `pageSize` and `X-Total-Count` (RV6 optional paging). */
  familiesFirstPage: 0,
} as const;
