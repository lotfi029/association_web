# Claude Code prompt: the beneficiaries and sponsors responsive redesign (one session)

> **Plan:** `BEN-SPONSOR-REDESIGN-PLAN.md`. **Design:** `BEN-SPONSOR-REDESIGN-PROTOTYPE.html`.
>
> **Three parts:** the setup (1), the launch (2), and the prompt to paste (3).

---

## 1. Setup: `.claude/settings.json` in the parent folder (`…\repos\`)

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": [
      "Read", "Edit", "Write", "Glob", "Grep", "TodoWrite", "Task",
      "Bash(dotnet:*)", "Bash(npm:*)", "Bash(npx:*)", "Bash(ng:*)", "Bash(node:*)",
      "Bash(git status:*)", "Bash(git diff:*)", "Bash(git log:*)", "Bash(git add:*)", "Bash(git commit:*)",
      "Bash(git checkout:*)", "Bash(git switch:*)", "Bash(git branch:*)", "Bash(git worktree:*)",
      "Bash(git fetch:*)", "Bash(git pull:*)", "Bash(git stash:*)", "Bash(git rev-parse:*)", "Bash(git show:*)",
      "Bash(git push -u origin claude/ben-sponsor-redesign)", "Bash(git push origin claude/ben-sponsor-redesign)",
      "Bash(gh pr create:*)", "Bash(gh pr edit:*)", "Bash(gh pr view:*)", "Bash(gh pr checks:*)", "Bash(gh run:*)",
      "Bash(psql:*)", "Bash(curl:*)", "Bash(ls:*)", "Bash(cat:*)", "Bash(mkdir:*)", "Bash(cp:*)", "Bash(mv:*)",
      "Bash(find:*)", "Bash(grep:*)", "Bash(rg:*)", "Bash(wc:*)", "Bash(head:*)", "Bash(tail:*)", "Bash(sed:*)", "Bash(date:*)"
    ],
    "deny": [
      "Bash(git push origin master:*)", "Bash(git push origin main:*)", "Bash(git push --force:*)",
      "Bash(git push -f:*)", "Bash(git merge:*)", "Bash(git rebase:*)", "Bash(git reset --hard:*)",
      "Bash(gh pr merge:*)", "Bash(gh pr ready:*)", "Bash(dropdb:*)", "Bash(rm -rf:*)"
    ]
  }
}
```

If you run in PowerShell, add `Bash(pwsh:*)`.

## 2. Launch

```bash
cd D:\Freelance\Association\repos
claude --permission-mode acceptEdits
```

Paste §3 as the first message. If the run is interrupted, start a new session in the same folder with:

> `Continue the redesign run: read association_web/docs/REDESIGN-RUN-STATE.md and association_web/docs/BEN-SPONSOR-REDESIGN-PLAN.md, then resume from the recorded phase and step under the same rules.`

---

## 3. The prompt

```
BENEFICIARIES + SPONSORS RESPONSIVE REDESIGN — ONE-SESSION RUN. Redesign every beneficiary (family) and sponsor
screen in ./association_web (Angular) so it matches the prototype and works at 390 / 768 / 1100 / 1440. Touch
./accosiation_api (.NET 10) ONLY for the small read endpoints in plan §5, and only if R0 proves the gap.
Run from start to finish WITHOUT STOPPING to ask me anything. I am not watching. Decide by the plan, record every
decision, keep going until phase Z is done.

