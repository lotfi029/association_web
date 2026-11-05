# Claude Code prompt: beneficiaries and sponsors redesign v2 (one session)

> **Plan:** `BEN-SPONSOR-REDESIGN-V2-PLAN.md` (it adopts your decisions; v1 `BEN-SPONSOR-REDESIGN-PLAN.md` gives the screens). **Design:** `BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html`.

---

## 1. Setup: `.claude/settings.json` in the parent folder (`…\repos\`)

Use the same file as `BEN-SPONSOR-REDESIGN-PROMPT.md` §1, with the branch name changed in the two push rules:

```json
"Bash(git push -u origin claude/ben-sponsor-redesign-v2)", "Bash(git push origin claude/ben-sponsor-redesign-v2)"
```

## 2. Launch

```bash
cd D:\Freelance\Association\repos
claude --permission-mode acceptEdits
```

Paste §3. To resume after an interruption:

> `Continue the redesign v2 run: read association_web/docs/REDESIGN-V2-RUN-STATE.md and association_web/docs/BEN-SPONSOR-REDESIGN-V2-PLAN.md, then resume from the recorded phase and step under the same rules.`

---

## 3. The prompt

```
BENEFICIARIES + SPONSORS REDESIGN v2 — ONE-SESSION RUN. Implement BEN-SPONSOR-REDESIGN-V2-PLAN.md in
./association_web (Angular) and the small read-only/label changes it names in ./accosiation_api (.NET 10), from start
to finish WITHOUT STOPPING to ask me anything. I am not watching. Decide by the plan, record every decision, keep going
until phase Z is done.

═══ SOURCES (association_web/docs/; read in full first) ═══
 - BEN-SPONSOR-REDESIGN-V2-PLAN.md — the owner's decisions A1–A6, nav §1, terminology §2, module settings §3,
   facet filters §4, page size §5, FORMS §5b, phases §6, gates §7, acceptance §8. IT WINS over v1 wherever they differ.
 - BEN-SPONSOR-REDESIGN-PLAN.md (v1) — the screens §4, the responsive contract §2, the shared UI U1 + U4–U10, the API
   read gaps §5 and the gates §7. (v1 D10/U2/U3 — the filter bar + sheet — are REPLACED by v2 §4.)
 - BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html — THE design. With Playwright at 390 / 768 / 1100 / 1440 visit
   #/families (press «تسجيل مستفيد جديد»), #/families/f0/<every tab> (open every form: إضافة فرد, تعديل, تعيين عائلًا,
   انتظار, وفاة/ترك, بند دخل, بند احتياج, مستند, السكن, رأي الباحث, تغيير الحالة, تعديل, حذف), #/waiting, #/sponsors, #/sponsors/s2/<every tab>,
   #/sponsorships, #/sponsorships/sp41, #/sponsorship-dashboard, #/ben-settings/<every section>, #/settings; tick facets
   (desktop) and open «فلاتر» (390); screenshot into docs/redesign-shots/proto-v2/. Sample data and the «معاينة»
   switcher are prototype-only. Prototype hash routes are NOT the app routes (plan §1 has the real ones).
 - FORMS-PRESENTATION-OPTIONS.html — options M1 (centered dialog) and M6 (side panel with steps): the chosen ones.
 - FAMILY-PROTOTYPE-DS.html, SPONSOR-DASHBOARD-LATE-PLAN.md, SPONSOR-ERD.md, UIA-W-PLAN-REVISED.md.
 - Both repos' CLAUDE.md and the last sections of PROGRESS.md. If docs/REDESIGN-RUN-STATE.md (v1 run) exists, read it:
   build on whatever v1 delivered, never redo it.

═══ RUN MECHANICS ═══
 1. Branch claude/ben-sponsor-redesign-v2 from an up-to-date master (or from the v1 branch tip if v1 is unmerged — record
    which) in association_web; in accosiation_api only when R1 needs it.
 2. TodoWrite: R0, R1, R2, R3, R4, R5, R6, Z with numbered steps.
 3. Keep association_web/docs/REDESIGN-V2-RUN-STATE.md current: phases done (SHAs), current step, ## DECISIONS,
    ## DEVIATIONS, ## BLOCKERS, ## SELECTOR CHANGES, ## LABEL CHANGES (old → new, file:line), ## OPEN QUESTIONS.
    Update after every state-changing step and before long commands. After a compaction, re-read it first.
 4. Per phase: implement → gates (v1 §7 + v2 §7) → PROGRESS `## RD2-<phase>` with every proof quoted → ONE commit
    "RD2-<phase>: <summary>" → push → update RUN-STATE + draft PR body. Check CI with gh after each push.
 5. Use sub-agents (Task) for the broad read-only inventories (label occurrences, settings panels, page sizes,
    e2e selectors); do the edits yourself.

