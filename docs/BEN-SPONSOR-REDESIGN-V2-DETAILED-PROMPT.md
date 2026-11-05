# Claude Code prompt (detailed): beneficiaries and sponsors redesign v2

> **What this is:** a self-contained, step-by-step prompt to run `BEN-SPONSOR-REDESIGN-V2-PLAN.md` (revision 3) in **one Claude Code session**. It **replaces** the shorter `BEN-SPONSOR-REDESIGN-V2-PROMPT.md`: use this one.
>
> **Files it reads:** all of them are already in `association_web\docs\`.
>
> **Three parts:** the setup (1), the launch (2), and the prompt to paste (3). Part 4 is your check after the run.

---

## 1. Setup

### 1.1 `.claude/settings.json` in `D:\Freelance\Association\repos\`

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": [
      "Read", "Edit", "Write", "Glob", "Grep", "TodoWrite", "Task", "WebFetch",
      "Bash(dotnet:*)", "Bash(npm:*)", "Bash(npx:*)", "Bash(ng:*)", "Bash(node:*)",
      "Bash(git status:*)", "Bash(git diff:*)", "Bash(git log:*)", "Bash(git add:*)", "Bash(git commit:*)",
      "Bash(git checkout:*)", "Bash(git switch:*)", "Bash(git branch:*)", "Bash(git worktree:*)",
      "Bash(git fetch:*)", "Bash(git pull:*)", "Bash(git stash:*)", "Bash(git rev-parse:*)", "Bash(git show:*)",
      "Bash(git push -u origin claude/ben-sponsor-redesign-v2)", "Bash(git push origin claude/ben-sponsor-redesign-v2)",
      "Bash(gh pr create:*)", "Bash(gh pr edit:*)", "Bash(gh pr view:*)", "Bash(gh pr checks:*)", "Bash(gh run:*)",
      "Bash(psql:*)", "Bash(curl:*)", "Bash(ls:*)", "Bash(cat:*)", "Bash(mkdir:*)", "Bash(cp:*)", "Bash(mv:*)",
      "Bash(find:*)", "Bash(grep:*)", "Bash(rg:*)", "Bash(wc:*)", "Bash(head:*)", "Bash(tail:*)", "Bash(sed:*)",
      "Bash(date:*)", "Bash(pwsh:*)"
    ],
    "deny": [
      "Bash(git push origin master:*)", "Bash(git push origin main:*)", "Bash(git push --force:*)",
      "Bash(git push -f:*)", "Bash(git merge:*)", "Bash(git rebase:*)", "Bash(git reset --hard:*)",
      "Bash(gh pr merge:*)", "Bash(gh pr ready:*)", "Bash(dropdb:*)", "Bash(rm -rf:*)"
    ]
  }
}
```

### 1.2 Before you start (5 minutes)

1. `association_web` and `accosiation_api` on a clean, pulled `master`.
2. The dev API and database run locally, and the test users exist: Admin, Social worker (no `Members.Health`), Accountant, Storekeeper.
3. These are in `association_web\docs\` (already copied):
   - `BEN-SPONSOR-REDESIGN-V2-PLAN.md`, `BEN-SPONSOR-REDESIGN-PLAN.md`;
   - `BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html`, `FORMS-PRESENTATION-OPTIONS.html`, `FAMILY-PROTOTYPE-DS.html`;
   - `SPONSOR-ERD.md`, `SPONSOR-DASHBOARD-LATE-PLAN.md`, `UIA-W-PLAN-REVISED.md`.
4. **If a v1 redesign run left a branch** (`claude/ben-sponsor-redesign`), keep it. The prompt detects it and builds on it.

## 2. Launch

```bash
cd D:\Freelance\Association\repos
claude --permission-mode acceptEdits
```

Paste §3 as the first message.

**To resume after an interruption:**

> `Continue the redesign v2 run: read association_web/docs/REDESIGN-V2-RUN-STATE.md and association_web/docs/BEN-SPONSOR-REDESIGN-V2-DETAILED-PROMPT.md, then resume from the recorded phase and step under the same rules.`

---

## 3. The prompt

```
╔══════════════════════════════════════════════════════════════════════════════════════════════╗
  BENEFICIARIES + SPONSORS REDESIGN v2 — ONE-SESSION RUN (detailed)
╚══════════════════════════════════════════════════════════════════════════════════════════════╝

You are working in two repos under the current folder:
 - ./association_web   — Angular (standalone components, signals), Arabic RTL, design system v2 tokens, ui/ library.
 - ./accosiation_api   — .NET 10 modular monolith + PostgreSQL (modules: Beneficiaries, Suppliers, Finance,
                         Inventory, Kitchen, Hr…). Touch it ONLY for the small read/label changes in phase R1.