═══ SOURCES (in association_web/docs/; read in full before anything else) ═══
 - BEN-SPONSOR-REDESIGN-PLAN.md — scope §0, decisions D1–D18, responsive contract §2, shared UI U1–U10 §3, screens §4,
   API gaps §5, phases §6, gates §7, acceptance §8. THIS PLAN WINS over older docs on layout; older docs win on rules.
 - BEN-SPONSOR-REDESIGN-PROTOTYPE.html — THE design. Open it with Playwright; for each width (390, 768, 1100, 1440 —
   set the viewport, the page uses container queries so the viewport is enough) visit every route
   (#/families, #/families/new, #/families/f0/<each tab>, #/waiting, #/sponsors, #/sponsors/s2/<each tab>,
   #/sponsorships, #/sponsorships/sp41, #/sponsorship-dashboard), open every drawer (burger, flyout on the rail,
   «فلاتر», «كفالة جديدة», «تسجيل دفعة», «حذف الأسرة», «إلغاء الكفالة») and save screenshots to
   docs/redesign-shots/proto/. The sample data and the «معاينة» switcher are prototype-only: do not port them.
 - FAMILY-PROTOTYPE-DS.html — the families detail it builds on (needs cards, drawers) — behaviour already shipped.
 - SPONSOR-DASHBOARD-LATE-PLAN.md (D1–D7: late rule, advance, dashboard definitions), SPONSOR-ERD.md (sponsor =
   non-Vendor supplier; kitchen meal/order/season sponsors), UIA-W-PLAN-REVISED.md (sidebar A, pager A, W1 breakpoint
   rule, W3 single data-nav-id).
 - Both repos' CLAUDE.md and the last sections of PROGRESS.md.

═══ RUN MECHANICS ═══
 1. Branch claude/ben-sponsor-redesign from an up-to-date master in association_web (and in accosiation_api only when
    the first §5 change is needed).
 2. TodoWrite list with phases R0, R1, R2, R3, R4, R5, Z and their numbered steps.
 3. Keep association_web/docs/REDESIGN-RUN-STATE.md current: phases done (commit SHAs), current phase + step,
    ## DECISIONS, ## DEVIATIONS, ## BLOCKERS, ## SELECTOR CHANGES (old → new, spec file), ## OPEN QUESTIONS FOR THE
    OWNER, time per phase. Update it after every state-changing step and before every long command.
 4. After a context compaction or when unsure: re-read REDESIGN-RUN-STATE.md and the current phase in the plan first.
    Never redo a phase recorded as done; verify its commit exists.
 5. Per phase: implement → gates (plan §7) → PROGRESS.md `## RD-<phase>` with every proof quoted (commands, totals,
    the responsive-sweep table, axe counts, screenshots list) → ONE commit "RD-<phase>: <summary>" → push → update
    RUN-STATE and the draft PR body. Open the web draft PR after R1. Check CI with gh after each push.
 6. Use sub-agents (Task) for broad read-only inventories (every table/toolbar/drawer in scope, every e2e selector);
    do the edits yourself.

═══ ABSOLUTE RULES ═══
 - NEVER merge, push master/main, force-push, rebase, mark a PR ready, deploy, or touch production.
 - NEVER change a business rule, a permission code, a permission grant, money logic or a migration. No new table.
 - Every page/button/tab keeps its CURRENT permission gate (D2); a user never sees a link that 403s.
 - Design tokens and existing ui/ components only; no new colour, font or breakpoint (D8). Hex gate stays 0.
 - Arabic UI text only; dates via the existing formatDate (dd/mm/yyyy); money «1,500 ج.م»; codes and digits LTR.
 - Health (D17): without Members.Health nothing medical is requested or shown, on EVERY redesigned path.
 - Status logic for installments stays in the existing BS-W5b helpers (monthStatus / monthLegend) — reuse, never copy.
 - Dashboard and list numbers come from the API (no reduce/sum over rows in components; grep proof in Z).
 - Never commit credentials or personal data (screenshots use dev synthetic data only).

═══ NO-STOP POLICY ═══
 - Never ask me. Not settled by the plan → follow the prototype with the smallest change; record under ## DECISIONS
   or ## DEVIATIONS with file:line; continue.
 - Red gate: up to 3 fix attempts. Still red → run the same check on a clean master worktree
   (git worktree add ../_master_web master). Red there too → "pre-existing", record, continue. Ours and unfixable →
   ## BLOCKERS (error, attempts, files); skip only what depends on it; continue.
 - An e2e that fails ONLY because the DOM legitimately changed: update the selector, list it under
   ## SELECTOR CHANGES. An e2e that fails on behaviour: that is a bug — fix the code, not the test.

