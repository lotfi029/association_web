# Claude Code prompt: UI redesign A (session UIA-W), pager + sidebar + Reports

Copy everything below the line into Claude Code, opened in `association_web`.

---

You are working in `association_web` on `master`. This session changes the web client only. The API is `accosiation_api` on `:5280`, and you must not modify it.

## Read before writing any code

Copy these three docs into `docs/` from the claude.ai project "association" (or ask me to paste them):

- `docs/UI-REDESIGN-A-PLAN.md`: **the source of truth.** Phases P, S and R and their "done when" lists.
- `docs/NAV-PAGER-REDESIGN-REVIEW.md` and `docs/REPORTS-REDESIGN-REVIEW.md`: the findings the plan cites.

Read these mockups:

- `design/nav-pager-variations.html`:
  - Sidebar: option A at 1440 and 1100.
  - Pagination: option A.
- `design/reports-variations.html`: option A.
  - **Ignore** the favourites and «استخدمتها مؤخرًا» sections and the stars.
  - Each card shows its **category icon** instead.

Read this code:

- `CLAUDE.md` and the last three `PROGRESS.md` sections;
- `core/nav/ia.ts`, `ia.spec.ts` and `nav-badge.service.ts`;
- `layout/shell/*`, `layout/hub/*` and `layout/search/*`;
- `ui/paged-table`, `ui/table`, `ui/icon`, `ui/overlay`, `ui/card`, `ui/metric` and `ui/empty`;
- `features/finance/transactions/list-pager.ts`;
- the report screens and their registries:
  - `features/inventory/reports/*`
  - `features/kitchen/reports/*`
  - `features/finance/reports/*`
  - `features/kitchen/reports-production/report-common.scss`
- every list page named in plan §P.3.

**Before Phase P, post a short pre-flight in PROGRESS `## UIA-W pre-flight`.** It must give:

1. **Pager inventory:** the exact files with each pager pattern today.
2. **Unpaged lists:** whether each of the seven unpaged lists' endpoints really returns a full array.
3. **Reports:** the `requires` you derived for every report.
4. **Needs:** whether the Needs feature still exists, which decides `needs-fulfilment`.
5. **Overlay:** whether `ui/overlay` can anchor a panel, and if not, what you will use.
6. **Search dialog:** whether `layout/search/search-dialog` can take a pages source.

**If any of these contradicts the plan, stop and report before writing code.**

## Phase P: numbered pager (commit `UIA-P: one numbered pager everywhere`)

Implement plan §P.2–P.3 exactly.

- `ui/pager/pager.ts` → `ams-pager`, 1-based.
  - Numbers: first, current ±1 and last, with `…` in the gaps.
  - First, previous, next and last buttons, mirrored for RTL.
  - «اذهب إلى» clamped to the valid range.
  - «عرض a–b من n».
  - A rows select of 20/50/100.
  - Responsive per the §P.2 table: at ≥1100 show everything; at 768–1099 hide «اذهب إلى»; below 768 use two rows with no size select and no first/last.
  - Hidden when everything fits on one page.
  - Markup: `nav[aria-label]`, `aria-current="page"`, and Arabic `aria-label` on every icon button.
- `ams-paged-table` renders `ams-pager` and keeps its public API unchanged.
- Delete `app-list-pager` and move its two callers to `ams-pager`.
- `core/paging/paging-query.ts`: `page` and `size` live in the URL (merge), changing a filter resets to page 1, and an out-of-range page clamps to the last one.
- `core/paging/client-page.ts` with its spec. The seven unpaged lists page on the client, and search and filters run before the slice.
- Migrate the custom pagers in §P.3 except the three report screens, which belong to Phase R.
- Where an endpoint is 0-based, convert in `data/` only.
- Delete `.pagination`, `.pager`, `.page-btn` and `.pagination__actions`.
- **Proof:** grep shows a single pager implementation.

## Phase S: sidebar A (commit `UIA-S: collapsible sidebar, rail flyouts, quick nav, pins`)

