# Finance rev. 2 web: execution plan, R2W0 → R2W9

## Context

`association_web` (Angular 22, Arabic RTL, design v2) gets the Finance rev. 2 screens:
- interest-free loans (القرض الحسن);
- simple entries (التسويات البسيطة);
- fixed assets;
- payroll posting.

The sources, in order of authority:
1. `FINANCE-R2-WEB-PLAN.md` (uploaded; "the plan" below).
2. The owner's choices G1-B, G2-B, G3-B, G4-B, G5-B, G6-A, G7-B, G8-B, G9-B (`finance-r2-variations.html`).
3. `finance-v2-prototype_3.html`: the rev. 2 copy. These screens are its `lndash`/`lnlist`/`lncol`/`lnstmt`/`lnset`/`adj`/`assets`/`payroll` views at lines 846–1165.
4. The API on `association_api`.

**Baseline, decided with you: plan for both.** The plan's precondition (R2-FIX-1 merged) is not met on GitHub today.
- R2W0 checks every A/I read with one live GET.
- Each dependent part below has a **primary** build (the read exists) and a **fallback** (it doesn't).
- The fallback is never faked data: it either uses an existing real read or drops the part under «Deferred».

Run rules:
- Branch `finance-r2-web` from `master`, with one commit `R2W<n>: …` per step, each pushed.
- After R2W9, a draft PR into `master` that names the API commit.

---

## 1. R2W0 facts (read from the code)

### 1.1 Web (`/home/user/association_web`)

| Thing | Where | Note |
|---|---|---|
| IA table | `src/app/core/nav/ia.ts` | `IaScope` :37 (`'warehouse'\|'kitchen'\|'fund'\|null`); `IaTab` :39-52 (`anyOf`, `allOf?`, `badgeKeys?`, `scope`, `group?`); `IaAction` :55-63 (`query?` carries `kind`); `IaPage` :65-86; `tab()` :96; Finance group `fin` :377-429 (`fov` :382, `ftx` :391-408 with actions :398-403, `fspn` :409, `facc` :417); Reports `finance` tab :446; Settings `funds`/`categories`/`finance` :468-470 (group «الحسابات») |
| Page loaders | `src/app/app.pages.ts` | `LOADERS` :16, Finance block :95-105, `reports.finance` :111, settings :121-123, `REPORT_ENTRIES.finance` → `FINANCE_REPORTS` :133 |
| `detail()` | `app.pages.ts:225-229` (`idMatcher` :216, `detailRoutes()` :245, sponsorship usage :287-296) | `DetailRouteData` in `layout/detail/detail-page.ts:13-23`; **`numberKey` is a top-level key** (:126) |
| `amsDrawerPage` | `src/app/ui/drawer/drawer.ts:27-34` | inputs `extraTabs`, `extra` |
| `ServerPaging` | `src/app/util/server-paging.ts` (:16, `totalCount()` :41, `X-Total-Count` :8) | 0-based `page` on the wire; used by kitchen/inventory lists, **not** by v1 Finance (body `totalCount` + `features/finance/transactions/list-pager.ts`) |
| `NavBadgeService` | `src/app/core/nav/nav-badge.service.ts`; sources `NAV_BADGE_SOURCES`; Finance sources `src/app/data/finance/finance-badge-sources.ts` (`fAppr`, `fRev`, `fOver`) | `invalidate`/`invalidateMany`; `core/nav/badge-invalidation.interceptor.ts` |
| `ReferenceStore` | `src/app/data/reference/reference-store.ts` (chunk `BATCH_CHUNK_SIZE = 150` :128, `BatchIdCache` :130, `resolve*` :512-542) | Finance names: `data/reference/finance-names.store.ts`; header fund: `data/reference/fund-scope.store.ts` (`fundIdParam`) |
| enum labels | `src/app/util/enum-labels.ts` Finance block :238-277 | no `categoryKind`, no loan/entry/asset/payroll maps yet |
| `STATUS_MAP` | `src/app/ui/status-flow/status-flow.ts:22-48` | shared, not Finance-specific; Finance pills use `enumLabel` + local pill (`reconciliations/reconciliation-pill.ts` pattern) |
| `ams-print-page` | `src/app/ui/print-page/print-page.ts:12` (`AmsPrintPage` :69; inputs `title`, `subtitle`, `signatures`) | print css `src/styles/_print.scss` |
| `ui/stepper` | `src/app/ui/stepper/stepper.ts:16` (`AmsStepper`; `steps: StepperStep[]`, `label`; no outputs) | |
| `ui/tabs` | `src/app/ui/tabs/tabs.ts:16` (`AmsTabs`; `tabs: TabItem[]`, `label`, `panels`; `active` model) | |
| `SupplierLookupPicker` | `src/app/ui/supplier-lookup-picker/supplier-lookup-picker.ts:49` (`ams-supplier-lookup-picker`; `search` fn input, `value` model) | |
| `?new=1&kind=` | read in `features/finance/transactions/transactions-page.ts:89-97` → `openNew(kind)` :229 → `TransactionCreateDrawer` (`transaction-create-drawer.ts`, inputs `type`, `fundId`); helper `core/router/new-param.ts` `openOnNewParam(allowed, ready, open, extraKeys)` | |
| Permissions | `src/app/core/permissions/permissions.ts` (184; Finance :356-398, 23) | 184 asserted at `core/nav/ia.spec.ts:70`, `util/enum-labels.spec.ts:5`, `e2e/cloud/w0.mjs:61` |
| Finance clients | `src/app/data/finance/*.service.ts` + `models/` | **fund = `fundId` query param**, never a header |
| 404 text | `features/finance/shared/finance-errors.ts:5` `NOT_IN_SCOPE`, `financeErrorMessage()` :8 | |
| e2e | `e2e/cloud/login.mjs` (`ROLES` :26-36 = 9 roles; `latinWords` :115, `visibleGuids` :104, `responsiveSweep` :242, `axeCheck` :277, `Proof` :298); full sweep `d9.mjs`; Finance proofs `w8–w11`, `d7`, `fu1`; setup pattern `scope-kitchen-accountant.mjs` | |
| Gates | `scripts/hex-gate.sh`, `scripts/secret-grep.sh`, `scripts/contract-inventory.mjs` (default `--api ../accosiation_api`) | |
| Docs | PROGRESS `## D7` :4958, `## D9` :5131, `## RV-WEB` :5298, last `## Brand` :5475; README «Modules and navigation» :58-104 | |

### 1.2 API (`/home/user/association_api`, `origin/finance-r2` @ `2f45c62`)

**R2-FIX-1 is on no remote branch.** The remote branches are master, finance-r2, api-polish, design-reads, web-support-b1 and claude/bold-euler-qbu73u. `AMS_API_TARGET_BRANCH` is `master`, which has no rev. 2 code.

| Item | On `2f45c62` | Primary (exists) | Fallback (missing) |
|---|---|---|---|
| A-1 links on transaction rows | missing (`TransactionSummary` has no `LoanId`/`PayrollPostingId`) | «قرض» / «تسوية» / «رواتب» badges plus the link back | Badge from the row's category **`Kind`** (`GET /api/finance/categories`, `CategoryItem.Kind`; gated on Categories.View), with no link. Links → Deferred. |
| A-2 `/loans/pending` (+`/count`) | missing | 4 sections, `lnAppr` from `/count` | 2 real sections: «قروض متزامنة» = `GET /loans?lifecycle=AwaitingApproval` (rows with `isConcurrent`) and «إعفاءات» = `GET /entries?template=Forgive&status=Pending`. `lnAppr` = the sum of their `X-Total-Count`. Payout and collection sections → a link to `ftx/approvals`; Deferred. |
| A-3 `GET /loans/collections` | missing | `collections` tab | Tab not added to `ia.ts`; Deferred. |
| A-4 `/assets/purchase-candidates` | missing | candidate picker | "From a purchase" only through «سجّل الأصل» (`?purchase=<id>`), prefilled from `GET /transactions/{id}`; Deferred. |
| A-5 `/payroll/{id}/accounts` | missing | balance − pending per account | `GET /api/finance/lookups/accounts?fundId=` (has `Balance`, Transactions.View); shows the balance only; Deferred. |
| I-1 `POST /loans/opening` | missing | wizard opening mode + «قرض قائم» action | Action and mode not built; Deferred. |
| I-5 `CoverageLineItem.PaidBefore` | missing (`LoanReadContracts.cs:66`) | — (the web shows the server `Sentence` in both cases) | The «كاملًا» wording stays as the API sends it; Deferred. |

The contract inventory itself is in §1.3 (routes, permissions, codes). It comes from the endpoint files `LoanSetupEndpoints.cs`, `LoanEndpoints.cs`, `EntryEndpoints.cs` (incl. `POST /loans/{id}/write-off` :102), `AssetEndpoints.cs`, `PayrollEndpoints.cs` and `PositionEndpoints.cs`, plus the contracts `Finance.Contracts/{Loans,Entries,Assets,Payroll,Reports}`.

### 1.3 Contract essentials the screens depend on

- **Paging.** `GET /loans`, `/borrowers`, `/entries` and `/assets` page 0-based with `X-Total-Count`, so they use `ServerPaging`. `/loans`, `/entries`, `/assets` and `/reports/position` take `?format=csv`, which also needs Reports.Export.
- **Names.** Every rev. 2 read already carries Arabic names (`*NameAr`, `BorrowerName`, `PartyName`, `DepartmentName`, `CustodianNameAr`).
- **Permissions (+16):** `Finance.Loans.{View,Manage,Collect,Approve,WriteOff,Setup}`, `Finance.Entries.{View,Create,Approve,Free}`, `Finance.Assets.{View,Manage,Dispose,Depreciate}`, `Finance.Payroll.{View,Post}`. Catalog 200; FinanceManager 39, Accountant 25 (rev. 2 adds Loans.View/Manage/Collect, Entries.View/Create, Assets.View/Manage, Payroll.View), LoansOfficer 3 (Loans.View/Manage/Collect).
- **Labels.** `FinanceEnumLabels.cs:69-147` holds every rev. 2 label (FundKind.Loan, CategoryAppliesTo.Loan, CategoryKind, LoanStatus, LoanDisplayStatus, ContactReason, ContactOutcome, EntryTemplate, EntryPlace, EntryStatus, AssetSource, AssetStatus, DisposalType, PayrollStatus).
- **Codes and Arabic text.** `Domain/Errors/{Loan,Entry,Asset,Payroll}Errors.cs`; Arabic in `BuildingBlocks.Web/Localization/ErrorMessages.resx:1348-1549`. Problem `detail` is shown as-is unless a way out is listed below.

---

## 2. Corrections to the plan (applied in the run)

| # | Plan says | Code says | I will |
|---|---|---|---|
| C1 | API `finance-r2-fix1` | does not exist; env target = `master` | R2W0 runs on the newest of `finance-r2-fix1` (if pushed) else `finance-r2`, and records the commit. The env var is overridden on the command line, not edited. |
| C2 | "pass the header fund" | the fund travels as `fundId` **query**, from `FundScopeStore.fundIdParam()` | Entries and assets pass `fundId`. |
| C3 | payroll `scope: 'fund'` | `GET /payroll` takes no `fundId`; a sheet spans funds; handlers scope by FundAccess | Payroll tab `scope: null`. A 404 still reads «غير موجود أو خارج صناديقك». |
| C4 | position per header fund | `GET /reports/position?asOf` has no `fundId` | Show the server's rows (already FundAccess-scoped) plus its total; highlight the header fund's row. |
| C5 | ReferenceStore resolvers via loan lookups `?ids=` | no `?ids=` mode on any loan/asset lookup; every read carries names | R1 is met by the endpoint names. A small `LoanSetupStore` (whole lists of centers, villages, projects and products; master data) feeds pickers only. ReferenceStore is untouched. |
| C6 | `enum-labels` + `STATUS_MAP` for every enum | `STATUS_MAP` is shared, and its `Cancelled`/`Approved` words clash (loan «ملغي» vs entry «ملغاة») | Labels go in `enum-labels.ts`, copied from `FinanceEnumLabels.cs`. Pills come from a local `finance/shared/r2-pills.ts` (variant per value). `STATUS_MAP` is unchanged. |
| C7 | (implicit) every new enum has an API label | Installment `State`, payment `Check`, borrower `NoFunding`, payroll document `Kind` have none | Web-only labels from the prototype: مدفوع/جزئي/متأخر/مستحق هذا الشهر/قادم; «✔ سليم» / «⚠ المبلغ يختلف عن القسط»; «بدون تمويل»; صافي/مستحقات. Recorded under «Decisions taken». |
| C8 | WhatsApp = `wa.me/2` + digits **without** the leading 0 | that gives `21012345678` (wrong); the prototype `waLink` keeps the 0 | `https://wa.me/20` + the digits without the leading 0 (= `wa.me/2` + `01…`). Unit-tested. |
| C9 | collect preview: block on `Loan.Overpaid` "with the remaining from `detail`" | preview returns **200** with `Check` = a code (`Loan.NotActive`/`NotPaidOut`/`Overpaid`/`Finance.FutureDate`) and `Remaining` | The preview disables «حفظ» on any `Check` ∉ {Ok, AmountDiffers}, with the message built from the code and `Remaining`. `POST` errors (incl. `Finance.PeriodReconciled`, `Loan.Overpaid` `Args`) use the problem `detail`. |
| C10 | payout body `paymentMethod` | `PayoutRequest {accountId, date?, method?, reference?}`; `CollectionRequest {date, amount, accountId, method?, notes?}` | Use `method`. |
| C11 | loan page `detail()` with a number | `LoanDetail.loan.number` is nested; `numberKey` is a flat key | Extend `numberKey` to a dotted path (one line in `detail-page.ts:126`, plus a spec). |
| C12 | custodian picker as the Accountant (R2W7 proof) | `/lookups/employees` needs Funds.AssignAccess or Accounts.Manage; Accountant has neither | «نقل عهدة» gated on Assets.Manage **and** (AssignAccess \| Accounts.Manage). The Accountant sees the custodian name read-only. The R2W7 transfer case runs as FinanceManager. |
| C13 | «سجّل الأصل» on an asset-purchase expense | `TransactionDetail` has no category kind | Kind from `GET /api/finance/categories` (`Kind == 'AssetPurchase'`), when the caller has Categories.View. |
| C14 | depreciation "months already run" | no GET of runs | Show «آخر شهر محسوب» = the max `LastYear/LastMonth` over the asset register, plus the run result. A full run history goes to Deferred. |
| C15 | `/permissions` shows 200 | three tests pin 184 (`ia.spec.ts:70`, `enum-labels.spec.ts:5`, `w0.mjs:61`) | Update all three to 200. |
| C16 | sweep "10 roles" | `login.mjs` `ROLES` has 9 | Add `LoansOfficer: 'kproof.loansofficer@local'` (in the API `scripts/kproof/users.json:116`). |
| C17 | tab label «التسويات» on `ftx` | `facc` already has «التسويات والجرد» (reconciliations) | Label the tab «التسويات البسيطة» (the prototype and the API PROGRESS title); id stays `entries`. |
| C18 | E4 places | I-3 (refuse Assets/Loans) may not be on the API | E4 offers only WeOwe/OwedToUs whatever the branch. E6 hides Assets/Loans as user-chosen places. |
| C19 | contract inventory from `../accosiation_api` | the cloud path is `/home/user/association_api` | Pass `--api`. |

---

## 3. IA (R2W0 writes it; R2W2–R2W8 fill the loaders)

`ia.ts`, Finance group `fin`:

- **`floan` «القرض الحسن»**: icon `handCoins` (new in `IaIcon` + `ui/icon`), path `/finance/loans`, `tabParam: 'tab'`. Every tab is `scope: null`. Tabs:
  - `dashboard` «اللوحة» (Loans.View)
  - `loans` «المستفيدون والقروض» (Loans.View)
  - `collections` «التحصيلات» (Loans.View): **A-3 only**
  - `pending` «تنتظر اعتمادك»: `anyOf` [Loans.Approve, Transactions.Approve, Entries.Approve], `allOf` [Loans.View], badge `lnAppr`
  - `setup` «أنواع التمويل والإعدادات» (Loans.View)

  Actions:
  - `collect` «+ تحصيل قسط» (Loans.Collect, tab `loans`, `query {kind:'collect'}`)
  - `new` «+ قرض جديد» (Loans.Manage, tab `loans`)
  - `opening` «قرض قائم» (Loans.Setup, `query {kind:'opening'}`): **I-1 only**
- **`ftx`**: add `entries` «التسويات البسيطة» and `open` «المستحقات المفتوحة» (both Entries.View, `scope: 'fund'`). Action `entry` «تسوية جديدة» (Entries.Create, tab `entries`).
- **`fasset` «الأصول الثابتة»** (icon `box`), path `/finance/assets`. Tabs `assets` «الأصول», `register` «السجل» and `depreciation` «نقص القيمة الشهري» (all Assets.View, `scope: 'fund'`). Action «+ أصل» (Assets.Manage).
- **`fpay` «الرواتب»** (icon `users`), path `/finance/payroll`. Tab `months` «الشهور» (Payroll.View, `scope: null`, C3). Action «مسير جديد» (Payroll.Post).
- **Settings**: `asset-categories` «فئات الأصول» (Assets.View, group «الحسابات», `scope: null`).
- **Reports**: `FINANCE_REPORTS` entries «ما نملكه وما علينا» (Reports.View) and «صندوق القرض الحسن» (Loans.View).
- **`detail()` routes**:
  - `finance/loans` → `LoanDrawer` (`numberKey: 'loan.number'`, read `/api/finance/loans/{id}`)
  - `finance/payroll` → `PayrollDrawer` (`numberKey: 'number'`)

  Both use `missingText` = `NOT_IN_SCOPE`.
- `legacy-routes.ts` is unchanged.

---

## 4. Steps

**Gates, every step:**
- `ng lint`, `ng test --watch=false`, offline `ng build --configuration production` (`googleapis` 0);
- `scripts/hex-gate.sh` 0, `scripts/secret-grep.sh` 0;
- the proof `e2e/cloud/r2w<n>.mjs` through `/login`, with 0 failures, 0 403 and 0 GUIDs;
- PROGRESS `## R2W<n>`, then commit and push.

**Every proof** opens with the `Proof` class, ends with `proof.sweep()` on the pages it touched, and asserts `net` has no 403. Data is KPROOF-tagged and created in node over UTF-8 through `e2e/cloud/api.mjs`.

### R2W0: baseline, permissions, IA placeholders, labels, users

**Environment.** API: `git -C /home/user/association_api checkout finance-r2-fix1 || finance-r2`. Then `scripts/cloud-setup-web.sh` and the API's `cloud-setup.sh` / `cloud-seed-users.sh` / `cloud-kproof-data.sh` with `AMS_API_TARGET_BRANCH=<that>` on the command line. Retry each up to 3 times; this is the only stop.

**Live check.** One GET for each of A-1…A-5, I-1 and I-5:
- `GET /transactions?page=1&size=1` keys
- `/loans/pending/count`
- `/loans/collections?page=0&pageSize=1`
- `/assets/purchase-candidates`
- `/payroll/{2095-04 id}/accounts`
- `OPTIONS`/`POST /loans/opening` (a 400 validation response proves the route, with an empty body: no data written)
- preview `coverage[0]` keys

The results are written to `docs/FINANCE-R2-WEB-BASELINE.md`, along with the commit; they decide the primary/fallback columns.

**Files:**
- `permissions.ts` (+16, catalog 200); `ia.spec.ts:70`, `enum-labels.spec.ts`, `w0.mjs:61` → 200.
- Permission module/entity labels in `enum-labels.ts:21,69-76` (Loans/Entries/Assets/Payroll, Arabic from `FinancePermissionSource.cs:47-65`).
- `enum-labels.ts`: `fundKind.Loan`, `categoryAppliesTo.Loan`, plus new maps `categoryKind`, `loanStatus`, `loanDisplayStatus`, `contactReason`, `contactOutcome`, `entryTemplate`, `entryPlace`, `entryStatus`, `assetSource`, `assetStatus`, `disposalType`, `payrollStatus`, all verbatim from `FinanceEnumLabels.cs`, plus C7's web-only maps. Spec: each map's key set = the API enum names (a list copied into the spec).
- `ia.ts` §3, with tabs pointing to a shared `features/finance/r2/placeholder-tab.ts` «قيد الإنشاء»; `app.pages.ts` loaders; the `handCoins` icon.
- `login.mjs` `ROLES` + LoansOfficer.
- `scripts/contract-inventory.mjs` → `docs/WEB-CHAIN-CONTRACTS.md` gains every rev. 2 route (≈ 75), marked to-build/step.
- Copy the plan, variations and prototype into `docs/` and `design/`.

**Proof `r2w0.mjs`.**
- **Nav:** FinanceManager, Accountant, LoansOfficer and KitchenAccountant each get nav = `expectedNav()` from `ia.ts` for their claims. LoansOfficer gets Home + «القرض الحسن» only, with tabs dashboard/loans/setup (and collections if A-3).
- **No 403** on landing for any of them.
- **`/permissions`** as Admin has 200 rows.
- **Placeholders:** every new tab opens its placeholder.

### R2W1: data layer

**Files.** Clients in `src/app/data/finance/`, each model a verbatim copy of the contract with its source path in a doc comment:

| Client | Covers |
|---|---|
| `loans-api.service.ts` | list, CSV, get, dashboard, fund-summary, preview, collect, review, contacts, approve, cancel, payout, register, update, write-off (multipart); A-2/A-3/I-1 methods, used only when the baseline flag is on |
| `borrowers-api.service.ts` | |
| `loan-setup-api.service.ts` | centers, villages, projects, products, settings, the 5 lookups |
| `entries-api.service.ts` | |
| `assets-api.service.ts` | |
| `payroll-api.service.ts` | |
| `position-api.service.ts` | |

Plus:
- `models/{loan,borrower,loan-setup,entry,asset,payroll,position}.model.ts`;
- `data/finance/r2-baseline.ts`: a const object of the R2W0 results (`a1…a5, i1, i5: boolean`), so fallback choices are in code, not guessed at runtime;
- `data/finance/loan-setup.store.ts` (C5);
- `finance-badge-sources.ts` + `lnAppr`, gated on the three approve permissions plus Loans.View. Primary: `/loans/pending/count`. Fallback: Σ of the two `X-Total-Count`s, each call only with its own permission (Loans.Approve; Entries.Approve + Entries.View).

**Pure utilities with specs:**
- `util/loan-terms.ts` (`productTerms(amount, rate, months)` → net, installment, last; half away from zero, 2 decimals):
  - 12 000 / 0.10 / 12 → 10 800 / 900 / 900
  - 10 000 / 0 / 12 → 833.33 / 833.37
- `util/phone.ts` (`telHref`, `waHref`; C8):
  - `01012345678` → `https://wa.me/201012345678`
  - empty → null
- `util/national-id.ts` (14 digits)

**Proof `r2w1.mjs`** (node only). One GET per client against dev as FinanceManager. The script diffs the JSON keys against the model's field list and prints any extra or missing keys; 0 is expected. A miss is fixed in the model.

### R2W2: setup, loans list, loan page (G5-B), print

**Files** under `features/finance/loans/`:
- `setup/loan-setup-page.ts` (tabs via `ams-tabs`: «أنواع التمويل», «المراكز والقرى», «المشروعات», «الإعدادات»);
- `setup/loan-product-drawer.ts`
  - Inputs: `productId?`, `copyFrom?`.
  - Outputs: `saved`, `closed`.
  - Live `productTerms`, with the hints from prototype :1027-1032.
- `setup/center-village-list.ts`, `setup/project-list.ts`;
- `list/loans-list.ts`
  - `ServerPaging`; filters center → village, project, product, `status`, `lifecycle`, search; column chooser (10 default, kept in localStorage in try/catch); CSV blob.
  - Row → `/finance/loans/:id`; `?open=` keeps the drawer.
- `drawer/loan-drawer.ts`: the input `loanId`, used by `detail()`.
  - Header: name, pill, number, «قرض متزامن» chip, other-loan chips from `GET /borrowers/{id}`.
  - KPI strip: `ams-stat-card` ×3 + `ams-meter`.
  - Tabs ملخص / الأقساط / المدفوعات / التواصل / الإجراءات.
  - Actions by permission × lifecycle (plan §2.1). Payout, cancel, approve-concurrent and write-off dialogs live in `drawer/loan-actions.ts`.
- `print/loan-statement-print.ts` in `ams-print-page` (G5-A layout);
- `shared/r2-pills.ts`.

`app.pages.ts`: `floan.setup`, `floan.loans`, `detail('finance/loans', …)`; C11 dotted `numberKey`.

**API calls and gates:**

| Call | Gate |
|---|---|
| reads | Loans.View |
| centers/villages/projects/products/settings writes | Loans.Setup |
| register/update/cancel/payout, borrower writes | Loans.Manage |
| `approve` | Loans.Approve |
| write-off | Loans.WriteOff |
| CSV | Reports.Export |
| payout account picker `/loans/lookups/accounts` | Loans.View (never `/api/finance/accounts`) |

**Codes and their way out:**
- `Loan.ProductLocked` → «النوع مستخدم في قروض — انسخه نوعًا جديدًا» + «نسخ كنوع جديد»
- `Loan.NameTaken` → name field
- `Loan.VillageNotInCenter` → village field
- `Loan.AccountNotInLoanFund` → account field
- `Finance.InsufficientBalance` → show the account `Balance` from the lookup
- `Loan.NeedsManagerApproval` / `Loan.SelfApproval` → message only
- `Loan.InvalidTransition` → refresh
- 404 → `NOT_IN_SCOPE`

**No loan-fund access:** when `/loans/lookups/accounts` returns `[]` and the dashboard has 0 borrowers, show «ليس لديك وصول إلى صندوق القرض الحسن — اطلب من المدير المالي إضافتك» (Decision).

**Proof `r2w2.mjs`:**
- **Product type (FinanceManager):** «KPROOF-R2W2 تمويل» 12 000 / 10 % / 12 shows 10 800 / 900 / 900 before save, and equals the API after save.
- **Locked type:** edit a locked type → the message → «نسخ» → a new type saved.
- **Center → village:** the villages follow the center.
- **List:** search by a fin11 national ID gives 1 row.
- **CSV:** downloads with an Arabic header row.
- **Loan page of a fin11 loan:**
  - every figure = `GET /loans/{id}` (§3.2 literal values asserted only on 2026-10-04/05);
  - all 5 tabs render;
  - print preview: A4 page with the logo `img`.
- **LoansOfficer:** without FundAccess, the access message. Set via `PUT` of the loan fund access list in node, and restored afterwards; never DELETE. With access, 200 and the list.

### R2W3: register wizard (G3-B), payout, cancel, concurrent approval [+ opening if I-1]

**Files:** `features/finance/loans/wizard/loan-wizard.ts`, a full-width drawer with `ams-stepper`, opened by `openOnNewParam` on `floan/loans` (`kind=opening` → opening mode when I-1).
- Inputs: `mode: 'new'|'opening'`.
- Outputs: `saved(loanId)`, `closed`.

Steps, copy from prototype :911-928:
1. National ID (live validator) → `GET /borrowers?search=<nid>`:
   - found: borrower card + `GET /borrowers/{id}` live loans; a concurrent warning if one is Active/PayoutPending;
   - not found: new-borrower fields.
2. Product (`/loans/lookups/products`, active), project, dates, guarantor (collapsed), with the live terms.
3. The sentence and «حفظ» → `POST /loans`, then optional «طلب الصرف الآن» → `POST /loans/{id}/payout`. Skipped when the new loan is `AwaitingApproval`.

Opening mode (I-1 only): plus «المحصَّل حتى الآن» / «حتى تاريخ» → `POST /loans/opening`; sentence «قرض قائم: يُسجَّل بدون أي حركة نقدية».

Gates: Loans.Manage (opening: Loans.Setup, as the plan says).

**Codes and their way out:**
- `Loan.NationalIdTaken` → switch to found with `extensions.borrowerId`
- `Loan.VillageNotInCenter`, `Loan.ProductInactive` → step 2
- `Loan.FundMissing` → message
- `Loan.AccountNotInLoanFund`
- `Finance.InsufficientBalance` (show the balance)
- `Loan.BorrowerInactive`

**Proof `r2w3.mjs`:**
1. **New loan (LoansOfficer, with access):** new KPROOF borrower + loan → payout requested. FinanceManager approves in `ftx/approvals` → the loan page shows 12 installments.
2. **Concurrent loan, same borrower:** «قرض متزامن». LoansOfficer sees no approve button. FinanceManager approves, then the payout.
3. **Duplicate national ID:** the wizard switches to the existing borrower.
4. **If I-1:** opening loan with 3 600 collected → Active, Q = 4, account balance equal before and after (API read). **Else:** the «قرض قائم» action is absent.

### R2W4: CollectDialog (G4-B) everywhere [+ collections tab if A-3]

**Files:** `features/finance/loans/collect-dialog/collect-dialog.ts`, the only collection form.
- Inputs: `loanId?`, `prefillAmount?`.
- Outputs: `saved(LoanCollectionResult)`, `closed`.
- Without `loanId` it shows a borrower picker (`GET /borrowers?search=` by ID/name/phone, village beside each name).

Fields:
- amount;
- date ≤ today;
- account from `/loans/lookups/accounts`, with the last one used kept in localStorage per user (try/catch);
- `method`;
- notes.

Preview: `GET /loans/{id}/collections/preview`, debounced 300 ms. It shows the installment, number, server `Sentence`, `RemainingAfter`, and the check chip (C9).

Openers: dashboard worklist row, loans list row, loan page, and the page action (`?new=1&kind=collect`).

**Files (A-3 only):** `features/finance/loans/collections/collections-tab.ts` (filters: dates, status, needsReview, center/village, search; links to the transaction drawer and the loan).

**API calls:** preview/collect gated on Loans.Collect; after save, `invalidateMany(['lnAppr','fAppr'])`.

**Codes:**
- the `Check` codes (C9)
- `POST`: `Loan.Overpaid` (Args), `Finance.PeriodReconciled`, `Finance.FutureDate`, `Loan.NotActive`, `Loan.NotPaidOut` → the `detail` under the form, «حفظ» stays disabled

**Proof `r2w4.mjs`** (LoansOfficer, on its own KPROOF loan from R2W3):
- **From the dashboard row:** 900 → «✔ سليم» → saved → toast «سُجّل INC_… — ينتظر الاعتماد».
- **1 200:** warn chip + the sentence (asserted = preview `sentence`) → saved with `needsReview`.
- **99 999:** «حفظ» disabled, with the remaining in the message.
- **Future date:** disabled.
- **Page action:** borrower picker by phone works.
- **If A-3:** the collections tab shows both rows with the right check, and the needsReview filter works.

### R2W5: dashboard (G2-B), «تنتظر اعتمادك» (G9-B), badges, Home

**Files:**
- `features/finance/loans/dashboard/loan-dashboard.ts`
  - Filter center → village, kept in the URL (`center`, `village`).
  - 6 + 6 `ams-stat-card`s.
  - Worklist (client pages of 20) with `tel:`/`wa.me`, «تحصيل» → CollectDialog, and «نتيجة التواصل» as an outcome menu → `POST /loans/{id}/contacts`. `reason` = `Overdue` if `late > 0`, else `DueThisMonth` (Decision). The row then shows «آخر تواصل».
  - Analytics `ams-tabs`: center / village / project tables, a 12-month CSS bar chart, statuses, top late, and «صندوق القرض» (`/loans/fund-summary`).
- `features/finance/loans/pending/loans-pending.ts`
  - Primary: 4 sections from A-2.
  - Fallback: concurrent loans (`POST /loans/{id}/approve`, Loans.Approve) + write-offs (`/entries/{id}/approve|reject`, Entries.Approve), with «الرصيد تغيّر — يجب إعادة الطلب» on `Loan.WriteOffStale`. Plus a link «صرف القروض وتحصيلاتها في الاعتمادات العامة» → `ftx/approvals`.
  - Own items (`createdBy == me` for entries; `canApprove` when A-2) show «أنشأته أنت — يعتمده شخص آخر».
  - «تمت المراجعة» (`/loans/collections/{id}/review`, Loans.Approve): A-2 only.
  - After each action, `invalidateMany(['lnAppr','fAppr','fRev'])`.
- **Home attention list** (`features/home/…`): «تحتاج اعتمادك — القرض الحسن» (`lnAppr`) and late borrowers = `month.lateBorrowers` (only with Loans.View).
- **A-1 badges:** primary in the register/approvals rows; fallback from category `Kind` (C13 / §1.2).

**Codes:**
- `Loan.SelfApproval`, `Entry.SelfApproval` → own-item text
- `Loan.WriteOffStale` → the stale message
- `Loan.InvalidTransition` → refresh

**Proof `r2w5.mjs`:**
- **Dashboard:** KPIs = the API read for the same filter. The center filter of the fin11 tag shows the API's count and funding (the plan's literal 4 / 16 200 is asserted only if the API agrees). The village list follows the center.
- **Contact links:** `tel:` and `wa.me` hrefs match C8.
- **Contact outcome:** «نتيجة التواصل» → «آخر تواصل» on the row and in the loan's التواصل tab.
- **«تنتظر اعتمادك» (FinanceManager):**
  - approves the R2W3 concurrent loan;
  - (A-2) approves the R2W4 collections and the payout, and «تمت المراجعة» clears the warned one;
  - (fallback) the approvals link lands on `ftx/approvals`, and those approvals are done there.
