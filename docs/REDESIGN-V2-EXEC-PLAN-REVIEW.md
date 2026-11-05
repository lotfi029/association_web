# Review: the Claude Code execution plan for redesign v2 (R0 → Z)

> **Reviewed:** the execution plan pasted from the cloud session (branch `claude/ecstatic-darwin-eei3h0`).
>
> **Against:**
> - `BEN-SPONSOR-REDESIGN-V2-PLAN.md` rev. 3;
> - `BEN-SPONSOR-REDESIGN-V2-DETAILED-PROMPT.md`;
> - the owner's decisions A1–A6.
>
> **Verdict: good, approve it with 14 revisions.**
>
> **The recon is strong:**
> - it found that the lists return a bare array + `X-Total-Count`;
> - R-S2 can't list sponsors with nothing due;
> - the relation is an enum;
> - the label counts are in;
> - the drawer-based profile has to become a page.
>
> Most of P1–P16 are the right calls.
>
> **8 revisions are must-fix:** they would break the sidebar rule, leak health data, regress other screens, or leave forms half-working. **6 are should-fix.**
>
> The prompt to send to the running session is `REDESIGN-V2-EXEC-GO-PROMPT.md`.

---

## 0. Accepted as written

| Item | Note |
|---|---|
| Branch override, `association_api` name, no v1 run | Fine. Keep them recorded under DECISIONS. |
| **P2** separate facet routes | Right: it keeps the bare-array list contract. M3 below adds the conditions. |
| **P5** kitchen summary endpoint | Right, with the arch-test check in S1. |
| **P6** `ThisMonthStatus` + sponsor dues endpoint | Right, with the set-based rule in M5. |
| **P7** multi-value filters | Right. |
| **P9** relation = enum, labels only | Right. |
| **P10** the profile becomes a real page | Right and necessary for the forms gate. S3 adds the details. |
| **P11** keep the «التوزيعات والوجبات» tab | Right: no feature removal. |
| **P12** classification of the extra forms | Right. |
| **P14** settings IA + `tabFromPath` | Right. «مستخدم في» only where the API returns it is acceptable; see S5 for the default. |
| **P15** `terms.ts` location | Right. |
| **P16** Arabic-only string changes, twin label tables changed together | Right. |
| Phase order, gates, the reuse list, verification | Right. |

## 1. Must-fix