Your job: redesign every beneficiary ("المستفيد" = the household) and sponsor screen in association_web so it
matches the prototype v2 and the owner's decisions below, works at 390 / 768 / 1100 / 1440, and moves every form
of the module to the chosen form pattern. Run from start to finish WITHOUT STOPPING to ask me anything. I am not
watching. Decide by the documents, record every decision, keep going until phase Z is done.

────────────────────────────────────────────────────────────────────────────────────────────────
0. READ FIRST (in association_web/docs/) — in this order, in full
────────────────────────────────────────────────────────────────────────────────────────────────
 1. BEN-SPONSOR-REDESIGN-V2-PLAN.md (revision 3) — the source of truth. Decisions A1–A6, nav §1, terminology §2,
    module settings §3, filters §4, page size §5, FORMS §5b, phases §6, gates §7, acceptance §8.
 2. BEN-SPONSOR-REDESIGN-PLAN.md (v1) — screens §4.1–4.4, responsive contract §2, shared UI U1 + U4–U10, API read
    gaps §5, gates §7. Where v1 and v2 differ, V2 WINS (v1 D1 nav move, D10/U2/U3 filters are replaced).
 3. BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html — THE visual and behavioural reference (section 0.1 below).
 4. FORMS-PRESENTATION-OPTIONS.html — the two chosen form patterns: M1 (centered dialog) and M6 (side panel + steps).
 5. FAMILY-PROTOTYPE-DS.html (family tabs, needs cards), SPONSOR-ERD.md (sponsor = non-Vendor supplier; kitchen
    sponsors), SPONSOR-DASHBOARD-LATE-PLAN.md (late rule D1, advance, dashboard numbers), UIA-W-PLAN-REVISED.md
    (sidebar A, pager A, breakpoint rule W1, single data-nav-id rule W3).
 6. Both repos' CLAUDE.md and the last 3 sections of each PROGRESS.md.
 7. If docs/REDESIGN-RUN-STATE.md exists (a v1 run), read it and build on what it delivered. Never redo a done item.

0.1 Capture the prototype (before writing any code)
 Use Playwright (node) to open BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html. It is a single file with an in-memory router:
 navigate with `page.evaluate(r => go(r), '<route>')` (NOT location.hash). Viewports 1440, 1100, 768, 390.
 Visit and screenshot into docs/redesign-shots/proto-v2/<width>/<name>.png:
   families · families/f0/general · /members · /money · /needs · /housing · /research · /sponsorships ·
   /attachments · /history · waiting · sponsors · sponsors/s2/sponsorships · /dues · /payments · /kitchen · /info ·
   sponsorships · sponsorships/sp41 · sponsorship-dashboard · ben-settings/gov · ben-settings/centers ·
   ben-settings/prio · ben-settings/tree · settings · fin-settings
 Then open each form once and screenshot it (1440 and 390):
   on families: «تسجيل مستفيد جديد» (step 1 and the review step);
   on families/f0/members: «إضافة فرد», «تعديل», «تعيين عائلًا», ⋯ «وضع في الانتظار», ⋯ «وفاة / ترك الأسرة»;
   on families/f0 header: «تغيير الحالة», ⋯ «تعديل بيانات المستفيد», ⋯ «حذف المستفيد»;
   money «إضافة بند»; needs «إضافة بند احتياج» and «مستند»; housing/research «تعديل»; attachments drop zone;
   ben-settings/ct «إضافة»; ben-settings/tree «بند فرعي»; sponsors/s2/info «تعديل».
 Also at 1440 tick 2 facets on families; at 1100 use the inline selects; at 390 open «فلاتر».
 Write docs/redesign-shots/PROTO-V2-INDEX.md listing every shot. The sample data and the bottom-left «معاينة»
 switcher are prototype-only — never port them.

