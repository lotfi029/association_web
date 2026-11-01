# Review: FAM-A6 (API), commit `c08a0a6`

**What I reviewed:** Claude Code's run report. I haven't seen the code itself; to review it, export the diff (end of this file).

## Verdict: approved, pending the CI `release` result on `c08a0a6`

| Item | Result |
|---|---|
| **D1: members lookup** | ✅ The route, the gate (`Sponsorships.Manage` only), the shape, orphans first, 404 `Finance.BeneficiaryNotFound` (an existing code is reused), and `[]` for an inactive or merged family. **No widening:** the Accountant still gets 403 on `/api/beneficiaries/{id}/members`, and the Storekeeper and a View-only user get 403 on the lookup. |
| **D2: `beneficiaryNumber`** | ✅ Appended after the existing fields, on the list and the detail, from the same `GetAsync` batch |
| **D3: labels** | ✅ (as you decided) Seven per-permission labels were renamed «مستفيد» → «الأسرة/الأسر». The loans label was rightly kept ("borrowers"). The strings and the count 203 are unchanged. |
| **Step 0** | ✅ Checked against the live database: Accountant, FinanceManager and Admin hold `Sponsorships.Manage` |
| **Proofs** | ✅ 110/110 across `fam`, `bs`, `fin5`, `fin1` and `rv3`. The gates are green, with no pending model changes |

### Where the code didn't match the plan (both accepted)

1. **No AMS0002 pragma.** AMS0002 doesn't watch family members, so the new read follows `GetMembersAsync` with no pragma. That's correct: adding one would be noise.
2. **The catalog has no Arabic entity label.** The «مستفيد» *heading* is the web's own text in `enum-labels.ts`. That moves the heading fix to **W4**, which changes D3 in the W4 prompt (below).

### Two small notes

- **`Finance.BeneficiaryNotFound` still says «المستفيد غير موجود.»** The sponsorship form can show it, so it's worth fixing before release. It's a one-line resx change (ar: «الأسرة غير موجودة.»; en: "Family not found."), so fold it into the release check (prompt below) rather than a separate session.
- **CI:** the run report said the CI run was still going. Confirm `release` is green on `c08a0a6` (or on the fix commit below) before W4 merges.

---

## Optional: a 2-minute API wording fix (FAM-A6b)

```
FAM-A6b — wording only. On claude/relaxed-gates-rnwsiy, change the Arabic text of Finance.BeneficiaryNotFound to
«الأسرة غير موجودة.» (en: "Family not found."). Then grep the Finance resx for every other «المستفيد/المستفيدين» that
now means the family and list them with your classification; change only those that mean the family. Codes and
strings are unchanged. Gates: build -warnaserror, format-check, check-resx (0 missing); re-run fin5 and fam A6.x.
Add one line under PROGRESS ## FAM-A6. Commit, push, keep PR #34 a draft, and report the CI release result.
```

---

## Claude Code prompt: FAM-W4 (web, `association_web`, branch `claude/relaxed-carson-6dc2pf`)

This replaces the W4 prompt in `FAM-NEXT-STEPS.md`. D3 is now a web-side heading change.

```
FAM-W4 — D1–D3 now that API FAM-A6 is pushed (c08a0a6). D4 and E1–E7 were done in FAM-W3a; don't redo them. One
session on claude/relaxed-carson-6dc2pf; push; PR #21 stays a draft. Never merge, never push master, never change the
API, never widen a permission, never save credentials to a file. Read docs/FAM-A6-REVIEW.md if it's present.

Step 0: read ../accosiation_api PROGRESS ## FAM-A6 and the source (FinanceLookupAndSettingEndpoints.cs, the lookup
contract, SponsorshipContracts.cs). Quote the route, its gate, the JSON shape and the beneficiaryNumber field names in
PROGRESS. If ## FAM-A6 is missing, STOP.

1. D1 — the sponsorship member picker:
   - Add the lookup to the finance data layer, next to the finance beneficiary lookup:
     GET /api/finance/lookups/beneficiaries/{familyId}/members → {id, number, fullNameAr, relationAr, isOrphan}[]
     (already ordered orphans first; don't re-sort).
   - Use it for EVERY role that can open the form. The form only opens with Finance.Sponsorships.Manage, which is the
     lookup's gate, so there are no 403s.
   - Remove from sponsorship-form.ts the Inventory.Beneficiaries.View branch (canPickMember), the
     FamilyMembersApiService use and the «اختيار فرد بعينه يحتاج صلاحية عرض الأسر» hint.
   - Keep: «الأسرة كلها»; «— يتيم» on orphans; cleared on a family change; a held member that's no longer listed stays
     as its label; Sponsorship.Member* errors inline. A 404 on the lookup (the family is gone) shows the server's
     sentence under the family field.
2. D2 — every sponsorship row that names a family shows «أسرة BEN_x — {member} ({relationAr})», or
   «أسرة BEN_x — {family name}» with no member, from beneficiaryNumber, with dir="ltr" around BEN_x. This covers the
   list, the drawer header, the family's sponsorships tab, the supplier's sponsorships tab, and the dashboard rows if
   they read SponsorshipSummary. List each place.
3. D3 — the permission-group headings are the web's own text (core/util/enum-labels.ts or wherever the entity map
   lives):
   - 'Inventory.Beneficiaries' → «الأسر»
   - 'Inventory.BeneficiaryAttachments' → «مرفقات الأسر»
   - 'Inventory.FamilyMembers' → «أفراد الأسرة» (replace the W1/W3 override with this one entry)
   The per-permission labels now come from the API, already renamed; remove any web-side per-permission override
   that duplicates them. Update enum-labels.spec.
4. Format only the lines you change.

Proofs:
- famw3:
  - the Accountant creates a sponsorship naming the orphan daughter: the network log has 0 × 403 and no call to
    /api/beneficiaries/*, and the list and the drawer show «أسرة BEN_x — … (ابنة) يتيم»;
  - the FinanceManager does the same;
  - editing that sponsorship keeps the member;
  - changing the family clears the member.
- The permissions screen (Admin) shows the headings «الأسر», «مرفقات الأسر» and «أفراد الأسرة», and the API's renamed
  labels (e.g. «عرض الأسر»).
- Re-run:
  - famw1, famw2 and famw3;
  - w12 for all roles (0 × 403, no GUIDs on screen);
  - bsw1 and bsw2;
  - lint, the production build, all specs and the repo gates.

PROGRESS ## FAM-W4 with each item and its files, the A6 shapes quoted, the proof counts and the CI result. Update the
PR body: the coupled release is API #34 (c08a0a6 or later) + web #21. Commit, push, and report.
```

---

## Then

1. **Run FAM-W4.** If you want the wording fix, run FAM-A6b too; it can go in parallel, since they're different repos.
2. **Final review.** Export both diffs and send them to me:

   ```powershell
   cd D:\Freelance\Association\repos\accosiation_api
   git fetch origin claude/relaxed-gates-rnwsiy
   git --no-pager diff --output=docs\fam-a6.diff 48d1c31 origin/claude/relaxed-gates-rnwsiy
   cd D:\Freelance\Association\repos\association_web
   git fetch origin claude/relaxed-carson-6dc2pf
   git --no-pager diff --output=docs\famw-final.diff d39fb5d origin/claude/relaxed-carson-6dc2pf -- src e2e
   ```

3. **Release:**
   - take a `pg_dump`;
   - run `a0-duplicate-nid.sql` read-only on production;
   - merge API #34, then web #21;
   - deploy the API, then the web;
   - smoke test as each role.
