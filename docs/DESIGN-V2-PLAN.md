# Plan: implement design v2 «جمعية الأمل — إعادة تصميم النظام (v2)» in `association_web`

**Source:** the Design canvas `https://claude.ai/artifact/Lz1MjmPwdiiurPQyMjWb2y`. It has 34 artboards: 31 screens at 1440×900, plus the design system, the sidebar and the topbar.

**Copied for Claude Code to** `association_web/design/v2/`: each `*.dc.html` and `canvas.json`. The inline styles in these files are the exact spec.

**Behaviour reference** (unchanged): `design/association-prototype.html` v3.5, `docs/WEB-CHAIN-PLAN.md` and the API contracts.

---

## 1. Review of the design

### 1.1 What it is

It is a **new visual language and a new information architecture**, not a restyle of today's screens.

| | Today (web `master`) | Design v2 |
|---|---|---|
| Look | The prototype look: IBM Plex Sans Arabic, light and dark themes | **White/warm-neutral with teal**:<br>• canvas `#F5F3EE`, cards `#FFFFFF`, borders `#ECE8DF`/`#E7E3DA`;<br>• text `#1C2422`, muted `#5E6966`/`#45514E`;<br>• primary `#0E7C86` (hover `#0B626B`), headings and sidebar `#0B3F52`, tint `#E6F4F3`, accent gold `#F2C14E`;<br>• status tones success/warning/danger/info/neutral (bg/fg/border triples). |
| Type | Plex + Inter | **Tajawal** 400/500/700/800 for Arabic, **Inter** for numbers, codes and money (with `dir="ltr"`). |
| Shape | — | Cards: radius 16, 1px border, a two-layer soft shadow.<br>Buttons: 38px high, radius 10.<br>Pills: radius 999, 12px.<br>Spacing on a 4/8 grid: page padding 32, gaps 16/24. |
| Shell | A sidebar per module (60 items) and a module switcher | **One dark sidebar**, 256px wide, `#0B3F52`:<br>• «الرئيسية» with a badge;<br>• five collapsible module groups;<br>• «التقارير» and «الإعدادات» at the root;<br>• a user card at the bottom.<br>**Topbar** (64px):<br>• global search with `Ctrl K`;<br>• a date chip;<br>• the scope selector (warehouse, kitchen or fund);<br>• notifications and help. |
| IA | 60 nav items, one page per document type | **25 nav items.** Related lists become **tabs of one page**, detail views are **full pages** (not drawers) for employees, beneficiaries, inventory documents, plans and sponsorships, and configuration moves into **one Settings hub** and **one Reports hub**. |

### 1.2 New IA → today's features (the mapping the build follows)