- **Own-item text:** with `RequireDifferentApprover` on, own items show «أنشأته أنت». Set through the settings `PUT` and restored.
- **Badge:** `lnAppr` goes down after each action.
- **Write-off:** LoansOfficer has no «طلب إعفاء». FinanceManager requests → Admin approves (A3) → status «معفى».

### R2W6: entries (G6-A), open amounts, settlement drawers

**Files** under `features/finance/entries/`:
- `entries-tab.ts`
  - `ServerPaging`, `fundId` from the header, filters template/status/from-to, effect `sentence` column.
  - «تنتظر الاعتماد» strip (Entries.Approve).
- `entry-form-drawer.ts` (G6-A, copy and ⓘ hints from prototype :1084-1112)
  - Inputs: `entryId?`, `template?`, `sourceEntryId?`.
  - Outputs: `saved`, `closed`.
  - Yellow question «هل دخلت أو خرجت فلوس من خزينة أو بنك؟»: «نعم» → `ftx?new=1` (the IA «تسجيل حركة» actions); «لا» → template cards. E1–E4 need Entries.Create; E6 needs Entries.Free. E5 is opened only from an owed-to-us row or the loan page.
  - Fields + ⓘ under each field; party via `SupplierLookupPicker` (PartySupplierId) or free text.
  - `POST /entries/preview`, debounced, shown as-is.
  - Attachment required at submit for E4/E6 (`PUT /{id}/attachment`, multipart).
  - «حفظ كمسودة» / «إرسال للاعتماد»; Draft edit; Approved «عكس» (reason).