| # | Finding | Why it matters | Revision |
|---|---|---|---|
| **M1** | **P1 touches the sidebar file.** It moves `FORCED_RAIL_QUERY` into `core/layout/media.ts` and changes the sidebar's import. | The owner's rule A1 is "don't change anything" in the sidebar, and the gate is "sidebar diff = empty". An import change fails the gate and the rule. | **Don't touch the sidebar.** Create `core/layout/media.ts` with `DESKTOP_QUERY = '(min-width: 1200px)'` as its own constant. Add a spec that asserts it equals the sidebar's `FORCED_RAIL_QUERY` boundary, so the two can't drift. The sidebar diff stays empty. |
| **M2** | **P3 has two data paths for one page:** `/api/finance/sponsors` with Finance permission, otherwise `/api/suppliers` with the money hidden. | Two clients, two filter sets, two facet sources. The fallback path has **no facet counts**, which breaks A2 for those users. | **One endpoint:** `GET /api/finance/sponsors` (+ `/facets`), gated `RequireAnyPermission(Suppliers.View, Finance.Sponsorships.View)`.<br>• Users without `Finance.Sponsorships.View` get rows with the money fields **null**, and the money facet group absent (server-side redaction).<br>• Fund scope applies to the money figures. A donor with sponsorships only in other funds is still listed, with zero money.<br>• Drop the `/api/suppliers` multi-value change unless something else needs it. |
| **M3** | **P2: list and facets are two requests with no consistency rules.** | Different filter parsing gives counts that don't match the rows. Out-of-order responses show stale counts. Every keystroke fires 2 requests. | 1. **One shared query builder:** the list and the facets build their `WHERE` from the same `FamilyFilter` / `SponsorFilter` object. Add a unit test that asserts the same predicate for the same query string.<br>2. **Web:** one `filters$` stream → `debounceTime(250)` → `switchMap` to `forkJoin(list, facets)`. The rows and counts update together; a stale response is cancelled.<br>3. **Fetch facets only when they are shown:** always on desktop and in the rail band (the selects show counts). At ≤900, fetch them **only when the «فلاتر» sheet opens**. |
| **M4** | **Health leak in the facet counts.** The «الاحتياجات» group (open needs / waiting lines) counts lines under sensitive roots. | Without `Members.Health`, «بها بنود انتظار: 3» reveals that medical lines exist. That breaks FAM rule 13 and A6/D17. | Without Health, the needs and income facet counts and filters **exclude sensitive-root needs and lines**, exactly like the list's needs filters. **Proof (R1):** the same family with only a medical waiting line → counted with Health, **not counted** without. |
| **M5** | **P6 `ThisMonthStatus` on `SponsorshipSummary`** is computed "by the existing calculator". | Run per row in a list, that is N+1 over the installments. | **Set-based:** one grouped query over the page's sponsorship ids (`DueDate` in the current month, plus started-and-unpaid for "late"). The calculator rules come from one shared function. **Proof:** the query count is fixed whatever the page size (log the SQL). |
| **M6** | **P8 changes the API default page size app-wide**, 50 → 20. | Any web or e2e caller that sends `page` without `pageSize` silently loses rows: pickers and typeaheads that relied on the first 50, kproof runners that assert counts. This is a regression outside the module. | **Before the change, R0 inventories every caller** (web data layer + `scripts/**` + `e2e/**`) that passes `page` without `pageSize`. Each one gets an **explicit `pageSize`**: pickers keep 50 explicitly, lists get 20. **Proof:** the inventory table before/after, w12 for all roles, and every picker in Finance, Inventory and Kitchen still shows its full options (spot-check 5). |
| **M7** | **Wizards don't map server errors back to a step.** | Register is one request. A 409 `NationalIdTaken`, or a 400 on the address chain, arrives **after** the review step. Today it would be a toast, and the user can't see which field is wrong. | `ams-form-wizard` gets an `errorMap: Record<errorCode \| fieldName, {step, field}>`. On a 400/409 it jumps to the step, marks the field with the server's Arabic `detail` under it, and marks the step «ناقص». **Required mappings:** register (`NationalIdTaken`, `NationalIdInvalid`, `AddressMismatch` → العائل / العنوان), member (`NationalIdTaken` → الهوية), need line (eligibility 400 → الفئة والفرد), head change (`HeadMustBeReplaced`, `HasLiveSponsorship` → السبب, with the SPN_ links). **e2e:** a duplicate NID on register lands on the العائل step with the inline message. |
| **M8** | **R3's terms sweep runs as one pass over the whole app.** | Two renames collide. Person «المستفيد» → «الفرد» and household «الأسرة» → «المستفيد» produce wrong text if done by regex or in the wrong order. With 201 + 46 occurrences, some strings are data or prose. | **Classification-driven, two passes:**<br>• R0's label table classifies **every** occurrence (household / person / head / data-leave).<br>• R3 applies **pass 1:** person → «الفرد», then **pass 2:** household → «المستفيد», only to the classified rows, through `terms.ts` where possible.<br>• **No blind regex.** LABEL CHANGES lists each row with its class.<br>• **Gate:** after R3, `rg «المستفيد»` lists only household meanings (spot-check 20 in PROGRESS). |

## 2. Should-fix

