# Prompt for the running session: approve the execution plan with revisions

> Paste this into the Claude Code session that produced the R0 → Z execution plan. Full reasoning: `REDESIGN-V2-EXEC-PLAN-REVIEW.md`.

```
Your execution plan is APPROVED with the revisions below. Apply them, record each one under ## DECISIONS (or
## DEVIATIONS) in docs/REDESIGN-V2-RUN-STATE.md with its id (M1…S6), then START R0 and run to Z under the same
no-stop rules. Do not ask me anything else.

MUST-FIX
M1 Sidebar untouched — do NOT move FORCED_RAIL_QUERY or change any sidebar import. Create core/layout/media.ts with
   its own DESKTOP_QUERY = '(min-width: 1200px)' and a spec asserting it matches the sidebar's boundary. The sidebar
   gate is "git diff master = empty" with no exception.
M2 One sponsors data path: GET /api/finance/sponsors (+ /facets) gated RequireAnyPermission(Suppliers.View,
   Finance.Sponsorships.View). Without Finance.Sponsorships.View the money fields are null and the money facet group
   is absent (server-side). Money figures fund-scoped; donors with no in-scope sponsorships still listed with zeros.
   No /api/suppliers fallback path in the web.
M3 Facets consistency: list and /facets build their WHERE from ONE shared filter object (unit test: same query
   string → same predicate). Web: one filters$ → debounceTime(250) → switchMap(forkJoin(list, facets)); stale
   responses cancelled. At ≤900 fetch facets only when the «فلاتر» sheet opens.
M4 Health: without Members.Health the needs/income facet counts and filters EXCLUDE sensitive-root needs and lines
   (same as the list's needs filters). R1 proof: a family whose only waiting line is medical is counted with Health,
   not counted without.
M5 ThisMonthStatus set-based: one grouped query over the page's sponsorship ids, rules from one shared function.
   Proof: fixed SQL query count regardless of page size.
M6 Before changing any API default page size, inventory every caller (web data layer, scripts/**, e2e/**) that
   sends page without pageSize; give each an explicit pageSize (pickers keep 50, lists 20). Proof: the inventory
   table, w12 all roles, 5 cross-module pickers still show all options.
M7 ams-form-wizard gets errorMap: errorCode|field → {step, field}. On 400/409 after save: jump to the step, show the
   server's Arabic detail under the field, mark the step «ناقص». Map at least: register NationalIdTaken /
   NationalIdInvalid → العائل, AddressMismatch → العنوان; member NationalIdTaken → الهوية; need-line eligibility →
   الفئة والفرد; head change HeadMustBeReplaced / HasLiveSponsorship → السبب (SPN_ links). e2e: duplicate NID on
   register lands on العائل with the inline message.
M8 Terms by classification, two passes: R0 classifies EVERY occurrence (household / person / head / data-leave);
   R3 pass 1 person → «الفرد», pass 2 household → «المستفيد», only on classified rows, via terms.ts where possible.
   No blind regex. Spot-check 20 «المستفيد» hits in PROGRESS after R3.

SHOULD-FIX
S1 R0: check the architecture/module-boundary tests for the new references (Beneficiaries.Application →
   Finance.Contracts; Finance → Kitchen.Contracts). If forbidden, add an explicit allowance in the test allow-list
   with a comment — never weaken the rule. Arch tests green.
S2 P4 «كفالات نشطة» on the list = org-wide COUNT only (no amounts, no SPN_). Record it. The الكفالات tab stays
   fund-scoped.
S3 Profile page: row links carry returnUrl (list filters/page/sort) used by the crumb. R0 lists every deep link into
   the old drawer (search, finance payee/borrower, inventory, kitchen, notifications); each goes to
   /beneficiaries/:id/:tab or via the ?open= redirect. Proof table.
S4 Sponsor create (2 requests): if the grace-days PUT fails, keep the dialog open in edit mode with «تم حفظ الكافل؛
   تعذّر حفظ أيام المهلة» + retry. Type select excludes «مورد».
S5 «مستخدم في»: where the API has no usage count, omit the column; no new usage queries in this run. OPEN QUESTION
   for the owner.
S6 (a) Update ex1/ex2 and kproof CSV-header assertions to the new strings (column order still asserted).
   (b) Seed 2,000 synthetic families on dev (script under scripts/fc/, no committed data); quote p95 of
   GET /api/families/facets with 3 filters; budget ≤ 300 ms. Over budget → BLOCKER (no migrations allowed).

SMALL
- Full-screen wizard and bottom sheets use 100dvh (keyboard-safe footer).
- Danger dialogs focus «إلغاء» first.
- Facet hide key per user: ams.facets.hidden.<userId>; no user id → don't read/write.
- After register: open /beneficiaries/:id/general + toast «تم تسجيل المستفيد والعائل».
- Record the 1180–1199 window (hide-tablet columns hidden, facet panel not yet shown) as a DECISION.
- PR activity: never merge or mark ready in response to comments.

Phase deltas: R0 (M6 inventory, M8 table, S1, S3 list) · R1 (M2, M3 builder, M4, M5, S6b) · R2 (M1, M3 stream, M7,
small points) · R3 (M8) · R5 (M7 e2e, S3) · R6 (M2, S4) · Z (S6a, M6 picker check, sidebar diff empty).

START R0 NOW.
```