- `entries-how.ts`: the 5 steps from :1066-1072, as a collapsible panel on the tab.
- `open-amounts-tab.ts`: two cards from `GET /entries/open?side=weOwe|owedToUs&fundId`.
  - «سداد الآن» → `/finance/transactions?tab=register&new=1&kind=Expense&settles=<entryId>`; «تحصيل الآن» → `kind=Income`.
  - «إعفاء» (Entries.Free) → E5.
- **Changed:** `transactions-page.ts:89-97` reads `settles` (extraKeys). `TransactionCreateDrawer`/`transaction-form` gain an input `settlesEntryId`:
  - fetch `GET /entries/{id}`;
  - prefill party and amount (`openAmount`);
  - hide the category;
  - show «يسدد: {number} (المتبقي X)»;
  - send `settlesEntryId`.

**Gates:**

| Calls | Gate |
|---|---|
| reads | Entries.View |
| preview/create/update/submit/attachment/reverse | Entries.Create \| Entries.Free |
| approve/reject | Entries.Approve |
| settle | Transactions.Create (the drawer's existing gate) |

**Codes and their way out:**
- `Entry.OpeningClosed` → «أرصدة البداية مقفلة — اطلب من المدير المالي تحديد التاريخ في إعدادات الحسابات»
- `Entry.HasSettlements` → «سُدد جزء منها — اعكس السداد أولًا»
- `Entry.InvalidPlaces`, `Entry.SelfApproval`, `Finance.PeriodReconciled`, `Entry.RetypeExceedsOriginal`, `Finance.SystemCategory`, `Finance.CategoryReserved`, `Entry.CategoryMismatch` (field), `Entry.AttachmentRequired` (attachment field), `Entry.NotPermitted`
- settle: `Entry.OverSettled`, `Entry.SettlementInvalid`

**Proof `r2w6.mjs`:**
1. **Accountant, no-money branch:** «نعم» → the «تسجيل حركة» actions.
2. **E1 3 250 (KPROOF party):** every field has an ⓘ; the sentence = `POST /entries/preview`; submit.
3. **FinanceManager:** approves in the strip.
4. **Open 3 250 → «سداد الآن»:** the expense drawer with no category field and the party prefilled → 2 000 → approved → open 1 250.
5. **«سداد الآن» 1 500:** the OverSettled message.
6. **E4 dated before the opening date:** the OpeningClosed message.
7. **E6 card:** absent for the Accountant.
8. **Reverse the E1 that has a settlement:** the HasSettlements message.

### R2W7: assets (G7-B), categories in Settings, «سجّل الأصل»

**Files** under `features/finance/assets/`:
- `assets-cards.ts`: category `ams-tabs` from `/assets/categories`; cards with `ams-meter` book/cost and monthly; filters status/custodian; `fundId` from the header.
- `asset-drawer.ts`: `assetId` input; details, history (`/assets/{id}/history`).
  - «نقل عهدة» (`PUT /assets/{id}`; picker `FinanceEmployeePicker` from `features/finance/shared/finance-employee-picker.ts`; C12).
  - «استبعاد» (Assets.Dispose; sale document picker = `GET /transactions?type=Income&status=Approved&fundId=<asset fund>`, Transactions.View) → `{bookValue, saleAmount, gainOrLoss}` shown.
  - «استعادة».
  - «حذف» (Active and no depreciation; the UI exists, the proofs never confirm a successful delete; see Risks).
- `asset-wizard.ts`: 2 steps; prototype :1133-1145 hints.
  - Source purchase (from `?purchase=` / A-4 candidates), in-kind (`SupplierLookupPicker` donor), or opening (+ opening depreciation).
  - Live monthly and «تنتهي قيمته بعد N شهر».
- `asset-register.ts`: `ServerPaging` table, totals from `AssetRegister`, CSV.
- `depreciation-tab.ts`: «آخر شهر محسوب» (C14).
  - «تشغيل شهر» (Assets.Depreciate; month picker, current month disabled with «الشهر الحالي لم يكتمل») → result lines.
  - «إلغاء آخر تشغيل» (confirm).
  - Hint «يحسبه النظام وحده…».
- `features/finance/settings/asset-categories-list.ts`: Settings tab; writes need Assets.Manage.
- **Changed:** `transaction-drawer.ts` gets «سجّل الأصل» → `/finance/assets?tab=assets&new=1&purchase=<id>`. Shown on an Approved Expense whose category `Kind == 'AssetPurchase'` (C13), with Assets.Manage.

**Codes:**
- `Asset.BelowMinValue` (show the minimum from finance settings `Finance.AssetMinValue` if readable, else the `detail`)
- `Asset.PurchaseAlreadyLinked`, `Asset.NotAssetPurchase`, `Asset.HasDepreciation`, `Asset.MonthNotClosed`, `Asset.NotLatestRun`, `Asset.NothingToUndo`, `Asset.SaleInvalid`, `Asset.DateBeforeAcquired`, `Asset.LaterRunExists`, `Asset.CategoryNameTaken`

**Proof `r2w7.mjs`:**
1. **Accountant:** a KPROOF asset-purchase expense (approved by FinanceManager in node) → «سجّل الأصل» → the wizard prefilled → saved.
2. **In-kind 4 000:** the BelowMinValue message.
3. **Cards:** one per category with meters.
4. **Custody transfer (FinanceManager, C12):** «نقل عهدة» → shown in history.
5. **Depreciation (FinanceManager):** run 2026-09 → amounts listed; the current month disabled; «إلغاء آخر تشغيل» handled as in Risks.
6. **Dispose «بيع»** with a KPROOF sale income → gain/loss shown.
7. **«حذف» on an asset with depreciation:** refused, with the message.

### R2W8: payroll (G8-B), position report, loan fund report

**Files** under `features/finance/payroll/`:
- `payroll-months.ts`: year switcher + 12 month cards from `GET /payroll?year`; «+ إنشاء المسير» → `POST /payroll` → navigate to `/finance/payroll/:id`.
- `payroll-drawer.ts`: input `payrollId`, used by `detail('finance/payroll')`; `ams-stepper`.
  1. Lines table (headcount and department read-only, from `PayrollItem.lines`). The row net = gross − insurance − tax − other is computed live; the server wins after save. «حفظ» → `PUT /lines`; «لا رواتب هذا الشهر» → `no-payroll` (confirm).
  2. One account per fund. A-5 if present, else `/lookups/accounts?fundId=` with balance (§1.2). Hint «حساب واحد لكل صندوق».
  3. Per-fund sentences and owed lines; «ترحيل» → `POST /post`. The result links documents (`/finance/transactions?open=<id>`) and owed entries (`ftx?tab=open`).
  - Posted: read-only + «عكس» (reason).
  - It never shows an employee name.

Reports:
- `features/finance/reports/position-report.ts`: `asOf` picker; per-fund + total rows (C4); CSV.
- `features/finance/reports/loan-fund-report.ts`: `/loans/fund-summary` from/to/account.
- Both registered in `finance-report-registry.ts`.

**Gates:**

| Calls | Gate |
|---|---|
| reads | Payroll.View |
| writes | Payroll.Post |
| step 2 fallback | + Transactions.View |
| position | Reports.View |
| loan fund report | Loans.View |
| CSV | Reports.Export |

**Codes:**
- `Payroll.AccountFundMismatch` → highlight the funds in `extensions.funds`
- `Finance.PeriodReconciled` / `Finance.InsufficientBalance` → message + `extensions.fundNameAr`
- `Payroll.MonthAlreadyPosted`, `Payroll.NothingToPost`, `Payroll.NotDraft`
- `Payroll.HasApprovedPayments` → «اعكس مصروف الصافي المعتمد أولًا»
- `Payroll.LineNotFound`

**Proof `r2w8.mjs`** (FinanceManager, year **2097**; 2095-04 is taken):
1. **New sheet 2097-01:** departments and headcounts render; the prototype amounts give a live net of 8 740.
2. **Step 2:** two funds, one account each.
3. **Step 3:** the sentences, then «ترحيل» → two pending expenses (links) + owed 1 050 / 210.
4. **Second post:** refused.
5. **Reverse:** approve one expense → the reverse message → reverse that expense in node → payroll reverse OK.
6. **Reports:** «ما نملكه وما علينا» parts = `GET /reports/position`; «صندوق القرض» = `/loans/fund-summary` (the identity opening + in − out = closing is checked against the API's own fields).

### R2W9: close-out

- **`d9.mjs` sweep:** the new pages × tabs × 10 roles (axe serious 0, 390/768/1440 no horizontal scroll, Latin 0, 403 0, GUIDs 0). `w12.mjs` FORBIDDEN lists gain the new URLs per role.
- **Old proofs:** re-run every one (d0–d9, w0–w12, fu1, rv, brand) → table.
- **Docs:**
  - README «Modules and navigation»: new counts.
  - CLAUDE.md: the rev. 2 pages, the loan-fund access message, the both-repos label rule extended to the new enums, `fundId` (C2), payroll `scope: null` (C3).
  - `docs/WEB-CHAIN-CONTRACTS.md`: every rev. 2 route "used" or "not for the web" with a reason (e.g. `/loans/{id}/statement` duplicates `GET /loans/{id}`; `/loans/lookups/centers` superseded by `/loans/centers`).
- **Screenshots:** `e2e/cloud/out/r2w-*-1440.png`.
- **PROGRESS:** an honest status with «Decisions taken» / «Deferred».
- **Draft PR:** into `master`, naming the API commit.

---

## 5. Risks and defaults (plan §4: the most conservative option, recorded)

| Risk / would-be guess | Default |
|---|---|
| R2-FIX-1 pushed mid-run | R2W0's flags are fixed for the run (`r2-baseline.ts`); a later push is noted, not chased. |
| Successful `DELETE` in proofs (BR-007): asset «حذف», «إلغاء آخر تشغيل» (`DELETE /assets/depreciation/..`), attachment removal | Proofs never complete a delete: they prove the confirm dialog (then cancel) and the refusal codes (`Asset.HasDepreciation`, `Asset.NotLatestRun` on an older month). The success path is covered by unit specs with a mocked client. Recorded. |
| LoansOfficer FundAccess toggling | Read the current access list, `PUT` the list without/with the officer, restore the original. Never DELETE. |
| `RequireDifferentApprover` toggle | Set through the settings `PUT`, restore in `finally`. |
| Shared dev data drift (fin11 figures, the §3.2 date anchor) | Expected values come from the API read at proof time; literals only on their anchor date. |
| No "no loan-fund access" signal | Empty `/loans/lookups/accounts` + 0 borrowers → the message. |
| Contact `reason` not in the plan | `Overdue` if late > 0, else `DueThisMonth`. |
| Labels without an API twin (C7) | Prototype wording, web-only, listed in PROGRESS. |
| E4/E6 Assets/Loans places (I-3 maybe absent) | Never offered as user-chosen (C18). |
| Position per fund (C4) | Server rows; header fund highlighted, not filtered. |
| Product terms rounding | Half away from zero, 2 dp (`Math.sign(x)*Math.round(Math.abs(x)*100)/100`), last = net − inst × (n−1); server wins after save. |
| A-1 fallback badge needs Categories.View | Roles without it see no badge (never an id). |
| Large asset register for «آخر شهر محسوب» | Page through `pageSize=200` until `X-Total-Count`. |
| A payroll year colliding with past runs | 2097; if taken, the next free year ≥ 2097, found by `GET /payroll?year`. |
| `/api/finance/lookups/employees` 403 for the Accountant | Picker gated (C12); 0 403 holds. |
| API won't start after 3 retries | The only stop. |

## 6. Counts to confirm at R2W9

| Item | Primary (all reads exist) | Fallback (today's `2f45c62`) |
|---|---|---|
| Permission catalog | 200; FinanceManager 39, Accountant 25, LoansOfficer 3 | same |
| New nav items | 3 | 3 |
| New tabs | 5 + 2 + 3 + 1 + 1 = 12 (+2 reports entries) | 11 (no `collections`) |
| Detail routes | 2 | 2 |
| Roles swept | 10 | 10 |
| Page actions | «قرض قائم» present | absent |

## 7. Verification

Each step's gates and proof are in §4. The final summary carries:
- the per-step commits and the PR link;
- the §1 facts and the inventory diff;
- the proof tables;
- the R2W9 sweep and old-proof tables;
- §6 counts, «Decisions taken», «Deferred»;
- the 1440 screenshots next to the chosen variant (G1-B … G9-B).
