# UI redesign A: pager, sidebar and Reports. The plan.

**Repo:** `association_web`. This is web-only: no API change.

**Inputs:**
- `NAV-PAGER-REDESIGN-REVIEW.md` and `REPORTS-REDESIGN-REVIEW.md` hold the findings, which the plan cites as ①…;
- the mockups `design/nav-pager-variations.html` and `design/reports-variations.html`.

**What you chose:**

| Area | Option | Changes from the mockup |
|---|---|---|
| Pagination | **A, numbered** | On narrow screens A shrinks; it does not switch to option B (see §1.2). |
| Sidebar | **A: manual collapse and flyouts** | No mobile bottom bar (D is out). Below 900px the topbar drawer stays as it is today. |
| Reports | **A: catalog, then a full-width report** | **No favourites and no «استخدمتها مؤخرًا».** Each category gets its **own icon**, which appears on its section header and on every report card in it. |

**Order:** pager first, then sidebar, then Reports. The report page uses the new pager, and the sidebar is independent of both. Each phase is one commit that can be reverted.

---

## Phase P: one numbered pager everywhere

### P.1 Today, from the review

- `ams-paged-table` is used in 18 lists. This is the good pattern.
- `app-list-pager` is a copy of it, in finance transactions and approvals ①.
- Nine pages have their own 0-based `.pagination` ②.
- Three pages have their own 1-based `.pager` ③.
- Seven lists load the whole array into one table with no paging at all ④: beneficiaries, suppliers, products, receipts, returns, kitchen production orders and purchase orders.
- No pager offers first/last or jump-to-page, and some pages don't keep the page in the URL ⑤.

### P.2 The component `ui/pager/pager.ts` (`ams-pager`)

**Inputs:**
- `page`, 1-based;
- `pageSize`;
- `totalCount`;
- `pageSizeOptions`, default `[20, 50, 100]`;
- `showSize`, default `true`;
- `label`, the `aria-label` of the `nav`, default «ترقيم الصفحات».

**Output:** `pageChanged({ page, pageSize })`. Changing the size always resets to page 1.

**Layout at 1100px and up, from the mockup:**

```
عدد الصفوف [20▾]   عرض 41–60 من 248          «  ‹  1 … 2 [3] 4 … 13  ›  »   اذهب إلى [3]
```

- **Numbers:** the first page, the current page ±1 and the last page, with `…` between gaps. With seven pages or fewer, every number shows.
- **First, previous, next and last:** icon buttons. They are disabled at the ends, and their arrows are mirrored for RTL.
- **«اذهب إلى»:** a number input. It applies on Enter or blur and is clamped to `1..pages`. Anything that isn't a number is ignored.
- **Accessibility:** the pager is a `nav` with an `aria-label`. The current page has `aria-current="page"`. Each icon button has an Arabic `aria-label`: «الصفحة الأولى/السابقة/التالية/الأخيرة».
- **Hidden cases:**
  - When `totalCount ≤ the smallest size`, the pager is hidden entirely.
  - When `totalCount === 0`, nothing is rendered, because the list shows its own empty state.

**The same component, responsive (not a separate mode):**

| Width | Shown |
|---|---|
| ≥ 1100 | everything |
| 768–1099 | «اذهب إلى» is hidden |
| < 768 | two rows: the range on top; under it ‹, current ±1 with the first and last page, and ›. The size select and first/last are hidden. |

The page must never overflow at 390px.

**Styling:**
- tokens only;
- numbers in `--font-num` with tabular figures;
- the current page uses `--accent` / `--on-accent`;
- buttons are 32px high, with a 40px tap target below 768px.

### P.3 Wiring

1. **`ams-paged-table`** renders `ams-pager` inside it and drops its own bar. Its public API stays the same, so the 18 callers need no change.
2. **Delete `features/finance/transactions/list-pager.ts`.** Transactions and approvals use `ams-pager` instead.
3. **Migrate the twelve custom pagers:**
   - employees;
   - batches;
   - stock;
   - inventory transactions;
   - inventory kitchen-requests;
   - kitchen meal-batches;
   - leaves;
   - reconciliations;
   - inventory and kitchen and finance reports: these three are done in Phase R, so leave them here;
   - needs: delete it if the Needs feature is already gone.

   Each one moves to `ams-paged-table`, or to `ams-pager` when the table is custom. Everything becomes 1-based. Where an endpoint is 0-based, convert inside `data/` only.
4. **Paging in the URL** through a shared helper, `core/paging/paging-query.ts`:
   - it reads and writes `page` and `size` with `queryParamsHandling: 'merge'`;
   - changing a filter resets `page` to 1;
   - a value out of range is clamped to the last page.