| Design page (artboard) | Route (new) | Absorbs today's |
|---|---|---|
| الرئيسية (Main) | `/home` | **New.** An inbox of items needing action, quick actions, today's KPIs, recent activity. |
| التقارير (Reports) | `/reports?m=&r=` | the three report registries: Inventory 13, Kitchen 9 + meals-by-sponsor, Finance 10 |
| الإعدادات (Settings) | `/settings?s=` | HR lookups (job titles, contract types), leave policy, password policy, warehouses, contribution kinds, inventory settings, beneficiary lookups, kitchen-store managed-from, funds, finance categories, finance settings |
| الموظفون / ملف الموظف (HrEmployees, HrEmployee) | `/employees`, `/employees/:id` | the list, the create form, the employee drawer (all tabs) **as a page**, per-employee permissions, the kitchens tab |
| الإجازات (HrLeave) | `/leaves` | the leaves page and request form (policy moves to Settings) |
| الأقسام (HrOrg) | `/departments` | departments, shown as cards |
| الأدوار (HrRoles) | `/roles` | roles as a two-pane page with the permission matrix |
| المخزون — نظرة عامة (InvOverview) | `/inventory` | the inventory dashboard |
| المستندات (InvDocs, InvDoc, InvDocNew) | `/inventory/documents`, `/inventory/documents/:type/:id`, `/inventory/documents/new?type=` | receipts, distributions, transfers, adjustments, returns and kitchen issues, in **one list**, a detail page and a new-document page |
| طلبات المطابخ (InvKitchenReqs) | `/inventory/kitchen-requests` | kitchen requests, issues and kitchen-return receipts |
| الأرصدة والحركات (InvStock) | `/inventory/stock?tab=` | stock, batches, transactions and batch trace |
| الأصناف (InvProducts) | `/inventory/products?tab=` | products, categories and units |
| المستفيدون / ملف المستفيد (Beneficiaries, Beneficiary) | `/beneficiaries`, `/beneficiaries/:id` | beneficiaries, needs (in the profile) and the sponsorships tab |
| الموردون والمتبرعون (Suppliers) | `/suppliers` | suppliers with a side panel: catalogue, recent receipts, sponsorships |
| المطبخ اليوم (KitToday) | `/kitchen` | the kitchen dashboard, the staff dashboard, ready meals and the pipeline |
| الإنتاج / خطة (KitProduction, KitPlan) | `/kitchen/production?tab=`, `/kitchen/plans/:id` | production orders (with the meal-cost tab), plans, release and meal requests; the plan becomes a stepper page |
| الوجبات الجاهزة والصرف (KitMeals) | `/kitchen/meals` | meal batches, meal distributions and meal waste |
| المواد (KitMaterials) | `/kitchen/materials?tab=` | material requests, deliveries, kitchen stock, write-offs and returns |
| مخزن المطبخ والشراء (KitStore) | `/kitchen/store?tab=` | the kitchen store, POs, store receipts, issues and adjustments |
| الوجبات والوصفات (KitRecipes) | `/kitchen/recipes` | meals, recipes and availability |
| المطابخ والطاقم والمواسم (KitSetup) | `/kitchen/setup?tab=` | kitchens, staff and seasons (the close check, the season report link) |
| الحسابات (FinOverview) | `/finance` | the finance dashboard |
| الحركات والاعتمادات (FinTx) | `/finance/transactions?tab=` | the register, the approvals inbox and the transaction drawer |
| الكفالات / تفاصيل كفالة (FinSponsorships, FinSponsorship) | `/finance/sponsorships`, `/finance/sponsorships/:id` | the list, and the drawer as a page |
| الخزائن والبنوك (FinAccounts) | `/finance/accounts?tab=` | accounts and reconciliations (cash count, bank match) |

### 1.3 Findings: what the build must decide or add

