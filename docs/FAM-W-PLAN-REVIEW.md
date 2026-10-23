# Review: FAM-W1 → W3 execution plan (web «الأسر»)

**Verdict: approve, with five corrections (V1–V5).**

The plan follows `FAM-WEB-PROMPT.md` closely. It also adds good decisions of its own:
- health is decided **by the permission, never by whether a key is present**;
- the relation-prefill and event-summary logic are pure, spec'd functions;
- inline errors are mapped by member index, and the stepper jumps to the failing step;
- `cr1.mjs` moves to `caseTypeIds`.

Running W1 to W3 without stopping is your call. The plan still commits and pushes after each session, which keeps every step revertible.

The corrections are mostly about **403s across modules**. The gate asks for zero 403s on normal flows, and a few of the planned links and calls would cross into permissions the acting role may not have.

| # | Correction | Severity |
|---|---|---|
| **V1** | The sponsorship form's member select calls `GET /api/beneficiaries/{id}/members`, which needs `Inventory.Beneficiaries.View`. Finance roles may not have it | **High** |
| **V2** | The `HasLiveSponsorship` dialog resolves `SPN_` ids through the **Finance** sponsorship list. InventoryManager may not have `Finance.Sponsorships.View` | Medium |
| **V3** | The merge-blocker links and the «فتح أسرة» link must also respect the target page's permission | Medium |
| **V4** | Pickers in other modules shouldn't load every family through `listAll` | Low–Medium |
| **V5** | Running without stopping: stop on a red gate, and stop on any API mismatch | Process |

## V1 — the member select on the sponsorship form (High)

Who creates sponsorships: the Accountant, FinanceManager and Admin. Today they pick a family through Finance's own beneficiary lookup, not through `/api/beneficiaries`, which is gated `Inventory.Beneficiaries.View`. If those roles don't hold `Inventory.Beneficiaries.View`, the new «الفرد المكفول» select returns **403**.

**Before W3:**
1. Check the seeded roles from the catalog or role claims. Which roles that create sponsorships hold `Inventory.Beneficiaries.View`?
2. Check whether Finance already has a member lookup. The API added `IBeneficiaryDirectory.GetMembersAsync` and the sponsorship read's `member{…}`, but grep for a **Finance-gated** endpoint that lists a family's members.

**What to do with the answer:**
- **If every sponsorship role holds Beneficiaries.View:** use `GET /members` as planned. Record the check.
- **If not: STOP and report.** The fix is a small API session, **FAM-A6**: `GET /api/finance/lookups/beneficiaries/{familyId}/members`, gated on the sponsorship permissions. It returns active members only, `{id, number, fullNameAr, relationAr, isOrphan}`, with no health data, through `IBeneficiaryDirectory`. The web must not work around this, and must not ask for wider permissions.

## V2 — links in the live-sponsorship 409 (Medium)

The members tab runs under **InventoryManager**. Resolving each `SPN_` number to an id through `/api/finance/sponsorships?beneficiaryId=` is a Finance call, and it returns 403 when the role lacks `Finance.Sponsorships.View`.

- Make the links **only when** the user holds `Finance.Sponsorships.View`.
- Otherwise show the numbers as plain text, plus the hint. Never call Finance without the permission.
- The error itself is already complete (`detail` and `liveUsages.numbers`), so nothing is lost.

## V3 — every link into another module is permission-gated (Medium)

Apply one rule everywhere: a link is shown **only when** the user can open its target page.
- **Merge blockers:** a draft distribution or return needs an inventory permission, a meal line needs a kitchen one, and an open loan or payee document needs a finance one. Without it, show the blocker as text.
- **«فتح أسرة BEN_x»** in `NationalIdTaken`: `Beneficiaries.View`, which the creator has.
- **Sponsorship history** `from → to` family links: `Beneficiaries.View`.

Put this in one small helper (`canOpen(route)` from the IA's permissions), so it isn't decided case by case.

## V4 — `listAll` in other modules' pickers (Low–Medium)

Keeping `listAll` for "the pickers that need every row" pulls every family, now with head and member subqueries, into the inventory, kitchen and finance pickers.

- Where a picker is a search field, use the server search: the existing `search`/`take` endpoints, or the list's `searchText` with `pageSize`.
- Keep `listAll` only where a full list is really needed, and list those places in PROGRESS.

This isn't a regression, so don't refactor pickers beyond the label change unless one already loads everything **and** is touched anyway.

## V5 — running W1 to W3 without stopping (process)

The no-stop run is fine, with these limits:
- **Stop immediately** on a red gate (lint, build, tests, the repo gates or a live proof) that you can't fix inside the same session's scope.
- **Stop immediately** on any API mismatch (V1 included) or any need to change the API. Report it, and don't continue to the next session.
- Write each session's PROGRESS entry **before** starting the next session, so a stop leaves a complete record.

## Small notes (no change needed, just confirm)

- **Paging:** W0 confirmed that `GET /api/beneficiaries` paging is 0-based with `X-Total-Count`, so `PagingQuery` `firstPage: 0` is right. Quote the header in PROGRESS.
- **Family activation** can return `Family.NoActiveHead` / `Family.MergedCannotActivate`. Show the detail, and hide «تفعيل» on a merged family, as planned.
- **Permission labels:** if the catalog's labels come from the **API**, don't rename them only in the web. Note any mismatch for a later API label update.
- **The proof user's password** is only ever read from the environment. Never echo it into logs or PROGRESS.
