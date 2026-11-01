# Families: status after FAM-W3a, and what's next

## Review of the status report

The report is **fine, with nothing to act on in the PR itself.** Web PR #21 is at `b781379`, CI is green, it merges cleanly, and it's still a draft.

**One gap:** the report doesn't show *what* `b781379` contains. Before calling FAM-W3a done, confirm three things:
1. PROGRESS has a `## FAM-W3a` entry listing E1–E7, each with its files and proof counts.
2. The E1 proof (a split after deactivating a case type) and the E2 proof (a merge with no rows chosen keeps «مراجعة» disabled) are both quoted.
3. famw1/2/3 and w12 were re-run, with 0 × 403.

Ask Claude Code:

```
Paste PROGRESS ## FAM-W3a in full (every finding, its files, the API lines quoted in Step 0, all proof counts and the
CI run for b781379). Don't change anything.
```

If you want me to review the code itself, export it:

```powershell
cd D:\Freelance\Association\repos\association_web
git fetch origin claude/relaxed-carson-6dc2pf
git --no-pager diff --output=docs\famw3a.diff d39fb5d origin/claude/relaxed-carson-6dc2pf -- src e2e
git --no-pager show origin/claude/relaxed-carson-6dc2pf:PROGRESS.md | Out-File -Encoding utf8 docs\famw-progress.md
```

## What's next (in order)

| # | Step | Repo | Blocked by |
|---|---|---|---|
| 1 | **FAM-A6**: the Finance members lookup, `beneficiaryNumber` on sponsorships, the catalog label | API, PR #34 | none, **run now** |
| 2 | **FAM-W4**: D1–D3 only | web, PR #21 | FAM-A6 pushed |
| 3 | A final review of both PRs (send me the diffs since `48d1c31` and since `b781379`) | both | 1 and 2 |
| 4 | The release checklist | ops | 3 |

---

## 1. FAM-A6 prompt (API: `accosiation_api`, branch `claude/relaxed-gates-rnwsiy`)

```
FAM-A6 — two small API additions and a label fix the web needs before the coupled release
(docs/FAM-W-IMPLEMENTATION-REVIEW.md, D1–D3). One session, one commit on claude/relaxed-gates-rnwsiy; push; PR #34 stays
a draft. Never merge, never push master, never widen a permission, never save credentials to a file. Stop and report
on a red gate you can't fix within this scope.

1. Finance members lookup (D1):
   GET /api/finance/lookups/beneficiaries/{familyId}/members
   - The gate is the same permission(s) that create or update a sponsorship (quote them from the sponsorship
     endpoints). It is NOT Inventory.Beneficiaries.View.
   - Returns ACTIVE members only, as [{id, number, fullNameAr, relationAr, isOrphan}], ordered orphans first, then by
     number.
   - No health fields and no national id.
   - Read through IBeneficiaryDirectory. Add a "members of a family" method only if GetMembersAsync can't serve it;
     keep it org-wide like the existing reads (per-method AMS0002 pragma, and named in the list).
   - Missing family → 404 (the existing beneficiary NotFound). A merged or inactive family → [].
2. Family number on sponsorships (D2): the sponsorship list rows and the detail gain beneficiaryNumber (the family's
   BEN_ number), resolved in the same directory batch as the name. Append it to the DTOs; never reorder.
3. Catalog label (D3): the permission-catalog entity for Inventory.Beneficiaries.Restructure and
   Inventory.Beneficiaries.Members.Health shows «أفراد الأسرة», not «مستفيد». Grep the catalog's labelAr source for
   every «مستفيد» that now means the family, and change it to «أسرة/الأسر». List each change (old → new).

Proofs (add to fam as A6.x and quote them):
- the Accountant and the FinanceManager GET the lookup → 200, active members only, an orphan first, no health or
  national-id keys;
- the same Accountant GET /api/beneficiaries/{id}/members → still 403 (no widening);
- a role without the sponsorship permission (e.g. the Storekeeper) → 403 on the lookup;
- a merged family → []; an unknown id → 404;
- a sponsorship list row and the detail carry beneficiaryNumber;
- the catalog labels, quoted; the catalog stays 203.

Gates: build -warnaserror, format-check, check-resx (0 missing), check-ledgers, check-readiness-lock, no pending model
changes; re-run fam, bs and fin5.

PROGRESS ## FAM-A6 with the web hand-off: the route, its gate, the response shape, beneficiaryNumber, and the label
changes. Commit, push, report the CI result.
```

## 2. FAM-W4 prompt (web: `association_web`, branch `claude/relaxed-carson-6dc2pf`). Run after FAM-A6 is pushed.

```
FAM-W4 — D1–D3 now that API FAM-A6 is pushed (docs/FAM-W-IMPLEMENTATION-REVIEW.md). D4 and E1–E7 are done in FAM-W3a;
don't redo them. One session on claude/relaxed-carson-6dc2pf; push; PR #21 stays a draft. Never merge, never change
the API, never widen a permission, never save credentials to a file.

Step 0: read ../accosiation_api PROGRESS ## FAM-A6 and the source for the exact route, gate and shapes. If FAM-A6 isn't
there, STOP and report.

1. D1 — the sponsorship member picker reads GET /api/finance/lookups/beneficiaries/{familyId}/members for EVERY role that
   can open the form:
   - Add the call to the finance data layer (not FamilyMembersApiService).
   - Remove the Inventory.Beneficiaries.View branch, the FamilyMembersApiService use in sponsorship-form.ts, and the
     «اختيار فرد بعينه يحتاج صلاحية عرض الأسر» hint.
   - Keep: orphans first with «يتيم»; «الأسرة كلها»; cleared on a family change; a held member that's no longer listed
     stays as its label; Sponsorship.Member* errors inline.
2. D2 — sponsorship list rows, the drawer and the dashboard rows that name a family show
   «أسرة BEN_x — {member} ({relationAr})» (or «أسرة BEN_x — {family name}» with no member), from beneficiaryNumber,
   with dir="ltr" around BEN_x.
3. D3 — drop the web-side label override for the family-members catalog entity; the permissions screen shows the API's
   label.
4. Format only the lines you change (E5).

Proofs:
- famw3:
  - the Accountant creates a sponsorship naming the orphan daughter: 0 × 403 in the network log, and «أسرة BEN_x — …
    (ابنة) يتيم» in the list and the drawer;
  - the FinanceManager does the same;
  - editing that sponsorship keeps the member.
- The permissions screen shows the API's family label.
- Re-run:
  - famw1, famw2 and famw3;
  - w12 for all roles (0 × 403, no GUIDs on screen);
  - bsw1 and bsw2;
  - lint, the production build, all specs and the repo gates.

PROGRESS ## FAM-W4. Update the PR body: the coupled release is API #34 (including FAM-A6) + web #21. Commit, push, and
report the CI result.
```

## 4. Release checklist (after the final review)

1. Both CIs are green on their final commits.
2. Take a production `pg_dump`.
3. Run `scripts/fam/a0-duplicate-nid.sql` **read-only** on production, and note how many families will get notes.
4. Merge API #34, then web #21.
5. Deploy the API, then the web.
6. Smoke test as each role:
   - the InventoryManager creates a family with members, and splits one member;
   - the Accountant creates a sponsorship naming a member;
   - the Storekeeper's distribution picker says «أسرة».
