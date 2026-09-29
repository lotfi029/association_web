# Plan: the web chain, bringing `association_web` up to the current API (Kitchen KW → FIX-6, Finance F0 → FIX-1)

**Repos:**
- Web: `D:\Freelance\Association\repos\association_web` (Angular 22, Arabic-only, RTL).
- API: `D:\Freelance\Association\repos\accosiation_api`.

**UI target:** `D:\Freelance\Association\association-prototype.html` **v3.5** (Finance + current Kitchen).

---

## 1. Review: where the web is today

| Area | State |
|---|---|
| Last web work | **M9.4** (2026-09-25): M0.1 → M9.4 committed on `master`, **never pushed**. `lint` and the production build were clean. The per-role walkthrough passed for the six roles of the time. |
| Not done from earlier web plans | **M9.5** (`docs/M9.5-PLAN.md`: allocations table, badge reset, header-edit scope, the rest of M9.3). **DS-W**, **KW-W**, **KS-W1/W2**, **SE-W**: planned in `docs/`, never run. **MC-W** is superseded: API FIX-5 removed the costing screens. |
| API since then | DS-A, KW-A, KS-A1/A2, SE-A1/A2/A3, MC-A1/A2, FIX-1 → FIX-6 (Kitchen), then Finance F0 → F9 (+ FIX-1). |
| Architecture | Sound, keep it:<br>• boundaries `core`/`ui`/`util`/`layout`/`data`/`features` (eslint-plugin-boundaries);<br>• per-module `data/<module>` clients, "read verbatim from `*.Contracts`";<br>• `ScopeStore` (warehouse and kitchen scope), `ReferenceStore` (name resolution, chunked ≤ 200);<br>• `NavBadgeService`, `drawerParam()`, the generic report registry;<br>• `permissions.has()` gates and the 401/503/429 interceptor. |

### 1.1 Gap against the API (routes the web never calls)

It was measured by extracting every `Map*` route from the API `Endpoints` and every `/api/...` literal from `association_web/src`.

- **Kitchen:**
  - `seasons` (11 routes);
  - production `release`, `re-request`, `request-materials` and `sponsor`;
  - `production-requests` and `meals/{id}/availability`;
  - `meal-cost` and `batch-money`;
  - `staff-dashboard` and `staff/by-employee`;
  - reports: `production/{order}` (+ csv), `production-plan/{plan}`, `season/{id}`, `season/{id}/sponsor/{supplier}` and `meals-by-sponsor`;
  - `meal-distributions/{id}/allocations`.