| # | Severity | Finding | Decision / action |
|---|---|---|---|
| D-1 | **HIGH** | **Every old URL changes.** `?open=` deep links, nav badges, the e2e proofs (`w0`–`w12`, `fu1`) and bookmarks all use the old routes. | A **redirect table**: every old route maps to its new page + `tab` + `open`, e.g. `/inventory/receipts?open=X` → `/inventory/documents/receipt/X`. It lives in one `legacy-routes.ts`. The proofs are updated **once**, in D1, with no old route removed. |
| D-2 | **HIGH** | **Three topbar/home features have no API.**<br>(a) Global search across employees, beneficiaries, products and document numbers.<br>(b) «آخر النشاط» (recent activity).<br>(c) The unified inventory documents list: six separately paged lists can't be merged and paged on the client. | **API session DA** (§3): `GET /api/inventory/documents` (the union), `GET /api/search?q=` (permission-filtered) and `GET /api/activity` (from the existing history and audit tables, scoped). Until DA lands, search, activity and the unified list are hidden; there are no fake data. |
| D-3 | MEDIUM | **The design has no notifications API behind the bell.** | The bell lists the non-zero `NavBadgeService` counts the user can see, each with a link. No new API. |
| D-4 | MEDIUM | **Features in the app but not in the design:**<br>• the meal-cost tab (W7);<br>• the R1 production report and R2 season report pages;<br>• the HR «موظفو المطبخ» screen;<br>• the per-employee permission overrides (`/permissions`);<br>• the Inventory kitchen-store overview and POs (`ikstore`, `ipos`);<br>• the supplier catalogue by product;<br>• `/design-system`. | **Keep them all**, restyled into the nearest page:<br>• meal cost = a tab on the order page;<br>• R1/R2 = Reports-hub entries plus the links the design already shows («تقرير الموسم»);<br>• the HR kitchen staff = a tab on `/employees`;<br>• overrides = a tab in the employee profile;<br>• the Inventory kitchen-store view = a tab under «المستندات» for users without `Kitchen.Store.View`;<br>• the catalogue = the supplier panel plus a «حسب الصنف» toggle;<br>• `/design-system` rebuilt from artboard DesignSystem.<br>**Nothing is removed.** |
| D-5 | MEDIUM | **Desktop only.** Every artboard is 1440 wide; there is no tablet or phone layout. | Responsive rules from the tokens:<br>• < 1200: the sidebar collapses to icons;<br>• < 900: the sidebar becomes an off-canvas drawer, the topbar search becomes an icon, grids go to 1 column and tables scroll inside their card.<br>The existing sweep keeps 390/768/1440 (no horizontal page scroll). |
| D-6 | MEDIUM | **Dark theme.** The design is light only; the app has a light/dark toggle today. | **Light only for v2**: hide the toggle and keep the token layer, so dark can come back later. *Owner may overrule.* |
| D-7 | MEDIUM | **Fonts.** FU-1 just self-hosted IBM Plex Sans Arabic + Inter, but the design uses **Tajawal** + Inter from Google. | Self-host **Tajawal** (`@fontsource/tajawal`, OFL, arabic + latin, 400/500/700/800) the FU-1 way, keep Inter, and remove the Plex files. No Google at build or run time. |
| D-8 | LOW | **Contrast.** Placeholder `#9AA39F` on white is **2.59:1**. All the other pairs pass: muted text 5.1–5.7, white on teal 4.95, sidebar text 6.1, gold 6.8. | Placeholder → `#6E7773` (≈ 4.6:1). An axe check is added to the sweep. |
| D-9 | LOW | **Demo content.** The artboards hold demo names, dates and amounts (e.g. «الخميس 24 سبتمبر», «صباح الخير، هالة»). | Everything is bound to real data:<br>• the greeting from the JWT `name` (not `/employees/me`, which needs HR);<br>• the date from `todayCairo()`;<br>• money through `core/format`.<br>A time-of-day greeting only if the owner wants it (default «مرحبًا، {name}»). |
| D-10 | LOW | **Inline approve/reject on Home.** | Shown only for items the user can act on: leave approval, or a finance approve when the user holds the permission and isn't the creator (the SelfApproval rule). Everything else links to its page. |
| D-11 | LOW | **Permissions on the Settings hub.** Its sections come from different modules and permissions. | Each section is gated like today's page: `Settings.View/Update`, the HR lookups, `Identity.PasswordPolicy.*`, `Finance.Funds.*`, `Finance.Categories.*`. A user sees only their sections; with none, the nav item is hidden. |

---

## 2. Web sessions (branch `design-v2` from `master`, one commit and one proof per session)

**Rules for every session:** the web-chain rules are unchanged (zero 403, zero GUID, Arabic only, KPROOF data, BR-007, gates, PROGRESS `## D<n>`, push after every commit). Each session ports the named artboards **pixel-faithfully from their inline styles**, but:
- binds to the real contracts;
- gates actions by permission;
- keeps every behaviour the old screen had, as listed in the web-chain plan and the prototype.

