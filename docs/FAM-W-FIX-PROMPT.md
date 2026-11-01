# Claude Code prompt: FAM-W3a (fix the code-review findings E1–E7)

**Repo:** `association_web` · **Branch:** `claude/relaxed-carson-6dc2pf` · **PR:** #21 (stays a draft)
**Source:** `docs/FAM-W-CODE-REVIEW.md`

This session needs **no API change**, so it can run now. D1–D3 still wait for API FAM-A6 and are not part of this session.

```
FAM-W3a — fix the code-review findings E1–E7 on the families web work. Read docs/FAM-W-CODE-REVIEW.md first (it is
in docs/; if not, stop and ask for it). One session on claude/relaxed-carson-6dc2pf: commit, push the session
branch, keep PR #21 a draft.

Never merge, never push master, never mark the PR ready, never change ../accosiation_api, never widen a permission,
never save credentials to a file (the proof password comes from the environment only). Stop and report on a red gate
you can't fix within this scope, or on any API mismatch. Write PROGRESS ## FAM-W3a before you finish.

Step 0 — read before you change anything
Read restructure/move-wizard.ts/.html, merge-wizard.ts/.html, relations-table.ts, relation-prefill.ts and its spec,
family/family-info-form.ts and family-info-model.ts, members/members-tab.ts, restructure/blocker-list.ts,
core/nav/ia.ts and ia.spec.ts, data/beneficiaries/beneficiaries-api.service.ts and e2e/cloud/famlib.mjs.
In ../accosiation_api, confirm MoveFamilyMembersHandler checks the new family's case types, priority and income
status with no "held" set (BeneficiaryClassification.CheckAsync(..., null, null) and FamilyIncome.CheckAsync(...,
null)). Quote both lines in PROGRESS.

E1 + D4 — the split's «بيانات الأسرة الجديدة» step (High)
- In move-wizard, after the user picks «أسرة جديدة (فصل)» and the new head, add a step «بيانات الأسرة الجديدة». It
  reuses the shared FamilyInfoForm and FamilyInfoDraft, so there is no second form.
- Prefill it from the source family: name (the new head's name, as now), phone, address, social status, case types,
  priority, income status, monthly income and income sources. Leave the declared size and the notes empty.
- Drop from the prefill every inactive case type, the priority if inactive, and the income status if inactive. Use the
  same picker data the family form already loads (active rows plus the flag). Show the note
  «تم استبعاد قيم غير مفعّلة: {names}» above the form.
- The step is collapsed by default: a one-line summary plus a «تعديل البيانات» button. Open it instead when:
  (a) anything was dropped; (b) no active case type is left; or (c) familyInfoErrors() isn't empty.
  The wizard's valid() also requires familyInfoErrors() to be empty.
- Send target.newFamily from this draft through toFamilyRequest() plus headMemberId. Stop copying from
  family() at confirm time.
- In the review summary, list the fields that differ from the source: «يختلف عن الأسرة الأصلية: العنوان، الهاتف …».
- Typed values survive an error. A 409 CaseType.Inactive / Priority.Inactive / an income-status 409 opens the step and
  shows the server's sentence there.

E2 — relations when joining another family's head (Medium)
- Give RelationsTable a draft row type: { memberId; relation: FamilyRelation | ''; relationOther }. A row is complete
  only when relation !== '' and relationRowComplete() holds.
- prefillKeep() (a move to an EXISTING family, and a merge) returns relation '' for every row. Each row shows the hint
  «كان: {relationAr} لرب الأسرة السابق» and a «نفس الصلة» button that sets the old relation (the old head → «أخرى»
  with an empty text).
- In both wizards, «مراجعة» stays disabled until every row is complete. With tried(), show «اختر صلة القرابة لكل
  فرد».
- Keep prefillRelations() (head change, and the split relative to its new head) as it is.
- Map the draft rows to RelationInput only at confirm time. A '' never reaches the API.
- Update relation-prefill.spec.ts: prefillKeep returns ''; «نفس الصلة» gives the old relation (Head → Other).

E3 — the members tab resets only on a different family (Low)
In members-tab.ts, add `private readonly familyId = computed(() => this.family().id)` and have the reset effect track
familyId() instead of family(). A reload of the same family keeps every open dialog and its typed values.

E4 — blocker routes are spec-checked (Low)
Export BLOCKER_PAGE (or blockerPage(code)) from blocker-list.ts, or move it to a small blocker-routes.ts. In
ia.spec.ts add: for every entry, pageForPath(path) is not null, the page has the tab, and canOpen(path, () => true,
tab) is true. Fix any entry that fails.

E5 — no whole-file reformatting (hygiene)
Format only the lines you change: no prettier --write or format-on-save across whole files outside this scope. Don't
revert the W1–W3 reformatting either; that would be churn too.

E6 — doc comments in beneficiaries-api.service.ts (Nit)
Put each doc comment back above its own method: `Inventory.Beneficiaries.Create` above create(), the page() comment
above page(), and `Inventory.Beneficiaries.View` above get(). Change no code.

E7 — freshNationalId never collides (Nit)
In e2e/cloud/famlib.mjs, add a module-level counter so that two calls in the same millisecond give different ids.
The ids must stay well-formed: century 3, a real month and day, 14 digits. Callers that pass an explicit seed behave
as before.

Proofs (add steps and quote every count):
- famw2:
  - E1: as Admin, deactivate a case type the source family holds, then split one member to a new family. The step
    opens expanded with the note naming that case type. Choose an active case type, change the address and the phone,
    and confirm. The new family has only active case types and the new address and phone; the source is unchanged.
    Reactivate the case type afterwards (always, in a finally).
  - E1 path that hits the server: force a 409 (the prefill has no inactive value, but deactivate the remaining case
    type between «مراجعة» and «تأكيد»). The step opens and shows the server's sentence. Restore the data afterwards.
  - E2: open the merge wizard on a family with 2+ active members. Every row is unset and «مراجعة» is disabled. Press
    «نفس الصلة» on one row and choose the others, then merge. The target's members carry exactly the chosen
    relations.
  - E2: a move to an existing family behaves the same way.
- famw1:
  - E3: open «إضافة فرد», type a name, trigger a reload of the family (e.g. another tab's change, or the test's
    manual reload of the profile resource). The editor is still open with the name.
- specs:
  - relation-prefill.spec (updated);
  - ia.spec (E4);
  - a family-info-model spec for "dropping inactive values from the prefill" if you put that logic there (keep it a
    pure function).
- Re-run:
  - famw1, famw2 and famw3;
  - w12 for all roles (0 × 403, no GUIDs on screen);
  - bsw1 and bsw2;
  - lint, the production build, all specs and the repo gates.

PROGRESS ## FAM-W3a: for each finding, the files touched, the API lines quoted in Step 0, the proof counts, and the
CI result. Note that D1–D3 still wait for API FAM-A6, and that FAM-W4 is now D1–D3 only (D4 is done here).
Commit "FAM-W3a: code-review fixes E1–E7 (split new-family step, explicit relations, …)", push and report.
```

## After this session

**FAM-W4** shrinks to **D1–D3** (the Finance member lookup, `beneficiaryNumber`, the catalog label). It still needs API **FAM-A6** first. Both prompts are in `FAM-W-IMPLEMENTATION-REVIEW.md`. Drop W4's item 4 (D4), because this session already did it.
