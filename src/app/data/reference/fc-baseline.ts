/**
 * FC (families run, FAMILY-MODULE-ONE-SESSION-PLAN W2–W4): the API commit the case-study, needs and export screens are
 * built and proved against, set from that commit's route table (`CaseDataEndpoints.cs`, `NeedEndpoints.cs`,
 * `ExportEndpoints.cs`), never from a branch name. API: association_api `claude/zen-tesla-fhzde4` @ `7f00945` (A5; draft
 * PR #36). RELEASE-1 (the rename) is the earlier pair API `809361e` + web W1 `f246246`; this baseline is RELEASE-2's.
 * Proved by `e2e/cloud/fcw1.mjs`, `fcw2.mjs`, `exw1.mjs`.
 */
export const FC_BASELINE = {
  apiCommit: '7f00945',
  routes: [
    'GET /api/families/lookups/case/{kind}',
    'GET /api/governorates',
    'GET /api/centers',
    'GET /api/villages',
    'GET /api/income-types',
    'GET /api/expense-types',
    'GET /api/document-types',
    'GET /api/families/{id}/incomes',
    'PUT /api/families/{id}/incomes',
    'GET /api/families/{id}/expenses',
    'PUT /api/families/{id}/expenses',
    'GET /api/families/{id}/housing',
    'PUT /api/families/{id}/housing',
    'GET /api/families/{id}/research',
    'PUT /api/families/{id}/research',
    'GET /api/families/{id}/history',
    'GET /api/need-categories/tree',
    'GET /api/families/lookups/need-tree',
    'GET /api/families/{id}/needs',
    // NWF N1: the need lines are gone (410); a need is one item with a type.
    'POST /api/families/{id}/needs',
    'PUT /api/needs/{id}',
    'POST /api/needs/{id}/documents',
    'GET /api/waiting-list',
    'GET /api/waiting-list/counts',
    'GET /api/families/{id}/export',
    'GET /api/families/export/blank-form',
  ],
  /** The permission catalog size (A4): +1 `Inventory.Beneficiaries.Export`. */
  catalog: 204,
  /** `GET /api/waiting-list` pages 0-based (RV6 optional paging) with `X-Total-Count`. */
  waitingFirstPage: 0,
} as const;
