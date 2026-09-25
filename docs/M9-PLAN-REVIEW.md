# Review: M9 plan (association_web, approved with 6 corrections)

**Verdict:** Approved. The M9 plan (`docs/WEB-FIX-PLAN.md` §2, phases M9.1–M9.4) correctly scopes
the fix session against `docs/WEB-M1-M8-IMPLEMENTATION-REVIEW.md`'s findings. Six corrections
(C1–C6) fold into the existing phases below — none change the phase boundaries or the fix rows
themselves, they tighten how specific rows are proved or sequenced.

## C1 — check the API first

Before M9.1, read `../accosiation_api/PROGRESS.md` §§ `## B1.1` / `## B1.2`. Confirm these 4 items
are recorded:
- the full test suite and the fresh-database bring-up on `ams_modular_fresh`;
- the proof that a role with view-all but not operate-all sees `canOperate` only on its own kept
  warehouse and staffed kitchen;
- a 400 for an undefined `status` on `/api/needs`;
- the old `/api/social-statuses` and `/api/case-types` routes unchanged (still `Settings.View`).

If any is missing, log it under Blocked (API) in `## M9.1`. Don't change the API from this session.

## C2 — check F12 badge sources against the API

For each badge key, read its endpoint first. Record the endpoint, the filter used and how the count
is taken in PROGRESS. Use `pageSize: 1` → `totalCount` only where the list is really paged and
filterable by status. Otherwise count from the filtered result. No new API endpoints. Gate each
source on the page's own `View` permission. Let the server's scoping decide the count; don't add a
client-side scope filter on top of it.

## C3 — F26 data-chain order

Run the walkthrough in this order, recording each document number in the KPROOF data-chain table:
1. Cook: create and submit a request.
2. Storekeeper: issue from it, then confirm.
3. KitchenManager: receive the delivery short with a reason, then create and confirm a material
   return.
4. Storekeeper: receive that kitchen return.

Then each role's remaining tasks.

## C4 — the F27 450-id harness must not ship

Write it as a `*.spec.ts` if a test runner exists. Otherwise run it once from the browser console or
an uncommitted scratch file. Record the method and the output (450 ids → 3 requests).

## C5 — small additions to M9.3

- F14's clear-input rule also covers the settings page, so it never sends `"null"`.
- Gate the production drawer's meal-batch link on `Kitchen.Stock.View`.
- Gate the kitchen dashboard fetch on `scopeStore.kitchenScopeLoaded()`, so it doesn't load twice.
- Bool settings show "نعم / لا" over the raw values `True` / `False`.

## C6 — docs and merge order

The M9.1 commit also adds `docs/WEB-FIX-PLAN.md`, `docs/WEB-FIX-PROMPT.md`,
`docs/WEB-M1-M8-IMPLEMENTATION-REVIEW.md` and this file (`docs/M9-PLAN-REVIEW.md`). In the final
PROGRESS status, state the release order: the owner merges API `web-support-b1` (B1 + B1.1 + B1.2)
into `master` first, then pushes web `master`.

**Everything else stays as written in `docs/WEB-FIX-PLAN.md`.** If the live API disagrees with any
of this, record it under Blocked and continue.