5. **Client-side paging for the seven unpaged lists.** Add `core/paging/client-page.ts`:

   ```ts
   clientPage<T>(rows: readonly T[], page: number, size: number): { rows: readonly T[]; totalCount: number }
   ```

   Search and filters run **before** the slice. Write a spec for `clientPage`, and note in PROGRESS that these lists should become server-paged later.
6. **Delete the dead styles:** `.pagination`, `.pager`, `.page-btn` and `.pagination__actions`.

### P.4 Done when

- Exactly one pager implementation is left in the repo. Grep finds no `.pagination` or `.page-btn`.
- Reload keeps the page and the size.
- A list with more than 20 beneficiaries pages correctly, and search covers every page.
- At 390px nothing overflows.

---

## Phase S: sidebar A

### S.1 Today

- **Layout:**
  - a 256px dark sidebar;
  - five accordion groups holding 27 pages;
  - a rail by media query at 901–1199px;
  - a drawer below 900px.
- **Problems:**
  - The user can't collapse it on desktop ①.
  - The rail shows sub-pages as bare icons, and those icons repeat ②.
  - Badges are hidden in the rail ③.
  - There's no quick navigation ④.

### S.2 Behaviour

| State | When | Look |
|---|---|---|
| **Expanded** | ≥ 1200px, and the user hasn't collapsed it | As today: 256px and accordion groups. **The «المثبّتة» section is added under «الرئيسية»**, and «انتقال سريع» under the brand. |
| **Collapsed (rail, 72px)** | The user collapsed it, **or** the width is 901–1199px | Icons for الرئيسية, then each **module** (not its sub-pages), التقارير and الإعدادات, then the avatar. A gold **dot** marks a module with a badge total above 0. The active module is highlighted. |
| **Drawer** | ≤ 900px | Unchanged: always the expanded content, opened from the topbar. |

- **Collapse button:** a round 24px button on the sidebar's inner edge, under the brand.
  - Its labels are «طي القائمة» and «توسيع القائمة».
  - The state lives in localStorage under `ams.sidebar.collapsed`. Every read and write is wrapped in try/catch, and the default is expanded.
  - Between 901 and 1199px the rail is forced and the button is hidden.
- **Main width:** follows the state, using the existing `--sidebar` / `--sidebar-rail` in `shell.scss`.

### S.3 Flyouts (rail only)

- **Opening:** hover with a 120ms delay, focus, or Enter/Space on a module icon opens a panel beside it, on the content side.
- **Contents:** the module title, then every page the user may open, each with its icon, **name** and **badge**, and the active page highlighted.
- **Closing:** Esc, a click outside, pointer-leave after 200ms, or focus leaving the pair. Esc puts focus back on the module icon.
- **Keyboard:** ↑ and ↓ move inside the panel, and Home/End jump to its ends.
- **ARIA:** the module button has `aria-haspopup="menu"`, `aria-expanded` and `aria-controls`. The panel has `role="menu"` and its items have `role="menuitem"`.
- **Positioning:** the panel is placed at the icon's top, clamped to the viewport.
- **Overlay:** use `ui/overlay` if it supports anchored panels. Otherwise use a `position: fixed` panel inside the sidebar component.
- **Rail items:** a root item in the rail (الرئيسية, التقارير, الإعدادات) is a plain link with a styled tooltip. The native `title` alone is not enough.
- **`data-nav-id` stays in the DOM** for every allowed page, collapsed or not, so the e2e hooks keep working. Use visually hidden links or the flyout markup kept rendered with `hidden`.

### S.4 Unique icons, in `core/nav/ia.ts`

| Page | Today | New |
|---|---|---|
| الموظفون | users | user |
| المستفيدون | heart | hand-heart |
| الوجبات الجاهزة والصرف | utensils | salad |
| المواد (kitchen) | box | package |
| مخزن المطبخ والشراء | building | store |
| الوجبات والوصفات | utensils | book-open |
| المطابخ والطاقم والمواسم | settings | chef-hat |
| الأصول الثابتة | box | monitor |
| الرواتب | users | banknote |
| الكفالات | heart | hand-heart |