═══ ABSOLUTE RULES ═══
 - NEVER merge, push master/main, force-push, rebase, mark a PR ready, deploy, or touch production.
 - THE SIDEBAR'S LOOK AND BEHAVIOUR DO NOT CHANGE (A1). Only its items: group label «المستفيدون والكفلاء» and the
   «إعدادات الوحدة» entry. Any diff to the sidebar component's template/styles/behaviour beyond the item data = a bug.
 - THE PAGER DOES NOT CHANGE except the default size 20 (A3). Sizes 20/50/100.
 - FILTERS: the left facet panel is DESKTOP ONLY (≥ the rail band, existing mixins). Tablet and phone keep the
   previous filter bar + «فلاتر» sheet (v1 D10/U2/U3), on the SAME filter state and URL.
 - SPONSORSHIPS STAY IN FINANCE: «الكفالات» and «لوحة الكفالات» keep their Finance nav place, routes, gates and their
   previous list filters (segments + selects); the sponsorship settings stay in Finance settings. Restyle them in
   place only (v1 §4.3–4.4) with the new labels.
 - FORMS (A6, plan §5b): in THIS module there is NO side drawer any more. Long forms (> 6 fields or a list inside) =
   ams-form-wizard (M6: side panel + vertical steps + progress + review + «حفظ الآن» when editing); short forms and
   every confirm = ams-dialog (M1: centered; bottom sheet on phones). Fields, validation, API and permissions unchanged.
   Finance's sponsorship forms and the tablet/phone filter sheet keep their current drawer.
 - No migration, no table/column rename, no permission code change, no grant change, no business-rule change.
   API changes are limited to: facet counts + multi-value filters (read-only, additive), default PageSize, and Arabic
   user-facing strings (errors, export templates, CSV headers — CSV column ORDER unchanged).
 - Terminology (plan §2): UI only; the data layer keeps the API names; one terms.ts map. Relation «رب الأسرة» is
   mapped at display, its stored data never changed.
 - Settings move (plan §3): MOVE components, never duplicate; each section keeps its existing permission.
 - Health: without Members.Health nothing medical is requested or shown — facets, tree and counts included.
 - Tokens and existing ui/ components only; no new colour, font or breakpoint. Arabic UI only; dd/mm/yyyy.
 - Never commit credentials or personal data.

═══ NO-STOP POLICY ═══
 - Never ask me. Not settled by the plan → follow the prototype with the smallest change; record it; continue.
 - Red gate: 3 fix attempts → check the same on a clean master worktree → pre-existing? record and continue : record
   under ## BLOCKERS, skip only what depends on it, continue.
 - e2e failing only because the DOM or a label legitimately changed → update it and list under ## SELECTOR CHANGES.
   Failing on behaviour → fix the code.

═══════════════════════════════ PHASES ═══════════════════════════════

── R0 · Reconnaissance (read only; docs commit) ──
 v1 R0 items 1–7, PLUS (file:line for each):
 a. Settings inventory: every panel/section in the main Settings hub and in Finance settings that plan §3 moves —
    component, route/query, permission, API client. Where Finance.SponsorshipGraceDays is edited today.
 b. Relation «رب الأسرة»: enum or stored text? (decides the §2.3 path).
 c. For GET families / sponsorships / the sponsors source: which filters accept multiple values; the default
    PageSize; whether any facet/count support exists.
 d. Web: every default or hard-coded page size of 50 (grep), and paging-query/ams-pager defaults.
 e. Label inventory: counts per file of «الأسرة/الأسر/أسرة», «رب الأسرة», «المستفيد/المستفيدون», «تسجيل أسرة» in
    association_web/src, and the user-facing strings in accosiation_api (resx, export renderers, CSV headers).
    Classify each: household → «المستفيد», person → «الفرد», head → «العائل», or "data, leave".
 f. Baseline screenshots (before/) at 4 widths. Create REDESIGN-V2-RUN-STATE.md. Commit "RD2-R0: reconnaissance".

