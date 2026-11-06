/**
 * LR (lending & retirement, `docs/LENDING-RETIREMENT-PLAN.md` W1–W4): the API commit the lending screens are built and
 * proved against, set from that commit's route table (`LendingEndpoints.cs`, `FamilyLendingEndpoints.cs`), never from a
 * branch name. API: association_api `claude/lending-retirement-inventory-crd699` @ `34a3843` (LR-FIX-1; draft PR #40).
 * Coupled release: this web merges and deploys together with that API PR.
 */
export const LR_BASELINE = {
  apiCommit: '34a3843',
  routes: [
    'GET /api/inventory/lendable-units',
    'GET /api/inventory/lendable-units/facets',
    'GET /api/inventory/lendable-units/{id}',
    'GET /api/inventory/lendable-units/{id}/history',
    'POST /api/inventory/lendable-units/register',
    'PUT /api/inventory/lendable-units/{id}/maintenance',
    'PUT /api/inventory/lendable-units/{id}/condition',
    'POST /api/inventory/lendable-units/{id}/found',
    'PUT /api/inventory/products/{id}/lendable',
    'GET /api/inventory/lendings',
    'GET /api/inventory/lendings/dashboard',
    'GET /api/inventory/lendings/period-default',
    'GET /api/inventory/lendings/suppliers/{id}/units',
    'GET /api/inventory/lendings/products/{id}/history',
    'GET /api/inventory/lendings/reports/utilisation',
    'GET /api/inventory/lendings/reports/by-donor',
    'GET /api/inventory/lendings/{id}',
    'GET /api/inventory/lendings/{id}/timeline',
    'GET /api/inventory/lendings/{id}/pledge.pdf',
    'POST /api/inventory/lendings',
    'POST /api/inventory/lendings/opening',
    'PUT /api/inventory/lendings/{id}/cancel',
    'PUT /api/inventory/lendings/{id}/handover',
    'PUT /api/inventory/lendings/{id}/period',
    'POST /api/inventory/lendings/{id}/returns',
    'POST /api/inventory/lendings/{id}/attachments',
    'GET /api/inventory/lending-returns/{id}/receipt.pdf',
    'GET /api/inventory/lending-attachments/{id}',
    'GET /api/inventory/retirement-requests',
    'GET /api/inventory/retirement-requests/{id}',
    'POST /api/inventory/retirement-requests',
    'POST /api/inventory/retirement-requests/{id}/attachments',
    'PUT /api/inventory/retirement-requests/{id}/approve',
    'PUT /api/inventory/retirement-requests/{id}/reject',
    'PUT /api/inventory/retirement-requests/{id}/cancel',
    'GET /api/families/{id}/lendings/summary',
    'GET /api/families/{id}/lendings',
    'GET /api/families/{id}/lendings/events',
    'GET /api/families/{id}/lendings/attachments',
    'GET /api/families/{id}/lendings/attachments/{attachmentId}',
    'GET /api/families/{id}/lendings/need-links',
    'GET /api/families/{id}/lendings/member-counts',
    'GET /api/families/{id}/lendings/export.csv',
    'GET /api/families/{id}/lendings/statement',
  ],
  /** The permission catalog size: +4 (`Inventory.Lending.View/Manage`, `Inventory.Retirement.Request/Approve`). */
  catalog: 208,
  /** Lists page 0-based with `X-Total-Count` (≤ 200 a page). */
  firstPage: 0,
} as const;
