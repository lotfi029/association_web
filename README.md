# association_web

Angular 22 web client for the Association API (HR/Identity, Inventory, Suppliers, Beneficiaries, Kitchen, Finance).
Arabic-only, RTL. Modular monolith,
mirroring the backend's shape (`core` / `ui` / `util` / `layout` / `features/*`).

The backend lives at `../accosiation_api` (sibling repo, read-only from here). See its `CLAUDE.md`
for the API's own rules.

Plans, reviews, prompts, design prototypes and the old session log (`PROGRESS.md`) were removed on 2026-12-18/19. They
remain in git history: here, and in the `lotfi029/association_docs` repo at commit `66e2d8f` under `history/web/` (old paths
kept, for example `history/web/docs/DESIGN-V2-PLAN.md`). A `docs/...` or `design/...` path below or in a code comment
points there. The docs of the app as built live in `lotfi029/association_docs`.

## Development server

The API ships with `Cors:AllowedOrigins` empty (`appsettings.json`), so a browser call to
`http://localhost:5280` from `http://localhost:4200` is blocked by CORS. Development uses the
Angular CLI dev-server proxy instead — see `proxy.conf.json`, which maps `/api` to
`http://localhost:5280`. This keeps every request same-origin, so CORS never applies and the API
needs no change to start work.

1. Start the API's Postgres: `docker compose up -d` in `../accosiation_api`.
2. Start the API: `dotnet run --project ../accosiation_api/src/Api` (plain HTTP, `:5280` — see
   deployment note 3 below for why `https://` is not used).
3. `ng serve` here. The app proxies `/api/*` to the API automatically.

## Building

```bash
ng build --configuration production
```

## Linting

```bash
ng lint
```

Enforces the `core`/`ui`/`util`/`layout`/`feature` module boundary via `eslint-plugin-boundaries` —
`ui` may import only `util`; `core` may never import `feature`; no `feature` may import another
`feature`. This mirrors the two Roslyn analyzers (`AMS0001`/`AMS0002`) the API repo uses to enforce
its own boundaries in `src/Ams.Analyzers`.

BS adds two source gates beside `scripts/hex-gate.sh` (all three run in CI): `scripts/date-gate.sh` (no `| date`, native
date input, `toLocale*`, raw `…Date` interpolation or Arabic-Indic digit) and `scripts/nameen-gate.sh` (no English-name
field).

## Testing hooks

The cloud live proofs (`e2e/cloud/*.mjs`, Playwright + headless Chromium, see
`docs/WEB-CHAIN-CLOUD-SETUP.md`) read the navigation through exactly two attributes, and nothing else in
the app exists for tests:

