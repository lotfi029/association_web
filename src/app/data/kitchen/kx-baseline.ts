/**
 * KXW-0 (FR-017, docs/KITCHEN-EXTRAS-WEB-PLAN.md): the API commit the extras screens were built and proved against,
 * set from that commit's route table (`ProductionExtraEndpoints.cs`, `ReportEndpoints.cs`), never from a branch name.
 * API: association_api `kitchen-extras` @ `f646be4` (fe3afe1 + KXF-4 + KXF-5) — PR #28, not yet on master. Before the
 * web PR leaves draft (W12): move this to the merged master commit and re-run the KXW-0 route proof.
 */
export const KX_BASELINE = {
  apiCommit: 'f646be4',
  /** Every §1 route answered at that commit (the KXW-0 proof, quoted in PROGRESS `## KXW-0`). */
  routes: [
    'POST /api/kitchen/extras/preview',
    'POST /api/kitchen/extras',
    'GET /api/kitchen/extras',
    'GET /api/kitchen/extras/{id}',
    'GET /api/kitchen/extras/badge',
    'PUT /api/kitchen/extras/{id}/approve',
    'PUT /api/kitchen/extras/{id}/reject',
    'PUT /api/kitchen/extras/{id}/cancel',
    'PUT /api/kitchen/extras/{id}/reduce',
    'GET /api/kitchen/lookups/production-meals',
    'GET /api/kitchen-reports/extras',
  ],
  /** `GET /api/kitchen/extras` pages only when `page` is sent — 0-based, `pageSize` ≤ 500, total in `X-Total-Count`. */
  extrasListFirstPage: 0,
  /** KXF-5: `status=needsAction` and `requestedByNameAr` / `sourceResolvedAtUtc` on the summary. */
  kxf5NeedsActionAndRequester: true,
} as const;
