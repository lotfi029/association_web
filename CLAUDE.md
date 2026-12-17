# association_web — working rules

Angular 22 web client for the Association HR/Identity/Inventory/Suppliers/Beneficiaries/Kitchen
API. Arabic-only, RTL. See `README.md` for dev setup, `docs/COMPLETION-PLAN.md` for the current
build plan (single source of truth for M0.1 → M8), and `PROGRESS.md` for the session log.

## Test data

- **UTF-8 only, never typed inline in a Windows shell.** Arabic JSON payloads sent to the API
  during live verification (creates, updates, PUT repairs) must come from a file
  (`curl --data-binary @file.json` with `Content-Type: application/json; charset=utf-8`) or from a
  script (Node/`fetch`, which serializes strings as UTF-8 by default) — never typed directly as a
  shell argument. A Windows shell's default (non-UTF-8) codepage silently mangles Arabic characters
  into literal `?` before the process ever sees them, which is how `SPLIT-WH`, `KPROOF-WH1` and
  several `EMP_00xx` rows in the shared dev database ended up with corrupted `????` names (see
  `docs/B1-M0-IMPLEMENTATION-REVIEW.md` R8). A corrupted row is repaired with a `PUT` sending
  correct UTF-8 — never deleted (see BR-007 below).
- **`KPROOF-` prefix for anything created for a live proof.** Codes/numbers for warehouses,
  kitchens, products, etc. created purely to exercise a screen live use a `KPROOF-` prefix (or an
  established series like `KFIX1-*`) so they're identifiable and filterable later; the shared dev
  database already has a lot of this data from past sessions — reuse it before creating more where
  the existing rows already fit (see `docs/COMPLETION-PLAN.md` §6 and its "KPROOF data chain"
  correction, W4).
- **BR-007: never delete data**, dev database included. Deactivate, correct with `PUT`, or leave
  as-is; never `DELETE`.

## Boundaries

`ng lint` enforces `core`/`ui`/`util`/`layout`/`data`/`feature` via `eslint-plugin-boundaries` — see
`README.md`'s Linting section. New per-module API clients (Inventory/Suppliers/Beneficiaries/
Kitchen) live in `src/app/data/<module>/`, not `features/<module>/services/` (the existing HR
pattern) — a deliberate split per `docs/COMPLETION-PLAN.md` §5.1.

## Design v2 (`docs/DESIGN-V2-PLAN.md`, D0–D9 — see README «Modules and navigation»)

- **One IA table**: `core/nav/ia.ts` (pure data) is the sidebar, the hub pages and their tabs; a new screen is a tab on
  a page there (with its own route guard in `anyOf` / `allOf`) plus one loader in `app.pages.ts` — never a new
  top-level route. Old URLs live only as redirects (`core/router/legacy-routes.ts`); keep them.
- **Tokens only**: colours come from `src/styles/_tokens.scss` (`scripts/hex-gate.sh` = 0); fonts are self-hosted
  Tajawal + Inter (no Google fonts — the offline production build must stay clean); light theme only.
- **Pages reuse drawers**: a detail page renders the list's drawer inline (`amsDrawerPage`, `layout/detail/`); a create
  shortcut opens the list's own form with `?new=1` (`core/router/new-param.ts`). Never re-implement a form or a flow.
- **A name never falls back to its id** while a reference list loads: «—» (R1).

## Web-chain rules (`docs/WEB-CHAIN-PLAN.md` §1 R1–R3, kept after the chain)

- **R1 — names, never ids.** Every id on screen resolves through `ReferenceStore` (or the endpoint's own `*NameAr`).
  A role without a module's whole list (`Suppliers.View`, `Inventory.Products.View`, …) resolves through the
  lookups' `?ids=` (`resolveSuppliers` / `resolveProducts` / … — chunked ≤ 150: the API accepts 200, but 200 GUIDs pass Kestrel's 8 KB request line → 414); a page showing rows calls the
  matching `resolve*` for the ids it renders. Proofs fail on any visible GUID.
- **R2 — one permission catalog.** `core/permissions/permissions.ts` mirrors the API catalog (**201** since BS — 204 at FR-017 extras, 200 at Finance rev. 2); a new API
  permission is added there before any screen gates on it, and every call is gated like its button (zero 403).
- **R3 — Finance pickers and scope.** Employees for Finance come from `GET /api/finance/lookups/employees` (never
  `/api/employees`); fund-scoped lists pass the header fund (`data/reference/fund-scope.store.ts`), and a 404 on a
  fund-scoped item reads «غير موجود أو خارج صناديقك», never a toast or an empty drawer.
- **An Arabic label change updates both repos.** `util/enum-labels.ts` and `ui/status-flow/status-flow.ts` (`STATUS_MAP`) have
  twins in the API's CSV label tables (`Finance.Infrastructure/Endpoints/FinanceEnumLabels.cs`,
  `Kitchen.Infrastructure/Endpoints/KitchenCsvLabels.cs`, CSV-1): change a word in one, change it in the other.
- **Arabic only**, enforced live: `e2e/cloud/w12.mjs` sweeps every nav page and a drawer per list as every role with
  `latinWords()`; Latin is allowed only inside `dir="ltr"` (codes, units, file extensions) and in named stored data.

## Finance rev. 2 (`docs/FINANCE-R2-WEB-EXEC-PLAN.md`, R2W0–R2W9; R2W-FU on the real reads)

- **Pages**: `floan` القرض الحسن, `fasset` الأصول الثابتة, `fpay` الرواتب, `ftx` gains «التسويات البسيطة» / «المستحقات المفتوحة»,
  Settings «فئات الأصول», Reports «ما نملكه وما علينا» / «صندوق القرض الحسن». Detail pages `/finance/loans/:id`,
  `/finance/payroll/:id`. Loans and payroll are `scope: null` (loans = the loan fund, payroll spans funds — FundAccess on
  the API); entries and assets pass the header fund as `fundId` (a query parameter, never a header).
- **Loan readiness decides, never an empty lookup (LOAN-DELIVERY):** `data/finance/loan-readiness.store.ts` reads
  `GET /loans/readiness` (states `loading | error | fundInactive | noAccess | ok`). «ليس لديك وصول إلى صندوق القرض الحسن —
  اطلب من المدير المالي إضافتك» only when `loanFundId !== null && !inScope`; «صندوق القرض الحسن غير مفعّل» when
  `loanFundId === null`; a failed read shows the page plus «تعذّر التحقق من إعداد القروض». Never infer "no access" from
  an empty `/loans/lookups/accounts`. `refresh()` on entry to «اللوحة» / «المستفيدون والقروض», after a setup save
  (`LoanSetupStore.reload()`, the funding-type saves), after a drawer action and a collect — no timer.
- **«ابدأ هنا» has one source (LOAN-DELIVERY):** `loans/shared/loan-setup-hints.ts` `loanSetupHints()` builds the five
  lines (account, balance per C-3, funding type, center with a village, project) for the dashboard panel, the list banner
  and every loan picker's empty state (`app-loan-setup-hint`). A link only when the caller can act on its page (① needs
  Accounts.View AND Accounts.Manage). An empty loan picker shows its line, never the access message. Proof: `e2e/cloud/ld1.mjs`.
- **The real reads (R2W-FU)**: `data/finance/r2-baseline.ts` records that API master (f8110ac) serves every A-1 … A-6, I-1,
  I-5 read — all true, no fallback read left. A future missing read is a flag set from the route list of the API commit
  you run against, never a guess. The contracts: `/loans/pending` (null sections, `canApprove`), `/loans/collections`
  (**1-based** `page` — `PagingQuery` with `firstPage: 1`), the A-1 links on transaction rows, `POST /loans/opening` +
  `PUT /{id}/opening` (Loans.Setup — FinanceManager / Admin only), `/assets/purchase-candidates`, `/payroll/{id}/accounts`
  (Payroll.Post), the employee lookup with Assets.Manage (A-6), `openingLoans` in the two reports. A row the caller may
  not act on (`canApprove` false) reads «أنشأتها أنت — يعتمدها شخص آخر» with no buttons; the coverage wording is always the
  server's `sentence`.
- **Labels**: the rev. 2 enums in `util/enum-labels.ts` are copied from `FinanceEnumLabels.cs`; since R2-FIX-2 the API
  also holds `loanInstallmentState`, `loanPaymentCheck`, `borrowerStatus.NoFunding`, `payrollDocumentKind`
  (`FinanceEnumLabels.Code`) — the both-repos rule applies to them. Pills are local (`STATUS_MAP` stays untouched).
- **One collection form** (`loans/collect-dialog`), **one entry form** (`entries/entry-form-drawer`), the settles mode of
  the income / expense drawer (`?settles=`) — never a second copy. The loan / entry / asset / payroll way-out texts live
  beside their screens (`*-errors.ts`).
- **Proofs never complete a delete** (BR-007): the asset «حذف» and «إلغاء آخر تشغيل» are proved by their refusal or by
  the confirm then «رجوع»; payroll proofs use a far-future year (2097+).


## Code-review fixes (CR-WEB, `docs/CODE-REVIEW-2026-10.md` §1–3 — rules that stay)

