# Progress

Session log. One entry per session, appended, never rewritten. Style matches the API repo's
`PROGRESS.md`.

---

## G0 — prerequisites

**Scope:** confirm CORS is closed, confirm plain HTTP works, confirm login works, move the prototype
into the repo, write deployment notes into the README.

**Verification — run by hand, results as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `docker ps --filter name=ams-modular-postgres` | `Up 3 hours (healthy)` — already running from a prior session, not started by this one |
| 2 | Start API: `dotnet run --project src/Api --urls http://localhost:5280` | Started cleanly, `Now listening on: http://localhost:5280`, no HTTPS redirect warning logged in this run's captured output (see finding 1) |
| 3 | `curl http://localhost:5280/health` | `200`, plain HTTP, no redirect — confirms `UseHttpsRedirection()` is a no-op with no HTTPS port configured |
| 4 | `POST /api/auth/login` with seeded admin (`userNameOrEmail: "admin"`, password from the `ams-modular-api` user-secret `AMS_SEED_ADMIN_PASSWORD`) | `200`, full `AuthTokenResponse` — `mustChangePassword: false`, `accessTokenExpiresAt` ~15 min out, `refreshTokenExpiresAt` ~14 days out. Decoded JWT: `permissions` claim is an array of exactly **38** strings (Admin — matches `PermissionRegistry.cs`'s asserted count), `roles: ["Admin"]` |
| 5 | Repo-wide grep for `WithExposedHeaders` | Zero hits — confirms R1's premise before writing the README note about it |
| 6 | Copy `hr-module-prototype.html` into `design/` | Present, 66736 bytes, matches the source file |

**Findings:**

1. CORS confirmed closed as documented: `appsettings.json` → `"Cors": { "AllowedOrigins": [] }`,
   `appsettings.Development.json` has no `Cors` section, `DI.cs` builds
   `WithOrigins([]).AllowAnyHeader().AllowAnyMethod()` — zero allowed origins, no
   `AllowCredentials()`. Dev-server proxy is the only viable path without an API change; documented
   in `README.md`, not applied to the API repo.
2. No fallback password exists — `AdminSeeder.cs` throws if `AMS_SEED_ADMIN_PASSWORD` is unset. It
   was already configured in this machine's `ams-modular-api` user-secrets from a prior session; not
   printed or committed anywhere in this repo.
3. Login response and JWT shape match the plan's G3 assumptions exactly: `permissions` decoded as an
   array (2+ permissions collapses to array, would be a bare string for exactly one — not exercised
   here since Admin has 38).

**Not yet built:** everything past G0. `core/`, `ui/`, `features/*` do not exist yet.

---

## G1 — workspace and an enforced boundary

**Scope:** kept the existing Angular 22.1.7 workspace (per owner decision 3 — not `ng new`).
Removed Tailwind, switched to SCSS. Folder structure (`core/ui/util/layout/features/*`), path
aliases, `<html lang="ar" dir="rtl">`. `eslint-plugin-boundaries` wired and proved to fail the
build on a real violation.

**What was done:**
- `npm uninstall tailwindcss @tailwindcss/postcss`; removed `.postcssrc.json`;
  `src/styles.css` → `src/styles.scss`; `angular.json`'s `schematics` sets
  `@schematics/angular:component.style: "scss"`, `build.options.styles` points at the `.scss`
  file.
- `proxy.conf.json` (`/api` → `http://localhost:5280`) wired into the `serve` target's
  `proxyConfig`.
- Deleted the placeholder `app.html`/`app.css`/`app.spec.ts` body; `app.ts` is now a bare
  `RouterOutlet` shell.
- `src/index.html`: `lang="ar" dir="rtl"`, Arabic title, IBM Plex Sans Arabic + Inter font links
  (from the prototype).
- Folders created: `core/{auth,http,permissions,i18n,errors,date}`, `ui/`, `util/`, `layout/`,
  `features/{auth,employees,leaves,departments,roles,permissions,lookups,settings}`.
- `tsconfig.json`: `@core/*`, `@ui/*`, `@util/*`, `@features/*` path aliases. **Correction made
  live**: TypeScript 6's `baseUrl` is deprecated (`TS5101`, confirmed by a real build failure) —
  dropped `baseUrl`, gave every `paths` entry a leading `./` instead (`TS5090` otherwise). Neither
  is in the original plan; both were discovered by running the build, not assumed.
- `src/app/core/permissions/permissions.ts` — the 38 permission strings, read verbatim from
  `HrPermissions.cs` / `IdentityPermissions.cs` / `SettingsPermissions.cs` in the API repo (not
  retyped from memory, per the plan's rule). Grep-counted: 27 + 9 + 2 = 38, matching
  `PermissionRegistry.cs`'s own asserted count.
- `ng add angular-eslint`, then `npm install -D eslint-plugin-boundaries
  eslint-import-resolver-typescript`. Boundary rules in `eslint.config.js`: `ui → ui|util`,
  `util → util`, `core → core|util` (never `feature`), `layout → layout|core|ui|util`,
  `feature → core|ui|util` plus itself only (cross-feature disallowed via a `disallow` policy,
  overridden for the same captured `featureName` by a later, more specific `allow` — the
  plugin's policies are last-write-wins), `app-root → everything` (root wiring lazy-loads every
  feature).
- `app.routes.ts`: all 8 features wired with `loadChildren`, confirmed each compiles to its own
  lazy chunk.

**Verification — run by hand, results as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `ng build --configuration production` | Failed first attempt — `TS5101` (`baseUrl` deprecated in TS 6), then `TS5090` (non-relative paths need `baseUrl` or a leading `./`) after removing `baseUrl` naively. **Succeeded** after adding `./` to every path. Final output: 8 lazy chunks (`auth-routes`, `employees-routes`, `leaves-routes`, `departments-routes`, `roles-routes`, `permissions-routes`, `lookups-routes`, `settings-routes`), main bundle ~52 KB transfer |
| 2 | `ng lint` (baseline, no violation) | Exit 0. One cosmetic warning (`[boundaries][warning]: Some element descriptors appear to use file patterns` — about the `app-root` element matching individual `.ts` files rather than a folder; `partialMatch: false` was added but the warning persists; does not affect enforcement, left as a known cosmetic issue) |
| 3 | **Boundary proof, attempt 1**: added `import { LEAVES_ROUTES } from '@features/leaves/leaves.routes'` to `employees.routes.ts`, ran `ng lint` | **Did not fire — exit 0, "All files pass linting."** The plugin's default resolver doesn't understand TypeScript path aliases; it silently treated the aliased import as unresolvable/external rather than as a `feature`-typed dependency. This is exactly the "guardrail that goes quiet" failure mode the plan warned about, caught by actually running the proof rather than trusting the config |
| 4 | Root cause found, fixed | `npm install -D eslint-import-resolver-typescript`; added `settings['import/resolver'].typescript.project: 'tsconfig.json'` to the boundaries config block |
| 5 | **Boundary proof, attempt 2**: same violation, `ng lint` | **Fired.** Exit 1: `` src/app/features/employees/employees.routes.ts 2:31 error Dependencies to elements of type "feature" are not allowed in elements of type "feature". Denied by policy at index 5  boundaries/dependencies `` |
| 6 | Sanity check: a **same-feature** import (`employees.routes.ts` importing `./models/employee.model.ts` inside the same feature folder) | Exit 0 — confirms the rule isn't over-broad; a feature can still import its own files |
| 7 | Violation and sanity-check scaffolding removed, `ng lint` re-run | Exit 0, same single cosmetic warning as step 2 |
| 8 | Re-verify after the `tsconfig.json` `baseUrl`/path fix (step 1 landed after step 5) | Re-injected the same violation once more — still fires, same error, same line. The resolver fix survived the later tsconfig edit |

**Findings:**

1. **The boundary rule's first configuration was silently inert.** `eslint-plugin-boundaries`
   needs an import resolver that understands `tsconfig.json`'s `paths` map; without
   `eslint-import-resolver-typescript` wired via `settings['import/resolver']`, it does not error,
   it does not warn about the specific import — it just never classifies the target as a `feature`
   element, so every policy silently no-ops for aliased imports. A relative-path cross-feature
   import (`../../leaves/leaves.routes`) might behave differently; not tested, since every real
   import in this codebase goes through `@features/*`. This is the exact "rule nobody has seen
   fire" failure the plan named from its own prior history — proving it live is what caught it.
2. Two commits (`aff53fe "ci"`, `f866571 "test"`) appear in the log between G0 and this entry,
   authored under the repo's own git identity, that this session did not create. Their content is
   this session's own in-progress work (Tailwind removal, eslint.config.js, tsconfig changes),
   committed with generic messages rather than the detailed per-group messages this project uses.
   Left in place — not destructive, and rewriting history was judged riskier than a fragmented log
   entry. Flagged to the owner; worth checking whether an auto-checkpoint mechanism is running in
   this environment if the commit log matters here the way it does in the API repo.
3. The `app-root` element pattern warning (`ng lint`'s "Some element descriptors appear to use
   file patterns") persists even with `partialMatch: false` set on that element. Cosmetic —
   confirmed exit code stays 0 — not chased further given it doesn't affect the enforcement this
   step exists to prove.

**Not yet built:** `ui/`, `util/`, `layout/` are still empty (real files land in G2/G4). No auth
guards on the routes yet (G3/G4). Feature route files are empty `Routes: []` placeholders.
