# Claude Code prompt — Reports redesign (session RPT-W)

> Use this once you've picked the option. As written it implements **B with the A catalog as the landing state** (the recommendation). For a different option, change §Target.

---

You are working in `association_web`, on `master`. The API runs on `:5280`, and this is a web-only change.

**Read before writing any code:**

- `docs/REPORTS-REDESIGN-REVIEW.md` (copy it in from the project): findings ①–⑨ and §4;
- `design/reports-variations.html`, options B and A (catalog);
- `layout/hub/hub-page.ts`, `layout/hub/hub-side.ts`, `core/nav/ia.ts` (the Reports page entry);
- the three report screens and their registries:
  - `features/inventory/reports/*`;
  - `features/kitchen/reports/*`;
  - `features/finance/reports/*`;
- `features/kitchen/reports-production/report-common.scss` (the print rules).

## Target

- **`/reports` with no `r`:** the catalog (option A's landing).
  - Search over the name and the description, module chips, «المفضّلة», «استخدمتها مؤخرًا», then one card grid per module.
  - Badges: «يحتاج اختيار» when `requires.length > 0`, and «يُفتح من سجله» for the R1/plan/R2 links.
- **`/reports?m=&r=`:** option B.
  - A collapsible side rail (300px ↔ 52px, the state kept in localStorage behind try/catch). On mobile it becomes a report dropdown.
  - One `ams-report-shell` per report.

## Work, one commit each

1. **RPT-1 `ui/report-shell`.** Slots: header (title as `h2`, description, last updated), actions, filter bar, metrics and body. The pager has one style: 1-based, «١–٥٠ من ٢٤٨ صف», `ams-button`. Tokens only, no hex.
2. **RPT-2 filters.** The filter state lives in the query as `f.<param>`. Edits stay pending until «تطبيق» and show «تغييرات غير مطبّقة». Required filters disable «تطبيق» and name what is missing. Chips use `✕` to clear and «+ فلتر» for optional filters. «نسخ الرابط» copies `location.href`.
3. **RPT-3 actions.** «نسخ الرابط» · «طباعة» · «تصدير CSV» in the same place on every report. Keep each module's existing export loop and its `Reports.Export` gate unchanged. Printing uses an A4 stylesheet shared with R1/R2 that prints the association name, the title, the applied filters and the date.
4. **RPT-4 migrate inventory, then kitchen, then finance** onto the shell.
   - Finance's raw `table.lines` moves to `ams-table`. Add footer rows and multiple titled tables to `ams-table` if they are missing.
   - Each screen drops its own `h1`/pagehead (①). The hub keeps the only `h1`.
   - Registry metadata: `requires`, `printable` and an optional `metrics`. Metric values come only from the API's summary or totals. If an endpoint has none, show no tile; never sum the current page.
   - Remove `needs-fulfilment` from the inventory registry (⑧).
5. **RPT-5 catalog + favourites.** Favourites and recent reports (the last 5) live in localStorage behind try/catch. The page must render correctly when storage is empty or throws.

## Rules

- Arabic only; the Latin-letter sweep must pass. Every permission gate stays exactly as it is (`anyOf`, `Reports.Export`, `Finance.Loans.View`).
- Don't change the API. If a report has no summary data, show no metrics for it and record it in PROGRESS.
- Keep the existing proof hooks (`data-testid="report-list"`, `data-report`, `data-tab-id`, `data-side-ready`, `report-view`, `report-csv`). Add new ones; don't rename the old ones.
- Never push, and never save credentials to a file.

## Gate

- `ng lint`, `ng build --configuration production` and the existing specs (`hub-entries.spec`, both registry specs) all pass.
- Responsive sweep at 390/768/1100/1440: `scrollWidth ≤ clientWidth`. On mobile the report must be reachable without scrolling past the list.
- Axe: 0 serious issues, and exactly one `h1` on `/reports`.
- **Live**, through the real `/login`, with zero 403s and zero GUIDs:
  - **Storekeeper:** current stock → filter → «تطبيق» → copy the link → open it in a new tab with the same filters → export → print preview.
  - **KitchenManager:** meals by sponsor.
  - **Accountant:** fund statement with a date range, then the account statement with its required account → print.
  - **Each role:** sees only its own modules in the catalog and in the rail.
- Add a PROGRESS `## RPT-W` entry: screenshots of the old page against the new one at 1440 and 390, and a list of every finding ①–⑨ marked fixed or deferred with the reason.

Report what changed, the proofs, and anything that disagreed with the review.