| # | Finding | Revision |
|---|---|---|
| **S1** | **P4 and P5 add new cross-module references:** Beneficiaries.Application → Finance.Contracts, and Finance → Kitchen.Contracts. The repo has architecture / module-boundary tests. | R0 checks the arch tests (NetArchTest or the boundaries config). If a test forbids the reference, add the explicit allowance **in the test's allow-list** with a comment and a DECISION, rather than weakening the rule. **Proof:** the arch tests are green. |
| **S2** | **P4 «كفالات نشطة» counts are org-wide**, ignoring fund scope. | Acceptable as a **count only**: no amounts, no SPN_ numbers on the list. Record it as a DECISION. The tab itself (the sponsorship rows) stays fund-scoped as today. |
| **S3** | **P10: the profile page** loses the list context, and other modules deep-link into the old drawer. | (a) **Back to the list keeps its state:** the row link carries `returnUrl` (list query: filters, page, sort); «المستفيدون» in the crumb uses it.<br>(b) R0 lists **every** deep link into the drawer: global search, finance payee/borrower, inventory distributions, kitchen lines, notifications. Each points to `/beneficiaries/:id/:tab` or goes through the `?open=` redirect. **Proof:** a table of links tested. |
| **S4** | **P13: sponsor create is 2 requests** (supplier, then grace days). | If the second fails, keep the dialog open in **edit** mode, saying «تم حفظ الكافل؛ تعذّر حفظ أيام المهلة» with retry. Never leave the user unsure whether the sponsor exists. **Client side:** the type select **excludes «مورد»**. |
| **S5** | **P14 «مستخدم في»** shown only where the API returns usage (OPEN QUESTION). | **Default meanwhile:** where the API has no usage count, omit the column and disable «تعطيل» only where the API already refuses it. **Don't add usage queries in this run.** Record it for the owner. |
| **S6** | **Proof updates and performance.** The renamed export strings and CSV headers break the existing assertions in `ex1`/`ex2` and the kproof CSV checks. The facets have no performance budget. | (a) Update `ex1`/`ex2` and the CSV-header assertions to the new strings, listed under SELECTOR/LABEL CHANGES. **Column order is still asserted unchanged.**<br>(b) **Performance:** seed 2,000 synthetic families (dev only, a script under `scripts/fc/`, never committed data). Quote the p95 of `GET /api/families/facets` with 3 filters: **budget ≤ 300 ms on dev.** Above it, add the missing index (a migration is **not** allowed, so record a BLOCKER instead). |

## 3. Small points (fold in, no discussion needed)

- **Wizard on phones:**
  - use `100dvh` for the full-screen panel and the bottom-sheet max height, so the mobile keyboard doesn't hide the footer;
  - the active step's title stays visible.
- **`ams-dialog` danger variant:** focus starts on «إلغاء», not on the destructive button.
- **Facet panel:** the «إخفاء الفلاتر» state is per user (`ams.facets.hidden.<userId>`). No user id → don't read or write it (same rule as the sidebar pins).
- **R5 register:** after success, open the new profile at `/beneficiaries/:id/general` and toast «تم تسجيل المستفيد والعائل».
- **`bp-tablet` is 1180** and the desktop panel starts at **1200**. In 1180–1199 the facet panel is hidden while `hide-tablet` columns already show. Acceptable; record it as a DECISION.
- **PR subscriptions:** fine. Never react to bot or review comments by merging or marking ready.

## 4. Revised phase deltas

| Phase | Add |
|---|---|
| **R0** | M6 caller inventory · M8 full classification table · S1 arch-test check · S3 deep-link list |
| **R1** | M2 single sponsors endpoint with redaction · M3 shared query builder + test · M4 health exclusion + proof · M5 set-based `ThisMonthStatus` + fixed query count · M6 explicit `pageSize` on API-side callers (scripts) · S6b perf seed + p95 |
| **R2** | M1 `media.ts` without touching the sidebar · M3 combined `filters$` stream, lazy facets at ≤900 · M7 `errorMap` in `ams-form-wizard` · small points (dvh, danger focus, per-user hide key) |
| **R3** | M8 two-pass classified rename + spot-check |
| **R5** | M7 e2e (duplicate NID → العائل step) · S3 `returnUrl` + deep links |
| **R6** | M2 one data path · S4 two-request failure handling |
| **Z** | S6a updated proofs · M6 picker spot-check · sidebar diff = empty (no import exception) |