Implement plan §S.2–S.6.

- **Collapse:**
  - A 24px edge button labelled «طي القائمة» / «توسيع القائمة».
  - The state is stored in localStorage under `ams.sidebar.collapsed`, inside try/catch.
  - Between 901 and 1199px the rail is forced and the button is hidden.
  - At ≤900px the drawer stays exactly as it is today.
  - The shell's main width follows the state.
- **Rail:**
  - Show only module icons and the root items.
  - A gold dot appears when a module's badge total is above 0.
  - The active module is highlighted.
  - Root items get a styled tooltip.
- **Flyout:**
  - Opens on hover (120ms), on focus, or on Enter/Space.
  - Shows the module title, then every allowed page with its icon, name and badge, with the active page highlighted.
  - Closes on Esc (focus returns to the icon), an outside click, a 200ms leave, or focus leaving it.
  - ↑, ↓, Home and End move between items.
  - Uses the menu-button ARIA pattern.
  - Stays clamped to the viewport.
- **Icons:**
  - Apply the §S.4 map in `ia.ts` and add any missing icons to `ui/icon`.
  - Add a spec to `ia.spec.ts`: within one module, no two pages share an icon.
- **Ctrl+K quick nav:**
  - Reached from the «انتقال سريع…» field, the rail icon, or the shortcut (Ctrl+K, or Cmd+K on Mac).
  - The shortcut is ignored while focus is in an input.
  - Search only the pages the user is allowed to open, matching the label or its module.
- **Pins:**
  - At most 5, stored in `ams.sidebar.pins.<userId>` inside try/catch.
  - The «المثبّتة» section shows only when the sidebar is expanded and something is pinned.
  - Toggle with «تثبيت» / «إلغاء التثبيت».
  - Pins the user can no longer open are dropped when read.
- **Hooks:** every existing `data-nav-id`, `data-mod-id` and `data-group-id` must still resolve, whether expanded or collapsed.

## Phase R: Reports A (commit `UIA-R: reports catalog and shared report shell`)

Implement plan §R.2–R.5.

- **Hub:**
  - Add `layout: 'catalog'` for Reports.
  - With no `r`, show the catalog; with `r`, show the report at full width.
  - Settings keeps `side`.
