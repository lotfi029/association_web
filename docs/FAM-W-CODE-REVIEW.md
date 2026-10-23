# Code review: FAM-W1 … W3 (web «الأسر»), web PR #21

> Copied into the repo at FAM-W3a from the review text the owner pasted into the session. The file itself wasn't in
> `docs/` at the time. The FAM-W4 prompt at the end of the original review is replaced by FAM-W3a (E1–E7 here) and a
> later FAM-W4 (D1–D3, waiting on API FAM-A6).

**What I read:**
- `famw.diff` (`origin/master...origin/claude/relaxed-carson-6dc2pf`, head `d39fb5d`, 4 commits, 120 files under `src` and `e2e`);
- `famw-stat.txt` and `famw-log.txt`;
- the API `fam.diff` at `48d1c31`, to check every web contract against the real endpoints and records.

**Not verified:** nothing was built or run here. The proof counts are the ones in the run report.

**API status:** the API branch is still at `48d1c31` (FAM-A5). **FAM-A6 hasn't started yet**, so D1–D3 from
`FAM-W-IMPLEMENTATION-REVIEW.md` are still open.

## Verdict: good code, with two real defects (E1, E2)

### What checks out against the API
- **Routes and bodies match the API exactly:**
  - members `GET`/`POST`/`PUT`/`status`/`DELETE`;
  - `/head`, `/members/move`, `/merge`, `/restructure-blockers`, `/events`;
  - `HeadRequest`, `MoveRequest`, `MoveTargetInput`, `NewFamilyInput`, `RelationInput`, `MemberStatusRequest`.
- **Relation counts follow the handlers:**
  - head change: every active member except the new head;
  - merge: every active member;
  - split: the moved members minus the new head;
  - source relations: the staying members minus the source's new head.
- **Health is never requested or sent without `Members.Health`.**
- **The NID-conflict placement** uses the server's own search; it never re-checks uniqueness on the client.
- **`canOpen` is used for every cross-module link.**
- **`LiveUsageList` calls Finance only with `Finance.Sponsorships.View`** (V2).
- **The pickers use the server search**, not `listAll` (V4).
- **The degraded sponsorship form keeps an existing `memberId` on edit.**
- **Error extraction reads structured extensions only**; the sentence is always the server's `detail`.
- **The member form** shows active lookups plus the one the member already holds, marked «(غير مفعّل)».
- **The e2e helpers** contain no passwords or env dumps.

## Findings

| # | Finding | Severity |
|---|---|---|
| **E1** | A split fails with no way out when the source family holds a now-inactive case type, priority or income status | **High** |
| **E2** | When moving to an existing family or merging, the relations are prefilled "as before" and already count as complete, so one click saves wrong relations | **Medium** |
| E3 | The members tab closes every open dialog whenever the host's family object changes | Low |
| E4 | `BLOCKER_PAGE` paths and tabs aren't checked by any spec | Low |
| E5 | Formatting churn in untouched code | Low (hygiene) |
| E6 | Doc comments got displaced in `beneficiaries-api.service.ts` | Nit |
| E7 | `freshNationalId()` collides when called twice in the same millisecond | Nit (proof flakiness) |

### E1: a split with inactive classifications (High)
`move-wizard.ts` copies the source's case types, priority and income status into `target.newFamily`. The API's move
handler checks them with no "held" set:
- `BeneficiaryClassification.CheckAsync(db, nf.CaseTypeIds, nf.PriorityId, null, null, ct)`
- `FamilyIncome.CheckAsync(db, nf.IncomeStatusId, null, ct)`

For a new family every value must therefore be active. If one was deactivated since it was set, the split returns 409
and the wizard has no field to change it, so the family can't be split at all.

**Fix:** the D4 step «بيانات الأسرة الجديدة»:
- prefill from the source, but drop inactive case types, priority and income status;
- show the note «تم استبعاد قيم غير مفعّلة: …»;
- open the step expanded when something was dropped or no active case type is left.

### E2: relations when joining another head (Medium)
`prefillKeep` gives every member their **old** relation as the relation to the **target's** head, and it counts as
complete. **Fix:**
- for a move to an existing family and for a merge, every row starts unset;
- each row shows its old relation as a hint («كان: …») and an explicit «نفس الصلة» button;
- «مراجعة» stays disabled until every row is chosen;
- the split and head-change prefills stay as they are.

### E3: dialogs reset on reload (Low)
The reset `effect` in `members-tab.ts` tracks `this.family()`. Track `computed(() => this.family().id)` instead.

### E4: blocker routes unchecked (Low)
Prove with a spec that every `BLOCKER_PAGE` entry resolves through `pageForPath`, its tab exists on that page, and
an all-permissions holder can open it.

### E5: formatting churn (hygiene)
Keep the W1–W3 reformatting (reverting would also be churn), but format only the lines you change from now on.

### E6: displaced doc comments (Nit)
Put each doc comment in `beneficiaries-api.service.ts` back above its own method.

### E7: duplicate test IDs in the same millisecond (Nit)
A module counter in `famlib.freshNationalId`, so two calls in the same millisecond never return the same ID.

### Noted, no change
- When a son becomes head, the old head's grandchildren stay «حفيد/حفيدة»: a reasonable guess, confirmed per row.
- `MAX_OTHER_MEMBERS = 29` is a deliberate screen limit.
- `memberNationalIdWarning` is a warning only; the server's `nationalIdValid` is the final word.

## Release order (unchanged)
1. Run FAM-A6 (API), then FAM-W4 (web). Both CIs must be green.
2. Take a production `pg_dump`.
3. Run `a0-duplicate-nid.sql` **read-only** on production.
4. Merge API #34, then web #21.
5. Deploy the API, then the web.
6. Smoke test as each role.