═══════════════════════════════ PHASES ═══════════════════════════════

── R0 · Reconnaissance (read only; commit = docs only) ──
Write PROGRESS ## RD-R0 quoting file:line:
 1. The current component/route for every screen in plan §4 (families list, register, family page + each tab,
    waiting list, suppliers list, sponsorships list/view/drawer/dashboard, payment dialog, kitchen sponsor bits).
 2. styles/_breakpoints.scss: every mixin and its width; the existing 901–1199 rail @media; the mapping of the
    prototype's 1199 / 900 / 560 to them (D8). If a prototype threshold has no mixin, use the nearest existing one and
    record it.
 3. ams-table / ams-paged-table / ams-pager inputs, column model and template forwarding; the drawer/overlay
    primitives (OverlayStack, useOverlay, isTop, focus-return); ams-field kind="date"; the BS-W3 attachment component;
    the BS-W5b monthStatus / monthLegend helpers; whether an accent token for «مدفوع جزئيًا مقدمًا» exists.
 4. IA: ia.ts entries, icons, permissions per page; legacy-routes.ts; the Finance sponsorships entries.
 5. Every e2e/spec selector used on the in-scope pages (list them; they are the ones you may have to change).
 6. Plan §5 gaps: for each row, which existing endpoint covers it (route, DTO fields) or "gap → add X". Decide.
 7. Baseline screenshots of every in-scope page at 390 / 768 / 1100 / 1440 → docs/redesign-shots/before/, and the
    current responsive-sweep result (pages that overflow today).
 Create REDESIGN-RUN-STATE.md. Commit "RD-R0: reconnaissance".

── R1 · Shared UI (web) + API reads (only if R0 found gaps) ──
 1. U1 ams-table stack mode + column roles + hideAt (through ams-paged-table too; spec proves template forwarding
    and the card layout at the phone width via a test host width or a class hook).
 2. U2 ams-filter-bar + U3 ams-sheet (filters in the URL, page → 1 on change, chips, «مسح الكل»).
 3. U4 ams-tabs (bar + select fallback, URL tab), U5 ams-kpi-row, U6 ams-page-header (primary + overflow),
    U7 ams-contact-links, U8 ams-month-grid (uses the BS-W5b helpers), U9 gallery restyle (BlobUrlCache, failed,
    withParsedBlobError unchanged), U10 sticky form footer.
 4. Specs for each (ARIA, keyboard, Esc + focus return for the sheet, the hide rules).
 5. API (accosiation_api, branch claude/ben-sponsor-redesign) — ONLY the gaps decided in R0, read-only, set-based,
    fund-scoped, existing permissions, same definitions as SPONSOR-DASHBOARD-LATE-PLAN §1; proof = equals SQL; build
    -warnaserror, format, resx, bs, fin5. One API commit; open the API draft PR.
 Gates. Commit "RD-R1: shared responsive UI".

── R2 · Shell and IA (web) ──
 1. D1: the «المستفيدون والكفالات» group (handHeart) with families, waiting list (badge), الكفلاء والمتبرعون (new
    route /sponsors), الكفالات, لوحة الكفالات; Finance keeps one «الكفالات» shortcut; legacy redirects for every moved
    route (old URL with query → new URL with the same query).
 2. Sidebar A behaviour unchanged at every width (expanded / rail+flyout / drawer); each data-nav-id once in the DOM
    (W3); ia.spec: no duplicate icons in a module; pins filtered by permission.
 3. The burger drawer at the drawer width: scrim, Esc closes, focus returns to the burger.
 Proofs: every role sees only permitted entries (0 × 403 when clicking each); old links redirect (list them).
 Gates. Commit "RD-R2: beneficiaries and sponsorships navigation".

