# Claude Code prompt: Families web (FAM-W0 … W3), `association_web`

Paste the text below the line into a new Claude Code session opened in `association_web`.

Before you start, copy these into the web repo's `docs/`:
- `FAMILIES-PLAN.md`
- `FAM-API-IMPLEMENTATION-REVIEW.md`
- `FAM-A5-REVIEW.md`
- this file

They are already in the API repo's `docs/`.

---

```
You are in association_web. Build the WEB side of «الأسر» (families): FAMILIES-PLAN option C.
The API side is finished and reviewed: accosiation_api branch claude/relaxed-gates-rnwsiy at 48d1c31, draft PR #34.
The two ship TOGETHER, as one coupled release, the BS way. In a cloud container, work on your designated session
branch and push it after every commit. Never push master, never merge, and never mark a PR ready.

══════════════════════════════════════════════════════════════════════════════════════════════════════════
0. READ FIRST — the source of truth, in this order
══════════════════════════════════════════════════════════════════════════════════════════════════════════
1. docs/FAMILIES-PLAN.md: §0 owner decisions, §2 model, §3 rules, §4 operations, §7 web.
2. The API's own hand-off, from SOURCE, never guessed: ../accosiation_api (branch claude/relaxed-gates-rnwsiy).
   - PROGRESS.md: «## FAM-A2» (contract diff table), «## FAM-A4» (hand-off to the web, including «FAM-A5 additions»)
     and «## FAM-A5».
   - Beneficiaries.Contracts: BeneficiaryContracts.cs, FamilyMemberContracts.cs, FamilyRestructureContracts.cs,
     Lookups/BeneficiaryLookupContracts.cs.
   - Endpoints: BeneficiaryEndpoints.cs, FamilyMemberEndpoints.cs, FamilyRestructureEndpoints.cs,
     FamilyLookupEndpoints.cs.
   - Finance: Sponsorships/SponsorshipContracts.cs (MemberId, member, history[]) and SponsorshipEndpoints.cs.
   - Resx: BuildingBlocks.Web/Localization/ErrorMessages.resx (every Family.* / FamilyMember.* message).
3. docs/FAM-API-IMPLEMENTATION-REVIEW.md and docs/FAM-A5-REVIEW.md (the API decisions the UI must respect).
4. This repo: CLAUDE.md, the last 3 PROGRESS sections, core/nav/ia.ts, core/permissions/permissions.ts,
   features/beneficiaries/**, features/finance/sponsorships/**, the settings hub, the ui/ library
   (ams-pager / ams-paged-table, ams-field, ams-drawer, ams-stepper, ams-entity-picker, ams-menu-button,
   ams-reason-dialog, ams-pill, ams-tabs, ams-empty, toast), and core/error (errorDisplay).

══════════════════════════════════════════════════════════════════════════════════════════════════════════
1. THE API CONTRACT YOU BUILD AGAINST (summary; verify every field from source)
══════════════════════════════════════════════════════════════════════════════════════════════════════════
Family = the existing beneficiary (same id, same /api/beneficiaries routes, same BEN_ number).
- BeneficiarySummary (list and GET /{id}):
  - REMOVED: nationalId, dateOfBirth.
  - RENAMED: householdSize → declaredHouseholdSize.
  - APPENDED: head{memberId, memberNumber, fullNameAr, nationalId}|null, membersCount (active members),
    incomeStatus{id, nameAr}|null, monthlyIncome, incomeSources, mergedInto{id, number}|null, hasOrphans,
    hasDisabledMember (only with Members.Health; otherwise null), matchedMember{id, number, fullNameAr} (only when a
    search matched a member).
- POST /api/beneficiaries: {fullNameAr, phone, socialStatusId, declaredHouseholdSize, address, notes, caseTypeIds,
  priorityId, incomeStatusId, monthlyIncome, incomeSources, head: FamilyMemberInput (REQUIRED),
  members: FamilyMemberInput[]? (max 30)} → id.
- PUT /api/beneficiaries/{id}: the family fields and income only, no members.
- GET /api/beneficiaries:
  - new filters: incomeStatusId, hasOrphans, hasDisabledMember (403 Family.HealthFilterForbidden without Health),
    educationStatusId, mergedIntoId;
  - sort: priorityRank | membersCount;
  - the search also matches a member's name, BEN_FAM_ number or national ID (any digits, spaces or dashes).
- FamilyMemberInput: {fullNameAr, relation (Head|Husband|Wife|Son|Daughter|Father|Mother|Brother|Sister|Grandson|
  Granddaughter|Other), relationOther (required when Other), gender (Male|Female; REQUIRED on add, optional on edit),
  nationalId, dateOfBirth, phone, isOrphan, educationStatusId, educationDetail, workStatusId, occupation,
  healthStatusId, hasDisability, healthNotes, notes}.
- FamilyMemberDto: {id, familyId, memberNumber, fullNameAr, relation, relationAr, relationOther, isHead, gender,
  nationalId, nationalIdValid, dateOfBirth, age, phone, isOrphan, educationStatus?, educationDetail, workStatus?,
  occupation, healthStatus?/hasDisability?/healthNotes? (ONLY with Members.Health), status, statusAr, statusDate,
  statusReason, notes}.
- Members (/api/beneficiaries/{familyId}/members):
  - GET (View);
  - POST (Update);
  - PUT /{memberId} (Update);
  - POST /{memberId}/status {status: Active|Deceased|Left, date?, reason, reasonKind?} → 204 (Update);
  - DELETE /{memberId} → 204. This needs Inventory.Beneficiaries.DELETE (Admin), not Update.
- Restructure (Inventory.Beneficiaries.Restructure):
  - POST /{familyId}/head {newHeadMemberId, oldHeadStatus: StaysMember|Deceased|Left, reasonKind, reasonText (3..500),
    relations[{memberId, relation, relationOther}] (every OTHER active member, never Head), updateFamilyName,
    statusDate?};
  - POST /{familyId}/members/move {memberIds[], target: {existingFamilyId} XOR {newFamily: {fullNameAr, phone,
    socialStatusId, declaredHouseholdSize, address, notes, caseTypeIds, priorityId, incomeStatusId, monthlyIncome,
    incomeSources, headMemberId}}, relations[] (moved members except a split's new head), sourceNewHeadId?
    (REQUIRED when the source's head moves), sourceRelations[]? (the members who stay, relative to the new head),
    reasonKind, reasonText} → {targetFamilyId, targetFamilyNumber};
  - POST /{familyId}/merge {intoFamilyId, relations[] (every active member of the source, relative to the TARGET's
    head), reasonKind, reasonText};
  - GET /{familyId}/restructure-blockers (Restructure) → [{code, moduleAr, kindAr, count}];
  - GET /{familyId}/events (View) → [{id, kind, kindAr, reasonKind, reasonAr, reasonText, payload, actorId,
    actorNameAr, atUtc}], newest first.
  - reasonKind: Death | Divorce | Marriage | Travel | Disability | DataCorrection | Other. Read the exact names from
    FamilyEnums.cs.
- Lookups:
  - admin: /api/education-statuses, /api/work-statuses, /api/health-statuses, /api/income-statuses (GET ?includeInactive,
    POST {nameAr}, PUT /{id} {nameAr, isActive}; the borrowed Settings permissions);
  - pickers: /api/beneficiaries/lookups/{education|work|health|income}-statuses (View).
- Sponsorships (Finance):
  - create and update (Draft only) take memberId?;
  - the list and detail return member{id, number, fullNameAr, relationAr, isOrphan}|null;
  - the list filter is ?memberId=;
  - the detail has history[]: {kind, kindAr, outcome (Applied|Skipped), fromBeneficiaryId, fromNameAr,
    toBeneficiaryId, toNameAr, memberId, note, atUtc}.
- Permissions: the catalog is 203. New: Inventory.Beneficiaries.Members.Health and Inventory.Beneficiaries.Restructure.
- Errors: show the server's Arabic `detail`. The ones the UI must place precisely are:
  - FamilyMember.NationalIdTaken 409 (args: memberNumber, memberName, relationAr, familyNumber, familyName, headName;
    plus extension existingMember) → INLINE under the national-ID field.
  - FamilyMember.HasLiveSponsorship 409 (args[0] = the list; extension liveUsages[{moduleAr, kindAr, count, numbers[]}])
    → in the status or head dialog. Each SPN_ number links to its sponsorship.
  - FamilyMember.HeadMustBeReplaced 409, FamilyMember.RelationHeadNotAllowed 400, FamilyMember.NationalIdRepeated 400,
    FamilyMember.InUse 409 (delete).
  - Family.NoActiveHead, Family.AlreadyMerged, Family.TargetInactive, Family.SameFamily, Family.NewHeadInvalid,
    Family.RelationsIncomplete, Family.MembersInvalid, Family.HeadMoveNeedsReplacement, Family.MemberHasOpenLoan,
    Family.MergeOpenLoan (extension blockers[]), Family.MergePendingDocuments (extension blockers[]),
    Family.MergedCannotActivate, Family.HealthFilterForbidden.
  - Sponsorship.MemberNotInFamily, Sponsorship.MemberInactive.

If the API source disagrees with this summary, the SOURCE wins: say so in PROGRESS. If it changes a decision, STOP
and report. Never work around the API in the client, and never change the API.

══════════════════════════════════════════════════════════════════════════════════════════════════════════
2. SESSIONS — each ends with: commit → push the session branch → PROGRESS «## FAM-Wx» → gate → STOP and report
══════════════════════════════════════════════════════════════════════════════════════════════════════════

FAM-W0 — pre-flight (no feature code; one small commit: docs plus PROGRESS)
 1. Base:
    - Record git branch, git log -1 and origin/master.
    - Find out whether the UIA-W redesign has landed (ams-pager, the collapsible sidebar, the reports catalog).
      - If it has, use its components (ams-pager / ams-paged-table, REPORT_CATEGORY_ICON, sidebar icons).
      - If it hasn't, use what master has and record it. Do NOT re-implement UIA-W here.
 2. Bring up the API from ../accosiation_api at claude/relaxed-gates-rnwsiy on :5280, with the kproof data. Confirm:
    - the catalog is 203;
    - GET /api/beneficiaries returns `head` / `membersCount` and has no `nationalId`.
 3. Inventory, with file:line for each:
    a. every reference to nationalId / dateOfBirth / householdSize on a BENEFICIARY: master-data.model.ts,
       beneficiary.model.ts, beneficiaries-list.ts/.html, beneficiary-drawer.ts/.html, beneficiary-profile-page.ts,
       e2e/cloud/bsw2.mjs, and anything else grep finds;
    b. every label «مستفيد/المستفيدون/مستفيدين» in the UI. Classify each one: does it mean the FAMILY (rename it to
       «أسرة/الأسر») or something else (leave it)? For example: pickers in inventory distributions and returns,
       kitchen meal lines, the finance payee and borrower, sponsorships, reports, the nav, home, search, breadcrumbs;
    c. every e2e or seed creator of beneficiaries. From the API hand-off: bsw1.mjs:56, bsw3.mjs:88, bsw4.mjs:51,
       uia-seed.mjs:21, cr1.mjs:151 (already stale: caseTypeId) and bsw2's UI form. Plus anything else.
 4. Decide where each new piece lives, and record it:
    - data/beneficiaries/* for the family-members, restructure and lookups clients and models;
    - features/beneficiaries/members/*, features/beneficiaries/restructure/*, features/beneficiaries/history/*.
 5. Write PROGRESS «## FAM-W0» with 1–4. STOP.

FAM-W1 — contracts, labels, settings, list, create, profile with members
 A. Data layer: typed clients and models from SOURCE.
    - Remove nationalId, dateOfBirth and householdSize from the beneficiary model, and add the new fields.
    - Add FamilyMember, FamilyMemberInput, the restructure inputs and results, FamilyEvent, and the four lookups.
    - Add `Restructure` and `Members.Health` to permissions.ts.
    - Features call only data/.
 B. Labels sweep (3b):
    - «المستفيدون» → «الأسر» in the nav, page titles, the reports catalog, breadcrumbs and the global-search group.
    - «مستفيد» → «أسرة» wherever a family is meant.
    - Routes stay /beneficiaries.
    - List every change in PROGRESS (old → new, file:line).
 C. Settings: the four lookups (education, work, health, income) in the beneficiaries section of the settings hub,
    built like the existing social-status and case-type panels: list, add, rename, activate/deactivate. Never
    delete.
 D. The family list:
    - Columns: number · family name · head (name + national ID) · members «registered / declared» (e.g. «4 / 5») ·
      social status · case types · priority · income status · active.
    - Badges: «أيتام» when hasOrphans; «إعاقة» when hasDisabledMember (only with Health); «مدمجة» when mergedInto.
    - Filters: incomeStatus, hasOrphans, hasDisabledMember (HIDDEN without Health; never send it, it returns 403),
      educationStatus, caseType, priority, active/inactive.
    - Sort: priority, membersCount.
    - Search hint: «ابحث بالاسم أو رقم الأسرة أو اسم/رقم أي فرد أو رقمه القومي». When matchedMember is present,
      show it under the row: «تطابق: {fullNameAr} ({number})».
    - Paging: the API list is server-paged (Page/PageSize). Use the existing pager component.
 E. Create a family: a 3-step ams-stepper.
    - Step 1 «بيانات الأسرة»: family name, phone, address, social status, case types (1..10), priority, declared
      household size, income status / monthly income / income sources, notes.
    - Step 2 «رب الأسرة»: a member form. Gender is required; relation is fixed to «رب الأسرة» (not editable).
    - Step 3 «أفراد الأسرة»: optional rows, up to 29, each with the member form. Relation can't be Head.
    - Review, then «حفظ».
    - The member form (one shared component, used everywhere):
      - name; relation (with a «أخرى» text); gender; national ID; date of birth; phone; «يتيم»;
      - education status + detail; work status + occupation;
      - health status + «إعاقة» + health notes, rendered ONLY with Members.Health;
      - notes.
    - National ID:
      - normalise for display only: Arabic digits typed are accepted, the server normalises;
      - a malformed ID is a WARNING (nationalIdValid false; «الرقم القومي غير مطابق للصيغة — سيُحفظ كما هو»), never a
        block;
      - when the date of birth is empty, show «سيُحسب تاريخ الميلاد من الرقم القومي».
    - 409 FamilyMember.NationalIdTaken → INLINE under that member's national-ID field, with the server's detail
      («… مسجَّل بالفعل لـ «…» (ابن) في أسرة BEN_x — رب الأسرة: …»). Add a link «فتح أسرة BEN_x» to that family.
    - 400 FamilyMember.NationalIdRepeated → under the repeated fields.
    - Keep the stepper on the right step and keep every value typed. Never clear the form on an error.
 F. The family profile (/beneficiaries/:id):
    - Header: «أسرة» + number + family name, head, active pill, «مدمجة في BEN_x» banner with a link (when
      mergedInto).
    - Tabs:
      - «البيانات العامة», including income, editable by Update (PUT family fields only);
      - «أفراد الأسرة»;
      - «الكفالات», with the existing sponsorships tab now showing the member;
      - «التوزيعات والوجبات» (existing reads);
      - «المرفقات» (existing);
      - «سجل الأسرة» (W2; a placeholder tab is NOT allowed — add the tab in W2).
    - The «أفراد الأسرة» tab:
      - Table: number · name · relation · gender · age · education · work · health (only with Health) · «يتيم» ·
        status pill (نشط / متوفى / ترك الأسرة).
      - Order: active first, head first, orphans next.
      - Row actions, by permission:
        - «تعديل» (Update): the member form in a drawer; the head's relation is locked;
        - «تسجيل وفاة / ترك الأسرة» (Update; not on the head): a dialog with status, date (default today), reason
          kind and reason text (3..500);
          - 409 FamilyMember.HasLiveSponsorship → show the detail plus each SPN_ number as a link to the sponsorship,
            and the hint «علّق أو أنهِ أو ألغِ الكفالة، أو احذف الفرد منها إن كانت مسودة.»; nothing changes;
          - on the head the action is hidden; the server would return 409 HeadMustBeReplaced;
        - «إعادة لنشط» for a Deceased or Left member (Update): the same dialog; 409 Family.AlreadyMerged on a merged
          family, where the action is hidden;
        - «حذف» (ONLY with Inventory.Beneficiaries.Delete, never on the head): a confirm dialog naming the member;
          409 FamilyMember.InUse → the usages.
      - Header action «إضافة فرد» (Update), hidden on a merged family.
    - A merged family is read-only except member detail edits: no add, no reactivate, no restructure actions, no
      family activation (the server's Family.MergedCannotActivate).
 G. e2e: update every creator from 3c to send a real `head`; fix cr1.mjs's stale caseTypeId. Add
    e2e/cloud/famw1.mjs with the W1 proofs below.

FAM-W2 — restructure (every action visible ONLY with Inventory.Beneficiaries.Restructure, and never on a merged family)
 A. «تغيير رب الأسرة», ONE dialog (on the profile header and on a member row «تعيين ربًّا للأسرة»):
    - New head: the active non-head members. Warn under 18: «عمره أقل من 18 سنة — تأكيد؟».
    - What happens to the old head: «يبقى فردًا» / «متوفى» / «ترك الأسرة», with a date.
    - Reason kind and reason text.
    - The relations table: every OTHER active member and their relation to the NEW head, PREFILLED with a sensible
      guess the user confirms. A missing row returns 400 Family.RelationsIncomplete, so never send a partial list.
      Prefill rules (record them):
      - old head = husband, new head = wife → old head «زوج»;
      - children of the old head stay «ابن/ابنة» when the new head is their mother;
      - new head = a son → his mother «أم», his father «أب», his siblings «أخ/أخت»;
      - otherwise keep the old relation, or «أخرى».
    - «تحديث اسم الأسرة إلى اسم رب الأسرة الجديد», on by default.
    - A summary, then confirm.
    - Errors: 409 FamilyMember.HasLiveSponsorship (old head Deceased/Left) → as in W1 F; Family.NewHeadInvalid,
      Family.RelationsIncomplete → the server detail.
 B. «نقل أفراد / فصل في أسرة جديدة», a wizard:
    1. Choose the active members to move (checkboxes).
    2. Choose the target: «أسرة قائمة» (a family search picker; only active, non-merged families) OR «أسرة جديدة»
       (the family fields, prefilled from the source and editable, plus «رب الأسرة الجديدة» chosen among the moved
       members).
    3. Relations of the moved members to the target's head, or to the new head (excluding the new head), prefilled.
    4. If the source's head is among the moved: «رب الأسرة الجديد للأسرة الأصلية» among those who STAY, plus their
       relations to them.
       - If every active member is moved, explain: «لا يمكن نقل كل الأفراد — استخدم الدمج».
       - 409 Family.MemberHasOpenLoan → the detail.
    5. Reason.
    6. Summary («سينتقل 2 فرد من BEN_x إلى BEN_y / أسرة جديدة»; «الكفالات التي تسمّي هؤلاء الأفراد ستنتقل معهم»).
    7. Confirm.
    On success: a toast with the target number and «فتح الأسرة». Reload both families.
 C. «دمج في أسرة أخرى», a wizard:
    1. Choose the target (active, non-merged, not itself).
    2. Preview: the source's active members and their relation to the TARGET's head, prefilled and editable; «رب
       الأسرة الحالي سيصبح فردًا في الأسرة المستهدفة».
    3. Blockers: call GET /restructure-blockers FIRST and list them (moduleAr · kindAr · count) with links where
       possible (draft distribution, draft return, draft meal line, open loan, pending payee expense). Disable
       «دمج» while any exist. Still handle the 409 MergeOpenLoan / MergePendingDocuments and their blockers[] (a race).
    4. Reason.
    5. Summary: «ستصبح BEN_x غير نشطة ومدمجة في BEN_y؛ يبقى سجلها وتوزيعاتها عليها؛ الكفالات الجارية تنتقل».
    6. Confirm.
    On success: navigate to the target and show the toast.
 D. «سجل الأسرة» tab (View): GET /events as a timeline, newest first.
    - Each entry: kindAr · reasonAr · reasonText · actorNameAr · date (Cairo).
    - A short Arabic summary built from the payload: head from → to, members moved with their numbers, the other
      family as a link, the name before → after.
    - Unknown payload keys are ignored, never rendered raw. Never render raw JSON.
 E. Merged-family UI:
    - the banner «مدمجة في BEN_x» (link);
    - the target's profile lists «أسر مدمجة» (GET /api/beneficiaries?mergedIntoId={id}) as links;
    - every write action hidden on the merged family except member detail edits.
 F. e2e/cloud/famw2.mjs with the W2 proofs.

FAM-W3 — sponsorships, displays, close-out
 A. The sponsorship form (create and Draft edit): after the family is chosen, «الفرد المكفول (اختياري)».
    - A select of the family's ACTIVE members (GET /members), orphans first with a «يتيم» badge, plus «الأسرة كلها».
    - Changing the family clears it.
    - 409 Sponsorship.MemberNotInFamily / MemberInactive → inline under the field.
 B. Sponsorship list and detail:
    - «أسرة BEN_x — {member.fullNameAr} ({relationAr})», with a «يتيم» badge;
    - the list filter «الفرد»;
    - the detail section «سجل الأسرة/النقل» from history[]: Applied/Skipped, from → to (links), note, date.
 C. The family profile's «الكفالات» tab shows the member per sponsorship.
 D. Global search: a member match shows «BEN_x · {member} (BEN_FAM_…)» from detailAr.
 E. Close-out:
    - Responsive sweep at 390/768/1100/1440 on the list, profile, member drawer, create wizard, the 3 restructure
      dialogs, settings lookups, and the sponsorship form and detail (scrollWidth ≤ clientWidth).
    - axe 0 serious on the same pages.
    - The full Latin-letter sweep.
    - Every old e2e suite (w0–w12, fu1, bsw*, cr1, uia-*), adjusted only where the DOM legitimately changed.
    - PROGRESS: a per-role walkthrough table.
 F. Open a DRAFT web PR. Its body states the coupled release:
    - API PR #34 + this PR merge together;
    - production pg_dump first;
    - run scripts/fam/a0-duplicate-nid.sql read-only on production before deploying (F7);
    - deploy the API, then the web;
    - smoke test per role.
    Never merge.

══════════════════════════════════════════════════════════════════════════════════════════════════════════
3. RULES (every session)
══════════════════════════════════════════════════════════════════════════════════════════════════════════
- Arabic only; the Latin-letter sweep passes. Dates and times are shown in Cairo time (core/date, todayCairo()).
- Permissions:
  - View for reads, Update for family and member writes, Delete for a member delete, Restructure for head, move and
    merge;
  - the Members.Health permission decides EVERY health field, column, badge and filter: hidden, never sent, never
    shown empty;
  - no other gate changes.
- Show the server's Arabic `detail` for every error. Place the inline ones (NationalIdTaken, NationalIdRepeated,
  Sponsorship.Member*) under their fields. Never parse the English message.
- No client-side business rules that the server owns (uniqueness, head rules, blockers). The client prefills and
  guides; the server decides.
- Tokens only, with no hex in components. No new breakpoints (bp-tablet / bp-narrow / bp-phone). Use the ui/ library
  components. Features never call HttpClient.
- Every dialog that changes data shows a summary before confirming, and keeps typed values on an error.
- localStorage access only inside try/catch.
- Never save credentials to a file. Never push master or merge. Push the session branch after each commit.

══════════════════════════════════════════════════════════════════════════════════════════════════════════
4. GATE (after every session; the full list at W3)
══════════════════════════════════════════════════════════════════════════════════════════════════════════
- ng lint and ng build --configuration production are clean, and all specs pass, including new specs for:
  - the member form (gender required on add; relation Other needs text; the health fields absent without the
    permission);
  - the relation prefill rules;
  - the event-summary builder.
- The Latin sweep passes; there is no horizontal overflow at 390/768/1100/1440 on touched pages; axe 0 serious.
- Live proofs through the real /login, zero 403s on normal flows, zero GUIDs on screen. Quote each in PROGRESS:

  W1:
  - InventoryManager creates a family «KPROOF-FAMW …» with a head and 3 members (wife, son, orphan daughter); the
    list shows «4 / 5», «أيتام»; the head's national ID shows in the list.
  - Adding to another family a member whose national ID belongs to that son shows the INLINE error naming «ابن»,
    BEN_x and the head, with the link to the family. The same with the ID typed in Arabic digits and with dashes.
  - A malformed ID shows the warning and saves.
  - Search by the son's national ID finds the family and shows «تطابق: …».
  - A role WITHOUT Members.Health (e.g. Storekeeper, if it can view): no health column, no «إعاقة» badge or filter,
    no health fields in the drawer; the network shows no hasDisabledMember sent.
  - «تسجيل وفاة» on a member named by an Active sponsorship → the dialog lists SPN_x as a link and the hint; after
    cancelling the sponsorship → 204 and the status pill «متوفى».
  - InventoryManager has no «حذف»; Admin deletes a mistaken member → it's gone.
  - The settings lookups: add «دبلوم فني متقدم», deactivate it; it's gone from the pickers and still on a member that
    holds it.
  - The inventory distribution picker, kitchen meal line and finance payee say «أسرة» and still work (Storekeeper,
    Cook, Accountant).

  W2:
  - A head change after a death (wife becomes head, old head «متوفى», relations prefilled and confirmed, family name
    updated); «سجل الأسرة» shows it with the actor's name.
  - A split of 2 members into a new family: the new BEN_ number, members keep their BEN_FAM_, the sponsorship
    naming the son shows under the new family (after the outbox).
  - Moving the source's head without choosing a replacement is impossible in the UI; with one, it works.
  - A merge blocked by a draft distribution lists it; after cancelling the draft the merge works; the banner and
    «أسر مدمجة» show; the merged family has no write actions; reactivating it is not offered.

  W3:
  - Accountant: a sponsorship naming the orphan daughter shows «أسرة BEN_x — … (ابنة) يتيم».
  - Choosing a member from another family is impossible (the select only lists the chosen family).
  - After the W2 split, the detail's history shows «نقل … Applied» from → to.

- PROGRESS «## FAM-Wx»:
  - what changed;
  - the label sweep list;
  - the e2e creators changed;
  - the proofs quoted;
  - every decision taken where the plan was silent;
  - anything that disagreed with the API source.

Start with FAM-W0 and STOP after it.
```
