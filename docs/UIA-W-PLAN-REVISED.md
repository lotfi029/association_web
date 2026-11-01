# UI redesign A (UIA-W): pager, sidebar, Reports — revised execution plan (v2)

> **v2** adds corrections W1–W8 from the second review (`UIA-W-PLAN-REVIEW-2.md`). They are tagged **[W#]**.

This revises the UIA-W execution plan. Every change comes from `UIA-W-PLAN-REVIEW.md` and is tagged
**[V#]**. Anything not tagged is unchanged from the original execution plan, which in turn follows
`docs/UI-REDESIGN-A-PLAN.md`.

**Decisions that stay (agreed with the owner):**

- **No Ctrl+K quick nav.** `layout/search/search-dialog.ts` owns Ctrl/Cmd+K and is not touched.
- **Print CSS:** verify `report-common.scss` and the stylesheet behind `ams-print-page` first, then reconcile them. Don't move the file wholesale.
- **Reports catalog:** no favourites and no recent reports. Each card shows its category icon.

**Changed decision [V6]:** don't rename `chef`. The kitchen category icon is `chef`. New icon names follow the
repo's camelCase convention.

**Process [V12]:** the work runs as three phases, with an optional P0 before them. After each phase:

1. commit;
2. write a PROGRESS entry;
3. run the gate;
4. **stop and report**.

The next phase starts only on "go". Nothing is pushed.

---

## Pre-flight (write PROGRESS `## UIA-W pre-flight` before any code)

1. **Branch [V1].** Record the output of `git branch --show-current` and `git log -1 --oneline`. The base must be `master`, as `.git/HEAD` shows.
2. **Pager inventory.** The table below is confirmed, plus needs-page.

   | Pattern | Files |
   |---|---|
   | `ams-paged-table` | 18 callers, unchanged |
   | `app-list-pager` | finance transactions, approvals |
   | 0-based `.pagination` | employees, inventory batches, stock, inventory transactions, inventory kitchen-requests, kitchen meal-batches; **plus `beneficiaries/needs/needs-page.html` [V1]**. Inventory and kitchen reports are deferred to Phase R. A dead copy also sits in `kitchen-stock-list.scss`. |
   | 1-based `.pager` | reconciliations, leaves; finance reports (deferred to Phase R) |
   | unpaged | beneficiaries, suppliers, products, receipts, returns and kitchen production orders, plus purchase orders, which come from the `KitchenStoreOverview` source. The source doesn't change; the unused `PurchaseOrdersApiService.list` is noted in PROGRESS. |

3. **Paging URL names in use today [V7].** For each of the 18 `ams-paged-table` callers and each custom pager, record:
   - the query param names already synced, if any;
   - whether the API takes 0-based or 1-based pages;
   - which e2e specs read those params.
4. **Needs [V1].** Run `git grep -n "needs-fulfilment\|needs-page\|NeedsApi"` and check whether `/api/beneficiaries/*/needs` still exists in `accosiation_api`. That source is the authority, not `bs-baseline.ts`.
   - **Routes gone:** add commit **P0** below.
   - **Routes present:** needs-page is the ninth `.pagination` migration, and `needs-fulfilment` stays.
5. **`ams-paged-table` templates [V2].** The W12 fix is already in place (`forwardedTemplates`). Phase P proves it with a spec; it does not rewrite it.
6. **Overlay.** There is no anchored-panel primitive. The flyout uses `OverlayStack` / `useOverlay()` + `isTop()` and `focus-return.ts`, and is **rendered with `position: fixed` outside `.sb__scroll` [V4]**.
7. **Report URLs [V8][V9].**
   - Finance reports' current URL filter param names.
   - Every redirect in `core/router/legacy-routes.ts` that targets `/reports`, with its query.
   - Which e2e proofs open `/reports?m=…` without `r`.
8. **Reports `requires`.** Derive them per report from the filter definitions (inventory `required`, finance `missing()`, kitchen none) and list them.
9. **Search dialog.** Untouched, as agreed.

If any finding contradicts this plan, stop and report before writing code.

---

## Phase P0 — only if the Needs API routes are gone [V1]

Commit `UIA-P0: remove dead Needs UI`.

1. **Remove the screen:**
   - `features/beneficiaries/needs/**`;
   - its route, `app.pages.ts` loader, IA tab and nav badge source, if any;
   - its `data/` client and models.
2. **Remove the report:** `needs-fulfilment` in `features/inventory/reports/report-registry.ts`, together with its columns and filters.
3. **Check:** grep returns nothing, and lint, build and specs pass. The beneficiary profile still renders, with no needs tab.

---

## Phase P — one numbered pager everywhere

Commit `UIA-P: one numbered pager everywhere`. Keep build and tests green at every checkpoint.

1. **Shared paging primitives.**
   - **`core/paging/paging-query.ts`**, with a spec:
     - reads and writes **`page` and `pageSize`** using `queryParamsHandling: 'merge'` **[V7]**;
     - accepts each page's **legacy param names** (from pre-flight 3), reads them once, and rewrites the URL with `replaceUrl`;
     - resets `page` to 1 when a filter changes;
     - clamps a page that is out of range to the last one.
   - **`core/paging/client-page.ts`**, with a spec: a pure `clientPage(rows, page, size)` that returns `{ rows, totalCount }`.
2. **Prove the template forwarding in `ams-paged-table` [V2].** Write a spec showing that a caller's `amsCellTemplate` renders through `ams-paged-table`. Change the code only if the spec fails, and record why.
3. **`ui/pager/pager.ts` (`ams-pager`), 1-based.**
   - **Numbers:** the first page, the current page ±1 and the last page, with `…` in the gaps. Seven pages or fewer show every number.
   - **Buttons:** first, previous, next and last, using the existing `chevronL`/`chevronR` icons and the app's RTL convention. Each has an Arabic `aria-label`.
   - **«اذهب إلى»:** applies on Enter or blur, and the value is clamped.
   - **Summary:** «عرض a–b من n».
   - **Rows select:** 20, 50 or 100.
   - **Responsive [W1].** Use **only** the owner-approved mixins in `styles/_breakpoints.scss`. That file says not to add or change a breakpoint.
     - above `bp-tablet` (wider than 1180px), everything shows;
     - at `bp-tablet` (1180px and narrower), «اذهب إلى» is hidden;
     - at `bp-phone` (560px and narrower), it uses two rows, with no size select and no first/last buttons.

     Don't introduce 1100 or 768 as new breakpoints. Those are test widths only.
   - **Hidden only when `totalCount ≤ min(pageSizeOptions)` [V5].**
   - **Keep `data-testid="list-pager"`** on the `ams-pager` root, so the finance e2e proofs that used `app-list-pager` still find it **[W6]**.
   - **Markup:** `nav[aria-label]` and `aria-current="page"`.
   - **Spec:** numbering, the ellipsis, clamping, the hide rule (including 60 rows at size 100, where the pager stays visible) and ARIA.
4. **Use `ams-pager` inside `ams-paged-table`** with its API unchanged. Run the specs of all 18 callers.
5. **Delete `app-list-pager`.**
   - Transactions and approvals move to `ams-paged-table` where the table is a plain `ams-table`.
   - Where it isn't, they use a bare `ams-pager` beside their table, with the reason recorded.
6. **Migrate the 0-based `.pagination` pages:** the six files, plus needs-page if P0 didn't run.
   - Convert 0-based to 1-based **only in `data/`**.
   - For each page, quote the network request's `page` value before and after in PROGRESS, so an off-by-one shows up.
   - Delete the dead SCSS, including `kitchen-stock-list.scss`.
7. **Migrate reconciliations and leaves.** They gain URL sync; say so in the commit body as new behaviour.
8. **Client-side paging for the seven unpaged lists,** with search and filters applied **before** the slice.
9. **Sweep.** Grep for `.pagination`, `.pager`, `.page-btn` and `.pagination__actions` outside the two deferred report pages, and paste the output as proof.

**Stop and report.** Include the gate results and the PROGRESS `## UIA-P` entry: the param-name mapping, the before/after network values, and the client-paged lists flagged for future server paging.

---

## Phase S — sidebar A: collapse, rail, flyouts, pins

Commit `UIA-S: collapsible sidebar, rail flyouts, pins` **[V11]**. The commit body states that quick nav was descoped, and why.

1. **`util/safe-storage.ts`**, with a spec: `readJson` and `writeJson`, each wrapped in try/catch. Leave `token-store.ts` as it is.
2. **Icons, in one atomic change [V6].**
   - Add `user`, `handHeart`, `salad`, `store`, `bookOpen` and `monitor` to `ui/icon` and to the `IaIcon` union together. `banknote` and `chef` already exist.
   - Apply the §S.4 map:

     | Page | Icon |
     |---|---|
     | الموظفون | `user` |
     | المستفيدون | `handHeart` |
     | الوجبات الجاهزة | `salad` |
     | المواد | `package` |
     | مخزن المطبخ | `store` |
     | الوجبات والوصفات | `bookOpen` |
     | المطابخ والطاقم | `chef` |
     | الأصول | `monitor` |
     | الرواتب | `banknote` |
     | الكفالات | `handHeart` |

   - Add a spec to `ia.spec.ts`: no two pages within one module share an icon. The module's own icon and the overview pages' `dashboard` are exempt.
   - Recompute the fixed counts at the end of this phase.
3. **Collapse state, owned by the shell [review note].**
   - `Shell` holds `collapsed`, persisted as `ams.sidebar.collapsed`.
   - **[W4]** Two separate triggers produce the same rail look:
     - the user's choice: a class, `.shell--rail`, on the shell host;
     - the width: the existing 901–1199px `@media` rule.

     Put the rail styles in **one SCSS mixin** and include it under both, so they can't drift apart. A class can't express a width, so don't use JS to measure the width.
   - The sidebar receives `rail` as an input.
   - A 24px edge toggle, «طي القائمة» / «توسيع القائمة», shows only at 1200px and up.
   - The drawer at 900px and below doesn't change.
4. **Rail content.**
   - Show only the module icons and the root items.
   - A gold dot appears when `groupBadge()` is above 0.
   - The active module is highlighted.
   - Root items get a styled tooltip, rendered the same way as the flyout (step 5).
5. **Flyout [V4] — build it and its specs on its own before wiring in real data.**
   - **Placement:**
     - render it **at the sidebar root, outside `.sb__scroll`**, with `position: fixed`;
     - take its top from the trigger's `getBoundingClientRect()`, clamped to the viewport;
     - put it on the content side;
     - close it if `.sb__scroll` scrolls.
   - **Opening:** hover with a 120ms delay, focus, or Enter/Space.
   - **Content:** the module's title, then every page the user may open, each with its icon, name and badge, with the active page highlighted.
   - **Closing:**
     - Esc closes it and returns focus to the trigger (`focus-return.ts`), and it respects `isTop()`;
     - a click outside;
     - pointer-leave after 200ms;
     - focus leaving both the trigger and the panel.
   - **Keyboard and ARIA:**
     - ↑/↓ move between items, and Home/End jump to the ends;
     - the trigger has `aria-haspopup="menu"`, `aria-expanded` and `aria-controls`;
     - the panel has `role="menu"` and each item `role="menuitem"`.
   - **Specs:** the hover delay, opening on focus, keyboard movement, ARIA, Esc returning focus, outside click, closing on scroll, and **not clipped** (the panel's rect sits outside the sidebar's rect).
6. **Pins.**
   - At most 5.
   - Stored as `ams.sidebar.pins.<userId>`, with `userId` taken from the existing session store. **No `userId` means pins are neither read nor written.**
   - Filtered on read against the pages the user may open.
   - The «المثبّتة» section shows only when the sidebar is expanded and something is pinned.
   - The «تثبيت» / «إلغاء التثبيت» toggle appears on the expanded items and the flyout items.
7. **Keep the existing hooks.**
   - Every `data-nav-id`, `data-mod-id` and `data-group-id` must resolve in both states. Use `[hidden]`, not `@if`, as `.sb__sub` already does.
   - **[W3] Keep each hook on exactly one element.** The flyout items and the pinned items **must not** carry `data-nav-id`. Use `data-flyout-nav-id` and `data-pin-nav-id`. Otherwise `querySelector('[data-nav-id=x]')` can match a hidden copy first, and clicking it fails.
   - Add a spec that asserts each `data-nav-id` value appears once in the DOM.

**Stop and report.** Include the gate, PROGRESS `## UIA-S`, and screenshots of the expanded sidebar, the rail with a flyout open, and the drawer at 390px.

---

## Phase R — Reports A: catalog and a shared report shell

Commit `UIA-R: reports catalog and shared report shell`.

### View models [V3]

Put these in **`ui/report-shell/report-view-model.ts`** **[W2]**. They are types only.

The ESLint boundaries in `eslint.config.js` say **core may import only core and util**. These types use `FieldOption` and `TableColumn` from `ui/`, so they can't live in `core/`. Features may import from `ui/`, so the adapters stay in each feature.

```ts
interface ReportFilterVm {
  param: string; label: string; required: boolean;
  kind: 'select' | 'date' | 'text' | 'number' | 'checkbox' | 'custom';
  options?: readonly FieldOption[];
  display: (value: string | null) => string;           // chip text
  editor?: TemplateRef<ReportFilterEditorCtx>;          // custom pickers (finance sponsor / beneficiary)
  visible?: boolean;                                    // permission-gated filters
}
interface ReportViewModel {
  title: string; description: string;
  filters: readonly ReportFilterVm[];
  metrics?: { label: string; value: string; detail?: string }[];
  tables: { title?: string; columns: TableColumn[]; rows: readonly unknown[]; footer?: Record<string, string>; empty?: string }[];
  notes?: string[];
  totalCount?: number;
}
```

- **[W5] `requires` is a static field on each registry entry** (`readonly string[]`). The catalog reads it before any report screen or view model exists. A view model can't supply it, because finance builds its filter templates only inside its own screen.
  - Each adapter sets `ReportFilterVm.required = def.requires.includes(param)`. The shell's filters are therefore derived **from** the registry, not the other way round.
  - Add a spec per registry: every name in `requires` matches a real filter `param`, and inventory's old per-filter `required` flags equal `requires`.
- The registries also get `printable` and an optional `metrics`.

### Steps

1. **Registry fields and adapters.** Write one adapter per module, each mapping its native definition and its result to `ReportViewModel` with filters.
   - **Finance:** maps its existing `view()` almost one to one. Its sponsor and beneficiary pickers become `custom` filters with templates owned by the finance screen.
   - **Inventory and kitchen:** each wraps its single table.
   - **Kitchen's `summary()`** maps to **`notes`**, not metrics **[V10]**. Keep `data-testid="report-summary"`.
   - **Specs:** a single table, finance's multiple tables, a required filter, and a custom editor.
2. **Extend `ams-table`, additively.**
   - An optional `footer` input that renders `<tfoot>`.
   - A new `ui/table/table-group.ts`.
   - Run the full spec suites for `ams-table`, `ams-paged-table` and `ams-pager`.
3. **Print CSS: check first, then reconcile.**
   - Read both files for real.
   - Only print rules go into the print stylesheet. Layout rules move to the shell or into each screen.
   - The R1, plan and R2 prints must look unchanged. Take before and after screenshots of each.
   - Record what each file held before and after.
   - **Printing paged reports:** either fetch every row through the export loop, showing «جارٍ التجهيز للطباعة…», or print the current page with «صفحة x من y» in the header. Record which one was done.
4. **`ui/report-shell` (`ams-report-shell`)** consumes `ReportViewModel`.
   - **Breadcrumb.**
   - **Header:** the category icon, the title as an `h2`, and the description.
   - **Actions:** copy link (with a toast), print, and CSV. CSV is a per-module callback, and its `Reports.Export` gate is unchanged.
   - **Filter chips:**
     - required filters come first, on `--warning-bg`;
     - chips show `display()`, and editors are the existing fields or `custom` templates;
     - edits stay pending, with «تغييرات غير مطبّقة»;
     - «تطبيق» is disabled until every required filter is set;
     - a chip's ✕ clears it and applies at once;
     - «+ فلتر» offers the optional filters that aren't set;
     - with a required filter missing, show «اختر … لعرض التقرير.» and fetch nothing.
   - **Then:** the metrics, the body (`ams-table-group`) and `ams-pager`.
   - **URL:** `f.<param>`, `page` and `pageSize`. On load, legacy finance params map once to `f.<param>` with `replaceUrl` **[V8]**.
   - **Export uses the applied filters only.**
   - **Specs:** run them on hand-built fixtures.
5. **Catalog.**
   - Search over the name and the description.
   - **[W7] Normalise the Arabic** on both the query and the text before matching, with a small `util/arabic-normalize.ts` and a spec:
     - أ, إ and آ become ا;
     - ة becomes ه;
     - ى becomes ي;
     - tashkeel and tatweel are removed.

     Then «اصناف» finds «الأصناف».
   - «الكل» plus a chip per module, kept in `?m=`.
   - One section per module: its icon, name and count.
   - `REPORT_CATEGORY_ICON` lives in `ia.ts`: `inventory → package`, `kitchen → chef` **[V6]**, `finance → wallet`.
   - The grid has 3, 2 or 1 columns. Each card is an `<a>`, with the «يحتاج اختيار» and «يُفتح من سجله» badges.
   - Gating reuses `sideEntryVisible`, `anyOf` and `allOf` as they are.
   - No favourites and no recent reports.
6. **Hub.**
   - `IaPage.layout` becomes `'side' | 'catalog'`, and Reports uses `'catalog'`.
   - "`r` present → full-width report" applies **only to pages that have `sideEntries`**, which today means Reports **[V9]**.
   - Settings doesn't change.
   - **Legacy routes [V9]:**
     - an old URL that named a report must arrive with `r` and open that report;
     - a bare module URL opens the catalog filtered to that module, and the change is recorded.
   - Add `data-catalog-ready` and keep `data-side-ready`. Put `report-list` on the grid.
7. **Migrate the screens in order: inventory, then kitchen, then finance.**
   - Delete each screen's `.pagehead`.
   - Delete the deferred `.pagination` blocks.
   - Finance:
     - drop the «التقارير المالية» header;
     - move its intro text into the relevant report descriptions;
     - move it to `ams-table-group` with footers;
     - delete its `.pager`.
   - Exactly one `h1` remains.
   - Run the full suite after each screen.
   - Compare finance's footer totals with the old page for every finance report.
8. **Correctness.**
   - Every metric and footer comes from the API's summary or totals.
   - Grep the adapters for `reduce(` and for `sum` over `rows`, and paste the result.
9. **Specs and e2e.**
   - Update `hub-entries.spec.ts` only if `HubSideEntry` changed.
   - Update the e2e proofs only where the DOM changed, recording each old selector next to its new one.

**Stop and report.** Include the gate and PROGRESS `## UIA-R`.

---

## Gate: after every phase, with the full list at the end

- **Build:** `ng lint`, `ng build --configuration production` and every spec pass.
- **Old e2e suites [V12]:** the existing suites `w0`–`w12`, `fu1` and the report proofs pass, adjusted only where the DOM legitimately changed, and each adjustment is listed.
- **Responsive:** at 390, 768, 1100 and 1440, `scrollWidth ≤ clientWidth` on every page touched. These are **test widths**; the layout reacts only to the three approved mixins [W1].
- **Lint boundaries:** `ng lint` passes with no `boundaries/dependencies` errors, and no new `eslint-disable` lines for it [W2].
- **Accessibility:** axe reports 0 serious issues on these pages:
  - `/reports`;
  - a report view;
  - `/inventory/documents`;
  - `/finance/transactions`;
  - `/beneficiaries`.
- **Live proofs** through the real `/login`, as listed in `UI-REDESIGN-A-PROMPT.md` §Gate:
  - the Ctrl+K proof is skipped (descoped);
  - **added:** at 100 rows with 60 results, the pager stays visible [V5];
  - **added:** the flyout opens on the rail's **last** module without being clipped [V4];
  - **added:** an old finance report link with the old param names opens with the same filters [V8].
  - **Zero 403s, and no GUIDs on screen.**
- **PROGRESS:**
  - before/after screenshots;
  - every finding (pager ①–⑤, sidebar ①–④, reports ①–⑨, plus V1–V12) marked fixed or deferred, with a reason;
  - the descoped and reconciled items, with before and after: Ctrl+K, the print CSS, and the `chef` icon kept;
  - the e2e changes;
  - which reports have no metric tiles;
  - the lists that are paged on the client;
  - the purchase-orders service note.
