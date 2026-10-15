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
- **R2 — one permission catalog.** `core/permissions/permissions.ts` mirrors the API catalog (**204** since FR-017 extras; 200 at Finance rev. 2); a new API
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
  (**1-based** `page` — `ServerPaging` with `firstPage: 1`), the A-1 links on transaction rows, `POST /loans/opening` +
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

- **One session across tabs.** `TokenStore` hears other tabs (`storage` on `ams.auth.tokens`); `RefreshCoordinator`
  rotates under one cross-tab lock (`navigator.locks` `ams.auth.refresh`, else the localStorage lease
  `ams.auth.refresh.lease`, 10 s), re-reads storage first, uses a pair another tab already rotated, writes the new pair
  before releasing, and saves it only if storage still holds the token it sent. Never call `/api/auth/refresh` anywhere
  else. A tab reloads when another tab signs out or signs in as a different employee. The API still needs AUTH-3.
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
- **Proofs**: `e2e/cloud/cr1.mjs` … `cr4.mjs` (+ `crlib.mjs`: psql through the `ams-modular-postgres` container on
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