| Attribute | Where | Value |
|---|---|---|
| `data-mod-id` | each collapsible group of the sidebar (`layout/shell/app-sidebar.ts`) | the IA group id (`hr`, `inv`, `bensup`, `kit`, `fin`) |
| `data-nav-id` | each nav link of the sidebar | the page id of `core/nav/ia.ts` (the design-v2 artboards' `active` keys: `emps`, `invdocs`, `kprod`, `ftx`, …) |
| `data-tab-id` | each tab of a hub page (`layout/hub/hub-page.ts`), and each item of a side-list hub (Reports, Settings) | the tab id in `ia.ts` (`?tab=` / `?m=` / `?s=`) |

Cloud bring-up: `scripts/cloud-setup-web.sh` (idempotent). Proofs: `node e2e/cloud/w<n>.mjs` (web chain) and
`node e2e/cloud/d<n>.mjs` (design v2, D0–D9; `d9.mjs [Role…]` is the full sweep — every page × tab × role: 403, GUIDs,
Arabic only, axe, 390/768/1440)
(screenshots in `e2e/cloud/out/`, git-ignored). Contract inventory: `node scripts/contract-inventory.mjs`
→ `docs/WEB-CHAIN-CONTRACTS.md`. Pre-commit secret gate: `scripts/secret-grep.sh`.

## Modules and navigation (design v2)

The UI follows design v2 (`docs/DESIGN-V2-PLAN.md`, the artboards in `design/v2/`): Tajawal + Inter (self-hosted,
`public/fonts/`), the tokens in `src/styles/_tokens.scss` (components use tokens only — `scripts/hex-gate.sh`), light
theme only. The navigation is one table, **`core/nav/ia.ts`** (pure data): Home, five groups, Reports and Settings —
**28 nav items**, each a *hub page* whose tabs host the screens (76 tabs). A page shows when any of its tabs is allowed;
a tab shows only with its old route's own guard (`anyOf` / `allOf`), so the permissions per screen are unchanged
(`canMatch: permissionGuard(...)` on every route, every call gated like its button — zero 403). The permission catalog is
201 (`core/permissions/permissions.ts`; Finance rev. 2 added 16, FR-017 4; BS removed Needs ×5 and
`Distributions.OverrideEntitlement` and added `Beneficiaries.Delete` and `Beneficiaries.Attachments.View/Manage`).

| Group | Pages (path, tabs) |
|---|---|
| **الرئيسية** | `/home` — greeting, «بحاجة إلى إجراء» (inline leave / finance approvals), quick actions, KPIs, «آخر النشاط» |
| **الموارد البشرية** `hr` | الموظفون `/employees` (3) · الإجازات والأذونات `/leaves` (1) · الأقسام `/departments` (1) · الأدوار والصلاحيات `/roles` (1) |
| **المخزون** `inv` | نظرة عامة `/inventory` (1) · حركات المخزون `/inventory/stock-entries` · الجرد `/inventory/stock-counts` · أوامر الشراء ومخازن المطابخ (INV2; the old `/inventory/documents` URLs redirect) · طلبات المطابخ `/inventory/kitchen-requests` (3) · الأرصدة والحركات `/inventory/stock` (3) · الأصناف `/inventory/products` (2) |
| **المستفيدون والموردون** `bensup` | المستفيدون `/beneficiaries` (1) · الموردون والمتبرعون `/suppliers` (2) |
| **المطبخ** `kit` | اليوم `/kitchen` (2) · الإنتاج `/kitchen/production` (3: + «المواد الإضافية», no header kitchen) · الوجبات الجاهزة والصرف `/kitchen/meals` (3) · المواد `/kitchen/materials` (5) · مخزن المطبخ والشراء `/kitchen/store` (2) · الوجبات والوصفات `/kitchen/recipes` (1) · المطابخ والطاقم والمواسم `/kitchen/setup` (2) |
| **الحسابات** `fin` | نظرة عامة `/finance` (1) · الحركات والاعتمادات `/finance/transactions` (4: + التسويات البسيطة، المستحقات المفتوحة) · القرض الحسن `/finance/loans` (4) · الأصول الثابتة `/finance/assets` (3) · الرواتب `/finance/payroll` (1) · الكفالات `/finance/sponsorships` (2: لوحة الكفالات، الكفالات) · الخزائن والبنوك `/finance/accounts` (2) |
| **التقارير / الإعدادات** | `/reports?m=` (3 modules' registries + R1/R2) · `/settings?s=` (11 sections, + فئات الأصول) |

**Routing.** `app.routes.ts` → `app.pages.ts` (app-root, may reach every feature): one route per hub page
(`layout/hub/hub-page.ts`, its tab from `?tab=` — `?m=` / `?s=` on Reports / Settings —, resolved by `ia.ts` `resolveTab`), `?open=<id>` opens a list's drawer
(`core/router/drawer-param.ts`), `?new=1` its create form (`core/router/new-param.ts`; the IA `actions` — «مستند جديد»,
«جديد», «تسجيل حركة» — link there). **Detail pages** render today's drawer inline (`ui/drawer` `amsDrawerPage`), GUID-only
routes guarded like their list: `/employees/:id`, `/beneficiaries/:id`, `/inventory/documents/:type/:id`,
`/kitchen/production/:id`, `/kitchen/plans/:id`, `/kitchen/extras/:id`, `/finance/sponsorships/:id`, `/finance/loans/:id`, `/finance/payroll/:id`
(generic `layout/detail/detail-page.ts`); a
record outside the caller's scope reads «غير موجود أو خارج نطاقك» («… صناديقك» for Finance, R3). **Every old URL** of the
pre-v2 router (68 leaf routes, ± `?open=`) redirects to its page + tab with its query (`core/router/legacy-routes.ts`
over `legacy-map.ts`; `legacy-routes.spec.ts` and `e2e/cloud/d1.mjs` prove all of them).

**FR-017 extra materials** (`docs/KITCHEN-EXTRAS-WEB-PLAN.md`, KXW-0…KXW-5): «المواد الإضافية» is a tab of «الإنتاج»
with scope null — the FinanceManager, who approves org-wide with no KitchenStaff row, sees that tab alone and no kitchen
picker. One request form (`features/kitchen/extras/form`, opened stacked from the order and plan drawers, or by
`?new=1&order=|plan=`), one detail drawer (`extras/drawer`, with the reduce dialog), one «مواد إضافية» section on the order
and plan drawers; Home lists the approvable extras with an inline «اعتماد»; the reports hub has «المواد الإضافية» (the
server's CSV); Inventory and Kitchen request screens carry the «إضافي · KXR_… · meal · reason» pill. Proofs:
`e2e/cloud/kxw1.mjs` … `kxw4.mjs`, `kxw.mjs` (every role).

**Finance rev. 2** (`docs/FINANCE-R2-WEB-PLAN.md`, run R2W0–R2W9 + R2W-FU): القرض الحسن (G1-B workspace: لوحة with the
center → village filter and the worklist, the loans sheet, «تنتظر اعتمادك», setup; the register wizard G3-B, the one
collection dialog G4-B, the loan page G5-B with print), التسويات البسيطة (G6-A: «هل دخلت أو خرجت فلوس…؟» → template cards
with an ⓘ line per field and the API's sentence; open amounts settled through the income / expense drawer's settles mode),
الأصول الثابتة (G7-B cards, two-step wizard, «سجّل الأصل» from an asset-purchase expense, the monthly depreciation run),
الرواتب (G8-B months timeline + three-step sheet, one account per fund). The loan pages are `scope: null` (the loan fund,
FundAccess on the API); a caller outside it reads «ليس لديك وصول إلى صندوق القرض الحسن — اطلب من المدير المالي إضافتك».
Payroll is `scope: null` too (a sheet spans funds); entries and assets pass the header fund as `fundId`. R2W-FU (API
master with R2-FIX-1 + R2-FIX-2) put every screen on the real reads — no fallback read is left: «تنتظر اعتمادك» from
`/loans/pending`, the «التحصيلات» register, the document links (قرض / سداد مستحق / رواتب), «قرض قائم» (existing loans, the
wizard's opening mode), the asset purchase picker, payroll «المتاح», «نقل عهدة» for the Accountant, and «منها قروض قائمة
عند البدء» in the two reports.

**Beneficiary and sponsorship changes** (BS, `ben-sponsor-changes-web`, coupled to API PR #30 `ben-sponsor-changes`;
contract in `data/reference/bs-baseline.ts`):
- **dates:** dd/mm/yyyy everywhere (dd/mm/yyyy HH:mm Cairo for instants), Latin digits:
  - one formatter, `util/date.ts`, plus `<ams-date>` in templates;
  - one date field, `ams-field kind="date" | "month"` — a masked text input with a calendar dialog, ISO in and out, never
    a native date input;
  - the gate is `scripts/date-gate.sh`;
- **Arabic-only data:** no English-name field or key (`scripts/nameen-gate.sh`);
- **Needs removed:** «الاحتياجات» is gone; its old URL lands on the beneficiary list;
- **beneficiaries:**
  - 1..10 case types (`ui/check-list`) and an optional priority pill (`priorityVariant`), with filters and a
    «ترتيب حسب الأولوية» sort;
  - settings «أولويات المستفيدين» (rank, colour token, deactivate, no delete);
  - attachments: lazy authenticated thumbnails ≤ 4 in flight, a lightbox, uploads one at a time, remove through
    `ams-confirm-dialog`;
  - delete for an inactive, unlinked beneficiary (Admin; the server's «(منها N ملغاة)» usages shown when refused);
- **sponsorships:**
  - open-ended (no end date);
  - payments FIFO with advance;
  - «جدول الشهور», with statuses from the API's own fields (`monthStatus`; lateness is the server's `isOverdue`);
  - Amend «جعلها مفتوحة المدة»;
  - grace-only sponsor settings;
- **«لوحة الكفالات»** (the first tab of الكفالات), with the owing sponsors and «اتصال / واتساب» (`util/phone.ts`);
- **reports:** R-S1 «ملخص الكفالات الشهري», R-S2 «المطلوب من الكفلاء», R-S3 «مصروفات الكفالات», and R-S4 «الكفالات
  المتأخرة» (0-based `pageSize` paging read from `X-Total-Count`).

Proofs: `e2e/cloud/bsw0.mjs` … `bsw5b.mjs`.

**Search and activity** (association_api `design-reads`, DA): the topbar search (Ctrl K) reads `GET /api/search` and Home
«آخر النشاط» `GET /api/activity` — both filtered by the caller's permissions and scope on the server
(`data/reference/discovery-api.service.ts`); «حركات المخزون» reads `GET /api/inventory/stock-entries` (server paging; INV2 replaced the documents union).

**Cross-module document chains** (built and live-verified across M3–M7, not merely wired): Inventory
receipt → distribution; Inventory kitchen-issue → Kitchen delivery (receive short with a reason) →
Kitchen stock; Kitchen material-return → Inventory kitchen-return-receipt → Inventory stock; Kitchen
production plan → generated material-request / production orders → production → meal batch →
Kitchen meal-distribution (FEFO-consumed) / meal-waste.

**Reports** (hosted by the `/reports?m=` hub since design v2; the old `reports/:key` URLs redirect there) share one generic, config-driven page per
module (`features/inventory/reports/report-registry.ts`, `features/kitchen/reports/report-registry.ts`)
rather than one bespoke component per report (Finance has its own registry,
`features/finance/reports/finance-report-registry.ts`, for its 15 statement-shaped reports — server CSV except «صندوق القرض الحسن», which is listed only with `Finance.Loans.View`) — 13 + 9 report definitions, each declaring its own
filters/columns/fetch call. Every report supports CSV export (`…Reports.Export`-gated), written
client-side with a UTF-8 BOM so Arabic text opens correctly in Excel (`core/csv/csv.ts`).

## Run steps (fresh checkout)

1. `npm install`
2. Start the API's Postgres and the API itself — see "Development server" above.
3. `ng serve` — proxies `/api/*` to `:5280`, so no CORS setup is needed locally.
4. Log in through `/login` with a seeded employee's own credentials (Admin holds every permission
   this app checks; a scoped role like Storekeeper/InventoryManager/KitchenManager/Cook sees only
   its own module's routes and its own kept warehouses/kitchens in the header scope selector).
5. `ng lint` and `ng build --configuration production` before committing — both must be clean.

## Deployment notes (do not apply these to the API repo from here — flag them to the API's owner)

1. **Production is same-origin, so `Cors:AllowedOrigins` stays empty.** The image's Caddy serves the app and
   proxies `/api/*` + `/health*` to the API on the same origin (see «Deploy» below). Only a split-origin deployment
   (the web on a different host than the API) would need the real web origin listed there.
2. **If the client is ever changed to read the `WWW-Authenticate` response header instead of
   `problem.detail`** (see `src/app/core/http/auth.interceptor.ts` — it deliberately reads
   `problem.detail`, not the header, precisely to avoid this), the API must also call
   `.WithExposedHeaders("WWW-Authenticate")` when building its CORS policy in `Api/DI.cs`. Today
   `WithOrigins(...).AllowAnyHeader().AllowAnyMethod()` does not expose any response header to
   JavaScript, so cross-origin the header is invisible even though it carries the same
   `error_description` as `problem.detail`. Same-origin (dev proxy) this doesn't show up, which is
   exactly the kind of gap that only bites in production — hence this note.
3. **Plain HTTP is intentional in dev, not an oversight.** `launchSettings.json` has one profile
   (`http://localhost:5280`); `Program.cs` calls `UseHttpsRedirection()` but with no HTTPS port
   configured, ASP.NET logs a warning and passes requests through untouched. Verified: `curl` against
   `http://localhost:5280/health` returns 200 without a redirect.
4. **The app must be served at the site root; for a sub-path, change the font URLs in
   `src/styles/_fonts.scss`.** FU-1 self-hosts the two fonts (Inter and IBM Plex Sans Arabic, SIL OFL 1.1 — `OFL.txt`
   beside the files in `public/fonts/`) and loads them from root-relative `/fonts/…` URLs; nothing is fetched from
   Google at build or run time (`optimization.fonts` is off in the production configuration).

## Deploy

The production image is `ghcr.io/lotfi029/ams-web`: `Dockerfile` (Node 24 build → `caddy:2-alpine`) + `Caddyfile`.
`.github/workflows/release.yml` runs the gates (lint, unit tests, hex gate, `secret-grep.sh --ci`) and builds the
image on every PR, and pushes it on `master` tagged with the **full** commit sha + `latest`. Deploy by the full sha
only (`./deploy.sh <api-sha> <web-sha>` on the VPS), never `latest`.

The image needs `DOMAIN` and `ACME_EMAIL`, and optionally `TLS_MODE`:

- `DOMAIN` is a hostname (a Let's Encrypt certificate), or the server IP during the IP-only phase (Caddy's internal
  CA; `default_sni` makes it work for browsers, which send no SNI to an IP).
- `TLS_MODE=ip-acme` asks Let's Encrypt for a publicly trusted certificate for the IP (the 6-day `shortlived`
  profile).

Caddy is the edge: no `trusted_proxies`, so a client-sent `X-Forwarded-For` is replaced. It sets the security headers
and the CSP. The CSP allows no inline script, which is why `inlineCritical` is off in `angular.json`: its `onload`
handler would be blocked and the app would render unstyled.

Runbook, compose file and the IP-to-domain switch: the API repo's `docs/DEPLOY-HOSTINGER.md` and `deploy/`.

## Additional resources

- [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli)
- `lotfi029/association_docs` — the docs of the app as built (the old session log, plans and prototypes are in its git
  history, commit `66e2d8f`, `history/web/`).
