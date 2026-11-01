# Code review: FAM-W1 … W3 (web «الأسر»), web PR #21

**What I read:**
- `famw.diff` (`origin/master...origin/claude/relaxed-carson-6dc2pf`, head `d39fb5d`, 4 commits, 120 files under `src` and `e2e`);
- `famw-stat.txt` and `famw-log.txt`;
- the API `fam.diff` at `48d1c31`, to check every web contract against the real endpoints and records.

**Not verified:**
- Nothing was built or run here. The proof counts are the ones in the run report.
- `famw-progress.md` and `fam-progress.md` exported as **0 bytes** (see the end).

**API status:** the API branch is still at `48d1c31` (FAM-A5). **FAM-A6 hasn't started yet**, so D1–D3 from `FAM-W-IMPLEMENTATION-REVIEW.md` are still open.

## Verdict: good code, with two real defects (E1, E2) to fix inside FAM-W4

The suspicious tokens in your console paste (`JSON.stingify`, `heaText`, `delteButton`, `'1 علية'` …) are **not in the files**. They were console wrap artifacts, so there's nothing to fix there.

### What checks out against the API
- **Routes and bodies match the API exactly:**
  - members `GET`/`POST`/`PUT`/`status`/`DELETE`;
  - `/head`, `/members/move`, `/merge`, `/restructure-blockers`, `/events`;
  - `HeadRequest`, `MoveRequest`, `MoveTargetInput`, `NewFamilyInput`, `RelationInput`, `MemberStatusRequest`.
- **Relation counts follow the handlers:**
  - head change: every active member except the new head (`active.length - 1`), which matches `RestructureRules.Match`;
  - merge: every active member;
  - split: the moved members minus the new head;
  - source relations: the staying members minus the source's new head.
- **Health is never requested or sent without `Members.Health`:**
  - the health picker uses `params: canHealth()` and returns `of([])` otherwise;
  - `toMemberInput` omits the three keys;
  - the column, the filter and the badge are all gated.
- **The NID-conflict placement** uses the server's own search (`FamilySearch`: normalised NID, any member status, `matchedMember`). It never re-checks uniqueness on the client.
- **`canOpen` is used for every cross-module link:** the profile, history, merged banner, sponsorship drawer and blocker links.
- **`LiveUsageList` calls Finance only with `Finance.Sponsorships.View`, and otherwise shows the numbers as text** (V2).
- **The pickers use the server search** (`page({searchText, pageSize: 20})`), not `listAll` (V4).
- **The degraded sponsorship form keeps an existing `memberId` on edit.** An Accountant editing a sponsorship never clears its member.
- **Error extraction reads structured extensions only:** `existingMember`, `liveUsages`, `usages`, `blockers`, `errors`. The sentence is always the server's `detail`.
- **The member form** shows active lookups plus the one the member already holds, marked «(غير مفعّل)».
- **The e2e helpers** contain no passwords or env dumps.

## Findings

| # | Finding | Severity |
|---|---|---|
| **E1** | A split fails with no way out when the source family holds a now-inactive case type, priority or income status | **High** |
| **E2** | When moving to an existing family or merging, the relations are prefilled "as before" and already count as complete, so one click saves wrong relations | **Medium** |
| E3 | The members tab closes every open dialog whenever the host's family object changes | Low |
| E4 | `BLOCKER_PAGE` paths and tabs aren't checked by any spec. A wrong path silently turns every blocker link into plain text | Low |
| E5 | Formatting churn in untouched code (`beneficiary-attachments.ts` and others) | Low (hygiene) |
| E6 | Doc comments got displaced in `beneficiaries-api.service.ts` | Nit |
| E7 | `freshNationalId()` collides when called twice in the same millisecond | Nit (proof flakiness) |

### E1: a split with inactive classifications (High)

`move-wizard.ts` copies the source's values into `target.newFamily`:
- `caseTypeIds: f.caseTypes.map(c => c.id)`
- `priorityId: f.priority?.id`
- `incomeStatusId: f.incomeStatus?.id`

The API's move handler checks them with no "held" set:
- `BeneficiaryClassification.CheckAsync(db, nf.CaseTypeIds, nf.PriorityId, null, null, ct)`
- `FamilyIncome.CheckAsync(db, nf.IncomeStatusId, null, ct)`

For a **new** family, every value is new, so it must be active. If an admin has deactivated one of the source family's values since it was set, the split returns 409 `CaseType.Inactive` / `Priority.Inactive` / the income equivalent. The wizard has no field where the user could change it, so **the family can't be split at all.**

