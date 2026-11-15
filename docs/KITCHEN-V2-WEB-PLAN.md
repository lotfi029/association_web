# Kitchen V2 — web plan (KW2)

> **Status (2026-11-15): executed.** KW0–KW8 and KWZ landed on web `kitchen-v2`; the API follow-ups AF-K1…K4 plus the lines
> list, recipe-unit reads and Arabic history notes landed on API `kitchen-v2`. Proofs and outcomes: `PROGRESS.md` `## KW0` …
> `## KWZ`.

Branch: web `kitchen-v2` (from web `inv-v3` @ `5d2f5c2`). Contract: API `kitchen-v2` @ `0f961fd` (KV2 + KV2-RV), read from
`association_api/docs/KV2-RUN-REPORT.md` («Kitchen routes answering 410» and «KV2-RV contract changes»). Owner decision
(2026-11-15): the kitchen IA follows the prototype (`docs/KITCHEN-PROTOTYPE.html`); every old kitchen URL is a redirect.

**Why:** every old kitchen route answers **410** on API `kitchen-v2`. On web `inv-v3` only kitchens/staff, seasons, the staff
dashboard, the kitchen lookups and the active-season store use routes that survive — every other kitchen screen breaks the day the
API ships. **Release:** API `inv-v3` + `kitchen-v2` and both web branches merge to master together (API runbook), never one alone.


### 0. Sources and precedence
BRD `KITCHEN-BRD-FULL.md` v1.4 > API contract (route list at API `kitchen-v2` HEAD, recorded in a new `data/kitchen/kv2-baseline.ts`)
> prototype > old web code. Where the API lacks something the BRD wants, the web shows nothing and the gap goes to §9 (API follow-ups),
never a guess.

### 1. IA (prototype) — `core/nav/ia.ts`, module `kit` «المطبخ»
| Page | Path | Tabs (permission) |
|---|---|---|
| dash «لوحة المطبخ» | `/kitchen` | today (`Kitchen.Dashboard.View` → `/reports/dashboard`), staff (`Kitchen.Kitchens.View`, kept) |
| plan «تخطيط الموسم» | `/kitchen/planning` | season (meal plans + figures, `/seasons/{id}/planning`), operational (`/operational-plans`), schedule (`/schedule`) — `Kitchen.Plans.View` |
| reqs «طلبات الإنتاج» | `/kitchen/requests` | requests (`Kitchen.Production.View`), extras (`Kitchen.Extras.View`, scope null — org-wide approver) |
| lines «بنود الإنتاج» | `/kitchen/lines` | lines (Production.View), runs (`/production-runs`) |
| supply «التوريد والشراء» | `/kitchen/supply` | material requests (`MaterialRequests.View`), transfers to receive (`Deliveries.View`), purchase orders (`Store.View`, Inventory PO list filtered `externalRefType=KitchenLine`) |
| meals «الوجبات الجاهزة والصرف» | `/kitchen/meals` | batches (`Stock.View`), distributions (`MealDistributions.View`), waste (`MealWaste.View`) |
| kstore «مواد المطبخ حسب البند» | `/kitchen/store` | store (`Stock.View`, `/store` attributed/shared per line), returns (`MaterialReturns.View`), write-offs (`MaterialWriteOffs.View`) |
| masters «الوجبات والوصفات» (ref) | `/kitchen/masters` | meals + recipe versions, categories, destinations (`Destinations.View`) |
| setup (kept) | `/kitchen/setup` | kitchens & staff, seasons (close-check, carry-over, sponsors) |
| dellog «سجل الحذف» (ref) | `/kitchen/deletion-log` | log (`Kitchen.Kitchens.View`; the API lists master entries only to an org-wide reader, snapshot only with `Costing.View`) |
Detail pages: `/kitchen/requests/:id`, `/kitchen/lines/:id` (the **line card**, BRD §9.1), `/kitchen/runs/:id`,
`/kitchen/planning/operational/:id`, `/kitchen/meal-plans/:id`, `/kitchen/masters/meals/:id`, `/kitchen/recipe-versions/:id`,
`/kitchen/meals/distributions/:id`. Reports stay in `/reports?m=kitchen`.
**Redirects** (`core/router/legacy-map.ts`/`legacy-routes.ts`): `/kitchen/production[?tab=orders|plans|extras]` → lines / planning
operational / requests extras; `/kitchen/production/:id` → `/kitchen/lines`; `/kitchen/plans[/:id]` → planning operational;
`/kitchen/extras/:id` → requests extras `?open=`; `/kitchen/materials?tab=requests|deliveries|stock|write-offs|returns` → supply /
supply transfers / store / store write-offs / store returns; `/kitchen/recipes` → masters; `/kitchen/store?tab=purchase-orders` → supply;
the three R1/plan/R2 report routes → line card / planning / season report; existing older redirects re-pointed (chain ≤ 1 hop).
Old ids (orders, plans, deliveries) are gone after the reset → a redirect lands on the list, never a 404 drawer.