- **Inventory:** `purchase-orders` (10 routes), `kitchen-stores/overview`, `distributions/sources` and `distributions/available-stock`.
- **Suppliers:** `GET /api/suppliers/lookup`.
- **Finance:** all **76** routes under `/api/finance` (the API F9 count; my regex extraction found 60, so W0's inventory must reconcile the number).
- **Changed shapes on screens that already exist:**
  - production-order statuses 4–7;
  - plan `CanClose`, and `close` returns 200 + `ClosePlanResult`;
  - PO status `ClosedShort` = 6;
  - a Draft receipt can be cancelled;
  - distribution `source`;
  - warehouse `kitchenId`/`kind`;
  - meal `sponsorSupplierId`;
  - money/cost fields are `null` without `Kitchen.Costing.View`.

### 1.2 Defects and risks found

| # | Severity | Finding |
|---|---|---|
| R1 | **HIGH** | **Supplier names become GUIDs for Kitchen and Finance roles.** `ReferenceStore.suppliers` loads `GET /api/suppliers`, only when the caller holds `Suppliers.View`. KitchenManager, Cook, Accountant and FinanceManager don't (FIX-3 C8: they get 403 there). Every sponsor, donor or payee they see would render as an id. **Fix:** resolve through `GET /api/suppliers/lookup?ids=` (chunked ≤ 200) for anyone holding one of its `RequireAnyPermission` permissions. |
| R2 | **HIGH** | **Permission catalog out of date.** The web knows 115 of the 130 module permissions it gates on. These are missing:<br>• `Kitchen.Seasons.*`, `Kitchen.Store.*`, `Kitchen.Costing.*`;<br>• `Inventory.PurchaseOrders.*`;<br>• all 23 `Finance.*`.<br>The API catalog is 184. |
| R3 | **HIGH** | **API gap: no employee picker for Finance.** `PUT /api/finance/funds/{id}/access` takes employee ids, but FinanceManager has no endpoint to search employees. `/api/employees` needs HR, and the kitchen/inventory lookups need Kitchen or Inventory permissions. Needs a small API read, `GET /api/finance/lookups/employees?search&ids` (`Funds.AssignAccess`). See WA below. |
| R4 | MEDIUM | **Nav differs from prototype v3.5.** These items are missing: `hrkstaff`, `ikstore`, `ipos`, `kstaff`, `kseasons`, `kstore`, `kpos`, and the whole `fin` module (10 items). |
| R5 | MEDIUM | **Routes that existed before M9.4 are still unused** (M9.5's own list). Meal-distribution `allocations` has no client at all. Supplier-products `by-product` / preferred / unlink have client methods but no screen. |
| R6 | LOW | The web's copy of the prototype (`design/`) is v3.4 or older. The earlier web plans cite v3.2 to v3.5. |

---

## 2. Rules for every session (unchanged house rules, plus the chain's own)

1. **Contract fidelity.** Read the API `*.Contracts` record and the endpoint file before writing a model. Put the source path in the doc comment, as the existing clients do. Confirm each new shape with one live `GET` before building the screen. Enums travel as the API sends them (Finance: names).
2. **Zero 403, zero GUID.**
   - Never call an endpoint the signed-in role can't hold; gate the call, not only the button.
   - Every id on screen is resolved through `ReferenceStore` or the endpoint's own `*NameAr`.
3. **Money and cost.**
   - Money shows 2 decimals; `unitValue` shows 4.
   - A `null` money or cost field means "not permitted": hide the column or card, never show «0».
4. **Errors.**
   - ProblemDetails `title` is the code, `detail` is Arabic.
   - Show `detail` through `ErrorDisplay`.
   - Branch on the code only where the screen offers a way out (listed per session).
5. **Arabic only.** `Accept-Language: ar` (already there). No Latin text outside codes, numbers, emails and `dir="ltr"` values.
6. **Printing and CSV.**
   - Printing uses one A4 print stylesheet with the association header.
   - Server CSVs (`?format=csv`, `/csv`) download as a blob, with the filename taken from `Content-Disposition`, gated on the Export permission.
7. **Proofs.**
   - Live, through the real `/login`, **as the named role**.
   - KPROOF UTF-8 data from files or node, never typed in a shell.
   - **BR-007: never delete.**
   - Passwords only in memory: Admin resets in the UI, and the user changes it on first use.
8. **Gates per session:**
   - `ng lint` clean;
   - `ng build --configuration production` clean;
   - `ng test --watch=false` green;
   - a responsive sweep (390/768/1440) of the touched pages;
   - HR regression: `/employees`, `/leaves` and `/roles`.
9. **Commit and record.** One commit per session, `W<n>: …`, plus PROGRESS `## W<n>` with coverage, quoted proofs and "Decisions taken". **Never push before W13.**

---

## 3. Sessions

The order is fixed. Each session builds from the prototype v3.5 view named, same sections and Arabic copy.

### W0: baseline and shared foundations

1. **Preconditions.**
   - Web on `master` @ M9.4, tree clean.
   - API target: the newest local branch that contains Kitchen FIX-6 **and** Finance F9 (+ FIN-FIX-1 if done): `master` if PR #10 is merged, else `finance-fix1`, else `finance`. Check with `git log`, and PROGRESS `## KITCHEN FIX-6` / `## FINANCE F9` / `## FINANCE FIX-1`.
   - Postgres up, API on :5280, `ng serve` through `proxy.conf.json`.
2. **Branch** `web-chain` from `master`. Copy this plan to `docs/WEB-CHAIN-PLAN.md`, and prototype v3.5 over `design/association-prototype.html`.
3. **Contract inventory** `docs/WEB-CHAIN-CONTRACTS.md`, generated by a node script kept at `scripts/contract-inventory.mjs`:
   - every API route with its method, permission(s) and contract file;
   - the web status: used / to build (session) / not for the web (with the reason).
   - It must list the 42 non-Finance routes of §1.1 and the 76 Finance routes.
4. **Permissions** (`core/permissions/permissions.ts`): add the missing constants of R2, and a `FinancePermissions` group. `/permissions` and the role editor show catalog **184**.
5. **Navigation.**
   - `nav.config.ts` = prototype v3.5 `MODS` (ids, labels, icons, permissions, badge keys).
   - Every new item gets a real route with a placeholder page, so the nav never dead-ends.
   - Add the `finance` route tree and any missing icons (`wallet`, `repeat`, `scale`, `check`, `flame`, …).
6. **R1 fix.**
   - `ReferenceStore` supplier resolution falls back to `/api/suppliers/lookup?ids=` for callers without `Suppliers.View`.
   - Add a `SupplierLookupPicker` in `ui/` (search, `type`, `activeOnly`) for every sponsor, donor and payee picker in later sessions.
7. **Shared helpers:**
   - `core/http/download.ts` (blob + `Content-Disposition`);
   - `styles/print.scss` + `ui/print-page` (A4, association header);
   - `core/errors` `hasCode(err, code)`;
   - one `util/enum-labels.ts` registry for every Arabic status and enum label (new entries per session).
8. **Proof:** each of the 8 roles logs in:
   - Admin, HR, InventoryManager, Storekeeper, KitchenManager and Cook;
   - **Accountant** (`kproof.accountant`) and **FinanceManager** (`kproof.financemanager`), both existing on dev.
   - For each: nav = the prototype's items for that role, landing route correct, zero 403 on start.

### WA: API gap reads (`accosiation_api`, branch `web-gaps` from the API target)

Only additive reads, under the API's own rules (build `-warnaserror`, format, AMS0001/0002, both resx, kproof proof, PROGRESS, one commit, draft PR).

- **G-A1:** `GET /api/finance/lookups/employees?search&ids` (`Finance.Funds.AssignAccess`), returning `EmployeeLookupItem` through `IEmployeeDirectory` (search active only; ids also inactive).
- Any further gap W0's inventory finds, where a role must read something it can't. Each one is listed in the inventory with the screen that needs it.

**Proof:** FinanceManager gets 200 on the new lookup. The Kitchen-only accountant gets 403. The suite is green.

### W1: M9.5, as written (`docs/M9.5-PLAN.md` §2, M9.5a/b/c)

G1–G13 exactly as written; B1.3 is already done in the API. G11 finishes the supplier catalogue (`by-product`, link, preferred, unlink).

**Delta:** G1's allocation rows resolve batch dates through `/api/meal-batches/{id}` (cached), as written.

### W2: DS-W, as written (`docs/DIST-BY-SOURCE-PLAN.md` §3)

W1–W5; the prototype is already v3.5.

**Delta (FIX-3 C1/C2):**
- `sources` and `available-stock` exclude expired batches;
- a header warehouse change re-checks overridden batches.
- Error codes to branch on: `Distribution.InsufficientStockFromSource`, `Distribution.OverrideBatchNotFromSource`, `Distribution.WarehouseIsKitchenStore`.

### W3: KW-W, as written (`docs/KITCHEN-WORKFLOW-PLAN.md` §3)

W1–W7 (release, statuses 4/5/6, re-request, the `readyPo` badge).

**Delta (FIX-1/FIX-4):**
- **Plan close:** the close button shows only when `canClose`. `PUT /close` returns **200** `ClosePlanResult`; list its open PO ids with links. The toast says the plan's Draft/Submitted requests were cancelled.
- **Readiness:** a note in the order drawer for «دفعة تنتهي قبل تاريخ الخطة»: the order stays «بانتظار المواد», and the fix is «إعادة طلب المواد» (FIX-6).
- Codes: `Production.MaterialsNotReceived`, `Production.NotRejected`, `Plan.Closed`.

### W4: KS-W1, as written (`docs/KITCHEN-SEPARATION-PLAN.md` §3.1)

W1 Arabic-only sweep, W2 kitchen store in Inventory, W3 kitchen store in Kitchen (one `features/kitchen-store`, mounted twice by route `data`), W4 `KitchenStoreManagedFrom` setting, W5 staff dashboard (HR «موظفو المطبخ» + Kitchen «لوحة طاقم المطبخ»; employee drawer «المطابخ» tab).

**Delta (FIX-1 A6, FIX-3 C3):**
- The staff dashboard is scope-limited for a department manager.
- Linking or unlinking a store with open POs → 409 `Warehouse.KitchenLinkLocked`.
- 403 `Warehouse.ManagedFromOtherModule` shows the read-only banner, not an error toast.

### W5: KS-W2, as written (`docs/KITCHEN-SEPARATION-PLAN.md` §3.2)

W6 meal sponsor (`SupplierLookupPicker`), W7 availability check + production request, W8 purchase orders (list, drawer, send, cancel, print, receive against the PO), W9 production orders `AwaitingPurchase` + `request-materials`.

**Delta (SE-A2, FIX-1/3/4):**
- **Split release.** A production request now asks the kitchen store for what exists and buys what is missing. The result can be **both** a request and a PO. Show both in the result toast and the drawer.
- **PO status `ClosedShort` = 6**, labelled «أُغلق بالمستلم». Add a «إغلاق بالمستلم» action from PartiallyReceived (`close-short`).
  - `PurchaseOrder.ClosedShortLocked` blocks cancelling a receipt of that PO.
  - `PurchaseOrder.HasDraftReceipts` blocks the PO action until its Draft receipts are cancelled or confirmed.
- **Draft receipt linked to a PO:** offer «إلغاء» with a reason. `Receipt.PurchaseOrderMismatch` also means "the PO is no longer open".
- **Estimates:** PO lines show `estimatedUnitCost` (hidden when `null`).
- Codes: `Production.NotAwaitingPurchase`, `Production.MaterialsStillMissing`, `Meal.SponsorNotFound`, `PurchaseOrder.*`.

### W6: SE-W, as written (`docs/KITCHEN-SEASONS-PLAN.md` §7), minus W6 (the prototype is already v3.5)

W1 seasons (list, drawer, activate, close-check with one action per blocker, close), the active season in the kitchen header, and the no-season banner. W2 season sponsors. W3 split release display + all linked requests (Initial/TopUp) on the order. W4 R1 «تقرير الإنتاج» (order and plan level, print + CSV sections). W5 R2 «تقرير الموسم للرعاة» + letters.

**Delta (FIX-1/2/4):**
- **Close check:** blocker `ApprovedPlan` → the action is the plan's «إغلاق».
- **Inactive kitchen:** a kitchen with a closed season becomes inactive. Writes return 409 `Kitchen.Inactive`; show a banner and hide the write buttons.
- **R1:**
  - `timelineIncomplete` → durations «—»;
  - `wholePurchaseOrder` rows read «أمر الشراء كاملًا»;
  - frozen estimates carry the «تقديري» flag;
  - R1's `live=true` is Admin only (`Report.LiveNotPermitted`).
- **R2:** after close it reads the snapshot; show the «مجمَّد» badge.
- Also the «الوجبات حسب الراعي» report in the kitchen report registry.

### W7: meal cost (replaces MC-W; API FIX-5/FIX-6 web notes)

- **No** price list, cost extras, donation quotes or cost dashboard (the API returns 404).
- **Production order «تكلفة الوجبة» tab** (`Kitchen.Costing.View`), `GET /api/production-orders/{id}/meal-cost`:
  - per-meal figures first, then the batch;
  - line flags «فعلي» / «تقديري» / «بلا سعر» (`unitValue` 4 decimals, `null` for «بلا سعر»);
  - `basis` shown as «مخطط» or «منتج فعلاً»;
  - «طُلب {requestedServings} — يُنتج {servings}»;
  - a note when `estimatesLive`;
  - the label «تقديري قبل الإنتاج» on a planned order.
- **Edit** (`Kitchen.Costing.Manage`): `PUT …/batch-money {amount, note}`.
  - The note is required with an amount; `null` clears it.
  - Always show `computedBatchMoney` next to the edited value.
  - Flag `overrideSetBeforeProduce`.
  - Client rules: ≤ 2 decimals, ≤ 10,000,000; the server 400 field error is shown on `amount`.
  - Codes: `Costing.OrderCancelled`, `Costing.SeasonClosed`, `Costing.NoServings`, `Kitchen.Inactive`.
- **Recorded actuals:** the order's `totalCost` and the batch `unitCost` are labelled «التكلفة المسجلة». They never change with the edit.
- **Reports:**
  - R1: `mealCost`;
  - plan-report rows: `batchMoney`, `moneyPerMeal`, `batchMoneyEdited`;
  - R2: `summary.editedBatches` and `meals.editedBatches`.
- **Cost visibility:** every Kitchen read with money/cost fields hides them when `null` (Cook).

### W8: Finance 1, foundation and setup (prototype `fdash`, `ffund`, `facc`, `fcat`, `fset`)

- **Data layer** `data/finance/`: models and clients for funds, accounts, categories, lookups, settings and the dashboard. Follow the conventions in the API PROGRESS «Web-chain notes for Finance»:
  - enums as names, money 2 decimals, `DateOnly` strings;
  - `page`/`size` + `totalCount`;
  - `?format=csv` for reports.
- **Fund scope.**
  - A header fund selector (prototype `fundScopeBox`), from `GET /api/finance/funds`.
  - «كل الصناديق» only with `Funds.AllFunds`.
  - The pick is stored per user, like the warehouse scope.
  - Lists pass `fundId`. A 404 on a fund-scoped item means "not in your funds".
- **ReferenceStore:** account, category, fund, kitchen and season names through the finance lookups' `?ids=` (these also resolve inactive rows).
- **Screens:**
  - **Dashboard:** balances per fund with cash/bank, pending approvals, overdue installments, drafts awaiting an account, needs review, accounts not reconciled > 30 days.
  - **Funds:** list, create/edit, status, and an **access** tab (employee picker = G-A1).
  - **Accounts:** Cash/Bank; opening balance and date on create only; status.
  - **Categories:** direction, fund, status.
  - **Finance settings:** `GET /settings`, `PUT /settings/{key}`, under the borrowed `Settings.View` / `Settings.Update`; `RequireDifferentApprover` among them.

**Proof:**
- FinanceManager builds a fund, an account and a category.
- The Kitchen-only accountant sees only the Kitchen fund, and a General account id opened by URL shows «غير موجود».
- Zero GUIDs.

### W9: Finance 2, transactions and approvals (prototype `ftx`, `fappr`)

- **Register** «الحركات المالية»:
  - filters: type, status, fund, account, category, from/to, `needsReview`, search;
  - paging, and a «تحتاج مراجعة» chip.
- **New income / expense / transfer:**
  - drawers with account and category pickers (by direction and fund) and the payee (`SupplierLookupPicker`);
  - the dimension pickers: kitchen, season (`seasons?kitchenId`), beneficiary;
  - edit while Draft, and attachment upload/download/remove while Draft.
- **Workflow buttons** by permission and state: submit, approve, reject {reason}, cancel {reason}, reverse {reason}.
  - The detail shows the reversal links, `hasAttachment` and the history tab.
- **Vendor-receipt drafts:**
  - they arrive with `isSystemGenerated`, possibly no account and `amount: 0`, and `needsReview` + reason;
  - the form makes the accountant pick the account and fix the amount before Submit;
  - the reason is shown as a banner.
- **Approvals inbox** «الاعتمادات» (`Transactions.Approve`) with badge `fAppr`; `fRev` = needs review.
- **Codes with a way out:**
  - `Finance.InsufficientBalance` (show the account balance);
  - `Finance.PeriodReconciled` («الفترة مسوّاة — استخدم عكس الحركة»);
  - `Finance.SelfApproval`;
  - `Finance.AlreadyReversed`;
  - `Finance.AccountRequired` / `AmountRequired` / `CategoryRequired`;
  - `Finance.KitchenOnlyOnKitchenFund`;
  - `Finance.SeasonNotOfKitchen`.

**Proof:**
- Accountant creates, submits and cancels.
- With `RequireDifferentApprover` on, FinanceManager approves and the Accountant gets the SelfApproval message on their own.
- Reverse an approved expense.
- Transfer General → Kitchen, approved.
- A vendor receipt confirmed in Inventory (Storekeeper) appears as a draft → the Accountant completes it → submit → approve.

### W10: Finance 3, sponsorships (prototype `fspn` + the beneficiary and supplier tabs)

- **List:** status, sponsor, beneficiary, `overdueOnly`; badge `fOver`.
- **Drawer:**
  - the schedule with derived status and overdue flag;
  - payments with allocations;
  - totals (expected / received / remaining / overdue);
  - grace and policy.
- **Actions:**
  - create/edit while Draft;
  - activate, amend, suspend (from date), resume, cancel {reason}, complete;
  - **record payment**: a PendingApproval income, with a link to it in approvals.
- **Tabs:**
  - beneficiary drawer «الكفالات» (`/beneficiaries/{id}/sponsorships`);
  - supplier drawer «الكفالات» (`/sponsors/{supplierId}/sponsorships`), plus «إعدادات الكافل» (`graceDays`, `overpaymentPolicy` Reject|Credit, and `isDefault` shown as «الافتراضي العام»).
- **Codes:** `Sponsorship.Overpaid`, `Sponsorship.HasCredit`, `Sponsorship.HasPendingPayments`, `Sponsorship.InvalidTransition`.

**Proof:**
- Monthly sponsorship → activate → pay 1.5 periods → approve → schedule shows paid/partial.
- Suspend and resume. Overpay under Reject → the Arabic 409; under Credit → credit shown.
- A kitchen-only accountant can't open a General sponsor's settings (FIN-FIX-1 C2; if FIN-FIX-1 isn't in the API target, record it).

### W11: Finance 4, reconciliation, reports and badges (prototype `frec`, `frep`)

- **Reconciliation:**
  - list (account, status);
  - create {account, kind CashCount|BankStatement, asOfDate};
  - the **cash count** editor (denomination × count, live total vs system);
  - **bank statement**: statement balance + cleared items from `candidates`;
  - submit {reason when there is a difference}, return-to-draft, approve, cancel.
  - The detail shows the snapshot and the live preview.
  - `Reconciliation.SnapshotChanged` → a banner with «إعادة إلى المسودة».
  - Other codes: `Reconciliation.OpenExists`, `Reconciliation.ReasonRequired`, `Finance.InsufficientBalance` (negative adjustment).
- **Reports** «التقارير المالية» through the existing generic report-registry pattern (one registry for Finance):
  - the 10 reports: fund statement, account statement, balances, cash movement, bank movement, income/expense, kitchen, sponsorships (`groupBy`), overdue aging, register;
  - CSV per report (`Reports.Export`; otherwise the button is hidden, never a 403).
- **Badges:** `fAppr`, `fRev`, `fOver`, invalidated after the writes that change them.

**Proof:**
- Accountant prepares a cash count with a shortage → FinanceManager approves → an `ADJ_` document exists, and a document dated in the period now gets the PeriodReconciled message.
- SnapshotChanged recovery.
- Each report opens as the Accountant, and CSV downloads in Arabic.

### W12: consistency and close-out

- **Latin-letter sweep** (KS-W1 gate) over every routed page and drawer, as all 8 roles.
- **Per-role walkthrough** (the M9.4 F26 shape) for the 8 roles: landing route, main tasks, forbidden-URL check, zero 403 and zero GUID across every page opened.
- **Full chain** once, live:
  - season → plan → split release → PO → receive → top-up → produce → meal cost → R1;
  - vendor receipt → finance draft → approve;
  - close check → close → R2 letters.
- **Docs:**
  - README (7 modules, Finance routes);
  - `CLAUDE.md` (the chain's rules R1–R3);
  - `docs/WEB-CHAIN-CONTRACTS.md` all "used";
  - PROGRESS «Current honest status».

### W13: release

- `git remote -v`.
- If `origin` exists: push `web-chain` (never `master`) and open a **draft PR** into the default branch, noting the API target commit it was built on.
- Without a remote: record it and stop there.
- Never merge.

---

## 4. Counts to confirm

| Item | Value |
|---|---|
| Permission catalog | **184**. Roles: Admin 184, FinanceManager 23, Accountant 17, KitchenManager 45, Cook 25, InventoryManager 78, Storekeeper 39, HR 27. |
| New nav items | 7 (HR 1, Inventory 2, Kitchen 4) + Finance 10. |
| New API routes used | 42 (Kitchen/Inventory/Suppliers) + 76 (Finance) + WA's. |

## 5. Stop rule

The only stop: Postgres or the API won't start after 3 retries. Anything else not covered follows this order:
1. this plan;
2. the named earlier web plan;
3. prototype v3.5;
4. the closest existing screen;
5. the most conservative option.

Record each such choice under "Decisions taken".
