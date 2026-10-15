/**
 * KXW-0 (FR-017, docs/KITCHEN-EXTRAS-WEB-PLAN.md): the API commit the extras screens were built and proved against,
 * set from that commit's route table (`ProductionExtraEndpoints.cs`, `ReportEndpoints.cs`), never from a branch name.
 * API: association_api master @ `eb767d1` (R4: master's head at proof time) = PR #28 `kitchen-extras` (merged as
 * `b406adb`; KXF-1…KXF-5 on KX-A0…A6) + PR #29 KXF-6 (P4–P7). No KRF. Proved by `e2e/cloud/kxw0.mjs` and `kxw.mjs`
 * (PROGRESS `## KXW-6 (post-merge)`). Built at `f646be4` (KXW-0…6), before #28 merged.
 */
export const KX_BASELINE = {
  apiCommit: 'eb767d1',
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
