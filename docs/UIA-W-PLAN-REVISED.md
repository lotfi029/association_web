# UI redesign A (UIA-W): pager, sidebar, Reports — revised execution plan (v2)

> **v2** adds corrections W1–W8 from the second review (`UIA-W-PLAN-REVIEW-2.md`), tagged **[W#]**.
> V-tags come from `UIA-W-PLAN-REVIEW.md`. Untagged items follow `docs/UI-REDESIGN-A-PLAN.md`.

**Decisions that stay (agreed with the owner):**
- **No Ctrl+K quick nav.** `layout/search/search-dialog.ts` owns Ctrl/Cmd+K and is not touched.
- **Print CSS:** verify `report-common.scss` and the stylesheet behind `ams-print-page` first, then reconcile. No wholesale move.
- **Reports catalog:** no favourites, no recents. Each card shows its category icon.

**Changed decision [V6]:** don't rename `chef`; the kitchen category icon is `chef`. New icon names are camelCase.

**Process [V12]:** optional P0, then P, S, R. After each phase: commit → PROGRESS entry → gate → **stop and report**. Next phase only on "go". Nothing is pushed.

> Note from exploration (to verify in pre-flight 4): the codebase search found **no** `needs*` files under
> `src/app` and `bs-baseline.ts` lists the Needs routes as removed. If pre-flight confirms there's no
> `beneficiaries/needs/needs-page.html`, P0 has nothing to delete and the pager count stays at six — recorded as
> such, not treated as a contradiction.

---

## Step 0 — docs
Copy into `docs/`: `UI-REDESIGN-A-PLAN.md`, `NAV-PAGER-REDESIGN-REVIEW.md`, `REPORTS-REDESIGN-REVIEW.md`,
`UIA-W-PLAN-REVIEW-2.md` (uploaded), and this plan as `UIA-W-PLAN-REVISED.md`. `UIA-W-PLAN-REVIEW.md` (v1 review)
was never uploaded — ask for it, or note in PROGRESS that its V1–V12 are captured inline here.

## Pre-flight (PROGRESS `## UIA-W pre-flight`, before any code)

1. **Branch [V1].** Record `git branch --show-current` and `git log -1 --oneline`; base must be `master`.
2. **Pager inventory.**

   | Pattern | Files |
   |---|---|
   | `ams-paged-table` | 18 callers, unchanged |
   | `app-list-pager` | finance transactions, approvals |
   | 0-based `.pagination` | employees, inventory batches, stock, inventory transactions, inventory kitchen-requests, kitchen meal-batches; plus `beneficiaries/needs/needs-page.html` if it exists [V1]. Inventory/kitchen reports deferred to R. Dead copy in `kitchen-stock-list.scss`. |
   | 1-based `.pager` | reconciliations, leaves; finance reports (deferred to R) |
   | unpaged | beneficiaries, suppliers, products, receipts, returns, kitchen production orders, purchase orders (from `KitchenStoreOverview`; source unchanged; unused `PurchaseOrdersApiService.list` noted) |

3. **Paging URL names today [V7]:** per `ams-paged-table` caller and custom pager — synced param names, API 0/1-based, e2e specs reading them.
4. **Needs [V1]:** `git grep -n "needs-fulfilment\|needs-page\|NeedsApi"` + check `/api/beneficiaries/*/needs` in `accosiation_api` (the authority). Gone → P0; present → ninth migration, `needs-fulfilment` stays.
5. **`ams-paged-table` templates [V2]:** W12 fix exists (`forwardedTemplates`); P proves it with a spec, no rewrite.
6. **Overlay:** no anchored primitive; flyout uses `OverlayStack`/`useOverlay()`+`isTop()`+`focus-return.ts`, `position: fixed` outside `.sb__scroll` [V4].
7. **Report URLs [V8][V9]:** finance filter param names; every `core/router/legacy-routes.ts` redirect to `/reports` with its query; e2e proofs opening `/reports?m=…` without `r`.
8. **Reports `requires`:** per report from inventory `required`, finance `missing()`, kitchen none.
9. **Search dialog:** untouched.

Any contradiction → stop and report before code.

---

## Phase P0 — only if Needs API routes are gone [V1]
Commit `UIA-P0: remove dead Needs UI`.
1. Remove `features/beneficiaries/needs/**`, its route, `app.pages.ts` loader, IA tab, nav badge source, `data/` client + models.
2. Remove `needs-fulfilment` (+ columns/filters) from `features/inventory/reports/report-registry.ts`.
3. Grep empty; lint/build/specs pass; beneficiary profile renders without a needs tab.

---

## Phase P — one numbered pager everywhere
Commit `UIA-P: one numbered pager everywhere`. Green at every checkpoint.

1. **Primitives.**
   - `core/paging/paging-query.ts` + spec: `page`/`pageSize` via `queryParamsHandling: 'merge'` [V7]; reads legacy names once and rewrites with `replaceUrl`; filter change → page 1; out-of-range → last page.
   - `core/paging/client-page.ts` + spec: pure `clientPage(rows, page, size) → { rows, totalCount }`.
2. **Prove `ams-paged-table` template forwarding [V2]** with a spec; change code only if it fails, recording why.
3. **`ui/pager/pager.ts` (`ams-pager`), 1-based.**
   - Numbers: first, current ±1, last, `…` gaps; ≤7 pages show all.
   - First/prev/next/last via existing `chevronL`/`chevronR`, app RTL convention, Arabic `aria-label`s.
   - «اذهب إلى» on Enter/blur, clamped. «عرض a–b من n». Rows select 20/50/100.
   - **Responsive [W1]** — only the approved mixins in `styles/_breakpoints.scss` (no new breakpoints): above `bp-tablet` (>1180) everything; at `bp-tablet` hide «اذهب إلى»; at `bp-phone` (≤560) two rows, no size select, no first/last. 1100/768 are test widths only.
   - Hidden only when `totalCount ≤ min(pageSizeOptions)` [V5].
   - Keep `data-testid="list-pager"` on the root [W6].
   - `nav[aria-label]`, `aria-current="page"`.
   - Spec: numbering, ellipsis, clamping, hide rule (60 rows at size 100 stays visible), ARIA.
4. **`ams-pager` inside `ams-paged-table`**, API unchanged; run all 18 callers' specs.
5. **Delete `app-list-pager`:** transactions/approvals → `ams-paged-table` where the table is a plain `ams-table`; otherwise bare `ams-pager` beside it, reason recorded.
6. **Migrate 0-based `.pagination`** (six, + needs-page if no P0): 0↔1-based conversion only in `data/`; quote each page's network `page` value before/after in PROGRESS; delete dead SCSS incl. `kitchen-stock-list.scss`.
7. **Reconciliations, leaves:** migrate; they gain URL sync (new behaviour in commit body).
8. **Client paging for the seven unpaged lists**, search/filters before the slice.
9. **Sweep:** grep `.pagination`/`.pager`/`.page-btn`/`.pagination__actions` outside the two deferred report pages; paste output.

**Stop and report:** gate + PROGRESS `## UIA-P` (param mapping, before/after network values, client-paged lists for future server paging).

---

## Phase S — sidebar A: collapse, rail, flyouts, pins
Commit `UIA-S: collapsible sidebar, rail flyouts, pins` [V11]; body states quick nav was descoped and why.

1. **`util/safe-storage.ts`** + spec: `readJson`/`writeJson` in try/catch. `token-store.ts` untouched.
2. **Icons, atomic [V6]:** add `user`, `handHeart`, `salad`, `store`, `bookOpen`, `monitor` to `ui/icon` and `IaIcon` together (`banknote`, `chef` exist). Map: الموظفون `user`; المستفيدون `handHeart`; الوجبات الجاهزة `salad`; المواد `package`; مخزن المطبخ `store`; الوجبات والوصفات `bookOpen`; المطابخ والطاقم `chef`; الأصول `monitor`; الرواتب `banknote`; الكفالات `handHeart`. `ia.spec.ts`: no two pages in one module share an icon (module icon and `dashboard` exempt). Recompute fixed counts at phase end.
3. **Collapse state, owned by the shell.** `Shell` holds `collapsed` (`ams.sidebar.collapsed`). **[W4]** user choice → `.shell--rail` class on the shell host; width → existing 901–1199px `@media`. Rail styles in **one SCSS mixin** included under both; no JS width measurement. Sidebar gets `rail` input. 24px toggle «طي القائمة»/«توسيع القائمة» only ≥1200px. Drawer ≤900px unchanged.
4. **Rail content:** module icons + root items; gold dot when `groupBadge()` > 0; active module highlighted; root items get a styled tooltip rendered like the flyout.
5. **Flyout [V4]** — built and specced alone first.
   - At sidebar root, outside `.sb__scroll`, `position: fixed`; top from trigger `getBoundingClientRect()`, viewport-clamped; content side; closes if `.sb__scroll` scrolls.
   - Opens: 120ms hover, focus, Enter/Space. Content: module title, every allowed page (icon, name, badge), active highlighted.
   - Closes: Esc (focus back to trigger, respects `isTop()`), outside click, 200ms leave, focus leaving trigger+panel.
   - ↑/↓, Home/End; `aria-haspopup="menu"`, `aria-expanded`, `aria-controls`; `role="menu"`/`menuitem`.
   - Specs: hover delay, focus open, keyboard, ARIA, Esc focus return, outside click, scroll close, not clipped.
6. **Pins:** ≤5; `ams.sidebar.pins.<userId>` from the session store — no userId → no read/write; filtered on read by allowed pages; «المثبّتة» only expanded and non-empty; «تثبيت»/«إلغاء التثبيت» on expanded and flyout items.
7. **Hooks.** `data-nav-id`/`data-mod-id`/`data-group-id` resolve in both states (`[hidden]`, not `@if`). **[W3]** each hook on exactly one element: flyout items use `data-flyout-nav-id`, pins `data-pin-nav-id`. Spec: each `data-nav-id` value appears once in the DOM. In rail mode, e2e navigation goes through `data-flyout-nav-id`.

**Stop and report:** gate + PROGRESS `## UIA-S` + screenshots (expanded, rail with flyout, drawer at 390).

---

## Phase R — Reports A: catalog and shared report shell
Commit `UIA-R: reports catalog and shared report shell`.

### View models [V3]
In **`ui/report-shell/report-view-model.ts`** [W2] (types only — `core` may import only core/util, and these use `FieldOption`/`TableColumn` from `ui/`). Adapters stay in each feature.

```ts
interface ReportFilterVm {
  param: string; label: string; required: boolean;
  kind: 'select' | 'date' | 'text' | 'number' | 'checkbox' | 'custom';
  options?: readonly FieldOption[];
  display: (value: string | null) => string;
  editor?: TemplateRef<ReportFilterEditorCtx>;
  visible?: boolean;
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

- **[W5] `requires` is a static `readonly string[]` on each registry entry** (the catalog reads it with no screen loaded). Adapters set `required = def.requires.includes(param)`. Spec per registry: every `requires` name matches a real filter `param`; inventory's old per-filter `required` equals `requires`.
- Registries also get `printable` and optional `metrics`.

### Steps
1. **Registry fields + adapters** per module. Finance maps `view()` ~1:1; sponsor/beneficiary pickers → `custom` filters with templates owned by the finance screen. Inventory/kitchen wrap their single table. Kitchen `summary()` → `notes` [V10], keep `data-testid="report-summary"`. Specs: single table, finance multi-table, required filter, custom editor.
2. **`ams-table`, additive:** optional `footer` → `<tfoot>`; new `ui/table/table-group.ts`. Run `ams-table`, `ams-paged-table`, `ams-pager` suites.
3. **Print CSS:** read both files; only print rules into the print stylesheet, layout rules to shell/screens; R1, plan and R2 prints unchanged (before/after screenshots); record before/after contents; for paged reports either fetch all rows via the export loop («جارٍ التجهيز للطباعة…») or print the current page with «صفحة x من y» — record which.
4. **`ams-report-shell`:** breadcrumb; header (category icon, `h2`, description); copy link (toast), print, CSV (per-module callback, `Reports.Export` gate unchanged); filter chips (required first on `--warning-bg`, `display()` text, existing editors or `custom` templates, pending with «تغييرات غير مطبّقة», «تطبيق» disabled until required set, ✕ clears and applies, «+ فلتر» for unset optionals, missing required → «اختر … لعرض التقرير.» and no fetch); then metrics, `ams-table-group`, `ams-pager`. URL: `f.<param>`, `page`, `pageSize`; legacy finance params mapped once with `replaceUrl` [V8]. Export uses applied filters only. Specs on hand-built fixtures.
5. **Catalog:** search over name+description with **[W7]** `util/arabic-normalize.ts` + spec (أ/إ/آ→ا, ة→ه, ى→ي, strip tashkeel/tatweel; «اصناف» finds «الأصناف»); «الكل» + module chips in `?m=`; section per module (icon, name, count); `REPORT_CATEGORY_ICON` in `ia.ts` (`inventory → package`, `kitchen → chef`, `finance → wallet`); 3/2/1-column grid of `<a>` cards with «يحتاج اختيار» / «يُفتح من سجله»; gating via `sideEntryVisible`/`anyOf`/`allOf` unchanged; no favourites/recents.
6. **Hub:** `IaPage.layout: 'side' | 'catalog'`, Reports `'catalog'`; "`r` → full-width report" only for pages with `sideEntries` [V9]; Settings unchanged; legacy routes — a URL naming a report arrives with `r`, a bare module URL opens the filtered catalog (recorded); `data-catalog-ready` + keep `data-side-ready`; `report-list` on the grid.
7. **Migrate screens: inventory → kitchen → finance.** Drop `.pagehead`s and the deferred `.pagination` blocks. Finance: drop «التقارير المالية», move intro into report descriptions, `ams-table-group` with footers, delete `.pager`. One `h1`. Full suite after each screen; compare finance footer totals with the old page for every report.
8. **Correctness:** metrics/footers only from API summaries/totals; grep adapters for `reduce(` and `sum` over `rows`, paste result.
9. **Specs/e2e:** `hub-entries.spec.ts` only if `HubSideEntry` changed; e2e proofs only where the DOM changed, old→new selector listed.

**Stop and report:** gate + PROGRESS `## UIA-R`.

---

## Gate (after every phase; full list at the end)
- `ng lint`, `ng build --configuration production`, all specs.
- Old e2e suites `w0`–`w12`, `fu1`, report proofs pass; adjustments only where the DOM changed, listed [V12].
- Responsive at 390/768/1100/1440 (test widths only [W1]): `scrollWidth ≤ clientWidth` on touched pages.
- Lint boundaries: no `boundaries/dependencies` errors, no new `eslint-disable` for it [W2].
- axe 0 serious: `/reports`, a report view, `/inventory/documents`, `/finance/transactions`, `/beneficiaries`.
- Live proofs via real `/login` per `UI-REDESIGN-A-PROMPT.md` §Gate; Ctrl+K skipped (descoped); added: 100 rows/60 results pager visible [V5]; flyout on the last rail module not clipped [V4]; old finance report link with old params opens same filters [V8]. Zero 403s, no GUIDs.
- PROGRESS: before/after screenshots; every finding (pager ①–⑤, sidebar ①–④, reports ①–⑨, V1–V12, W1–W8) fixed or deferred with reason; descoped/reconciled items (Ctrl+K, print CSS, `chef` kept); e2e changes; reports without metric tiles; client-paged lists; purchase-orders service note.