- **One session across tabs.** ~~`storage` on `ams.auth.tokens`~~ - history since SEC-3 (below): no token is in storage;
  the tabs share the session on the `ams.auth` BroadcastChannel. `RefreshCoordinator` still rotates under one cross-tab
  lock (`navigator.locks` `ams.auth.refresh`, else the localStorage lease `ams.auth.refresh.lease`, 10 s) and uses a token
  another tab already rotated. Never call `/api/auth/refresh` anywhere else. A tab freezes and reloads when another tab
  signs out or signs in as a different employee.
- **Only the refresh's own failure signs out**; a retried request's 4xx/5xx reaches its caller. The 503 retry is
  GET/HEAD only — never resend a write.
- **Session state resets through `invalidateAll()`.** A root store outside `data/reference` that holds one user's data
  registers its `reset()` with `core/auth/session-resets.ts`; caches drop a load that started before a reset
  (generation number).
- **A screen that needs every row pages through** — `util/page-through.ts` with the endpoint's own base (stock and meal
  batches 0-based, `/finance/approvals` 1-based), 200 a page, 100 pages max; stock through `StockApiService.listAll()`.
  Never read "page 0 of 200" and treat it as the whole list.
- **Money inputs use `isMoney()` (`util/money.ts`)**, never `Math.round(x*100) !== x*100`.
- **Overlays**: a drawer / dialog is `role="dialog" aria-modal="true"` named by `aria-labelledby`, traps focus
  (`CdkTrapFocus` from `@angular/cdk` ~22.1 — keep the cdk minor equal to `@angular/core`'s) and returns it to the opener.
  Anything that closes on Escape registers with `ui/overlay/overlay-stack.ts` (`useOverlay`); a `document:` Escape
  handler acts only when `isTop()`; an element-level Escape calls `stopPropagation()`.
- **Clickable table rows are keyboard rows**: `ams-table` / `ams-paged-table` rows take Tab + Enter; a table with no
  `(rowClicked)` passes `[interactiveRows]="false"`.
- **Query strings**: Angular 22's `HttpParams` already sends `+` as `%2B` (WEB-4 was disputed); a value interpolated into
  a URL template must be a GUID or a number — free text goes in `params`.
- **Proofs**: `e2e/cloud/cr1.mjs` (RETIRED by SEC-3) … `cr4.mjs` (+ `crlib.mjs`: psql through the `ams-modular-postgres` container on
  Windows, `psql -p 5544` elsewhere).

## FR-017 extra materials (KXW-0…KXW-5, `docs/KITCHEN-EXTRAS-WEB-PLAN.md` + its exec-plan review W1–W13 and K1–K10)

- **One tab, one form, one drawer.** «المواد الإضافية» is `kprod`'s `extras` tab with **scope null** (no header kitchen —
  the FinanceManager approves org-wide). `extras/form/kit-extra-form` is the only request form (hosted stacked by the order
  and plan drawers, and by the tab's `?new=1&order=|plan=`); `extras/drawer/kit-extra-drawer` the only detail
  (`?open=`, `/kitchen/extras/:id`, the sections' KXR links, Home, search); `extras/shared/extras-section` the only
  «مواد إضافية» table. Never a second copy.
- **Gates are permission AND state (W7, `extraActions`):** approve/reject = `Extras.Approve` + pending + `canApprove`
  («طلبتها أنت — يعتمدها شخص آخر» otherwise); cancel = `Extras.Cancel` + pending|approved; reduce = `Extras.Cancel` +
  approved + the order open. The create button uses `KitchenWriteGate.canCreateFor(<the document's kitchen>)` — never the
  header kitchen in a drawer (K1).
- **«تحتاج إجراء» is the server's `status=needsAction`** (= `badge.needsAction`); Home shows only `canApprove === true`
  rows and counts `badge.pendingApproval` (W4). Both badge keys come from one `/badge` read.
- **Money only when the API sends it** (`hasMoney`, 0 included); a missing cost-split field is 0 (`costSplit`).
- **Reduce (W10/K2):** the client range is `reduceMinimum` … quantity − step, checked before any request; a 409's own
  `detail` is shown as is — parsing numbers out of it is only a fallback.
- **The «إضافي» pill has one text:** `util/extra-purpose.ts` `extraPurposeText` (Inventory and Kitchen request screens).
- **API follow-ups:** a generic `args` extension on ProblemDetails (K2); the extras history note `created` is stored as a
  key (mapped locally to «أُنشئ الطلب»); Inventory has no by-id kitchen-request read (the issue drawer reads the open
  list).
- **The web PR stays a draft until API PR #28 merges**; then move `data/kitchen/kx-baseline.ts` to the merge commit and
  re-run the KXW-0 route proof (W12/K6).

## BS (web) — beneficiary and sponsorship changes (`ben-sponsor-changes-web`, BS-W0 … BS-W6)

The contract is API `ben-sponsor-changes` (PR #30) @ `7f2cadd`, recorded in `data/reference/bs-baseline.ts` (routes, the
removed routes, catalog 201). Coupled release: this web merges and deploys **together with API PR #30**
(`deploy/BS-RELEASE-CHECKLIST.md`).

- **One date formatter, one date field.**
  - **The formatter is `util/date.ts`:**
    - `formatDateOnly` gives dd/mm/yyyy and `formatInstantCairo` dd/mm/yyyy HH:mm Cairo, both bidi-isolated;
    - `formatMonth` gives «أكتوبر 2026», from the one `MONTHS_AR`;
    - Latin digits only;
    - `core/date/date.ts` re-exports it.
  - **Templates** use `<ams-date [value] [time]>`.
  - **A date or month input is `ams-field kind="date" | "month"`:** a masked `dir="ltr"` text field with a calendar
    dialog, ISO in and out, bounded by `minDate` / `maxDate`. Never a native date input.
    - **The box is the global `.ams-field`** (`src/styles/_field.scss`), never a component-scoped rule:
      `ams-date-input` renders its own `<input class="ams-field">`, which a rule in `field.scss` can't reach (DF-W1).
    - **One calendar grid, `ui/field/calendar.ts` (`ams-calendar`):** Saturday first; the title climbs day → month →
      year; `startView="year"` opens an empty birth date on the years.
    - **A من/إلى filter pair is ONE `ams-date-range`** (`[(from)]`, `[(to)]`): two date boxes, one range calendar with
      the shortcuts (`util/date` `datePresetRange`). Report registries keep two date filters; `util/date-filters`
      `dateRangeRoles` pairs adjacent `from`/`to` or `fromDate`/`toDate` at render time. A start/end pair with its own
      rules (a season, a leave, a loan) stays two `ams-field`s.
  - **`scripts/date-gate.sh` (CI) fails on:** `| date`, a native date type, `toLocale*`, `Intl` outside `util/date`, a raw
    `…Date / …On / …At…` interpolation or cell return, and an Arabic-Indic digit.
- **No English names.** No `nameEn` / `fullNameEn` / `firstNameEn` / `lastNameEn` / `labelEn` in models, bodies or forms;
  `scripts/nameen-gate.sh` (CI) fails on any.
- **Needs are gone** (BS-A1). The `/beneficiaries/needs` redirect is kept, landing on the list. A distribution confirm
  sends no body.
- **Beneficiary case types and priority:**
  - `caseTypes[]` (1..10, chosen with `ui/check-list`) and an optional `priority` (`priorityVariant(colorToken)` gives the
    pill; an unknown token is neutral);
  - an inactive case type or priority the beneficiary already holds stays selectable on edit; a new pick is active only;
  - priorities are deactivated, never deleted.
- **Attachments** (`features/beneficiaries/attachments`):
  - thumbnails are authenticated blobs, fetched only on screen (`appInView`) and at most 4 in flight (`FetchQueue`);
  - `BlobUrlCache` revokes every object URL on eviction, on a reload that dropped the row, and on destroy;
  - **BS-W7 (C-1):** the cache is sized `ATTACHMENT_LIMIT` (one beneficiary never evicts its own thumbnails), and an
    eviction only drops the URL — it never re-requests; a thumbnail back on screen is asked for by `onInView`;
  - **BS-W7 (C-2):** a failed thumbnail is a «تعذّر التحميل» tile, still clickable, never retried from the queue; the
    lightbox retries and shows the API's text (`core/http/blob-error.ts` `withParsedBlobError`: a `blob` request's
    ProblemDetails arrives as a Blob); a list reload clears the failures, one fresh try per reload (N2);
  - one upload at a time, checked client-side (9 extensions, 10 MB) before any request;
  - every refusal shows the server's Arabic `detail`.
- **The two BR-007 exceptions, and only these:**
  - removing a beneficiary attachment;
  - deleting an INACTIVE, unlinked beneficiary (`Inventory.Beneficiaries.Delete`, Admin).

  Both go through `ui/confirm-dialog` (`ams-confirm-dialog`). A refused delete shows the server's sentence and its
  `usages` («كفالات: 2 (منها 1 ملغاة)»).
- **Sponsorships:**
  - a new sponsorship has no end date (open-ended); Amend can make one open-ended, never the reverse;
  - a payment has no ceiling — the API allocates it FIFO and then ahead;
  - a coming month paid in part is «مدفوع جزئيًا مقدمًا» (`partAdvance`, accent; BS-W7 C-3) — web-only, the API has no
    month-status label;
  - **month statuses come from the API's own fields only** (`sponsorship-view.ts` `monthStatus`: `state`, the amounts,
    `isOverdue`, `periodStart` vs today) — lateness is never computed in the web;
  - sponsor settings are the grace only;
  - **the two «مدفوع مقدمًا» figures are different** (N2): the detail's `totals.advance` covers one sponsorship, whatever
    its status; the dashboard / R-S2 sponsor row's `advance` covers Active sponsorships only. Never sum one into the
    other.