────────────────────────────────────────────────────────────────────────────────────────────────
1. THE OWNER'S DECISIONS (do not reopen any of them)
────────────────────────────────────────────────────────────────────────────────────────────────
 A1 SIDEBAR — unchanged in look and behaviour (sidebar A: expanded / collapse to rail / flyouts / drawer).
    Only its ITEMS change:
      group «المستفيدون والكفلاء» (icon handHeart) → المستفيدون · قائمة الانتظار · الكفلاء والمتبرعون · إعدادات الوحدة
      Finance keeps «الكفالات» and «لوحة الكفالات» exactly where they are today.
 A2 FILTERS — DESKTOP ONLY (≥1200): facet panel (option F3) on the LEFT of the list (= inline-end in RTL):
      groups with a count per value, multi-select, instant apply, «مسح الكل», «إخفاء/إظهار الفلاتر».
    TABLET / PHONE keep the previous pattern: rail band (901–1199) = search + 3 inline selects + «فلاتر (n)»;
      ≤900 = search + «فلاتر (n)»; «فلاتر» opens every group as a select (count in each option, «n قيم» when a
      group has several values) in the existing drawer, a bottom sheet on phones, with «عرض n نتيجة».
    ONE filter state for all widths, in the URL (f.<key>=a,b). Chips of applied filters on every width.
    Lists with facets: المستفيدون, الكفلاء والمتبرعون. NOT the waiting list, NOT Finance sponsorships.
 A3 PAGINATION — pager A unchanged; DEFAULT PAGE SIZE 20 (was 50), sizes 20/50/100, app-wide.
 A4 SETTINGS — every Settings form that belongs to this module moves to «إعدادات المستفيدين والكفلاء»
    (/beneficiaries/settings/:section). Sponsorship settings stay in Finance settings.
 A5 TERMS — household «الأسرة» → «المستفيد»; head «رب الأسرة» → «العائل»; person → «الفرد» / «أفراد الأسرة».
 A6 FORMS — no side drawer left in this module:
      LONG forms (> 6 fields, or a list inside) → M6 side panel with steps;
      SHORT forms (≤ 6 fields) and every confirm → M1 centered dialog (bottom sheet on phones).
    Finance sponsorship forms and the tablet/phone filter sheet keep their current drawer.
 UNCHANGED: business rules, permission codes and grants, money logic, database (no migration), API names.

