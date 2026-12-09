/**
 * KW0 (KITCHEN-V2-WEB-PLAN §0, §10): the Kitchen V2 contract this web branch is written against - API `kitchen-v2` @ the
 * commit below (KV2 + KV2-RV + the KW2 follow-ups). `removedPrefixes` are the kitchen routes that answer 410 there
 * (`KitchenGoneEndpoints.Gone`); `scripts/kv2-route-gate.mjs` fails when a source file under `src/` names one. A prefix
 * matches on a path boundary only (`/api/kitchen/stock` never matches `/api/kitchen/store`).
 */
export const KV2_BASELINE = {
  apiCommit: '441b309',
  catalog: 185,
  removedPrefixes: [
    '/api/meals',
    '/api/meal-batches',
    '/api/meal-distributions',
    '/api/meal-waste',
    '/api/material-requests',
    '/api/material-returns',
    '/api/material-write-offs',
    '/api/kitchen-deliveries',
    '/api/production-plans',
    '/api/production-orders',
    '/api/kitchen-reports',
    '/api/kitchen-dashboard',
    '/api/kitchen/stock',
    '/api/kitchen/sponsors',
    '/api/kitchen/reports/meals-by-sponsor',
    '/api/kitchen/lookups/production-meals',
    // KPW-1: planning removed.
    '/api/kitchen/operational-plans',
    '/api/kitchen/meal-plans',
    // MSP: the planning reports went with planning.
    '/api/kitchen/reports/missed',
    '/api/kitchen/reports/planning-history',
    // KST: kitchen staff removed (`/api/kitchens/{id}/staff` is a template - no prefix to match).
    '/api/kitchen/staff-dashboard',
    '/api/kitchen/staff',
    // PNK: kitchens, seasons and production requests removed (the line stands alone).
    '/api/kitchens',
    '/api/kitchen/seasons',
    '/api/kitchen/reports/season',
    '/api/kitchen/production-requests',
    '/api/kitchen/fund',
    // KL-A1: extras need no approval (`/api/kitchen/extras/{id}/approve|reject` are templates - no prefix to match).
    '/api/kitchen/extras/badge',
    // KLF: «جهات الصرف» removed (distributions go to families, sponsors or general).
    '/api/kitchen/destinations',
  ],
} as const;