- **«لوحة الكفالات»** is the first tab of «الكفالات». A link that opens a sponsorship by `?open=` names
  `tab=sponsorships`. A tab-less `?open=` / `?new=` (an older link) still lands there through the page's `drawerTab`
  (`ia.ts`, read by `resolveTab`). Every figure is the API's. The dashboard's fund filter follows the header fund until
  the user picks a fund in the filter (BS-W7 C-4, `pickFund`, the select's own `valueChange` only). The table lists the first 20 owing sponsors with no footer; «عرض الكل»
  opens R-S2.
- **The reports hub:**
  - a paged report declares `pageParam`: `DEFAULT_PAGING` `{1, 'size'}`, or `SPONSOR_REPORT_PAGING` `{0, 'pageSize'}`
    for R-S2 / R-S3 / R-S4, whose total is read from `X-Total-Count`;
  - every filter is read from, and written to, the query string, so a link can open a report pre-filled.
- **Phone links:** `util/phone.ts` `telHref` / `waHref` normalise strictly (Egyptian mobiles for WhatsApp) or return null,
  and the screen then shows «—».
- **Proofs:** `e2e/cloud/bsw0.mjs` … `bsw5b.mjs`. The sweep helpers skip a text node that contains `KPROOF` (named
  stored data). `e2e/cloud/login.mjs` `launch()` sets a UTF-8 locale, without which Chromium saves an Arabic download
  name as «download».

## UIA-W — pager, sidebar, Reports (`docs/UIA-W-PLAN-REVISED.md` v2; plan `docs/UI-REDESIGN-A-PLAN.md`)

- **One pager: `ui/pager` (`ams-pager`)**, 1-based, also inside `ams-paged-table`. No list draws its own «السابق / التالي»
  and no `.pagination` / `.pager` / `.page-btn` class exists anywhere outside it. It hides while every row fits the smallest size
  (20); its breakpoints are the three mixins only (`bp-tablet` hides «اذهب إلى», `bp-phone` takes two rows).
- **Page and size live in the URL** (`page`, `pageSize`, dropped at their defaults) through
  `core/paging/paging-query.ts` `PagingQuery`: `reset` names the filters (a change goes back to page 1), `ready` holds
  that back while a header scope is still loading, `total` brings a page past the end back to the last page,
  `firstPage` is the wire base (the 1-based → 0-based step happens in `params()`, never in a component).
- **A list the API answers whole** (suppliers, production orders, purchase orders) pages on the client with
  `core/paging/client-page.ts` after its search and filters — server paging later. The beneficiaries list pages on the
  server since RD2/FAM-W1 (`GET /api/families`, 0-based, `X-Total-Count`); products, receipts and returns are V3 items
  and documents (server-paged).
- **The sidebar has one rail look, `@mixin rail-look` (`layout/shell/app-sidebar.scss`), under two triggers:** the user's
  collapse (`ams.sidebar.collapsed`, the `app-sidebar--rail` host class, ≥ 901px only) and the forced 901–1199px range.
  `matchMedia` decides behaviour (flyout vs. accordion), never a style. The collapse button shows only ≥ 1200px.
- **In the rail a module opens a flyout menu** (`role="menu"`, outside `.sb__scroll`, `position: fixed`, clamped to the
  viewport; hover 120 ms / focus / Enter / Space; Escape through `useOverlay` returns focus to the module button). Its items
  are `data-flyout-nav-id`, pins `data-pin-nav-id`: **`data-nav-id` / `data-mod-id` / `data-group-id` stay on exactly one
  element each** (`[hidden]`, never `@if`), so `collectNav` works in both states.
- **No nav control carries an `aria-label`** (only the `nav` and sign-out): a hidden label is `.sr-only` text, because
  Playwright's `getByLabel('الموظف')` matches `aria-label`s by substring and would find «تثبيت الموظفون».
- **Pins** (≤ 5, «المثبّتة», expanded list only): `ams.sidebar.pins.<employeeId>`, no id → nothing stored; a pin to a page
  the role can't open is dropped on read and the stored list rewritten. All storage goes through `util/safe-storage.ts`.
- **No two pages in one module share an icon** (`ia.spec.ts`; the module's own icon and `dashboard` exempt).
- **Reports: `/reports` with no `r` is the catalog** (`layout/hub/report-catalog`, its own chunk; search folded by
  `util/arabic-normalize.ts`, module chips in `?m=`, no favourites or recents); **with `r` the report is full width in
  `ui/report-shell` (`ams-report-shell`)** — one `h1` (the hub's, `sr-only` there), the title an `h2`, the breadcrumb
  back. Settings keeps the side list (`IaPage.layout: 'side'` vs `'catalog'`).
- **One report shell, three adapters.** Each module's screen only maps its registry to `ReportViewModel`
  (`ui/report-shell/report-view-model.ts`, types only — `ui` can't import `core`) and keeps its own fetch and CSV loop.
  Never a second filter bar, pager, table or header in a report screen.
- **Report filters live in the URL as `f.<param>`** (`core/report/report-query.ts` `ReportQuery`): an edit stays pending
  («تغييرات غير مطبّقة») until «تطبيق», which writes every filter and goes back to page 1; a chip's ✕ applies at once;
  nothing is fetched while a required filter is empty («اختر … لعرض التقرير.»). Finance's old bare names (`fundId`,
  `from`, …) are mapped once with `replaceUrl` [V8]. A required select opens on «اختر …», never on its first option.
- **`requires` is a static registry field** [W5] (the catalog's «يحتاج اختيار» reads it with no screen loaded); each
  registry's spec checks it equals the filters marked required.
- **Report tables are `ams-table`s in `ams-table-group`** (titles, a `footer` row — kept under an empty table too,
  `customizable` off for several tables). Metrics come only from the API's totals, never a sum of one page's rows.
- **Printing a report is `ams-print-page` + the one `styles/_print.scss`**: title, the applied filters and «طُبع في» on
  paper; a paged report prints its current page with «صفحة x من y». `ams-table`'s card mode is `screen` only, so paper
  keeps the table. R1 / plan / R2 prints are unchanged (pixel-compared).

## FC (web) — families case study, needs, export (`claude/zen-tesla-fhzde4`, W1 … W4, Z)

The contract is API PR #36; `data/reference/fc-baseline.ts` records its routes and catalog **204** (+ `Inventory.Beneficiaries.Export`).
Two coupled releases (API `docs/FAMILY-RELEASE-RUNBOOK.md`): RELEASE 1 = API `809361e` + web `f246246` (the rename),
RELEASE 2 = the PR heads.

- **Naming:** every route, body key and label is the families naming (`/families`, `familyId` = the family,
  `beneficiaryId` = a person); internal folders keep the FAM-era `beneficiaries` names (D-7). Old links redirect.
- **One component each:** the address block (`case-data/address-block.ts`, registration and edit), the need drawer
  (`needs/need-drawer.ts`: add / edit / status / document), the export menu (`export/family-export.ts`, family page +
  list). Never a second copy.
- **Health (F4) on screen:** the server drops sensitive data without `Members.Health`; the web never asks for it (no
  sensitive filter, section 5 offered only with Health) and shows the server's «بيانات صحية مخفية» as is.
- **ERD rule 6:** a Deceased / Left person's money line is struck through «لا تُحتسب» — the stored totals already leave it out.
- **«قائمة الانتظار»** is a tab of «الأسر والمستفيدون» with the bell badge `waiting` (never a new top-level route).
- **`ui/menu-button` command items:** `path: null` → a button emitting `selected(id)`.
- **Export format names are Arabic** («بي دي إف», «وورد»); a PDF proof normalises `pdftotext`'s split lam-alef («اال»).
- **Proofs:** `e2e/cloud/fcw0` … `fcw2`, `exw1`, `fcz` (the plan §9 dry run; screenshots in the API's `docs/proof-shots/Z-*`).
- **FC-FIX-1 (the review's web fixes):**
  - (amended by FC-FIX-2) a need line is added «مفتوح» or «انتظار (غير متاح حاليًا)» — Waiting shows the waiting prompt
    and sends its two marks in the same request; Cancelled / Fulfilled on add stay refused (API `NeedLine.MustStartOpen`);
  - the money card's «الإجمالي» and the live total leave out «لا تُحتسب» lines, so they equal the stored net;
  - the money and needs tabs drop an open edit / drawer when the family changes (defensive: an in-app navigation did not
    reproduce the review's scenario);
  - the need picker excludes an unknown age when the root has a minimum («تاريخ الميلاد غير مسجل», as the API does); the
    «+ بند» shortcut picks a single item once the tree loads;
  - `ams-file-drop` emits `cleared` when it rejects a replacement, so the host never uploads the earlier file;
  - «حذف» on a need line only while it is Open; the export menu ignores clicks while a file is being prepared;
  - «غير نشطة» in the families list asks for inactive rows; the waiting list debounces its search (300 ms), shows an error
    state and «لا نتائج للبحث.».
- **FC-FIX-2 (the final requirements review):**
  - the family status pill is the four-state status everywhere (`family/family-status.ts`), never `isActive`;
  - a closed line's edit locks every field but «ملاحظات»; «+ بند» on a need fixes its root and person;
  - «الدخل الشهري» is read-only once income lines exist (the API keeps it equal to the lines' total);
  - the needs tab shows «n احتياج طبي مخفي» to a reader without Health (counts only, D-9);
  - tabs reset only when the family id changes, never on a reload after a save; resource reads go through `hasValue()`;
  - the families list exposes the API's centre / village / no-address / income ranges / need category / marriage filters
    and the net-income and open-needs-cost sorts.
  - «قائمة الانتظار» has a «الأولوية» column: the family's priority pill, or a line's own «عاجل» / «عادي» (API `priority`,
    `linePriority`, FC-FIX-2d).
- **DR-W — the API's `Domain.*` codes (API `## DR`):** since every API domain returns `Result`, an argument that slips past
  a validator is a 400 whose `title` is one of six shared codes (`Domain.NameRequired`, `IdRequired`, `NumberRequired`,
  `ValueRequired`, `ValueOutOfRange`, `ValueInvalid`), with an Arabic `detail` and no `errors` member. They are shown
  through the server's `detail`, like every module code: never add them to `ar.json`, and a new error helper must fall back
  to `ErrorDisplayService.messageFor` (a form must not rely on `fieldError` alone). Proofs: `error-display.service.spec.ts`,
  `e2e/cloud/drw.mjs`.

## INV2 (web) — stock entries and stock counts (`claude/festive-mayer-tn3amq`, S7 … S8)

> **History since INV3 (web, below):** the API V3 replaced this model; read it as the record of the INV2 era.

The contract is API PR #41 (catalog **188**). **Release API and web together; never merge one alone** (API
`docs/INV2-RELEASE-RUNBOOK.md`).

- **One movement screen set, one count screen set.**
  - «حركات المخزون» (`features/inventory/stock-entries`: list, full-page form, view; kitchen returns waiting list) covers
    every receipt, issue and transfer.
  - «الجرد» (`features/inventory/stock-counts`: list, page) covers counts and opening balances.
  - The old document screens are gone. Their URLs live only as redirects (`core/router/legacy-map.ts`); an old
    `?open=<id>` lands on the same record, because migrated documents keep their id.
- **Every other screen links into these.** Use the form's query prefills (`purchaseOrderId`, `kitchenRequestId`,
  `sourceEntryId`, `familyId`, `supplierId`, `warehouseId`, `type`, `purpose`) — never a second form.
- **Buttons come from `allowedActions`.**
  - A proof attachment is added or removed only while Draft.
  - A family history row links to an entry only when its warehouse is in the reader's scope (`by-family` is org-wide;
    the view is scoped).
- **Count errors never show ids.** `StockCount.DuplicateLine` / `StockChangedSinceCount` are turned into a sentence with
  the product's name (`countProblemMessage`, reading `args`).
  - An untracked opening row takes value and supplier only.
  - «صافي الفرق» is the signed sum everywhere.
- **Badges.** `dEnt` = Draft entries minus Draft KitchenReturn (those are `pendKrr`); `dCnt` = Draft counts.
- **ReferenceStore loads warehouses with `kind=All`**, so kitchen stores have names. Main-warehouse pickers (reports,
  `activeWarehouses`) still leave kitchen stores out.
- **Proofs:** the S7/S8 walkthroughs in `docs/inv2-shots/`; the old e2e scripts are ported (`// INV2-S8:`).

## CAT (web) — category tree and units

> **History since INV3 (web, below):** the API V3 replaced this model; read it as the record of the INV2 era.

Contract: API `## CAT`. **Release API and web together.**

- **«الأصناف» = three tabs:** products, `categories` (the tree), `units`. An old tab id maps through `IaPage.tabAliases`
  (`categories-units` → `categories`); use it for any tab that is split or renamed.
- **Tree rules live in `util/category-tree.ts`** (`CATEGORY_MAX_DEPTH` = 5, `categoryRows`, `parentChoices`). The server
  checks again; the screen only never offers a parent the server would refuse.
- **Every category picker uses `ReferenceStore.categoryOptions()` (full paths) and every category cell
  `categoryPath(id)`** — never the bare name, two sub-categories may share one.
- **One unit form: `features/inventory/units/unit-create-dialog`** (the units tab and «+ وحدة جديدة» in the product forms).
  ~~The unit is chosen on the product~~ - history since UOM: each movement line chooses its unit (see `## UOM (web)`); a category has none.
- **A category filter carries «يشمل التصنيفات الفرعية»** (on by default, `includeSubcategories`); in the report registry
  add `SUBCATEGORIES_FILTER` after a `categoryId` filter. `defaultOn` checkboxes send `false` explicitly.
- **One product form (CAT-2): `features/inventory/products/product-create-dialog`** — the products tab and a stock entry
  line's «+ صنف جديد» (`EntryProductPicker` `allowCreate`, needs `Inventory.Products.Create`). Never a second create form.
- **`ams-entity-picker`'s list is `position: fixed`** (CAT-2), placed by the component and re-placed on scroll / resize, so
  no scrolling ancestor cuts it. A create row is `createLabel` + `createRequested`; the caller opens its own form.
- **Proof:** `e2e/cloud/cat.mjs` (needs `AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium` in this container).

## UOM (web) — the unit on each movement line

> **History since INV3 (web, below):** the API V3 replaced this model; read it as the record of the INV2 era.

Contract: API `## UOM`. **Release API and web together.**

- **The item form has no unit.** «صنف جديد» asks for the name, category, shelf life and description only. The drawer edits
  the optional «الوحدة الافتراضية (للمطبخ وأوامر الشراء)»; the first receipt sets it when empty.
- **Each stock entry line chooses its unit** (`stock-entry-form-page`, `unitOptions`):
  - **receipt:** every active unit, plus «+ وحدة جديدة» for `Units.Create`;
  - **issue / transfer:** the units the item has stock in at the source, labelled «متاح n»;
  - **family return:** the linked issue's units.

  Choosing an item gives its default unit. A line prefilled from a PO, a kitchen request or an issue keeps its unit
  (locked). The quantity step, the preview (`unitOfMeasureId`), the batch options and the body all use the line's unit.
  «الإجمالي» is shown per unit when lines differ.
- **A locked PO / kitchen-request line with no known unit id sends no unit** (a kitchen role's product lookup has the default
  unit's name, not its id): the API uses the item's default. It shows that name and follows its fraction rule.
- **Only a caller with `Inventory.StockEntries.View` loads the source's stock rows** for a line's unit choices; a kitchen-side
  caller is offered the active units instead (zero 403).
- **Count rows are per (item, batch, unit):**
  - an added row picks a unit;
  - the same item can be added again in another unit (`addRowBlock(..., unitId)`).
- **A row shows its own unit, never the item's:** entry view, stock list, batches, the inventory reports' «الوحدة»
  column (`unitName` in the report registry).
- `ReferenceStore.units()` loads for `Units.View`, `StockEntries.View`, `StockCounts.View` or `Kitchen.Store.View`.
  `ReferenceProduct.unitOfMeasureId` is the default unit.
- **Proof:** `e2e/cloud/uom.mjs`. `cat.mjs` creates its unit from the entry line; `inv2-z.mjs`'s `pick` skips the
  «+ صنف جديد» row.

## FW (web) — every create opens a floating window

Owner request (2026-11-11): a «جديد» opens a small window with the required fields only; «المزيد من التفاصيل» shows
the rest. Proof: `e2e/cloud/fw.mjs [inventory|kitchen|people|finance|hr]`.

- **One component: `ui/quick-create` (`ams-quick-create`)**, built on `ams-dialog` (focus trap, Escape, «تجاهل التغييرات؟»,
  phone bottom sheet). The default slot holds the required fields; `[qcDetails]` holds the rest, shown once
  «المزيد من التفاصيل» grows the window (`sm` → `md`). Each opening starts quick; growing moves focus into the new fields.
- **Short forms (pattern A):** the list keeps its model, check and save. The window calls the save on `(saved)`, and the
  save closes it, so a failed save keeps it open.
  - A form that serves create AND edit passes `[startDetailed]` = edit mode, so editing shows every field. It is applied
    each time the window opens; never bind `[detailed]` for this (the closed-window reset would wipe it).
  - A shared form component that grows itself takes a `compact` input (`transaction-form`, `employee-create-form`,
    `leave-request-form`; the last two also `embedded`, so the window owns the buttons).
  - `showMore=false` when nothing is optional.
- **Big forms (pattern B):** a small window (`saveLabel="متابعة"`) asks the main choices, then opens the existing page,
  wizard or drawer already filled. The window never saves; the full form stays the only place that does.
  - The stock entry page takes its query prefills.
  - The meal-production request drawer takes a `preset` input. The stock count's create is the window itself, over its
    page.
- **Not converted, by decision:**
  - an always-visible inline add row holding only its required fields (centres / villages / projects, asset categories);
  - the extra-material form (it opens from its order with the meal fixed, every field is required, and its approval
    preview is part of the decision);
  - the guided forms whose first step is already the main choice (family registration's governorate, the lending
    wizard's household search, the loan wizard's national ID and lookup, the sponsorship wizard's sponsor + household,
    the asset wizard's source, the settlement entry's «هل تحركت فلوس؟»): a window there would ask the same thing twice.
    The loan wizard also keeps its own «ابدأ هنا» setup hints, which a window in front would hide.
- **A link with context skips the window** (stock entries): a `?new=1` that already carries a family, kitchen, request,
  entry, purchase order or warehouse opens the full form directly.

## RVF (web) — fixes from the Beneficiaries / Sponsorships / Inventory review

Contract: API `## RVF` (`claude/festive-mayer-tn3amq`, stacked on API PR #44). **Release API and web together.**

- **Every resource goes through `util/safe-resource.ts`** (`safeHttpResource`, `safeRxResource`, `safeResource`): Angular's
  `resource.value()` throws in the error state and broke whole pages on one failed read; the wrappers return `undefined`
  there and keep `error()` / `status()`. `scripts/resource-gate.sh` (CI) fails on a direct `httpResource(` / `rxResource(` /
  `resource(`. A tab still shows its own error line with «إعادة المحاولة» - `undefined` is not an error state.
- **Ledger and report labels:** one `stockTransactionType` table in `util/enum-labels.ts` (11 values, lending types
  included) for the ledger, the stock-entry rules and the reports. The both-repos rule applies.
- **Names never ids in reports:** the registry's name helpers return «—»; the reports page resolves the ids it renders.
- **Narrow reference invalidation:** a unit / category / product save calls `invalidateUnits` / `invalidateCategories` /
  `invalidateProducts`, never `invalidateAll()` (that is for sign-out).
- **List state survives a detail visit:** `util/list-state.ts` `keepListState(key, signals)` (sessionStorage) on the
  families, sponsors and waiting lists. A new list with filters worth keeping uses it.
- **The sponsor page opens for `Suppliers.View` OR `Finance.Sponsorships.View`**; the sponsorships list passes the header
  fund (`fundIdParam()`).
- **Stock entry lines:** on a PO-linked or Kitchen / KitchenReturn entry a hand-added line is locked to the item's default
  unit (the API accepts no other); fraction rule and totals are per line unit; delete / submit follow `allowedActions`; a
  family return never targets a kitchen store.
- **Sponsor arrears** («متأخرات من شهور سابقة») and the reversal warning (credits a sponsor-payment reversal will cancel)
  come from the API's fields only.
- **RVF-LOW (the lows RVF left open):**
  - **A radiogroup is one tab stop:** `ui/roving/roving-radio.ts` (`amsRovingRadio` on the `role="radiogroup"` element) -
    the checked radio holds `tabindex="0"`, the arrows (RTL, as `ui/tabs`) and Home / End move and select. Every
    radiogroup carries it (`ui/segmented` included); a new one does too.
  - **A page with two paged lists names its params:** `PagingQuery`'s `pageParam` / `sizeParam` (the sponsorship
    dashboard: `dPage`, `wPage`), so neither collides with a tab's own `page`.
  - **A load that can be overtaken (a view reused for another id) takes a sequence number** and drops a stale answer
    (`stock-entry-view-page`, like `lendings-tab`); a page reused for another record resets its own state on the id change
    (`sponsor-profile-page`).
  - **A preset that opens a dialog is dropped from the URL once used** (`openOnNewParam`, the lending wizard's household
    presets); a create form's prefills stay until save.
  - **A dialog that reads data says when the read fails** (an error line + «إعادة المحاولة») and doesn't save on unread
    data (`sponsor-payment-dialog`).

## INV3 (web) — items, five documents, balances and ledger (`inv-v3`, W0 … W7)

The contract is API `inv-v3` (`## INV3`, catalog **195**), recorded in `data/inventory/inv3-baseline.ts`. **Release API V3
and web V3 together, and only after the kitchen plan (C3/C7).** Plan: the approved INV3-W plan with WC1–WC12; run state
`docs/INV3-WEB-RUN-STATE.md`; proofs PROGRESS `## INV3-W*`.

- **IA:** «لوحة المخزون», «المستندات» (`/inventory/documents`, tabs all/ob/pr/si/st/sa), «الأرصدة والحركة»
  (`/inventory/stock`, tabs `balance`/`ledger` = the stock-balance and stock-ledger reports embedded with
  `ams-report-shell [embedded]`, one registry definition), «الأصناف» (`/inventory/items`, tabs items/attributes/groups/uoms),
  «العُهد». Every INV2 URL redirects to a V3 list (`legacy-map.ts`, WD4) — old record ids are gone.
- **One document page for the five types** (`/inventory/documents/:id`, `?type=` for new). Buttons come only from
  `allowedActions`. Every write sends `If-Match` (AF-8); a 409 `Doc.Stale` reloads with «تم تعديل المستند من مستخدم آخر —
  أُعيد التحميل». A 404 reads «المستند غير موجود أو خارج صلاحياتك».
- **Items:** a line picker offers stock items only (`kind=Stock`, never a template); names resolve through
  `ReferenceStore.resolveItems` (`?ids=`, AF-2). A line chooses a unit from `/items/{id}/uoms` (stock / item / global /
  reverse); the balance is always in the stock unit. 🔒 when `uomLocked` / `lendableLocked`.
- **No batches, no expiry, no contribution kinds** anywhere in Inventory (WD6). Kitchen's own `/api/kitchen` batch data is
  untouched.
- **Kitchen-deferred (WD3, `// INV3-KITCHEN-DEFERRED`):** SI to a kitchen is offered disabled with the API's text; the
  kitchen-stores tab and the PO kitchen view show «متاح بعد ربط المطبخ» and call no inventory route.
- **Reports:** exactly five V3 reports (0-based, ≤ 500 a page, `X-Total-Count`; CSV is the server's `?format=csv` behind
  `Reports.Export`). `ReportDef.alsoAllowed` admits the AF-7 reads (`Stock.View` → balance / low-stock,
  `Transactions.View` → ledger). Voucher words are `voucherType` in `util/enum-labels.ts` (twin of the API's `VoucherAr`).
- **Family «التوزيعات»** reads AF-4 (`/families/{id}/issues`, org-wide); a row links to the document only when it is in the
  reader's warehouse scope.
- **Lending:** register is an OB (AF-6, repeatable per item+warehouse); the item page's «العُهدة» section
  (`?section=lending`) replaced the product-lending-history report; the reconcile card (D18) needs
  `Stock.ViewAllWarehouses`.
- **Route gate:** `node scripts/inv3-route-gate.mjs` — no source file calls a removed inventory route (offenders: 0).
- **e2e:** every V3 script calls `e2e/cloud/inv3-seed.mjs` first; `chain.mjs`'s fixture is the API's V3 `lib.mjs`
  (`v3Document`). Kitchen-dependent flows stay deferred. Porting notes: `docs/INV3-E2E-PORT.md`.
- **KV2-RV (API's second review):** the item page says under «وحدة المخزون» that the unit also stays while a draft /
  in-transit document or an open PO names the item (API 409 `Item.UomOpenWork`); an adjustment's «تحميل الأصناف» keeps its
  dialog open on `Adjustment.TooManyItems` (more than 2,000 items - pick a group). A return's warehouses were already locked.
  Proof `e2e/cloud/kv2rv.mjs`.

## KV2 (web) — Kitchen V2 screens (`kitchen-v2`, KW0 … KWZ)

Plan: `docs/KITCHEN-V2-WEB-PLAN.md` (owner decision: the prototype's IA). Contract: API `kitchen-v2`, recorded in
`data/kitchen/kv2-baseline.ts` (catalog **213**). **Release with API `inv-v3` + `kitchen-v2` and web `inv-v3`, never alone.**

- **IA (KW0):** «لوحة المطبخ» `/kitchen`, «تخطيط الموسم» `/kitchen/planning`, «طلبات الإنتاج» `/kitchen/requests` (+ extras,
  scope null), «بنود الإنتاج» `/kitchen/lines` (+ runs), «التوريد والشراء» `/kitchen/supply`, «الوجبات الجاهزة والصرف»
  `/kitchen/meals`, «مواد المطبخ حسب البند» `/kitchen/store`, «الوجبات والوصفات» `/kitchen/masters`, setup, «سجل الحذف»
  `/kitchen/deletion-log`. Every old kitchen URL is a redirect in `legacy-map.ts`; an old order / plan / delivery id lands on
  its list (the records are gone). `/kitchen/requests` and `/kitchen/store` are reused paths with new meanings (spec
  `KV2` entries in `legacy-routes.spec.ts`).
- **Data layer:** one client per API endpoint file (`kitchen-masters-api`, `-planning-api`, `-production-api`,
  `-runs-api`, `-meals-out-api`, `-reports-api`, `-delete-api`); models are generated from API `Kitchen.Contracts` into
  `data/kitchen/models/kv2.model.ts` (`node scripts/kv2-gen-models.mjs <api>/src/Modules/Kitchen/Kitchen.Contracts`) -
  regenerate, never hand-edit. Kitchen lists are unpaged on the API (≤ 500): page on the client.
- **Gate:** `node scripts/kv2-route-gate.mjs` (CI) fails on any 410 kitchen route in `src/`.
- **Labels:** the KV2 words are `util/enum-labels.ts` `kitchen*` groups; line / plan words are twins of API
  `KitchenLabels.cs`. A pill is `features/kitchen/shared/kitchen-pill.ts` (`kitchenPill(kind, status)`).
- **Money:** every money field is null without `Kitchen.Costing.View` (extras also with `Extras.Approve`) - show «—», never 0.
- **Screens (KW1–KW8):** masters `features/kitchen/masters`, planning `planning`, requests + extras `requests`/`extras`, lines
  + line card + runs `lines`, supply `supply`, store `store`, meals out `meals-out`, dashboard / seasons / reports / deletion
  log. Detail pages read `paramMap 'id'` (routes in `app.pages.ts`). Every deletable record uses the one
  `features/kitchen/shared/kitchen-delete-dialog.ts` (preview → reason → cascade → token; `Delete.PlanChanged` reloads).
- **Kitchen POs for kitchen roles** read through their material requests (PO number / status on each request); the V3 PO list
  stays `Inventory.PurchaseOrders.View`. A kitchen stock issue stays refused by the API (supply is material requests).
- **Recipe units:** an item's units and the unit list are readable with `Kitchen.Meals.View` (API KW.5); the products lookup
  carries `stockUomId` / `isTemplate` (a template is never an ingredient).
- **Proofs:** `e2e/cloud/kw2.mjs` (every kitchen tab and detail page as Admin, KitchenManager, Cook, FinanceManager,
  InventoryManager, Storekeeper: no failed call, no GUID, no Latin, no placeholder; old URLs) and `e2e/cloud/kw2-flow.mjs`
  (quick-create a meal, confirm a run from the line card, deliver a distribution with a shortfall and a proof, delete a run
  through the dialog). The pre-KV2 kitchen proofs (`d6`, `kxw*`, `w3`, `w6`, `w7`) are marked RETIRED and exit at once.


## WT — the white ERP theme (2026-11-15)

- **White everywhere, from tokens only:** page, top bar, cards and sidebar are `#FFFFFF`; the active sidebar page is
  `--side-active-bg` / `--side-active-fg` with a teal edge bar (`inset -3px 0 0 var(--accent)`, RTL only). Change a
  colour in `_tokens.scss`, never in a component.
- **Tajawal's metrics are overridden** (`_fonts.scss`: `ascent-override: 77%; descent-override: 23%;
  line-gap-override: 0%`). That is what centres Arabic text vertically in every box - never "fix" a high label with
  padding; keep the overrides on any new Tajawal face.
- **`.ams-btn` centres its content.** A header whose host adds no gap uses `pagehead--spaced`. A money figure breaks only
  at the space before the currency (`overflow-wrap: break-word`, never `anywhere`).
- **Probes:** `e2e/cloud/wt.mjs` (no page wider than the screen, every button label centred; 35 pages × 4 widths,
  `--shots <dir>`) and `e2e/cloud/wt-ink.mjs` (pixel ink offset of button labels, fails over 1 px except icon buttons).

## J (web) — design J for Inventory and Kitchen (`design-j`)

Source: `design/j/` (the plan, the spec, 21 `.dc.html`, `j.css`). Contract: API `docs/J-WEB-CONTRACT.md` (catalog 213 unchanged).
Proof: `e2e/cloud/j.mjs` (5 roles × 4 widths); PROGRESS `## J`. Release with API `design-j`.

- **Compact density is opt-in by module:** the shell sets `data-density="compact"` on `#main` for Inventory and Kitchen pages
  only; `styles/_j.scss` changes sizes under it (component classes doubled to beat encapsulation). Never put a J size rule
  outside that attribute - other modules keep their sizes (R9).
- **Phone (≤ 760 px):** the bottom module bar (`app-shell__modbar`, global `styles/_shell.scss`) - one tab per module.
- **Setup codes are read-only and never sent** (warehouses, units, groups, attributes - server-generated). Order is changed
  only through `ams-order-cell` + the lookup's `PUT …/reorder` (`swapOrders` builds the two-row body); a 409 shows the
  server's text.
- **«إعداد المخزون» (`/inventory/setup`)** holds warehouses, groups, units, attributes and the inventory settings; the old
  Settings / items-tab URLs redirect (legacy-map).
- **A document row opens the floating record window**, never an inline panel; `?open=` opens it on load. Documents are
  «إرسال», never «اعتماد» (that word stays for a manager approval).
- **The lending action is not rendered** unless the item is lendable AND the caller holds `Inventory.Lending.Manage`; a
  locked flag is shown read-only with its reason.
- `ui/` components can't import `core` (boundaries): pass formatters in (`ams-stock-levels [format]`).

## INV3-UA (web) — unit attribute and lendable on create (`inv3-unit-attr`)

Contract: API `## INV3-UA` (`docs/INV3-UNIT-ATTRIBUTE-LENDABLE-PLAN.md`). Proof `e2e/cloud/ua.mjs`. Release with API `inv3-unit-attr`.

- **«سمة وحدة قياس»** in «السمات»: its values each pick a unit (the pick fills «القيمة»); the kind checkbox is disabled once the
  attribute has values. A refusal shows the server's text (no `ar.json` entries for the new codes).
- **«صنف جديد»** marks unit attributes «(وحدة قياس)»; the create rules live in `items/item-rules.ts` (`createItemProblem`,
  `hasUnitAttribute`, with specs): one unit attribute at most, loan days 1..3650, a lending item's stock unit takes no
  fractions. With a unit attribute the stock unit is only the template's default (the hint says so). «صنف إعارة» creates the
  item lendable in the same request; the item page toggle stays for later changes.
- **Never one quantity across units:** a balance row carries `stockUomNameAr`, and a template has one row per unit - the item
  list's cell lists them («10 كيس · 3 كرتونة», value summed), the item page shows «الوحدة» per row, `ams-stock-levels` names
  the unit and scales bars per unit, the stock-balance report has «الوحدة». Two rows may share an `id`: never key them by id
  alone.
- **A unit conversion is shown through `ui/conversion-pair` (`ams-conversion-pair`, design G):** «كل 1 [من] يساوي n [إلى]»,
  each unit name its own `bdi dir="rtl"` pill (a name with digits or Latin, «شوال - 50» / «KG 5», never mixes with the
  numbers), `[reverse]` adds «والعكس». The global conversions list is that sentence split into columns («من الوحدة | تساوي |
  إلى الوحدة | والعكس»), folded back into the sentence under a 760px card (container query). Never print «1 X = n Y» again.

## ITEM-ATTR (web) — attributes on any item, lendable on create (owner, 2026-11-18)

Contract: API `## ITEM-ATTR`. Release with the API change.

- **«صنف جديد» has no template choice and no attributes.** It keeps «صنف إعارة» with its loan days (the only place the
  lending flag is chosen); the item page has no lending switch (`item-lendable` exists in the create window only).
- **«السمات» on the item page** (plain items and items with variants): `POST/DELETE /items/{id}/attributes`, any time, stock
  on hand included. An attribute a variant uses (`inUse`) shows 🔒 and no «إزالة». The kind label `Template` reads «بمتغيرات»;
  such an item is stocked like any other (its «الوحدات» and «حد الطلب» sections show, document pickers list it).
- **Attributes, groups and units are «الأصناف» tabs** (`attributes`, `groups`, `uoms`); «إعداد المخزون» keeps warehouses and
  settings. The J5-era `/inventory/setup?tab=groups|uoms|attributes` links redirect to `/inventory/items?tab=…`.
- **Attachments follow the server's settings** (`Lending.PledgeRequired`, `Inventory.RequireDistributionProof`, now off by
  default); no screen forces one on its own.

## BEN-A (web) — design A for beneficiaries and sponsors, dialog style 2, fit-to-screen paging (owner, 2026-11-19)

- **Design A** on the families, sponsors and waiting lists: KPI tiles, one card holding the toolbar (search, «الفلاتر» with a
  count), status chips with counts, a fixed single-line table and the pager. The facets live in one `ams-dialog`
  («الفلاتر»); the RD2 left panel / filter bar / bottom sheet are gone from these lists (`rd2-r5`, `rd2-r6`, `rd2-z` retired).
- **Fit to screen:** `PagingQuery` `fit: () => number | null` + `ui/fit-rows` (`[amsFitRows] [rowHeight] [reserve]
  (fitRows)`). With no size in the URL the page size is the rows that fit the screen (no page scroll); the pager offers
  «ملء الشاشة (n)» beside 20 / 50 / 100, and a picked size is written to the URL and scrolls. A fitting list fetches only
  once `sizeReady()` (measured).
- **`ams-form-wizard` is dialog style 2:** a centred floating window (880px desktop, 720px tablet) with the steps as a
  horizontal bar; on a phone full screen, segmented progress, sticky «السابق» / «التالي». Every wizard gets it.

## LH (web) — the official letterhead (API `## LH`)

- **One source:** `data/reference/organization-letterhead.store.ts` reads `GET /api/organization/letterhead` once per session
  (logo as an authenticated blob → object URL, revoked on reload / sign-out). The print header (`ams-print-page`) gets it
  through `AMS_PRINT_LETTERHEAD` (`ui/print-page/print-letterhead.ts`, provided in `app.config.ts`) - `ui` never imports `data`.
- **The lines are built once, `util/letterhead.ts` `letterheadLines`**, the way the API builds them; Arabic-Indic digits only
  in «المشهرة برقم … لسنة …» (`arabicIndicDigits`, from code points - the date gate forbids the literal digits). The Latin
  side renders in `dir="ltr"`.
- **«بيانات الجمعية والترويسة»** is a Settings tab (`letterhead`, `Settings.View`; editing `Settings.Update`): the eight
  values, the logo (PNG / JPEG ≤ 1 MB, «العودة للشعار الافتراضي») and a live preview. After a save the store reloads.
- **WM:** the API's exports use the logo itself, faded, as the watermark (API `## LH` WM). The settings preview shows it
  (`data-testid="letterhead-watermark"`, tokens only); a new logo changes the watermark too.

## FIX (web) — the owner's fix plan (API `## FIX`)

- **`fOver` = `GET /api/finance/sponsorships/overdue-count`** (the finance dashboard tile's figure) - never re-sum
  `totals.overdueCount` of the sponsorship list (monthly sponsorships have no installments).
- **R-S2 / R-S4 rows carry `model`** (2 = monthly); show it through `enumLabel('sponsorshipModel', …)` (twin of the API's
  `FinanceEnumLabels`).
- **A role's permission save is confirmed** (added / removed / member count) - never save straight from the matrix.
- **Settings «سجل التغييرات» (`Identity.Audit.View`) and «سياسة كلمة المرور» (`Settings.View` / `Update`)** are Settings tabs
  in `ia.ts`. Audit entity words live in `util/audit-labels.ts`; an unknown entity reads «سجل <الوحدة>» with its stored name
  `dir="ltr"`. Field names and values in the audit detail are stored data, always `dir="ltr"`.
- **Catalog 198** (`permissions.ts`, `ia.spec.ts`).
- **Kitchen reports:** every row report exports the server CSV (`KitchenReportsApiService.csv`) with `Kitchen.Reports.Export`; a
  new report adds its API route and its registry entry (the spec lists the routes). The sponsor letter downloads from the API;
  the line card prints through `ams-print-page`.
- **«الموردون» is vendors only**; donors and sponsors are «الكفلاء والمتبرعون». Never list a donor on the suppliers page.
- **`/api/beneficiaries/*` is 410 on the API** - families are `/api/families` only.

## SEC-3 (web) — the session is a cookie and memory, never storage (API `## SEC-3`)

Owner decisions (2026-11-30): the refresh token in an HttpOnly cookie, the access token in memory, a session of one work
day. **Release with the API's SEC-3, never alone.** Proof `e2e/cloud/sec3w.mjs`; specs `token-store`, `refresh-coordinator`,
`auth.interceptor`, `idle.service`, `session-changed-notice`.

- **No token is ever written to localStorage or sessionStorage.** `TokenStore` holds `{accessToken, accessTokenExpiresAt,
  sessionExpiresAt, mustChangePassword}` in a signal; the old `ams.auth.tokens` key is deleted on start-up. The refresh
  token is the API's `ams_rt` cookie (HttpOnly, SameSite=Strict, Path `/api/auth`) - JavaScript never sees it.
- **Every `/api/auth/*` call is `withCredentials`** (the interceptor sets it); `/refresh` sends no body. The app
  initializer runs `RefreshCoordinator.restore()`, so a reload or a new tab gets its access token from the cookie.
- **Tabs talk on `ams.auth` (BroadcastChannel):** `tokens` (a sign-in or rotation - the same employee's tabs adopt it, a
  different employee freezes the tab), `signed-out` (freezes), `activity` (the idle clock). `TokenStore.generation` stops a
  refresh that finishes after a sign-out from bringing the session back.
- **Sign-out is `AuthService.logout()`** (`POST /api/auth/logout`, then a broadcast clear); `/revoke` is gone.
- **Idle (`IdleService`, started by the shell):** activity in any tab resets it; «هل ما زلت تعمل؟» at 28 minutes, sign-out at
  30 with «تم تسجيل خروجك لعدم النشاط…»; while active, the session is renewed once the token is 5 minutes old. The work-day
  end (`sessionExpiresAt`, or a refresh answered `Auth.SessionExpired`) signs out with «انتهت جلسة العمل…».
- **e2e scripts read the access token through `await window.__amsAccessToken()`** (`login.mjs` `trackAccessToken`, kept on
  the node side from the context's own login/refresh answers) - never from storage.

## K-R (web) — the kitchen redesign (API `### K-R0`)

Owner picks (2026-12-01): navigation B, dashboard B, lists A, record A, planning B, recipes A, action windows A, kitchen
store A, ready meals A, setup A. Branch `claude/project-thread-howtkm`; **release with the API's K-R0/K-R3, never alone.**
Proofs `e2e/cloud/kr4.mjs` (Admin / KitchenManager / Cook × 1440 / 1024 / 768 / 390, `--shots <dir>`), PROGRESS `## K-R`.

- **Six kitchen pages** in `ia.ts`: اليوم (`today` = the production board; KST removed «الطاقم»), التخطيط (the week grid first),
  الإنتاج, التوريد والمخزن, الوجبات والصرف, الإعداد والسجلات. Every old list URL is a redirect in `legacy-map.ts`; detail
  URLs are unchanged.
- **The board (`features/kitchen/board`)** reads `GET /api/kitchen/board` - four lanes, a card action that opens the line's
  record window with that action started (`production-line-page` `startAction`). Coverage is the server's figure (never
  recomputed). Every kitchen permission covers every kitchen (KST). The dashboard tiles sit under it, embedded.
- **Lists are design A** (`shared/kitchen-list-shell`): KPI tiles, one card with search, «الفلاتر» window, chips with the
  server's counts. The lines list pages on the server (`X-Total-Count`, `/production-lines/facets`) - no 500 cap.
- **No side panel in Kitchen:** a row opens its record in `shared/kitchen-record-window` (floating, «فتح كصفحة كاملة»); a line
  shows one main action + two, the rest under «المزيد», and its content in tabs.
- **Planning B:** the week grid (meal × day, produced / planned, colour by status) with a «قائمة» toggle.
- **Setup A:** kitchens are cards (`kitchens-list`), a card opens the kitchen window (no tabs since KST); «المواسم» / «المخزن» select the header kitchen and go to that tab.

## KD-N (web) — names instead of codes, a simpler production request (API `## KD-N`)

- **A line is shown by its name:** `data/kitchen/line-names.store.ts` `LineNamesStore` resolves line ids through
  `GET /production-lines/names` (chunks of 150) and `label(id, number)` gives the name, else the number, else «—». A screen
  that shows a line calls `resolve(ids)` for the rows it renders. A request shows its `nameAr`.
- **The request window has three tabs** («البنود», «المواد والشراء», «التكلفة والسجل») and a next-step banner; approval always
  raises the PO and its actions open in place (`core/kitchen/purchase-order-window.ts`, an InjectionToken - a feature never
  imports another feature).
- **Merged tabs are one tab with parts** (`shared/kitchen-parts-tab.ts`, `?part=`): lines + runs, material requests +
  transfers, returns + write-offs. The old tab ids live on as `IaPage.tabAliases`; the hub keeps the old id as `part`.
- **A scrolling table box is `position: relative`** - otherwise a `.sr-only` header label escapes it and widens the page in RTL.
- Proof: `e2e/cloud/kd-review.mjs` (4 roles × 4 widths).

## KST (web) — kitchen staff removed (API `### KST`)

Owner request (2026-12-03): every holder of a kitchen permission works in every kitchen. **Release with the API's KST, never alone.**

- Gone: the kitchen window's staff tab, the cards' «الطاقم» button, «لوحة طاقم المطبخ» (`ktoday`'s `staff` tab and
  `features/kitchen-staff-dashboard`), the employee profile's «المطابخ» card, the staff API calls and models.
- `Kitchen.Kitchens.AssignStaff` / `ViewAll` / `OperateAll` are removed from `permissions.ts` (catalog **194**). The old
  `/kitchen-staff`, `/kitchen/staff` and `/employees?tab=kitchen-staff` URLs land on `/kitchen`.
- `kv2-baseline.ts` lists the removed staff routes for `scripts/kv2-route-gate.mjs`. `KitchenStaff` stays in the audit and
  delete-dialog labels (history; the delete engine still removes those rows).

## KH (web) — the kitchen home, option ز (API `## KH`)

Owner pick (2026-12-03; plan https://claude.ai/artifact/59DJLqZqvurBzWLSgWCviX, Part B, B1–B9 at their defaults). Branch
`claude/project-thread-y8knh7`; **release with the API's KH (`GET /api/kitchen/home`, `/api/kitchen/decisions`), never alone.**
Proof `e2e/cloud/kh.mjs` (Admin / KitchenManager / Cook × 1440 / 1024 / 768 / 390, `--shots <dir>`).

- **`ktoday` has two tabs:** `home` «اللوحة» (`features/kitchen/home`, first) and `board` «اللوحة التشغيلية» (the production
  board); the old tab id `today` is an alias of `board`. The old embedded dashboard (`features/kitchen/dashboard`) is gone -
  its figures are the home's tiles.
- **One read each:** `data/kitchen/kitchen-home-api.ts` (home + decisions). Every figure is the server's; money is null
  without `Kitchen.Costing.View` and the money cards hide.
- **Charts are `ui/chart/*`** (bar pair, stacked bar, ring, line, split bar, trend; the flow strip is the existing `ui/flow-strip`) - pure SVG/CSS, tokens only,
  formatters passed in (`ui` can't import `core`). A new kitchen chart reuses them.
- **«بانتظار قرارك»:** each decision's action maps to a place that already does the work - a line action opens the line's
  record window with `startAction`, a PO action `PURCHASE_ORDER_WINDOW.open`, everything else a route or a copy; never a new
  form. «تأجيل للغد» hides a decision's `key` until tomorrow (`ams.kitchen.home.postponed.<employeeId>`, `util/safe-storage`);
  a changed key shows again.
- **Layout:** the plan's breakpoints map onto the three mixins - `bp-tablet` puts the decisions on top in one column,
  `bp-narrow` two tiles / one chart a row and three decisions until «عرض الباقي», `bp-phone` the date full width.
- **The greeting's hour is Cairo's** through `util/date` `cairoHour()` (the date gate keeps `Intl` there).

## MSP (web) — meals to sponsors, no «الطريقة», no planning (API `## MSP`)

- A meal distribution in Sponsor mode picks a donor per line (supplier lookup, donors only); the recipient text says «كفيل: …».
- «الطريقة» is gone from every distribution screen and label; planning screens, reports and labels are gone (old URLs redirect).
- The sponsor profile shows «وجبات استلمها» from the API's `received`.
- The kitchen home's «فتح الموسم» action opens the season; short dates use `util/date` `formatDayMonth` (dd/MM).

## PNK (web) — production without kitchens (API `## PNK`)

Owner plan 2026-12-04 (D1-D15). Branch `claude/project-thread-d6vuyn`; **release with the API's PNK, never alone.**

- **Gone:** kitchens, seasons and production requests - their screens, data clients, models, the kitchen picker in the header
  and the kitchen / season fields on finance documents. Old URLs redirect (`legacy-map.ts`: `/kitchen/requests`,
  `/kitchen/seasons`, `/kitchen/kitchens`, `/inventory/kitchen-stores`). `kv2-baseline.ts` lists the removed API prefixes,
  so `scripts/kv2-route-gate.mjs` fails on any of them.
- **Kitchen IA:** `kprod` = lines + extras (`runs` / `requests` alias lines); `ksetup` gains «إعدادات الإنتاج»
  (`production-settings`, `Kitchen.Settings.View`; `kitchens` / `seasons` alias it). A line is created with its meal, recipe
  version, servings, date, warehouse and fund (defaults from the settings) and approved on its own.
- **A line's purchase order** picks a destination (a warehouse or the kitchen); the fund follows it and stays editable.
- **Ready meals** move to a warehouse and back from the line card; a delete shows the blockers in order, never a cascade.
- **Inventory:** warehouses take a required category (`warehouse-categories`), no linked kitchen. **Suppliers:** types come
  from the types table, with per-feature rules.
- Catalog **185** (`permissions.ts`, `ia.spec.ts`).

## KL (web) — the combined kitchen plan (API `## KL`)

Release with API KL (PR #72), never alone.
- **No extras approval and no extras tab:** extras live on the line page (`lines/line-extras.ts`), editable until the line is
  produced; the extras URLs and `/api/kitchen/extras/badge` are removed (`kv2-baseline.ts`).
- **Kitchen warehouses:** ksetup «مخازن المطبخ» (`settings/kitchen-warehouses-tab.ts`) is the only place they are managed; a
  line picks its warehouse from that list. No warehouse keepers anywhere - every inventory permission covers every warehouse.
- **The line cost table** reads `LineCardCost.parts` (estimated / current / actual) - never recompute a part.
- **The kitchen home** reads period + groupBy from the API; money is null without `Kitchen.Costing.View`.

## NOAPP (web) — no approval engine anywhere (API `## NOAPP`)

Owner decision 2026-12-10. **Release with the API's NOAPP, never alone.** Every approve / reject / «أنشأتها أنت — يعتمدها
شخص آخر» / `canApprove` text above (Finance rev. 2, FR-017 extras, KD-3, LR retirement, SPN) is history.

- **Every record still starts as Draft; whoever may do it finishes it in one action** — no second person, no reject.
  Statuses and their labels (`enum-labels.ts`, `STATUS_MAP`) are kept: a record already waiting shows the finishing action.
- **The finishing actions:** Finance transactions / entries / reconciliations «ترحيل» (`submit` posts); a loan
  «تفعيل» (`/loans/{id}/activate`); a PO «إرسال للمورد» (Manage, one step); retirement «تكهين» needs only
  `Retirement.Request`; a production line «تفعيل»; a meal distribution is dispatched straight from Draft; SPN: a need
  «تفعيل» (`submit`, also from PendingApproval, which keeps «إرجاع»), a proposed cost «تطبيق» / «سحب», a payment «تأكيد»,
  an order «تنفيذ» from Prepared.
- **Gone:** «الاعتمادات» (`fappr`), the loans «بانتظار الاعتماد» tab, the Home approval actions, the `fAppr` badge; their
  old URLs are redirects in `legacy-map.ts`. Never call an approve / reject / pending route — the API answers 410.
- Catalog **168** (`permissions.ts`, `ia.spec.ts`). `data/*-baseline.ts` files are history (they list API routes at their
  commit). `e2e/cloud/w11.mjs`'s `fAppr` badge check is stale.

## INT (web) — a Finance document owned by its source (API `## INT`)

- `TransactionDetail.lockedBy` (`Sponsorship` | `KitchenCost`) shows «مستند من الكفالات» / «مستند من تكاليف بند الإنتاج» in the
  drawer and disables the amount in the edit form (`amountLocked`); the account, date and notes stay editable. A 409
  `Finance.SponsorshipDocumentLocked` / `Finance.KitchenCostLocked` shows the server's `detail`. Wording is «بند الإنتاج».

## PO-6S (web) — purchase orders: six statuses, kitchen management, money (API `## PO-6S`)

- **Statuses are the BRD's six:** Draft, InProgress «قيد التنفيذ», PartiallyReceived, Received, Cancelled, ClosedShort. The
  Draft action is «بدء التنفيذ» (`PurchaseOrdersApiService.send`). «إرسال للمورد», `Sent` and `KitchenApproved` are history.
- **The kitchen side manages its POs** with `Kitchen.Purchases.Manage`: the list reads `kitchen=true`, a new PO picks from
  `/api/kitchen/warehouses`, and the drawer's `canManage` = the permission + the PO's warehouse in that list (the API's
  `PurchaseOrder.KitchenWarehouseOnly` rule). Catalog **169**.
- **«المال والمالية» in the PO window** reads `GET /purchase-orders/{id}/money` (only with `Finance.Transactions.View`); the
  fund warning (`exceedsBalance`) also shows in «بدء التنفيذ». Every figure is the API's.

## KRP (web) — the kitchen reports page and the board list (API `## KRP`)

Owner request 2026-12-11 (canvas boards «تقارير المطبخ» and the operational board). **Release with the API's KRP, never alone.**

- **`ktoday` is «تقارير المطبخ»:** tab `home` «التقارير» (`features/kitchen/home`) and `board` «اللوحة التشغيلية». The page reads
  ONE report, `GET /api/kitchen/reports/overview` (`KitchenHomeApiService.overview`), plus the decisions. Every figure is the
  server's; money is null without `Kitchen.Costing.View` and its section hides.
- **No charts or graphs on the kitchen dashboards** (owner rule): numbers, lists and small per-period tables only. A partial
  period carries «فترة جزئية»; a partly produced line «إنتاج جزئي». The `ui/chart/*` components stay for other screens.
- **The board** (`features/kitchen/board`) is a list: row actions are activate / purchase / start / finish (the line window's
  `startAction` ids), it never reads `/api/kitchen/reports/dashboard`, and coverage is text, not a bar.
- Proof: `e2e/cloud/kh.mjs` (Admin / KitchenManager / Cook × 4 widths).

## REVIEW-2026-12 (web) — phase 1 of the full module review (API `## REVIEW-2026-12`)

- **A kitchen purchase line that never reached a PO is shown on its request:** the request list adds a row under the line
  when `purchaseNotOrderedQty > 0` (`data-testid="kmr-not-ordered"`), worded by `kitchenNotOrderedReason` in
  `util/enum-labels.ts` (twin of API `KitchenLabels.NotOrdered`), with «اطلبها مرة أخرى».
- **The transaction drawer no longer calls `/finance/transactions/{id}/sponsor-reversal-impact`** (removed with the old
  sponsorships). Release with the API's REVIEW-2026-12.

## REVIEW-2026-12 (web) — phase 3 (API `### REVIEW-2026-12 phase 3`)

- **Leftover fields are gone from the models:** kitchen and season ids on sponsor kitchen summaries, stock documents and
  Finance transactions; `productionOrderId`, `sponsorshipId`; the PO `awaitsFinance` / `sentForApproval*` fields and the
  `awaitsFinance` / `kitchenId` filters; the loan «تنتظر اعتمادك» types (`/loans/pending` is 410).
- **`kv2.model.ts` skips `Kitchen.Contracts/Events`** (integration events never reach the web) - regenerate, never hand-edit.
- **Finance names:** `FinanceNamesStore` resolves accounts, categories and funds only; the family-members lookup is gone.
- **SPN:** `canApprove` is now `SpnNeedDetail.canActivate` and `SpnOrderSummary.canExecute` (the API's names).
- The badge interceptor no longer lists the removed kitchen routes (production requests, seasons, plans, kitchens).