- **Catalog:**
  - Search over the name and description.
  - Module chips: «الكل» plus each allowed module, and the choice is kept in `?m=`.
  - One section per module: icon, name and count.
  - Card grid: 3, 2 or 1 columns depending on width.
  - Each card is an `<a>` with **its category icon** (from `REPORT_CATEGORY_ICON`, the same icons as the sidebar's modules), the label, the description, «يحتاج اختيار» when `requires` is set, and «يُفتح من سجله» for the R1, plan and R2 links.
  - Keep every permission gate exactly as it is: `sideEntryVisible`, `anyOf` and `allOf`.
  - **No favourites and no recents.**
- **`ui/report-shell` (`ams-report-shell`):**
  - A breadcrumb that returns to the catalog.
  - A header with the category icon, the `h2` title and the description.
  - The actions «نسخ الرابط» (with the toast «تم نسخ الرابط»), «طباعة» and «تصدير CSV», in the same place for every report.
  - Then the filter chips, metrics, body and `ams-pager`.
- **Filters:**
  - Kept in the URL as `f.<param>`, together with `page` and `size`.
  - Changes stay pending until «تطبيق», with the hint «تغييرات غير مطبّقة».
  - Each chip's ✕ clears it and applies at once.
  - «+ فلتر» lists the optional filters.
  - Reuse each module's existing editors.
  - Required filters show first, highlighted. «تطبيق» stays disabled and nothing is fetched until they are set, and the body says «اختر … لعرض التقرير.»
- **Print:**
  - Move `report-common.scss` to `styles/_print.scss` and keep R1/R2 working with it.
  - A4. Print the association name, the title, the filters as text and the date in Cairo time.
  - Hide the chrome.
- **Export:** each module keeps its current loop and its `Reports.Export` gate.
- **Migrate all three report screens onto the shell:**
  - Remove every `.pagehead` and finance's «التقارير المالية» header. Move its intro text into the relevant finance report descriptions.
  - Leave exactly one `h1` on the page.
  - Finance moves to `ams-table`; first extend `ams-table` with footer rows and several titled tables.
  - Metrics come only from API summaries or totals; never add up a page.
- **Registry:**
  - Add `requires`, `printable` and `metrics` to the entries.
  - Remove `needs-fulfilment` only if Needs is gone.
- **Hooks:**
  - Keep `data-page-id`, `data-tab-id`, `data-report`, `report-view`, `report-csv` and `report-filters`.
  - Add `data-catalog-ready` while keeping `data-side-ready`.
  - Put `report-list` on the catalog grid.
  - Update `hub-entries.spec.ts` and the e2e report proofs only where the DOM really changed, and list each change.

## Rules, all phases

- **Arabic only.** The Latin-letter sweep must pass.
- **Permissions:** no permission gate may change, and the nav and the catalog list only what the caller can open.
- **Styling:** tokens only, with no hex in components. Respect `bp-phone`, `bp-tablet` and `bp-narrow`.
- **Storage:** wrap every localStorage access in try/catch, and the page must render correctly without storage.
- **Dates:** use `todayCairo()` and `core/date`.
- **API:** if it behaves differently from its source or from the plan, **stop and report**. Don't work around it in the client.
- **Never** push, merge, or save credentials to a file.

## Gate (after each phase, and in full at the end)

- `ng lint`, `ng build --configuration production` and all specs pass, including the new `client-page`, `pager` and `ia` icon specs.
- **Responsive sweep** at 390, 768, 1100 and 1440 on the touched pages: `scrollWidth ≤ clientWidth` everywhere.
- **axe:** 0 serious issues on `/reports`, a report view, `/inventory/documents`, `/finance/transactions` and `/beneficiaries`.
- **Live proofs** through the real `/login`, with zero 403s and zero GUIDs, each one quoted in PROGRESS:
  - **Admin:**
    - collapse at 1440, reload, and the sidebar is still collapsed;
    - with the keyboard only: Tab to المطبخ, Enter, ↓ to الإنتاج, Enter, and the page opens;
    - pin two pages, reload, and they are still there;
    - Ctrl+K, type «كفالات», and the page opens.
  - **Storekeeper:**
    - the documents list: page 3, 50 rows, reload, and both are kept;
    - beneficiaries with more than 20 rows: paged, and search finds a row on page 2;
    - `/reports` shows only المخزون;
    - المخزون الحالي: filter by warehouse, «تطبيق», «نسخ الرابط», open the link in a new tab and get the same result;
    - print preview, and CSV.
  - **KitchenManager:**
    - the catalog shows only المطبخ, with the kitchen icon;
    - الوجبات حسب الراعي works;
    - the R1 card opens the production list.
  - **Accountant:**
    - كشف حساب: «تطبيق» is disabled until an account is chosen;
    - كشف الصندوق: the date range shows its metrics, and the table footer totals match the old page;
    - transactions and approvals use the new pager.
  - **HR:** the employees pager is 1-based and kept in the URL.
  - **Drawer:** at 390px it opens from the topbar and works as before.
- **PROGRESS `## UIA-W`:**
  - before/after screenshots at 1440, 1100 and 390 for the sidebar (expanded, rail with a flyout open), `/reports` (catalog and a report) and one paged list;
  - every finding (pager ①–⑤, sidebar ①–④, reports ①–⑨) marked fixed or deferred, with the reason;
  - the list of changed e2e hooks;
  - the reports without API totals, which therefore show no metric tiles;
  - the client-paged lists flagged for future server paging.

Make one commit per phase on `master`. Report what changed, the proofs, and anything that disagreed with the plan.