── R1 · API (accosiation_api; only what R0 shows is needed) ──
 1. Multi-value filters (comma lists) on the families list and the sponsors source; old single values still work.
 2. ?facets=true → facets{key:{value:count}}: each group counted with every OTHER active filter + search, set-based,
    same permission + fund scope, Health-gated groups absent without the permission.
 3. Default PageSize 20 where an endpoint defaults to 50.
 4. Arabic user-facing strings per plan §2 (errors' detail, export «ملف المستفيد» / «العائل», CSV headers) — resx in
    both languages kept complete; CSV column order unchanged.
 5. v1 §5 read gaps if still open.
 Proofs: for 3 combinations per list, every count = SQL and the filtered row count = the selected value's count; old
 single-value calls unchanged; a no-Health role gets no medical group; build -warnaserror, format, resx, bs, fin5,
 fam/fc suites. Commit, push, open the API draft PR.

── R2 · Shared web UI ──
 ams-facet-panel + ams-facet-chips + facetLayout (results first, panel on the LEFT = inline end, 252px, sticky,
 hide/show remembered in ams.facets.hidden via safe-storage) — rendered on DESKTOP ONLY; below it the previous
 ams-filter-bar (first 3 groups inline in the rail band) + «فلاتر (n)» → ams-sheet with every group as a select (counts
 in options, «n قيم» for multi-value groups, «عرض n نتيجة»); one shared state; URL f.<key>=a,b via paging-query
 (page → 1). Pager/paging-query default 20 (A3). terms.ts.
 The settings page shell (sticky section list; select below the drawer width). v1 U1, U4–U10 if not present.
 ams-dialog (sm 460 / md 620, danger variant, bottom sheet at bp-phone) and ams-form-wizard (plan §5b.1: step list
 with states مطلوب/اختياري/مكتمل/ناقص/قبل الحفظ, jump rules, validation per step + all on save → jump to first invalid,
 review step, «حفظ الآن» in edit mode, slide-in animation only on open, steps across the top ≤900, full screen on
 phones), both on OverlayStack + isTop + focus-return; the unsaved-changes «تجاهل التغييرات؟» guard.
 Specs for each (ARIA, keyboard, counts, chips, URL round-trip, the hide memory, the wizard rules, Esc/focus). Gates. Commit.

── R3 · Terminology + routes + nav items ──
 Plan §2 across the whole web app (every module's pickers, reports, search, home, toasts, errors, CSV headers built
 on the client); routes /beneficiaries… with /families/* redirects; plan §1 nav items (sidebar component untouched —
 prove with git diff on its files: data only). terms gate = 0. List every change under ## LABEL CHANGES.
 Proofs: w12 for every role (0 × 403, no GUID), the redirects table, screenshots of 5 cross-module pickers. Commit.

── R4 · Settings move ──
 Plan §3: the new /beneficiaries/settings/:section page with every section (move the existing components; delete
 their registration in the main hub), the main-hub banner, redirects for every old settings URL (query kept),
 per-section gates; every value / node form in these sections uses ams-dialog. Finance settings (incl. sponsorship
 defaults) untouched.
 Proofs: each section edits and saves through the same API as before (network log); a role without the lookup
 permission sees no section and no nav item; settings gate = 0; Finance settings diff = 0; old links land on the
 right section. Commit.

── R5 · Beneficiaries screens ──
 v1 §4.1 with the v2 labels and the filters (plan §4.2 groups; dependent centre/village groups after one
 governorate). EVERY beneficiary form per plan §5b.2: the register page becomes the M6 panel (/beneficiaries/new opens
 it over the list), member add/edit, change head (also in the member «⋯» menu for phones), family edit, need line,
 housing, research = M6; status, waiting, death/leave, income/expense line, need document, attachment, confirms = M1. Proofs: sweep × 4 widths; filter e2e at 1440 (panel), 1100 (inline + sheet), 390 (sheet) — same URL,
 same rows; register shows «بيانات المستفيد» + «العائل»;
 the family page shows «العائل» and «أفراد الأسرة»; no-Health role: 0 medical requests; forms gate (no drawer left in
 the module) + a form e2e per §5b.2 row at 1440 and 390 (empty save → field errors / «ناقص» step; valid save → record
 updated; Esc → focus back). Commit.

── R6 · Sponsors, sponsorships, dashboard ──
 Sponsors (v1 §4.2) in this module with the plan §4 filters; «إضافة / تعديل كافل» = ams-dialog (md). Sponsorships list/page/drawers + dashboard (v1 §4.3–4.4)
 restyled IN PLACE in Finance (nav, routes, gates unchanged) with their PREVIOUS filters (status segments + selects);
 sponsorship drawer says «المستفيد» + «فرد محدد (اختياري)». Proofs: v1 R4/R5 proofs + filter e2e on the sponsors
 list; Finance nav diff = labels only; dashboard = API = SQL. Commit.

── Z · Final verification ──
 Full regression (all specs, all e2e, API suites if touched); the responsive sweep over every route/tab/section at
 390/768/1100/1440 (with every form open once at 390 and 1440); the 5 grep gates (terms, settings, page size 50,
 forms/drawer, hex/date/NameEn); sidebar diff proof; after/
 screenshots beside proto-v2/ in docs/REDESIGN-V2-SHOTS.md; the acceptance walk (v1 §8 + v2 §8) with Admin, a
 no-Health role, Accountant, Storekeeper; docs/REDESIGN-V2-RUN-REPORT.md; PR bodies; PRs stay DRAFT; RUN-STATE
 "RUN COMPLETE". Print: PR links, CI, acceptance results, blockers, open questions.

START NOW with R0. Do not ask me anything.
```

---

## 4. After the run (your part)

1. Read `docs/REDESIGN-V2-RUN-REPORT.md`, then `## LABEL CHANGES` (check the wording on a few screens), `## BLOCKERS` and `## DEVIATIONS`.
2. Compare `docs/REDESIGN-V2-SHOTS.md` with the prototype.
3. Review the draft PRs. Merging and deploying stay manual.