Add any icon `ui/icon` is missing, as Lucide paths in the same style. Then add a spec to `ia.spec.ts`: **no two pages in one module share an icon.** (Module icons, and the overview pages' `dashboard`, are exempt across modules.)

### S.5 Quick navigation (Ctrl+K)

- **Trigger:** a «انتقال سريع…» field under the brand, an icon in the rail, and the shortcut Ctrl+K (Cmd+K on macOS). The shortcut must not fire while focus is in an input or a textarea.
- **Dialog:** reuse `layout/search/search-dialog` if it can take a "pages" source. Otherwise add a pages section to it.
- **Search:** Arabic `includes` over the page label and its module label, listing only the pages the caller may open (same permission filter as the sidebar). Enter navigates.

### S.6 Pinned pages («المثبّتة»)

- **Pinning:** each page item shows a pin toggle on hover and focus, labelled «تثبيت» / «إلغاء التثبيت». You can pin at most **5** pages.
- **Storage:** `ams.sidebar.pins.<userId>` in localStorage, wrapped in try/catch.
- **Display:** an expanded-only section under «الرئيسية», hidden when empty, with a page's badge shown when it has one.
- **Filtering:** a pin to a page the user can no longer open is dropped from the list when it is read.

### S.7 Done when

- Collapsing at 1440px and reloading keeps it collapsed.
- The flyout works with the mouse and fully with the keyboard.
- Badges show as a dot in the rail and in full inside the flyout.
- Ctrl+K reaches any allowed page.
- Pins survive a reload.
- The drawer below 900px works as before.
- axe reports 0 serious issues.
- Every existing `data-nav-id` / `data-mod-id` / `data-group-id` hook still resolves.

---

## Phase R: Reports A, a catalog then a full-width report

### R.1 The page

- **The route stays** `/reports?m=&r=`.
- **No `r` → the catalog.**
- **`r` given → the report**, full width. There is **no side list on this page**. Settings keeps its side layout.

### R.2 The catalog (no `r`)

```
التقارير
اختر تقريرًا لعرضه.
[ ⌕ ابحث في التقارير بالاسم أو الوصف ]   [الكل] [المخزون] [المطبخ] [الحسابات]

[icon] المخزون  12
┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│[icon] المخزون الحالي     │ …
│ كل دفعة برصيد موجب…      │
│ (يحتاج اختيار)            │
└──────────────┘
[icon] المطبخ  13 …
[icon] الحسابات 12 …
```

- **Header:** the hub's `ams-page-header` is the only `h1`.
- **Search** filters across the name and the description in Arabic, matching as you type, and keeps the result count per section. With no results it shows «لا يوجد تقرير بهذا الاسم.»
- **Module chips:** «الكل» plus each module the caller can open (`tabAllowed`). Picking one sets `?m=` with no `r`, so the choice survives a reload.
- **Sections:** one per allowed module. Each **header** shows the module icon, the module name and the count.
- **Cards:**
  - **Icon:** each card shows **its category's icon**, the same one as its section header.
    - المخزون → `package`
    - المطبخ → `chef-hat`
    - الحسابات → `wallet`

    These are the sidebar's module icons, so the two match. Keep the icon in one map, `REPORT_CATEGORY_ICON` in `core/nav/ia.ts`, keyed by tab id.
  - **Text:** the report's label and its one-line description, both from the registry.
  - **Badges:**
    - «يحتاج اختيار» when `requires.length > 0`;
    - «يُفتح من سجله» for the R1, plan and R2 links (`sideLinks`).
  - **Grid:** 3 columns at 1200px and up, 2 at 768px and up, 1 below that.
  - **Behaviour:** a card is a link (`<a>`). It is keyboard-focusable, and middle-click opens it in a new tab. A link card goes to its `path`/`query` exactly as the side list does today.
- **Visibility:** each entry keeps its permission gate exactly as today (`sideEntryVisible`, `anyOf` / `allOf`).
- **Removed:** no favourites, no stars, no recent reports.

### R.3 The report view (`r` given), in a shared `ui/report-shell` (`ams-report-shell`)

```
التقارير › المخزون › المخزون الحالي                     (breadcrumb, «التقارير» → catalog)
┌ card ─────────────────────────────────────────────────────────────┐
│ [icon] المخزون الحالي (h2)             [نسخ الرابط] [طباعة] [تصدير CSV] │
│ كل دفعة برصيد موجب حاليًا، حسب المخزن.                              │
│───────────────────────────────────────────────────────────────────│
│ filter chips: [المخزن: كل المخازن ✕] [الصنف: الكل] [+ فلتر]   تغييرات غير مطبّقة [تطبيق] │
└───────────────────────────────────────────────────────────────────┘
[metric] [metric] [metric] [metric]          (only when the report supplies them)
┌ card: table(s) + ams-pager ───────────────────────────────────────┐
```

**Report shell slots:** `header` (with the icon, title and description), `actions`, `filters`, `metrics` and `body`. The pager comes from Phase P.

**Filters:**
- **In the URL:**
  - every filter is a query param named `f.<param>`, plus `page` and `size`;
  - a link opens with the same filters;
  - a reload keeps them.
- **Pending until applied:**
  - an edit stays pending, and «تغييرات غير مطبّقة» shows;
  - «تطبيق» writes the query and resets `page` to 1;
  - each chip's ✕ clears that filter and applies at once;
  - «+ فلتر» opens a menu of the optional filters that aren't set yet.
- **Chip editors:** opening a chip shows the existing editor for that kind: `ams-field` select or date, `ams-supplier-lookup-picker`, `ams-entity-picker`, or a checkbox. Reuse what each module renders today.
- **Required filters:**
  - they show up front, highlighted with `--warning-bg`;
  - «تطبيق» is disabled until they are set;
  - while they are missing, the body shows «اختر {names} لعرض التقرير.»
  - Nothing is fetched until they are set.

**Actions:** these three buttons sit in the same place on every report.
- **«نسخ الرابط»** copies `location.href` and shows a toast, «تم نسخ الرابط».
- **«طباعة»** calls `window.print()` with an A4 print stylesheet shared with R1/R2. Lift `report-common.scss` into `styles/_print.scss`.
  - **Printed:** the association name, the report title, the applied filters as text, the print date (Cairo time) and the full table on the current page.
  - **Hidden:** the shell chrome, the sidebar and the buttons.
- **«تصدير CSV»** keeps each module's existing export loop and its `Reports.Export` permission gate unchanged.

**Metrics:**
- a registry entry can define `metrics(result)`, which returns a list of `{label, value, detail?}`;
- finance's existing `v.metrics` maps straight onto it;
- the values come only from the API's summary or totals, **never from adding up the current page**;
- inventory and kitchen show no tiles unless their response already has totals. List the ones without totals in PROGRESS.

**Tables and pager:**
- inventory and kitchen keep `ams-table` with `ams-pager`;
- finance moves from the raw `table.lines` to `ams-table`. Add **footer rows** and **several titled tables** to `ams-table` if it doesn't have them;
- the pager is `ams-pager`, 1-based, and the 0-based inventory and kitchen endpoints get `page - 1` inside `data/`.

**Headings and states:**
- There is one `h1` on the page, the hub's. The report title is the shell's `h2`.
- Each screen drops its own `.pagehead`, and finance drops «التقارير المالية» together with its intro text. Move that text into the description of each finance report where it applies.
- Loading, error and empty states use the existing `errorDisplay` and `ams-empty` patterns.

### R.4 Registry changes, applied to all three registries

- **New fields on each entry:**
  - `requires: readonly string[]`: the params that must be set. Take them from what each module enforces today: inventory's `required`, finance's `missing()`, and kitchen, which has none.
  - `printable?: boolean`, default `true`.
  - `metrics?`.
- **Remove `needs-fulfilment`** if the Needs feature is gone. Check that first; if Needs still exists, leave the entry and record that in PROGRESS.

### R.5 Hub changes

- Add `layout: 'catalog'` to `IaPage`.
- `HubPage` renders the catalog when there is no `r`. With `r` set, it renders the tab's report screen at full width.
- Settings keeps `layout: 'side'`, so `HubSide` stays for Settings only.
- Keep these hooks:
  - `data-page-id`;
  - `data-tab-id`;
  - `data-report` on each card;
  - `data-side-ready`, renamed `data-catalog-ready` but with the old attribute kept too;
  - `report-view`;
  - `report-csv`;
  - `report-filters`.
- Change `data-testid="report-list"` to sit on the catalog grid.
- Update `hub-entries.spec.ts` and the e2e report proofs only where the DOM legitimately changed.

### R.6 Done when

- `/reports` shows the catalog with category icons, and a role sees only its own modules.
- A card opens a full-width report with a breadcrumb back.
- Filter → «تطبيق» → «نسخ الرابط» → opening the link in a new tab gives the same filters and page.
- Print preview is A4, with the filters and the date printed.
- CSV export behaves as before.
- Exactly one `h1`.
- No overflow at 390px.

---

## Risks and how each is handled

| Risk | Handling |
|---|---|
| The e2e suites (`w0`–`w12`, `fu1`) rely on the side list and nav hooks | Keep every hook and add new ones. Change the harness only where the DOM changed, and list each change in PROGRESS. |
| The flyout fails accessibility | Follow the menu-button pattern in S.3, and check it with axe and a keyboard-only walkthrough. |
| Finance's tables lose their footers or multi-table layout on moving to `ams-table` | Extend `ams-table` first, then compare finance screenshots before and after for all twelve reports. |
| Client-side paging hides how big the data really is | Record in PROGRESS that these lists need server paging. Do it in a later API session. |
| localStorage throws (private mode) | Wrap every access in try/catch and fall back to the defaults. |

## Out of scope

- API changes;
- mobile bottom navigation (sidebar option D);
- report favourites and recently used;
- a summary or KPI landing page (reports option D);
- the sticky pager with bulk selection (pagination option D).