**Fix (inside W4's D4 step «بيانات الأسرة الجديدة»):**
- Prefill from the source, but **drop inactive** case types, priority and income status.
- Show a note: «تم استبعاد قيم غير مفعّلة: …».
- Open the step **expanded** when something was dropped, or when no active case type is left (≥ 1 is required).

**Proof:** deactivate a case type the source holds, then split. The step opens with the note, and the split succeeds with an active case type.

### E2: relations when joining another head (Medium)

`prefillKeep` gives every member their **old** relation (to the old head) as the relation to the **target's** head, and `relationRowComplete` accepts it.

**Example:** merging B (head Ahmed, wife Mona) into A (head Ahmed's father). With no edits, Mona is saved as «زوجة» **of Ahmed's father**. The plan promised that each row is confirmed. Today they are only prefilled.

**Fix:**
- For a move to an **existing** family and for a **merge**, every row starts **unset** («اختر صلة القرابة برب الأسرة المستهدفة»).
- Show the old relation next to each row as a hint: «كان: زوجة رب الأسرة».
- Add an explicit per-row button, «نفس الصلة», for the cases where the old relation really is right.
- «مراجعة» stays disabled until every row is chosen.
- Leave the split and head-change prefills as they are (`prefillRelations`). There the guess is relative to a known person and correct in the common cases.
- **Implementation:** give `RelationsTable` a draft type with `relation: FamilyRelation | ''`. `prefillKeep` returns `''`. Update `relation-prefill.spec.ts`.

**Proof:** merge with no row chosen, and «مراجعة» is disabled. Choose each row, merge, and the target's members show the chosen relations.

### E3: dialogs reset on reload (Low)

The constructor `effect` in `members-tab.ts` tracks `this.family()`. Any new family object from the host (every `changed` reload) closes the editor, the status dialog and the three restructure dialogs. Today this only happens after a save, so nothing is lost yet. But any future reload of the host would discard what the user typed.

**Fix:** track `computed(() => this.family().id)` instead.

### E4: blocker routes unchecked (Low)

Add to `ia.spec.ts`:
- every `BLOCKER_PAGE` entry resolves through `pageForPath`;
- its `tab` exists on that page;
- an Admin holder gets `canOpen === true` for each.

Export `BLOCKER_PAGE` (or a `blockerPage(code)` helper) so the spec can read it.

### E5: formatting churn (hygiene)

- **What happened:** whole-file reformatting of code the session didn't change. This affects `beneficiary-attachments.ts` and several import blocks.
- **Why it matters:** it hides the real changes in review.
- **What to do:** keep it, since reverting would also be churn. In W4, format **only the lines you change**: no `prettier --write` on whole files outside the session's scope.

### E6: displaced doc comments (Nit)

In `beneficiaries-api.service.ts`, `/** Inventory.Beneficiaries.Create. */` now sits above `page()`, and `create()` has no comment. Put each comment back above its own method.

### E7: duplicate test IDs in the same millisecond (Nit)

In `e2e/cloud/famlib.mjs`, keep a module counter: `let n = 0; freshNationalId(seed = Date.now() * 100 + (n++ % 100))`. Then two calls in the same millisecond never return the same ID.

### Noted, no change
- **Head change prefill:** when a son becomes head, the old head's **grandchildren** stay «حفيد/حفيدة». That's a reasonable guess (they may be another child's children). The user confirms each row.
- **`MAX_OTHER_MEMBERS = 29`** (30 people including the head) is a deliberate screen limit, below the API's 30 others. It's recorded in PROGRESS.
- **`memberNationalIdWarning`** is a warning only, and `nationalIdValid` from the server is the final word.

---

## Claude Code prompt: FAM-W4 (replaces the W4 prompt in `FAM-W-IMPLEMENTATION-REVIEW.md`)

```
FAM-W4 — close the W3 gaps and the code-review findings. Read docs/FAM-W-IMPLEMENTATION-REVIEW.md (D1–D4) and
docs/FAM-W-CODE-REVIEW.md (E1–E7) — copy both in. One session on claude/relaxed-carson-6dc2pf; push; PR #21 stays
draft; never merge; never change the API; never widen a permission.

Precondition: API FAM-A6 is pushed on claude/relaxed-gates-rnwsiy (PROGRESS ## FAM-A6). If it is not, do ONLY E2–E7
(they need no API change), commit, push, report, and STOP.

A. Needs FAM-A6 (read the shapes from ../accosiation_api PROGRESS ## FAM-A6 and the source):
   1. D1 — the sponsorship member picker reads GET /api/finance/lookups/beneficiaries/{familyId}/members for EVERY role
      that can open the form. Remove the Inventory.Beneficiaries.View branch, the FamilyMembersApiService use in
      sponsorship-form.ts and the «… يتطلب صلاحية عرض الأسر» hint. Orphans first with «يتيم»; «الأسرة كلها»; cleared on
      a family change; a held member no longer listed stays as its label; Sponsorship.Member* errors inline as now.
   2. D2 — list rows and the drawer show «أسرة BEN_x — {member} ({relationAr})» from beneficiaryNumber (dir="ltr"
      around BEN_x).
   3. D3 — drop the web-side label override for the family-members catalog entity; the permissions screen shows the
      API's label.

B. No API change needed:
   4. D4 + E1 — the split's step «بيانات الأسرة الجديدة» (after «أسرة جديدة»): the shared family-info form prefilled
      from the source (phone, address, social status, case types, priority, income status/amount/sources; declared
      size empty). Inactive case types / priority / income status are DROPPED from the prefill with the note
      «تم استبعاد قيم غير مفعّلة: …». The step is collapsed («تعديل البيانات») unless something was dropped or no
      active case type remains (then expanded, and ≥1 active case type is required). Every field is editable and
      sent in target.newFamily; the summary lists what differs from the source.
   5. E2 — moving to an EXISTING family and merging: relation rows start unset; each shows «كان: {relationAr}» and a
      «نفس الصلة» button; «مراجعة» is disabled until every row is chosen. RelationsTable takes a draft row type
      (relation: FamilyRelation | ''); prefillKeep returns ''. The split and head-change prefills are unchanged.
      Update relation-prefill.spec.ts.
   6. E3 — members-tab: reset the dialogs on a change of family().id only (a computed id), not on every new object.
   7. E4 — export the blocker routes (blockerPage(code)); ia.spec asserts each path resolves (pageForPath), its tab
      exists, and an all-permissions holder can open it.
   8. E5 — format only the lines you change; no whole-file reformatting outside this session's scope.
   9. E6 — beneficiaries-api.service.ts: each doc comment back above its own method.
  10. E7 — famlib.freshNationalId: a module counter so two calls in one millisecond never collide.

Proofs (add steps; quote every count):
- famw3: the Accountant creates a sponsorship naming the orphan daughter through the Finance lookup — 0 × 403 in the
  network log — and sees «أسرة BEN_x — … (ابنة) يتيم» in the list and the drawer; the FinanceManager does the same.
- famw2: (E1) deactivate a case type the source holds → split → the step is expanded with the note → the split
  succeeds, the new family has only active case types, the source is unchanged; reactivate the case type after.
  (D4) a split with a changed address and phone → the new family shows them, the source keeps its own.
  (E2) a merge with no rows chosen → «مراجعة» disabled; choose every row → merge → the target's members carry the
  chosen relations.
- the permissions screen shows the API's family label (D3).
- Re-run famw1/2/3, w12 (all roles, 0 × 403, no GUIDs on screen), bsw1/bsw2, lint, the production build, the specs and
  the repo gates.

PROGRESS ## FAM-W4: each item with its file(s), the FAM-A6 shapes used, the proof counts, and the CI result. Update the
PR body: the coupled release is API #34 (including FAM-A6) + web #21. Commit, push, report.
```

---

## The empty PROGRESS exports

`git show --output=…` doesn't write a blob to a file. Use a pipe instead:

```powershell
cd D:\Freelance\Association\repos\association_web
git --no-pager show origin/claude/relaxed-carson-6dc2pf:PROGRESS.md | Out-File -Encoding utf8 docs\famw-progress.md

cd D:\Freelance\Association\repos\accosiation_api
git fetch origin claude/relaxed-gates-rnwsiy
git --no-pager show origin/claude/relaxed-gates-rnwsiy:PROGRESS.md | Out-File -Encoding utf8 docs\fam-progress.md
```

## Release order (unchanged)

1. Run FAM-A6 (API), then FAM-W4 (web). Both CIs must be green.
2. Take a production `pg_dump`.
3. Run `a0-duplicate-nid.sql` **read-only** on production.
4. Merge API #34, then web #21.
5. Deploy the API, then the web.
6. Smoke test as each role.