| # | Session | Content | Proof (as the named role, through the real `/login`) |
|---|---|---|---|
| **D0** | **Tokens, fonts, UI kit** | • `styles/_tokens.scss` rewritten from artboard DesignSystem: every colour, the 5 status triples, radii, shadows, spacing and type scale as CSS variables. **No hex values inside components.**<br>• Tajawal self-hosted (D-7); the dark toggle hidden (D-6).<br>• Restyle every `ui/` component to the artboards: button (primary, secondary, ghost, danger; 38/32), card, pill/status-flow (tone triples), field/select/textarea, table (header, row hover, empty), paged-table, drawer (560), metric, empty, toast, reason-dialog, entity-picker, file-drop, meter.<br>• New: `ui/tabs` (ARIA tablist), `ui/page-header` (title, subtitle, actions), `ui/stat-card`, `ui/attention-list`, `ui/stepper` (KitPlan).<br>• `/design-system` rebuilt to match artboard DesignSystem. | `/design-system` renders every component. The axe check has 0 serious issues. Lint, build and tests pass. |
| **D1** | **Shell + IA + redirects** | • `layout/nav.config.ts` = the design sidebar (25 items, 5 groups, the same permissions as today's items, union per merged page).<br>• Sidebar and topbar ported from the Sidebar and Topbar artboards: collapsible groups, active colours, badges, the user card, the date chip.<br>• The scope selector keeps `ScopeStore` / `FundScopeStore`.<br>• The bell follows D-3; search is hidden until DA.<br>• New route tree with `tab`/`open` query state, and `legacy-routes.ts` (D-1). The new pages first host **today's components as tabs**, so that no feature is lost from D1 on.<br>• Update the e2e harness (`data-nav-id`, the w12 nav list) to the new IA. | **All 9 roles:** nav = the design's items for their permissions; landing route correct; every old URL used by `w0`–`w12` and `fu1` redirects correctly, re-run as-is with 0 failures; zero 403/GUID. |
| **D2** | **Home, Reports hub, Settings hub** | • **Home** (Main): the attention list from the existing counts (pending leaves, inventory drafts, open kitchen requests, ready meals, finance approvals, overdue installments) with D-10 inline actions; quick actions by permission; today's KPIs; «آخر النشاط» hidden until DA.<br>• **Reports** (Reports): one page with module tabs, a searchable report list, a filter bar, a result table and export. It reads the three registries unchanged; R1/R2 are listed and open their pages.<br>• **Settings** (Settings): the section list plus panels, holding every config page (D-11). | Admin, HR, Storekeeper, Accountant: each sees only their sections and reports; a setting saved in the hub equals the old page's result; each report opens and exports as before. |
| **D3** | **HR** | HrEmployees, HrEmployee (a **page** with the tabs of today's drawer, plus the permissions and kitchens tabs), HrLeave, HrOrg (cards and drawer), HrRoles (two panes). | HR: create an employee, edit, a leave request → approve on the page and on Home; departments set a manager; roles edit the matrix. Admin: the overrides tab. |
| **D4** | **Inventory** | InvOverview.<br>InvDocs + InvDoc + InvDocNew: the page and the type switch are built **now**, and the **list** reads DA's union endpoint once it lands. Until then it shows the tab per type (today's lists restyled).<br>InvKitchenReqs, InvStock (with batch trace), InvProducts (with the category/unit tabs). | Storekeeper: a receipt → confirm → detail page history; a distribution with a source; a transfer; a kitchen request → issue. InventoryManager: products/categories/units. |
| **D5** | **Beneficiaries + Suppliers** | Beneficiaries, Beneficiary (a page: needs with pause/resume/complete/cancel, distributions, the sponsorship card from Finance, gated), Suppliers (the list plus a side panel with the catalogue, the preferred supplier, recent receipts, sponsorships and sponsor settings). | InventoryManager: a need lifecycle. Accountant: a beneficiary's sponsorship card. Storekeeper: a receipt from a supplier panel. |
| **D6** | **Kitchen** | KitToday, KitProduction (orders + plans + release + produce, **meal-cost tab kept**), KitPlan (stepper page), KitMeals, KitMaterials, KitStore (with POs and receipt against a PO, close-short, the FU-1 draft-receipt links), KitRecipes (with the availability check → production request), KitSetup (kitchens, staff, seasons, close check, R2 link). | The KitchenManager + Cook chain: plan → release → request → (Storekeeper issues) → receive → produce → meal cost → distribute/waste; season close check; PO receive. |
| **D7** | **Finance** | FinOverview, FinTx (register + approvals tabs, transaction drawer, vendor-receipt drafts), FinSponsorships (with the FU-1 totals), FinSponsorship (a page: schedule, payments, actions), FinAccounts (accounts + reconciliation cash count / bank match). | Accountant and FinanceManager: the W9–W11 scenarios on the new pages, including SelfApproval, PeriodReconciled and SnapshotChanged. |
| **D8** | **DA wiring** (after the API session) | Global search (`Ctrl K`, results grouped by module, permission-filtered by the API), Home «آخر النشاط», and the InvDocs union list with paging and filters. Remove the interim per-type tabs from D4. | Search finds an employee (HR), a document number (Storekeeper), a beneficiary; the activity shows only permitted items; the union list pages over more than 200 rows. |
| **D9** | **Close-out** | Remove dead old components that are fully replaced; `legacy-routes.ts` stays.<br>Responsive (D-5), the Latin sweep and the axe check across all pages × 9 roles.<br>README / CLAUDE.md: the new IA, tokens and routing. A PROGRESS honest status. Draft PR. | The full sweep with 0 failures; the per-role walkthrough table; a screenshot of each page at 1440 next to its artboard, attached in PROGRESS (`e2e/cloud/out/`). |

---

## 3. API session DA (`association_api`, branch `design-reads` from `master`; reads only, no migration)

| # | Endpoint | Rules |
|---|---|---|
| DA-1 | `GET /api/inventory/documents?type&status&warehouseId&from&to&search&page&size` | The union of receipts, distributions, transfers, adjustments, returns and kitchen issues as `InventoryDocumentRow(type, id, number, status, date, warehouseId, warehouseNameAr, counterpartyNameAr, lineCount, totalQuantity, createdAtUtc)`.<br>Gate: `RequireAnyPermission` over the six `.View` permissions; each type is included **only** if the caller holds its View permission.<br>Warehouse scope applied, `kind=Main` by default; paged in SQL (`UNION ALL` over projections). |
| DA-2 | `GET /api/search?q&take` | ≥ 2 characters. Groups: employees (HR.Employees.View), beneficiaries, suppliers (the lookup rule), products, document numbers (per module View + scope), sponsorships (Finance). Each group runs only if the permission is held; at most 5 per group, ids and Arabic labels only. |
| DA-3 | `GET /api/activity?take` | The latest events from the existing insert-only history tables: leave status, inventory transactions, kitchen `ProductionOrderStatusHistory`, finance transaction history.<br>Each source only with its View permission and scope, returned as `ActivityItem(atUtc, actorNameAr, textAr, link)`. |

**API rules:**
- AMS0001/AMS0002 (scope guards);
- ProblemDetails;
- resx for any new code;
- a kproof `da1.mjs` proving per-permission inclusion, scope and paging;
- the full suite green;
- `has-pending-model-changes` clean;
- PROGRESS `## DA`, a draft PR.

**Order:** DA can run any time before D8. D0–D7 don't depend on it.

---

## 4. Order, size and risk

- **Order:** D0 → D1 → D2 → D3 → D4 → D5 → D6 → D7 → (DA) → D8 → D9. DA can run in parallel after D1.
- **Size:** 31 screens. D4, D6 and D7 are the largest (several artboards each).
- **Main risk: losing behaviour while restyling.** Mitigated two ways: D1 hosts today's components inside the new pages first, and every session re-runs the relevant old proofs (`w1`–`w11`) through the redirects, in addition to its own proof.
- **Merge:** one draft PR `design-v2 → master` at D9. The branch is pushed after every commit.