### 2. Data layer (`data/kitchen/`)
Delete the 14 removed clients (meals, meal-batches, meal-distributions, meal-waste, material-requests/returns/write-offs,
kitchen-deliveries, production-plans/orders, meal-cost, kitchen-stock, kitchen-reports, season-reports, production-requests, the
extras client's removed methods, `kitchen-plan-index`). New clients, one per API endpoint file: `kitchen-masters-api`
(categories, meals, recipe versions + ingredients/activate/freeze, destinations, `/api/kitchens/{id}/store`), `kitchen-planning-api`,
`production-requests-api`, `production-lines-api` (+ supply-plan, request-materials, plan, sponsor, cancel, run-preview, card,
close-out, close-short), `production-runs-api`, `kitchen-supply-api` (material-requests, transfers + receive, store, plan-suggestions),
`kitchen-materials-api` (returns, write-offs), `meals-out-api`, `kitchen-reports-api` (12 `/reports/*`), `kitchen-delete-api`
(generic `preview(route,id)` / `delete(route,id,{reason,cascade,token})` over the API's 19 resources + deletion log), extras client
kept and re-shaped. Models mirror the API contracts (nullable money). Kept: kitchens, seasons, staff, lookups, active-season store.
`ReferenceStore.meals()` → `/api/kitchen/meals` (purchase-order drawer reads it). `badge-invalidation.interceptor` regexes → `/api/kitchen/`.
Badges (`kitchen-badge-sources.ts`): `pendTrf` transfers InTransit to receive, `readyLn` lines Ready, `draftKmd` distributions
Draft/Approved, `expMeals` from `/reports/dashboard`, `xtrPend`/`xtrAct` derived from `/extras?status=` (no badge route, AF-K4).

### 3. Permissions (`core/permissions/permissions.ts`, R2)
Mirror API catalog **213**: add `Kitchen.Destinations.View/Manage`, `Kitchen.MealDistributions.OverrideBatch`, the 11 group
`*.Delete`, `Kitchen.Delete.WithEffects/ClosedSeason/Season/Kitchen`. Every button = permission AND state (from the API's status /
`allowedActions` where given). Zero 403 sweep per role (Admin, KitchenManager, Cook, FinanceManager, InventoryManager, Storekeeper).

### 4. Labels
`util/enum-labels.ts` + `ui/status-flow` `STATUS_MAP`: KV2 statuses (request, line, run, operational plan, meal plan action,
distribution mode/status, recipe mode, supply source, line movement kinds, deletion entity) copied from API `KitchenLabels.cs` /
`KitchenCsvLabels.cs` — both-repos rule. Drop the removed KX/KW labels only after a grep shows no use.

### 5. Phases (one commit each on web `kitchen-v2`, gates every phase: `ng lint`, `ng build`, hex/date/nameen/resource gates,
`node scripts/kv2-route-gate.mjs` = no source file calls a 410 route)
- **KW0** baseline + clients + permissions + labels + route gate; delete dead clients; IA/redirect skeleton (pages render «قيد الإعداد»
  only behind the new tabs — never a broken call). Home: KPI and pending-extras widget re-pointed; sponsor profile kitchen tab hidden
  until AF-K1.
- **KW1** masters: meal categories, meals (quick-create), recipe versions (Per Meal / Per Batch, ingredient units with frozen factor,
  activate, freeze, copy), destinations.
- **KW2** planning: season planning view (meal plans, targets, figures from the API only), operational plans (create/edit/approve/
  cancel/missed reason, history), schedule.
- **KW3** requests: production requests (create with lines, approve, request materials), plan suggestions, extras re-shaped (rows of a
  line; preview money only with Costing.View or Extras.Approve).
- **KW4** lines: line list + **line card** (one builder view of `/card`: materials balance, retained/shared/pending, runs, movements,
  cost block — «—» when null), supply plan dialog, request materials, plan/sponsor change, cancel (warns requests are cancelled),
  close-out / close-short, runs (run-preview → confirm, `servings ≤ maxProducible`, 3 decimals, variance reason).
- **KW5** supply & store: material requests (cancel only while transfer Draft and PO absent/Draft/Cancelled — `Request.PurchaseLive`),
  transfers to receive (shortfall reason, transit loss), kitchen POs (Inventory PO list/drawer filtered to KitchenLine, link to line),
  store per line, returns (to an active main warehouse), write-offs (confirm/cancel). Resolve every `INV3-KITCHEN-DEFERRED` marker
  in Inventory screens (SI to kitchen stays disabled — the API keeps it 400; kitchen-stores tab reads `/api/kitchens/{id}/store`).
- **KW6** meals out: batches, distributions (3 modes, destinations, approve → dispatch (FEFO, OverrideBatch) → deliver with each line
  once, shortfall waste, cancel), meal waste.
- **KW7** seasons + reports: season close-check incl. open store documents, carry-over close, cancel, sponsors; 12 reports in the
  registry (`ams-report-shell`, X-Total-Count paging, money redacted, no CSV — D-19); season report with its sponsor section
  replaces R2; dashboard.
- **KW8** delete UX: one `kitchen-delete-dialog` (preview → impact list → reason → «حذف مع التبعات» tick when `cascadeRequired`,
  WithEffects/ClosedSeason gates, 409 `Delete.PlanChanged` → reload preview) on every deletable row; deletion log page.
  Proofs never complete a delete of shared dev data except on rows they created (KPROOF) — BR-007 for the web rule.
- **KWZ** e2e: retire/port kitchen scripts (d6, w3–w7, kxw*, rv kitchen parts) to `e2e/cloud/kw2-*.mjs` driving the full chain
  (season → meal/recipe → plan → request → supply/receive → run → batch → distribution → reports → delete) per role, R1 no-GUID
  sweep, Arabic sweep (w12), zero-403; PROGRESS `## KW2-*`; CLAUDE.md `## KV2 (web)` rules.

### 6–8. Rules carried into every phase
Names never ids (R1; meals/items/warehouses/destinations resolved); money «—» when null (never 0); a 409/400 shows the server's
`detail`; `safeHttpResource` only; quick-create for every «جديد»; `PagingQuery` for paged reports; kitchen lists are unpaged
(API Take 500) → client paging.

### 9. API follow-ups (recorded, not built by the web)
- **AF-K1** `/api/kitchen/reports/sponsors` named in the 410 table does not exist (sponsors are a section of `/reports/season/{id}`);
  either add a per-sponsor kitchen summary route or correct the 410 text — the sponsor profile's «رعاية المطبخ» tab waits on it.
- **AF-K2** BRD MD-8 delivery proof attachment has no route.
- **AF-K3** permissions that gate nothing (Costing.Manage, Store.Operate, MaterialRequests.Create/Reject, MaterialReturns.Create/
  Cancel, Reports.Export): the web hides nothing on them; confirm or remove.
- **AF-K4** there is no `/api/kitchen/extras/badge` route: `xtrPend`/`xtrAct` are derived from `GET /api/kitchen/extras?status=`; add a badge route if the list read is too heavy.


## 10. The API contract (generated from API `Kitchen.Infrastructure/Endpoints/*.cs` @ `0f961fd`)

Every route below exists; nothing else is called. `KW0` records this list in `data/kitchen/kv2-baseline.ts`, and the route gate
fails on any kitchen URL not in it or in the 410 table.

**Delete routes** (`DeleteEndpoints.Resources`, 19 resources): `GET <route>/{id}/delete-preview` and `DELETE <route>/{id}` (body
`{ reason, cascade, token }`), gated by the group's delete permission: production-runs, production-lines (`Kitchen.Production.Delete`),
production-requests (`Kitchen.Requests.Delete`), material-requests, returns, write-offs, extras, meal-batches and meal-waste
(`Kitchen.MealWaste.Delete`), meal-distributions, operational-plans and meal-plans (`Kitchen.Plans.Delete`), destinations and
season-sponsors (`Kitchen.Masters.Delete`), meal-categories, recipe-versions and meals (`Kitchen.Meals.Delete`), seasons
(`Kitchen.Delete.Season`), `/api/kitchens` (`Kitchen.Delete.Kitchen`). All under `/api/kitchen` except the kitchens themselves.

**KitchenEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchens` | Kitchen.Kitchens.View |
| GET | `/api/kitchens/mine` | authenticated |
| GET | `/api/kitchens/staff-candidates` | Kitchen.Kitchens.AssignStaff |
| POST | `/api/kitchens` | Kitchen.Kitchens.Create |
| PUT | `/api/kitchens/{id:guid}` | Kitchen.Kitchens.Update |
| PUT | `/api/kitchens/{id:guid}/active` | Kitchen.Kitchens.ChangeStatus |
| GET | `/api/kitchens/{id:guid}/staff` | Kitchen.Kitchens.AssignStaff |
| POST | `/api/kitchens/{id:guid}/staff` | Kitchen.Kitchens.AssignStaff |
| DELETE | `/api/kitchens/{id:guid}/staff/{employeeId:guid}` | Kitchen.Kitchens.AssignStaff |

**SeasonEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchen/seasons` | Kitchen.Seasons.View |
| GET | `/api/kitchen/seasons/{id:guid}` | Kitchen.Seasons.View |
| POST | `/api/kitchen/seasons` | Kitchen.Seasons.Manage |
| PUT | `/api/kitchen/seasons/{id:guid}` | Kitchen.Seasons.Manage |
| POST | `/api/kitchen/seasons/{id:guid}/activate` | Kitchen.Seasons.Manage |
| POST | `/api/kitchen/seasons/{id:guid}/cancel` | Kitchen.Seasons.Manage |
| GET | `/api/kitchen/seasons/{id:guid}/close-check` | Kitchen.Seasons.View |
| POST | `/api/kitchen/seasons/{id:guid}/close` | Kitchen.Seasons.Manage |
| GET | `/api/kitchen/seasons/{id:guid}/sponsors` | Kitchen.Seasons.View |
| POST | `/api/kitchen/seasons/{id:guid}/sponsors` | Kitchen.Seasons.Manage |
| PUT | `/api/kitchen/seasons/sponsors/{sponsorId:guid}` | Kitchen.Seasons.Manage |
| PUT | `/api/kitchen/seasons/sponsors/{sponsorId:guid}/active` | Kitchen.Seasons.Manage |

**MasterEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchen/meal-categories` | Kitchen.Meals.View |
| POST | `/api/kitchen/meal-categories` | Kitchen.Meals.Update |
| PUT | `/api/kitchen/meal-categories/{id:guid}` | Kitchen.Meals.Update |
| PUT | `/api/kitchen/meal-categories/{id:guid}/active` | Kitchen.Meals.Update |
| GET | `/api/kitchen/meals` | Kitchen.Meals.View |
| GET | `/api/kitchen/meals/{id:guid}` | Kitchen.Meals.View |
| POST | `/api/kitchen/meals` | Kitchen.Meals.Create |
| PUT | `/api/kitchen/meals/{id:guid}` | Kitchen.Meals.Update |
| PUT | `/api/kitchen/meals/{id:guid}/active` | Kitchen.Meals.ChangeStatus |
| POST | `/api/kitchen/meals/{id:guid}/recipe-versions` | Kitchen.Meals.Update |
| GET | `/api/kitchen/recipe-versions/{id:guid}` | Kitchen.Meals.View |
| PUT | `/api/kitchen/recipe-versions/{id:guid}` | Kitchen.Meals.Update |
| POST | `/api/kitchen/recipe-versions/{id:guid}/ingredients` | Kitchen.Meals.Update |
| PUT | `/api/kitchen/recipe-versions/{id:guid}/ingredients/{ingredientId:guid}` | Kitchen.Meals.Update |
| DELETE | `/api/kitchen/recipe-versions/{id:guid}/ingredients/{ingredientId:guid}` | Kitchen.Meals.Update |
| POST | `/api/kitchen/recipe-versions/{id:guid}/activate` | Kitchen.Meals.Update |
| POST | `/api/kitchen/recipe-versions/{id:guid}/freeze` | Kitchen.Meals.Update |
| GET | `/api/kitchen/destinations` | Kitchen.Destinations.View |
| POST | `/api/kitchen/destinations` | Kitchen.Destinations.Manage |
| PUT | `/api/kitchen/destinations/{id:guid}` | Kitchen.Destinations.Manage |
| PUT | `/api/kitchen/destinations/{id:guid}/active` | Kitchen.Destinations.Manage |
| GET | `/api/kitchens/{id:guid}/store` | Kitchen.Kitchens.View |

**PlanningEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchen/seasons/{id:guid}/planning` | Kitchen.Plans.View |
| GET | `/api/kitchen/schedule` | Kitchen.Plans.View |
| POST | `/api/kitchen/meal-plans` | Kitchen.Plans.Create |
| GET | `/api/kitchen/meal-plans/{id:guid}` | Kitchen.Plans.View |
| GET | `/api/kitchen/meal-plans/{id:guid}/history` | Kitchen.Plans.View |
| PUT | `/api/kitchen/meal-plans/{id:guid}/target` | Kitchen.Plans.Update |
| GET | `/api/kitchen/operational-plans` | Kitchen.Plans.View |
| GET | `/api/kitchen/operational-plans/{id:guid}` | Kitchen.Plans.View |
| GET | `/api/kitchen/operational-plans/{id:guid}/history` | Kitchen.Plans.View |
| POST | `/api/kitchen/operational-plans` | Kitchen.Plans.Create |
| PUT | `/api/kitchen/operational-plans/{id:guid}` | Kitchen.Plans.Update |
| POST | `/api/kitchen/operational-plans/{id:guid}/approve` | Kitchen.Plans.Approve |
| POST | `/api/kitchen/operational-plans/{id:guid}/cancel` | Kitchen.Plans.Approve |
| PUT | `/api/kitchen/operational-plans/{id:guid}/missed-reason` | Kitchen.Plans.Update |

**ProductionEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchen/production-requests` | Kitchen.Production.View |
| GET | `/api/kitchen/production-requests/{id:guid}` | Kitchen.Production.View |
| POST | `/api/kitchen/production-requests` | Kitchen.Production.Create |
| PUT | `/api/kitchen/production-requests/{id:guid}` | Kitchen.Production.Create |
| POST | `/api/kitchen/production-requests/{id:guid}/lines` | Kitchen.Production.Create |
| POST | `/api/kitchen/production-requests/{id:guid}/approve` | Kitchen.Production.Create |
| POST | `/api/kitchen/production-requests/{id:guid}/request-materials` | Kitchen.MaterialRequests.Submit |
| GET | `/api/kitchen/production-lines/{id:guid}` | Kitchen.Production.View |
| PUT | `/api/kitchen/production-lines/{id:guid}` | Kitchen.Production.Create |
| PUT | `/api/kitchen/production-lines/{id:guid}/plan` | Kitchen.Production.Create |
| PUT | `/api/kitchen/production-lines/{id:guid}/sponsor` | Kitchen.Production.Create |
| POST | `/api/kitchen/production-lines/{id:guid}/cancel` | Kitchen.Production.Cancel |
| GET | `/api/kitchen/production-lines/{id:guid}/supply-plan` | Kitchen.Production.View |
| POST | `/api/kitchen/production-lines/{id:guid}/request-materials` | Kitchen.MaterialRequests.Submit |
| GET | `/api/kitchen/plan-suggestions` | Kitchen.Production.View |
| GET | `/api/kitchen/material-requests` | Kitchen.MaterialRequests.View |
| GET | `/api/kitchen/material-requests/{id:guid}` | Kitchen.MaterialRequests.View |
| POST | `/api/kitchen/material-requests/{id:guid}/cancel` | Kitchen.MaterialRequests.Cancel |
| GET | `/api/kitchen/transfers` | Kitchen.Deliveries.View |
| POST | `/api/kitchen/transfers/{docId:guid}/receive` | Kitchen.Deliveries.Receive |
| GET | `/api/kitchen/store` | Kitchen.Stock.View |
| GET | `/api/kitchen/extras` | Kitchen.Extras.View |
| GET | `/api/kitchen/extras/preview` | Kitchen.Extras.Create |
| GET | `/api/kitchen/extras/{id:guid}` | Kitchen.Extras.View |
| POST | `/api/kitchen/extras` | Kitchen.Extras.Create |
| POST | `/api/kitchen/extras/{id:guid}/approve` | Kitchen.Extras.Approve |
| POST | `/api/kitchen/extras/{id:guid}/reject` | Kitchen.Extras.Approve |
| POST | `/api/kitchen/extras/{id:guid}/cancel` | Kitchen.Extras.Cancel |

**RunEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchen/production-lines/{id:guid}/run-preview` | Kitchen.Production.View |
| GET | `/api/kitchen/production-lines/{id:guid}/card` | Kitchen.Production.View |
| POST | `/api/kitchen/production-lines/{id:guid}/close-out` | Kitchen.Production.Produce |
| POST | `/api/kitchen/production-lines/{id:guid}/close-short` | Kitchen.Production.Cancel |
| GET | `/api/kitchen/production-runs` | Kitchen.Production.View |
| GET | `/api/kitchen/production-runs/{id:guid}` | Kitchen.Production.View |
| POST | `/api/kitchen/production-runs` | Kitchen.Production.Produce |
| GET | `/api/kitchen/returns` | Kitchen.MaterialReturns.View |
| POST | `/api/kitchen/returns` | Kitchen.MaterialReturns.Confirm |
| GET | `/api/kitchen/write-offs` | Kitchen.MaterialWriteOffs.View |
| GET | `/api/kitchen/write-offs/{id:guid}` | Kitchen.MaterialWriteOffs.View |
| POST | `/api/kitchen/write-offs` | Kitchen.MaterialWriteOffs.Create |
| POST | `/api/kitchen/write-offs/{id:guid}/confirm` | Kitchen.MaterialWriteOffs.Confirm |
| POST | `/api/kitchen/write-offs/{id:guid}/cancel` | Kitchen.MaterialWriteOffs.Create |

**MealOutEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchen/meal-batches` | Kitchen.Stock.View |
| GET | `/api/kitchen/meal-batches/{id:guid}` | Kitchen.Stock.View |
| GET | `/api/kitchen/meal-distributions` | Kitchen.MealDistributions.View |
| GET | `/api/kitchen/meal-distributions/{id:guid}` | Kitchen.MealDistributions.View |
| POST | `/api/kitchen/meal-distributions` | Kitchen.MealDistributions.Create |
| POST | `/api/kitchen/meal-distributions/{id:guid}/approve` | Kitchen.MealDistributions.Confirm |
| POST | `/api/kitchen/meal-distributions/{id:guid}/dispatch` | Kitchen.MealDistributions.Confirm |
| POST | `/api/kitchen/meal-distributions/{id:guid}/deliver` | Kitchen.MealDistributions.Confirm |
| POST | `/api/kitchen/meal-distributions/{id:guid}/cancel` | Kitchen.MealDistributions.Cancel |
| GET | `/api/kitchen/meal-waste` | Kitchen.MealWaste.View |
| POST | `/api/kitchen/meal-waste` | Kitchen.MealWaste.Create |

**ReportEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchen/reports/dashboard` | Kitchen.Dashboard.View |
| GET | `/api/kitchen/reports/season/{seasonId:guid}` | Kitchen.Reports.View |
| GET | `/api/kitchen/reports/missed` | Kitchen.Reports.View |
| GET | `/api/kitchen/reports/planning-history` | Kitchen.Reports.View |
| GET | `/api/kitchen/reports/production-cost` | Kitchen.Reports.View |
| GET | `/api/kitchen/reports/materials` | Kitchen.Reports.View |
| GET | `/api/kitchen/reports/production-time` | Kitchen.Reports.View |
| GET | `/api/kitchen/reports/production-requests` | Kitchen.Reports.View |
| GET | `/api/kitchen/reports/cost-per-serving` | Kitchen.Reports.View |
| GET | `/api/kitchen/reports/transfers` | Kitchen.Reports.View |
| GET | `/api/kitchen/reports/distribution` | Kitchen.Reports.View |
| GET | `/api/kitchen/reports/expiry` | Kitchen.Reports.View |

**DeleteEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchen/deletion-log` | Kitchen.Kitchens.View |
| GET | `/api/kitchen/deletion-log/{id:guid}` | Kitchen.Kitchens.View |

**LookupEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchen/lookups/employees` | Kitchen.Kitchens.View |
| GET | `/api/kitchen/lookups/products` | Kitchen.Kitchens.View |
| GET | `/api/kitchen/lookups/warehouses` | Kitchen.Kitchens.View |
| GET | `/api/kitchen/lookups/beneficiaries` | Kitchen.MealDistributions.View |

**KitchenStaffDashboardEndpoints.cs**

| Verb | Route | Gate |
|---|---|---|
| GET | `/api/kitchen/staff-dashboard` | Kitchen.Kitchens.View |
| GET | `/api/kitchen/staff/by-employee/{employeeId:guid}` | Kitchen.Kitchens.View |
