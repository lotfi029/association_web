# association_web

Angular 22 web client for the Association API (HR/Identity, Inventory, Suppliers, Beneficiaries, Kitchen, Finance).
Arabic-only, RTL. Modular monolith,
mirroring the backend's shape (`core` / `ui` / `util` / `layout` / `features/*`).

The backend lives at `../accosiation_api` (sibling repo, read-only from here). See its `CLAUDE.md`
and `PROGRESS.md` for the API's own conventions and decision log.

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

## Testing hooks

The cloud live proofs (`e2e/cloud/*.mjs`, Playwright + headless Chromium, see
`docs/WEB-CHAIN-CLOUD-SETUP.md`) read the navigation through exactly two attributes, and nothing else in
the app exists for tests:

| Attribute | Where | Value |
|---|---|---|
| `data-mod-id` | each module button of the sidebar (`ui/sidebar/sidebar.html`) | the prototype's module id (`hr`, `inv`, `sup`, `ben`, `kit`, `fin`) |
| `data-nav-id` | each nav link of the sidebar | the prototype's nav id (`emps`, `kpo`, `ftx`, …; `layout/nav.config.ts`) |

Cloud bring-up: `scripts/cloud-setup-web.sh` (idempotent). Proofs: `node e2e/cloud/w<n>.mjs`
(screenshots in `e2e/cloud/out/`, git-ignored). Contract inventory: `node scripts/contract-inventory.mjs`
→ `docs/WEB-CHAIN-CONTRACTS.md`. Pre-commit secret gate: `scripts/secret-grep.sh`.

## Modules

Seven areas (six sidebar modules — `hr`, `inv`, `sup`, `ben`, `kit`, `fin` — plus the design system), each a
lazy-loaded feature area under its own top-level route, every screen gated by the matching API permission
(`canMatch` on the route, `*amsHasPermission`/`permissions.has(...)` on each action button, and the call itself gated
so a role never gets a 403). The sidebar has 60 nav items (web chain W0–W11 added 17: HR 1, Inventory 2, Kitchen 4,
Finance 10); the permission catalog is 184.

| Module | Routes | Scope |
|---|---|---|
| **HR / Identity** | `/employees`, `/leaves`, `/roles` | Pre-existing; untouched by this project's own modules — no `drawerParam()`/`data/<module>` retrofit. |
| **Inventory** | `/inventory/{products,catalogue,units,warehouses,contribution-kinds,settings,receipts,distributions,transfers,adjustments,stock,batches,transactions,kitchen-requests,kitchen-issues,kitchen-returns,dashboard,reports/:key}` | Products/warehouses/master data, receipts→distributions, transfers/adjustments, stock ledger, the Inventory↔Kitchen document bridge (kitchen-requests/issues/returns), a 6-metric dashboard, and 13 reports. |
| **Suppliers** | `/suppliers`, `/suppliers/:id/catalogue` | Supplier directory + per-supplier product catalogue (link/unlink, preferred). |
| **Beneficiaries** | `/beneficiaries`, needs, lookups | Beneficiary directory, needs (pause/resume/complete/cancel), social-status/case-type lookups. |
| **Kitchen** | `/kitchen/{kitchens,meals,requests,deliveries,stock,write-offs,returns,production,meal-batches,distributions,waste,plans,seasons,store,purchase-orders,staff,dashboard,reports/:key,reports/production/:id,reports/plan/:id,reports/season/:id}`, `/kitchen-staff`, `/inventory/{kitchen-stores,purchase-orders}` | Kitchen setup + staff, the kitchen store (managed from the kitchen or the stores), purchase orders, seasons (sponsors, close check, close), material requests/deliveries/write-offs/returns, production orders (release, split release, top-up, meal cost), meal batches, meal waste, meal distributions, production plans, a dashboard, and the report registry + R1/R2 reports. |
| **Finance** | `/finance/{dashboard,funds,accounts,categories,transactions,approvals,sponsorships,reconciliations,reports,settings}` | The header fund selector (per user; «كل الصناديق» only with `Funds.AllFunds`), funds + access, cash/bank accounts, categories, the transactions register (income/expense/transfer, workflow, attachments, vendor-receipt drafts), the approvals inbox, sponsorships (schedule, payments, beneficiary/supplier tabs), reconciliation (cash count, bank statement), 10 reports with server CSV, settings; badges `fAppr`/`fRev`/`fOver`. |
| **Design system** | `/design-system` | Internal component showcase, not part of the association's own workflow. |

**Cross-module document chains** (built and live-verified across M3–M7, not merely wired): Inventory
receipt → distribution; Inventory kitchen-issue → Kitchen delivery (receive short with a reason) →
Kitchen stock; Kitchen material-return → Inventory kitchen-return-receipt → Inventory stock; Kitchen
production plan → generated material-request / production orders → production → meal batch →
Kitchen meal-distribution (FEFO-consumed) / meal-waste.

**Reports** (`reports/:key` in both Inventory and Kitchen) share one generic, config-driven page per
module (`features/inventory/reports/report-registry.ts`, `features/kitchen/reports/report-registry.ts`)
rather than one bespoke component per report (Finance has its own registry,
`features/finance/reports/finance-report-registry.ts`, for its 10 statement-shaped reports with server CSV) — 13 + 9 report definitions, each declaring its own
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

1. **`Cors:AllowedOrigins` must list the real web origin.** The API's
   `appsettings.json`/`appsettings.Production.json` needs
   `"Cors": { "AllowedOrigins": ["https://<the deployed web origin>"] }` or every request from this
   app will be blocked by the browser once it is no longer served through the dev proxy.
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

## Additional resources

- [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli)
- `PROGRESS.md` in this repo — session log, decisions, and verification results.
- `design/hr-module-prototype.html` — the design source. Port from it; do not work from a
  description of it.