── R3 · Families (web) ──
 Plan §4.1 + the prototype: list (KPIs incl. sponsored families, filter bar + sheet, columns with roles, pager A,
 sort), register (re-laid out, sticky save), family page (header actions incl. «كفالة جديدة» with the family preset
 and «⋯» with delete + the D15 explanation dialog), the 9 tabs via ams-tabs, the NEW «الكفالات» tab, the gallery in
 المرفقات, the waiting list with segments. Health labels (D17).
 Proofs: the sweep table for every family route × 4 widths; e2e: filter through the sheet at 390, tab select at 390,
 upload + thumbnail at 390, delete refused (active) and refused (linked, server list shown); a role without Health:
 0 medical requests. Gates. Commit "RD-R3: families responsive redesign".

── R4 · Sponsors (web) ──
 Plan §4.2: /sponsors list over non-Vendor suppliers (KPIs, filters, contact links, sorted by total due), the profile
 (header, contact bar, KPIs, tabs الكفالات · المستحقات · المدفوعات · رعاية المطبخ (hidden without Kitchen view) ·
 البيانات والإعدادات · السجل), «إضافة كافل» / edit drawer creating a supplier with a donor type and grace days.
 Proofs: sweep × 4 widths; the list numbers equal the API and the API equals SQL for 2 sponsors; tel:/wa.me links
 present; a Vendor never appears; kitchen tab lists a meal sponsor's meals/orders/seasons. Gates.
 Commit "RD-R4: sponsors list and profile".

── R5 · Sponsorships + dashboard (web) ──
 Plan §4.3–4.4: list (status segments with counts, filters, CSV), page (actions by status, banners incl. pending
 payment, KPIs, ams-month-grid, details, payments, payouts), drawers (new with optional member and no end date;
 payment with the D7 allocation preview labelled «معاينة» and the leftover line; amend; suspend; cancel), the
 dashboard (filter card, tiles grid, sponsors-due table with contact links → sponsor المستحقات tab, «عرض الكل» → R-S2
 same month).
 Proofs: sweep × 4 widths; e2e: create from a family → activate → 12 months ahead, first «مستحق»; pay 6,000 on
 1,000/month → preview lists 6 months and after approval the grid shows مدفوع / مدفوع مقدمًا; a started unpaid month
 «متأخر» from day 1; dashboard tiles = API = SQL (re-run the BS-A9 query). Gates. Commit "RD-R5: sponsorships and
 dashboard".

── Z · Final verification (both repos) ──
 1. Full regression: all specs, all e2e suites (fam*, fc*, bsw*, uia*, w10, w12 for every role), API suites if R1
    touched the API. Quote totals.
 2. The responsive sweep over EVERY in-scope route and tab at 390 / 768 / 1100 / 1440: a table of scrollWidth vs
    clientWidth and any element outside the viewport (allowed scrollers excluded). Must be all green.
 3. After-screenshots → docs/redesign-shots/after/, side by side with proto/ in a short docs/REDESIGN-SHOTS.md.
 4. Acceptance walk (plan §8 items 1–8) through the real login with Admin, a role without Health, Accountant,
    Storekeeper; quote each result.
 5. Grep proofs: no reduce/sum over rows in the redesigned components; hex/date/NameEn gates 0; no new breakpoint
    in styles/.
 6. docs/REDESIGN-RUN-REPORT.md: phases + commits + durations, decisions, deviations, blockers, selector changes,
    open questions. Final PR bodies. PRs stay DRAFT. RUN-STATE: "RUN COMPLETE". Commit "RD-Z: verification", push.
 Then print a short summary: PR links, CI status, acceptance results, blockers, open questions.

START NOW with R0. Do not ask me anything.
```

---

## 4. After the run (your part)

1. Read `docs/REDESIGN-RUN-REPORT.md`, then `## BLOCKERS` and `## DEVIATIONS`.
2. Open `docs/REDESIGN-SHOTS.md` and compare the prototype with the result at each width.
3. Check the acceptance walk on your phone against the dev stack.
4. Review the draft PRs. Merging and deploying stay manual.