────────────────────────────────────────────────────────────────────────────────────────────────
2. GLOSSARY (UI wording; the data layer keeps the API names family / beneficiary)
────────────────────────────────────────────────────────────────────────────────────────────────
 Family (household)          الأسرة / الأسر            → المستفيد / المستفيدون
 FamilyNumber (BEN_)         رقم الأسرة                → رقم المستفيد
 Beneficiary (person)        المستفيد / المستفيدون     → الفرد / أفراد الأسرة
 IsHead                      رب الأسرة                 → العائل
 Relation value «رب الأسرة»  رب الأسرة                 → العائل (display mapping only; stored data untouched)
 Register                    تسجيل أسرة جديدة          → تسجيل مستفيد جديد (steps «بيانات المستفيد» + «العائل»)
 Set head                    تعيين ربًّا / تغيير رب الأسرة → تعيين عائلًا / تغيير العائل
 Family status               نشطة / موقوفة / غير نشطة   → نشط / موقوف / غير نشط (قائمة انتظار unchanged)
 Waiting tabs                الأسر · المستفيدون · …    → المستفيدون · الأفراد · بنود الاحتياج
 Sponsorship for whom        الأسرة › المستفيد         → المستفيد › الفرد («فرد محدد (اختياري)»)
 Export                      ملف الأسرة                → ملف المستفيد
 Put every term in ONE map: src/app/core/terms/terms.ts (or the repo's i18n/labels place if one exists — R0 decides).

────────────────────────────────────────────────────────────────────────────────────────────────
3. ABSOLUTE RULES
────────────────────────────────────────────────────────────────────────────────────────────────
 - NEVER merge, push master/main, force-push, rebase, mark a PR ready, deploy, or touch production.
 - Sidebar component (template, styles, behaviour) = untouched. Prove it: `git diff master -- <sidebar files>` shows
   only nav DATA (ia.ts / nav config). Each data-nav-id appears once in the DOM (W3).
 - Pager component = untouched except the default size.
 - No migration, no table/column rename, no permission code change, no grant change, no business-rule change.
   API changes allowed ONLY: facet counts + multi-value filters (read-only, additive), default PageSize 50→20,
   Arabic user-facing strings (error details, export templates, CSV headers — CSV column ORDER unchanged).
 - Settings move = MOVE components (one component, one place); each section keeps its existing permission.
 - Forms: change only the CONTAINER. Fields, validation rules, API calls, permissions stay identical.
 - Health: without Members.Health nothing medical is requested or shown — facets, tree, counts, forms included.
 - Design tokens and existing ui/ components only. No new colour, font or breakpoint: only the mixins in
   styles/_breakpoints.scss. Arabic UI only. Dates dd/mm/yyyy via the existing formatter. Money «1,500 ج.م». Codes
   (BEN_, SPN_, INC_, NED_) and digits LTR-isolated.
 - Never commit credentials, dumps or personal data (screenshots from dev synthetic data only).

────────────────────────────────────────────────────────────────────────────────────────────────
4. RUN MECHANICS
────────────────────────────────────────────────────────────────────────────────────────────────
 4.1 Branch claude/ben-sponsor-redesign-v2 in association_web — from up-to-date master, or from the tip of
     claude/ben-sponsor-redesign if that v1 branch exists unmerged (record which). In accosiation_api create the
     same branch only when R1 needs it.
 4.2 TodoWrite: R0, R1, R2, R3, R4, R5, R6, Z, each with its numbered steps from section 6.
 4.3 association_web/docs/REDESIGN-V2-RUN-STATE.md — create in R0, keep current after EVERY state-changing step:
       ## STATUS            current phase + step, last commit per repo
       ## PHASES DONE       phase · commit SHA · date · duration
       ## DECISIONS         every choice the docs didn't settle (what, why, file:line)
       ## DEVIATIONS        where you departed from the plan/prototype and why
       ## BLOCKERS          error · attempts · files · what was skipped
       ## SELECTOR CHANGES  old selector → new selector · spec/e2e file
       ## LABEL CHANGES     old text → new text · file:line
       ## OPEN QUESTIONS    for the owner, answered by your default meanwhile
     After a context compaction or whenever unsure: re-read RUN-STATE and this prompt's current phase FIRST.
 4.4 Per phase: implement → gates (section 8) → PROGRESS.md `## RD2-<phase>` (every proof quoted: commands,
     totals, tables, screenshot paths) → ONE commit "RD2-<phase>: <summary>" → push → update RUN-STATE and the
     draft PR body → `gh pr checks` (fix CI in the same phase or record it).
     Open the web draft PR after R1 (title "Beneficiaries & sponsors redesign v2"); the API draft PR in R1 if used.
 4.5 Use sub-agents (Task) for broad READ-ONLY inventories (labels, settings panels, drawers, page sizes, selectors).
     Do all edits yourself.

────────────────────────────────────────────────────────────────────────────────────────────────
5. NO-STOP POLICY
────────────────────────────────────────────────────────────────────────────────────────────────
 - Never ask me. Not settled by the docs → follow the prototype with the smallest change; record under DECISIONS.
 - Red gate: up to 3 fix attempts. Still red → run the same check on a clean master worktree
   (git worktree add ../_master_web master). Red there too → "pre-existing", record, continue. Ours and unfixable
   → BLOCKERS (error, attempts, files), skip only what depends on it, continue.
 - An e2e failing only because the DOM or a label legitimately changed → update it, list under SELECTOR CHANGES.
   An e2e failing on behaviour → that is a bug: fix the code, not the test.
 - A permission, API or rule seems to need changing → it doesn't: find the UI-only way, or record a BLOCKER.

────────────────────────────────────────────────────────────────────────────────────────────────
6. PHASES
────────────────────────────────────────────────────────────────────────────────────────────────

══ R0 · Reconnaissance (read only; commit = docs only) ════════════════════════════════════════
 Write PROGRESS ## RD2-R0 with file:line for every finding:
 R0.1 Screens: the component + route for every screen in v1 §4 (beneficiaries list, register, profile + each tab,
      waiting list, suppliers list, sponsorships list/view/drawers/dashboard, payment dialog, kitchen sponsor bits).
 R0.2 Breakpoints: every mixin in styles/_breakpoints.scss with its width; the existing 901–1199 rail @media; the
      mapping of the prototype's 1199 / 900 / 560 to those mixins (no new breakpoint).
 R0.3 ui/ inventory: ams-table / ams-paged-table / ams-pager inputs and column model; template forwarding;
      overlay primitives (OverlayStack, useOverlay, isTop, focus-return); the current drawer component and EVERY
      place in the module that opens it (list them: this is the A6 work list); ams-field kinds (date, select…);
      the BS-W3 attachment gallery (BlobUrlCache, failed, withParsedBlobError); the BS-W5b monthStatus/monthLegend.
 R0.4 Nav: ia.ts entries, icons, per-page permissions; core/router/legacy-routes.ts; the Finance sponsorship entries.
 R0.5 Settings inventory: every panel/section in the main Settings hub that plan §3 moves — component, route/query,
      permission, API client; confirm SponsorshipGraceDays lives in Finance settings (it stays there).
 R0.6 Relation «رب الأسرة»: enum or stored text? (decides the display-mapping path).
 R0.7 API: for GET families and the sponsors source — which filters accept multiple values; default PageSize; any
      facet/count support. Every API endpoint whose default PageSize is 50.
 R0.8 Web page sizes: every default / hard-coded 50 (rg "pageSize|size *= *50|: *50\b" src).
 R0.9 Labels: counts per file of «الأسرة/الأسر/أسرة», «رب الأسرة», «المستفيد/المستفيدون», «تسجيل أسرة» in
      association_web/src, plus user-facing strings in accosiation_api (resx, export renderers, CSV headers).
      Classify each: household → المستفيد · person → الفرد · head → العائل · "data, leave".
 R0.10 e2e/spec selectors used on every in-scope page (the ones you may change).
 R0.11 Baseline: screenshots of every in-scope page at 4 widths → docs/redesign-shots/before/; the current
      responsive sweep (which pages overflow today).
 R0.12 Create REDESIGN-V2-RUN-STATE.md; capture the prototype (section 0.1). Commit "RD2-R0: reconnaissance".

══ R1 · API (accosiation_api — only what R0 proves is needed) ═════════════════════════════════
 R1.1 Multi-value filters (comma lists: status=1,2) on GET families and the sponsors source. Old single values work.
 R1.2 `?facets=true` → response gains `facets: { [groupKey]: { [value]: count } }`.
      - Each group's counts apply EVERY OTHER active filter + the search, never its own.
      - Set-based: one grouped query per group; no per-row work; same permission and fund scope as the list.
      - Health-gated groups (medical needs) absent without Members.Health.
      Groups — families: status, priority, governorate (+ centre, village when exactly one parent is selected),
      caseType, sponsored (y/n), needs (open / waitingLines), income (negativeNet / noIncome).
      Sponsors: supplierType, active, money (late / dueThisMonth / advance), kitchen (y).
 R1.3 Default PageSize 50 → 20 on every list endpoint R0 found.
 R1.4 Arabic user-facing strings per the glossary: error `detail`s, export («ملف المستفيد», «العائل»), CSV headers.
      Both resx files complete; CSV column order unchanged.
 R1.5 v1 §5 read gaps only if R0 still finds them (sponsors summary, kitchen sponsor summary).
 Proofs: for 3 filter combinations per list — every count = SQL, and selecting a value returns exactly that many rows;
 old single-value calls unchanged; a no-Health role gets no medical group; build -warnaserror, format, resx, bs, fin5,
 fam/fc suites. Commit "RD2-R1: facets, multi-value filters, page size, labels"; push; open the API draft PR.

══ R2 · Shared web UI (ui/ and core/) — specs for everything ═══════════════════════════════════
 R2.1 Filters (A2)
   ui/facet-panel/ams-facet-panel  (DESKTOP ONLY)
     inputs : groups = { key: string; label: string; options: { value: string; label: string }[];
                         collapsed?: boolean; healthOnly?: boolean }[]
              selected = Record<string, string[]>;  counts = Record<string, Record<string, number>>
     output : selectedChange(Record<string, string[]>)
     render : sticky card 252px; header «الفلاتر» + badge n + «مسح الكل»; one <details> per group (summary = button,
              badge n selected, chevron); a checkbox row per value with its count (pill, "n نتيجة" for SR);
              0-count values dimmed but selectable.
   ui/facet-panel/ams-facet-chips — «group: value» chips with ✕, «مسح الكل».
   ui/facet-panel/ams-facet-layout — grid `minmax(0,1fr) 252px`, results FIRST in the DOM (so the panel lands on
     the LEFT in RTL); hide/show toggle remembered per user via safe-storage key `ams.facets.hidden`.
     Below desktop the panel is NOT rendered (not just hidden).
   ui/filter-bar/ams-filter-bar (tablet/phone, the "previous" pattern, same state):
     rail band → first 3 groups as inline selects; «فلاتر (n)» everywhere below desktop → ams-sheet listing every
     group as a select: options «الكل», each value «label (count)», plus «n قيم» (selected, disabled) when the group
     holds several values from desktop; footer «عرض n نتيجة» + «مسح كل الفلاتر».
   core/paging/paging-query.ts: URL state `f.<key>=a,b`; changing any filter resets page to 1.
   Specs: counts render, 0-count dim, multi-select, chips remove, URL round-trip, «n قيم», hide memory, a11y (axe).
 R2.2 Pager default 20 (A3): ams-pager / ams-paged-table / paging-query; sizes [20,50,100]; ?pageSize=50 honoured.
 R2.3 terms.ts (glossary map) + a spec that every key is used.
 R2.4 Settings page shell: sticky section list (groups + items + item count) on the start side, panel on the other;
      below the drawer width the list becomes a <select> «القسم».
 R2.5 Forms (A6)
   ui/dialog/ams-dialog  (M1)
     api    : open({ title, subtitle?, size: 'sm' | 'md', danger?: boolean, saveLabel?, cancelLabel?,
                     body: TemplateRef | Component, onSave?: () => Promise<boolean | void> }): DialogRef
     layout : centered on a scrim; sm 460 / md 620; header (title, subtitle, ✕); scrolling body; footer primary
              first («حفظ» / danger «حذف نهائي»), then «إلغاء»; no onSave = info dialog with «إغلاق».
     phone  : bottom sheet, full width, max-height 92%, primary button full width.
   ui/form-wizard/ams-form-wizard  (M6)
     api    : open({ title, subtitle?, mode: 'create' | 'edit', review?: (v) => { label: string; value: string }[],
                     steps: { title: string; template: TemplateRef; required?: { field: string; message: string;
                              test?: (value, all) => boolean }[] }[], value: FormGroup | signal-model,
                     onSave: (v) => Promise<void> }): WizardRef
     layout : panel slides in from the inline-start (right) — width 800 (≤94%), page visible under a scrim;
              header: title + subtitle + «الخطوة n من m»; progress bar; vertical step list (210px): number or ✓,
              title, state «مطلوب / اختياري / مكتمل / ناقص (red) / قبل الحفظ»; pane with the step title + fields;
              footer: «التالي» / «السابق» / «حفظ» (last step) / «حفظ الآن» (edit mode, not on last) / «إلغاء».
     rules  : «التالي» validates the current step; «حفظ» validates every step and jumps to the first invalid one;
              clicking a step: backwards always, forwards only through valid steps, ANY step in edit mode;
              errors under each field + red border, focus first error, error clears on input;
              slide-in animation ONLY on open (not per step); unsaved changes on close → «تجاهل التغييرات؟».
     ≤900   : panel 640, steps become a horizontal strip on top (titles only).
     phone  : full screen; only the current step's title shown in the strip; primary full width.
   Both on OverlayStack + isTop + focus-return; Esc closes the top one; the opener regains focus.
   Shared helpers if missing: ams-field error state, the national-ID field with live «الميلاد … · العمر … · ذكر/أنثى»,
   segmented control, multi-checkbox.
   Specs: open/close, Esc, focus return, validation per step and on save, jump rules (create vs edit), review
   content, «حفظ الآن», no horizontal scroll at 390, axe clean.
 R2.6 v1 U1 (ams-table stack mode on phones) and U4–U10 if not already present.
 Gates. Commit "RD2-R2: shared filters, pager default, dialog and wizard, settings shell".

══ R3 · Terminology + routes + nav items ══════════════════════════════════════════════════════
 R3.1 Apply the glossary across the WHOLE web app: every module's pickers (finance payee/borrower, inventory
      distributions/returns, kitchen meal lines), reports catalog, global search group, home, breadcrumbs, toasts,
      errors, client-built CSV headers. List each change under LABEL CHANGES (old → new, file:line).
 R3.2 Routes: /beneficiaries, /beneficiaries/new (opens the M6 register panel over the list),
      /beneficiaries/:id/:tab, /beneficiaries/waiting, /beneficiaries/settings/:section, /sponsors, /sponsors/:id/:tab.
      Redirects in legacy-routes.ts: /families/* → /beneficiaries/* (query kept).
 R3.3 Nav items per A1 (ia.ts only). Finance nav untouched. Prove the sidebar component diff = 0.
 Proofs: terms gate = 0; w12 for every role (0 × 403, no GUID, no ISO date); a redirects table (old → new, tested);
 screenshots of 5 cross-module pickers. Commit "RD2-R3: terminology, routes, nav items".

══ R4 · Settings move (A4) ════════════════════════════════════════════════════════════════════
 Sections (move the existing components; delete their registration in the main hub):
   العنوان الموحّد   : المحافظات (+ NID code) · المراكز والأقسام (filter by governorate) · القرى والشياخات (by centre)
   بيانات المستفيد   : أنواع الحالة · الأولويات (rank + colour token) · حالات الدخل
   بيانات الأفراد    : الحالة الاجتماعية · التعليم · العمل · الحالة الصحية
   الدخل والمصروفات  : أنواع الدخل · أنواع المصروفات
   الاحتياجات        : شجرة الاحتياجات (moved as is) · أنواع المستندات
 Each lookup panel: search, parent filter where relevant, table (الاسم · الحالة مفعّل/معطّل · extra column ·
 «مستخدم في» count), «إضافة»/«تعديل» via ams-dialog (sm), «تعطيل / تفعيل», NEVER delete.
 Tree: node add/edit via ams-dialog; sensitive roots hidden without Health («n فئة حساسة مخفية»).
 Main Settings hub: banner «إعدادات المستفيدين والكفلاء انتقلت إلى وحدتها» + «فتح إعدادات الوحدة»; redirects for
 every old settings URL (query kept). Finance settings: zero diff.
 Proofs: each section saves through the SAME API as before (network log); a role without the lookup permission sees
 no section and no nav item; settings gate = 0; Finance settings diff = 0; old links land on the right section.
 Commit "RD2-R4: module settings".

══ R5 · Beneficiaries screens + their forms ════════════════════════════════════════════════════
 R5.1 List (v1 §4.1 + prototype `families`): KPIs (إجمالي المستفيدين · نشطون · قائمة انتظار · أفراد نشطون ·
      احتياجات مفتوحة · مستفيدون مكفولون); toolbar search + sort + filters (A2); chips; result count; columns
      المستفيد (avatar, name, «العائل: …», BEN_) · الحالة · الأولوية · العنوان (hide tablet) · أنواع الحالة · الأفراد ·
      صافي الدخل · احتياجات مفتوحة (hide drawer) · كفالات; pager (20).
      Facet groups: الحالة · الأولوية · المحافظة (+ dependent المركز, القرية) · نوع الحالة · الكفالة · الاحتياجات · الدخل.
 R5.2 Profile: header (avatar, name, status, priority, BEN_, address, «منذ»; actions «تغيير الحالة», «تصدير ▾»,
      «كفالة جديدة» (opens the FINANCE form, unchanged), «⋯» (تعديل بيانات المستفيد, حذف المستفيد)); 7 KPIs; tabs
      (bar on desktop/tablet, select on phone): البيانات العامة · أفراد الأسرة · الدخل والمصروفات · الاحتياجات ·
      السكن · رأي الباحث · الكفالات · المرفقات · السجل.
 R5.3 Forms — replace EVERY drawer use in the beneficiaries feature:
   M6 ams-form-wizard
     تسجيل مستفيد جديد  : العنوان (gov* → centre → village → detail) · بيانات المستفيد (priority, income status,
                           case types ≥1*, food bank, ration card) · العائل (name*, nickname, NID* live, phone) ·
                           بيانات العائل (social, education, work, health if permitted) · المراجعة
                           → ONE request (existing register API); then open the new profile.
     إضافة/تعديل فرد     : البيانات الأساسية (name*, nickname, relation*; «العائل» read-only for the head) · الهوية
                           (ID type, NID* live, phone) · التعليم والعمل (social, education, work, job, orphan) ·
                           الصحة (Health only; otherwise a note «مخفية — يمكنك تخطي هذه الخطوة») · المراجعة
     تعديل بيانات المستفيد (edit): بيانات المستفيد · العنوان · المراجعة
     تغيير العائل        : العائل الجديد (active members; warning < 18) · السبب (kind, old head stays/deceased/left,
                           text* ≥3) · صلات الأفراد (prefilled relation per other member) · المراجعة
                           — also reachable from each member's «⋯» on phones (the row button is hidden there).
     إضافة بند احتياج    : الفئة والفرد (eligible people only; «مستبعَد n — rule») · البند (leaf of the root) ·
                           الكمية والتكلفة (qty>0*, unit + cost prefilled from the node*, frequency, needed-by,
                           status open/waiting — waiting triggers the existing waiting prompt after save) · المراجعة
                           — also from «+ بند» on a need card (root preselected).
     السكن (edit, no review)          : المسكن · الحالة والأجهزة
     رأي الباحث والمراجع (edit, no review): رأي الباحث (text*) · توصية المراجع
   M1 ams-dialog
     تغيير حالة المستفيد (sm: segments + reason*) · وضع في/إنهاء الانتظار (sm) · وفاة / ترك الأسرة (sm, danger: kind,
     date, reason*) · بند دخل / مصروف (md: type, for whom, amount>0*, linked need line, note) · مستند احتياج (md:
     type, line, date, note, file) · إضافة مرفق (sm: title, file — upload rules unchanged) · every confirm
     (حذف المستفيد; «لا يمكن حذف المستفيد» with the server's InUse list; حذف المرفق) as sm/danger.
 R5.4 Waiting list: segments المستفيدون · الأفراد · بنود الاحتياج with days waited (no facets).
 Proofs: sweep × 4 widths over every route/tab; filter e2e 1440 (panel) / 1100 (inline + sheet) / 390 (sheet) — same
 URL, same rows; a form e2e per row of R5.3 at 1440 and 390 (empty save → field errors and the step marked «ناقص»;
 valid save → record updated; Esc → focus back); register creates in ONE request (network log); forms gate (no
 drawer in features/beneficiaries/**); a no-Health role: 0 medical requests (network log). Commit
 "RD2-R5: beneficiaries screens and forms".

══ R6 · Sponsors (this module) + Finance sponsorships (in place) ═══════════════════════════════
 R6.1 Sponsors list (v1 §4.2): KPIs; filters A2 with groups نوع الكافل · الحالة · المستحقات · رعاية المطبخ (Kitchen
      view only); contact links (tel:, wa.me/2…); sorted by total due; pager.
 R6.2 Sponsor profile: header, contact bar, KPIs, tabs الكفالات · المستحقات · المدفوعات · رعاية المطبخ ·
      البيانات والإعدادات · السجل. «إضافة / تعديل كافل» = ams-dialog md (name*, type*, phone*, email, contact,
      grace days) creating/updating a non-Vendor supplier.
 R6.3 Finance «الكفالات» + «لوحة الكفالات»: restyle IN PLACE per v1 §4.3–4.4 with the new labels; same nav place,
      routes, gates; the list keeps its PREVIOUS filters (status segments + selects + «متأخرة فقط»); its forms keep the
      current drawer, with «المستفيد» + «فرد محدد (اختياري)» wording.
 Proofs: v1 R4/R5 proofs; filter e2e on the sponsors list (3 widths); Finance nav diff = labels only; the dashboard
 tiles = API = SQL (re-run the BS-A9 query). Commit "RD2-R6: sponsors and finance sponsorships restyle".

══ Z · Final verification ═════════════════════════════════════════════════════════════════════
 Z.1 Full regression: all specs, all e2e (fam*, fc*, bsw*, uia*, w10, w12 for every role), API suites if R1 ran.
 Z.2 Responsive sweep: every route, tab, settings section and form (each form opened once) at 390/768/1100/1440:
     scrollWidth ≤ clientWidth; no element outside the viewport except allowed scrollers (tab bar, KPI strip,
     segments, wide tables above phone). Table in PROGRESS.
 Z.3 Grep gates (section 8) all green; sidebar diff proof; pager diff proof.
 Z.4 After-screenshots → docs/redesign-shots/after/ and docs/REDESIGN-V2-SHOTS.md (prototype vs result, side by side,
     per width).
 Z.5 Acceptance walk (plan v2 §8 items 1–7 + v1 §8) with Admin, Social worker (no Health), Accountant, Storekeeper;
     quote each result.
 Z.6 docs/REDESIGN-V2-RUN-REPORT.md (template in section 9); final PR bodies; PRs stay DRAFT; RUN-STATE
     "RUN COMPLETE"; commit "RD2-Z: verification"; push.
 Then print: PR links, CI status, acceptance results, blockers, open questions.

────────────────────────────────────────────────────────────────────────────────────────────────
7. RESPONSIVE CONTRACT (every redesigned page)
────────────────────────────────────────────────────────────────────────────────────────────────
 ≥1200 (1440): sidebar expanded (edge toggle → rail, remembered); facet panel on the left; full tables; KPI grid.
 rail band (1100): rail + flyouts; no facet panel → 3 inline selects + «فلاتر»; columns marked hide-tablet hidden.
 ≤900 (768): burger drawer (Esc closes, focus returns); search + «فلاتر» → drawer; hide-drawer columns hidden;
      wizard 640 with steps on top; secondary actions in «⋯».
 ≤560 (390): 56px top bar; tables become cards (ams-table stack); tabs → select; KPIs horizontal strip; dialogs as
      bottom sheets; wizard full screen; primary actions full width; touch targets ≥ 40px for primaries.

────────────────────────────────────────────────────────────────────────────────────────────────
8. GATES (end of EVERY phase; all of them at Z)
────────────────────────────────────────────────────────────────────────────────────────────────
 Web : ng lint (no boundaries errors, no new eslint-disable) · ng build --configuration production · all specs ·
       hex/date/NameEn gates = 0 · axe 0 serious on touched pages · responsive sweep on touched routes · w12 all roles.
 API : (only if touched) dotnet build -warnaserror · format · resx complete · bs · fin5 · fam/fc suites.
 v2 grep gates:
   terms     : rg -n "رب الأسرة|الأسر والمستفيدون|تسجيل أسرة" association_web/src  → 0 (terms.ts comments,
               legacy redirects excepted)
   settings  : no module section registered in the main Settings hub registry → 0
   page size : no remaining default/hard-coded 50 (list justified exceptions)
   forms     : no drawer component used under features/beneficiaries/**, features/sponsors/**, the module settings → 0
   sidebar   : git diff master on the sidebar component files → empty (nav data only elsewhere)

────────────────────────────────────────────────────────────────────────────────────────────────
9. FINAL REPORT TEMPLATE — docs/REDESIGN-V2-RUN-REPORT.md
────────────────────────────────────────────────────────────────────────────────────────────────
 # Redesign v2 — run report
 ## Summary            (5 lines: what changed, PR links, CI)
 ## Phases             phase · commit · duration · key proofs
 ## Decisions A1–A6    each: delivered? evidence (file, screenshot)
 ## Forms              table: form · pattern (M6/M1) · steps · e2e result
 ## Filters            per list: facet groups · counts = SQL proof · same-URL-same-rows proof
 ## Settings move      section · old place → new route · permission · proof
 ## Labels             count of changes; link to LABEL CHANGES
 ## Responsive sweep   table route × width
 ## Acceptance walk    item · role · result
 ## Deviations / Blockers / Open questions

START NOW with R0. Do not ask me anything; I will read RUN-STATE, PROGRESS and the run report when you finish.
```

---

## 4. After the run (your part)

1. Read `docs/REDESIGN-V2-RUN-REPORT.md` first, then `## LABEL CHANGES`, `## BLOCKERS` and `## DEVIATIONS` in `REDESIGN-V2-RUN-STATE.md`.
2. Open `docs/REDESIGN-V2-SHOTS.md` and compare it with the prototype at each width.
3. On your phone (against the dev stack), try:
   - register a beneficiary;
   - add a member;
   - change the status;
   - filter the list.
4. Review the two draft PRs. Merging and deploying stay manual.
