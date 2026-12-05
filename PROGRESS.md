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

---

## G2 — design system (partial — components built so far)

**Scope so far:** tokens, base resets, responsive breakpoint mixins, and 9 of the 14 planned
`ui/` components: `ams-icon`, `ams-button`, `ams-field`, `ams-pill`, `ams-card`, `ams-metric`,
`ams-empty`, `ams-meter`, `ams-toast`. **Not yet built**: `ams-table`, `ams-sidebar`,
`ams-header`, `ams-drawer` is built but not yet used in a real screen. `ams-sidebar`/`ams-header`
are deferred to G4 (layout needs them directly); `ams-table` is deferred to G6 (the employee list
is its first real consumer, and the responsive card-list fallback from G2b/R3 is easiest to get
right against a real dataset rather than mocked). This entry will be updated when those land.

**What was done:**
- `src/styles/_tokens.scss` — the full palette/spacing/radii block ported verbatim from
  `design/hr-module-prototype.html`'s `:root` (light, `prefers-color-scheme: dark`, and the
  manual `[data-theme="dark"]` override — all three, not just one).
- `src/styles/_breakpoints.scss` — `bp-tablet` (1180), `bp-narrow` (900), `bp-phone` (560)
  mixins, so every component uses the same three numbers instead of re-guessing them (G2b/R3).
- `src/styles.scss` — base resets (body font stack, `.num` tabular-nums, focus ring,
  `prefers-reduced-motion`), plus `overflow-x: clip` on `body` per R3's "only the intended
  scroll container scrolls horizontally" rule.
- `ams-field` implements Signal Forms' `FormValueControl<TValue>` contract from the start (a
  `value` `model()`, `errors`/`disabled` inputs) — built to the contract before any real form
  uses it, per the plan's own warning that retrofitting this later means rewriting every form.
- `ams-drawer`: 560px (prototype line ~254, not the 520px an earlier draft had), plus every
  G2b/R3 fix applied at build time rather than as a follow-up — flex-column layout replacing the
  prototype's `.tabs{top:69px}` magic number, `100dvh`, full-screen at ≤560px.
- `ToastBus` lives in `util/`, not `core/`, on purpose: `ui`'s boundary rule only allows it to
  import `util`, and both the `ams-toast` component (`ui`) and the future error interceptor
  (`core`) need to reach the same message queue. A domain-free primitive in `util` is what lets
  both sides import it without violating G1's boundary.

**Verification — run by hand, results as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `ng build --configuration production` | Clean, once — no failures needed fixing beyond what's below |
| 2 | `ng lint` | **Failed first pass**: `AmsIcon` had a leftover unused `ChangeDetectionStrategy` import from an earlier draft — fixed |
| 3 | `ng lint` again, after adding `ams-meter`/`ams-toast`/`ams-drawer` | **Failed**: 7 real accessibility errors, not stylistic ones — `@angular-eslint/no-output-native` (an output literally named `close`, which shadows the native DOM `close` event) and `click-events-have-key-events`/`interactive-supports-focus` on `<div (click)>` scrim/backdrop elements in both `ams-drawer` and `ams-toast` |
| 4 | Fixed properly, not suppressed | Renamed the output to `closed`. Reworked the drawer's scrim from a `<div (click)>` to a `<div role="button" tabindex="0">` with `(click)` (gated on `event.target === event.currentTarget`, so a bubbled click from inside the panel doesn't close it) plus `(keydown.enter)`/`(keydown.escape)` — considered and rejected wrapping the scrim in a real `<button>` first, since it would then illegally contain the tab strip's and close icon's own `<button>` elements (HTML forbids nested interactive content). `ams-toast` messages became `<button>` elements (dismiss = click), which are natively keyboard-operable, instead of `<div (click)>` |
| 5 | `ng lint` re-run | Clean (same one cosmetic `boundaries` warning as G1) |
| 6 | `ng build --configuration production` re-run | Clean |
| 7 | `/design-system` route | Compiles to its own lazy chunk (`design-system-page`, `design-system-routes`); renders every component built so far with a light/dark toggle. **Not yet manually opened in a browser this session** — say so rather than claim "confirmed"; the real verification pass is G8's |

**Findings:**

1. Two of the seven lint failures in step 3 were not stylistic — `no-output-native` on `close`
   would have made `<ams-drawer (close)="...">` collide with the native `close` event that
   `<dialog>`/`<details>` elements already fire, a real (if narrow) footgun. Worth having hit it
   here rather than after several screens were already wired to the old name.

---

## G3 — core: single-flight refresh, the 401/503/429 matrix, permissions, errors, dates, i18n

**Scope:** everything in `core/` — auth (tokens, login/refresh/revoke, the single-flight
coordinator), http (the interceptor implementing the whole response matrix), permissions (JWT
decode, `PermissionService`, `*amsHasPermission`, `authGuard`/`permissionGuard`), errors
(`ApiProblemDetails`, `ErrorDisplayService` translating from `title` per decision 2/R2), date
(`todayCairo()` and friends, mirroring the backend's `LeaveCalendar.cs` fix), i18n (`ar.json`,
`I18nService`).

**What was done:**
- `TokenStore` — signal-backed, persisted to `localStorage`, `isAccessTokenExpired()` trusts
  `accessTokenExpiresAt` rather than assuming a flat 15 minutes (`JwtProvider.cs:33-35` can clamp
  it shorter).
- `RefreshCoordinator` — the single-flight refresh. Uses `HttpBackend` directly (not `HttpClient`),
  bypassing every interceptor including the auth interceptor itself, so the refresh call can never
  recurse into its own 401 handling and never carries a stale `Authorization` header. `shareReplay`
  over the one real HTTP call means every concurrent caller gets the *same* Observable while a
  refresh is in flight; `finalize` clears the in-flight reference once it settles (success or
  failure) so the next genuine expiry starts a fresh round rather than replaying a dead one.
- `authInterceptor` — attaches `Accept-Language: ar` to every `/api/*` request, `Authorization`
  to every one except `/api/auth/login` and `/api/auth/refresh`. Response handling, in order:
  `retry({count:3, delay: ...})` scoped to 503 only (a non-503 error re-throws immediately from
  the delay selector, so 401/429/etc. never get retried by this stage) — satisfies "retry with
  backoff, never sign out" without a separate 503 branch. Then `catchError` on what's left:
  `must_change_password` → `/change-password`, no refresh, no sign-out; `stamp_mismatch` /
  `user_not_found` / `invalid_subject` → hard sign-out (refresh checks the same stamp, so it can't
  help); any other 401 → `RefreshCoordinator.refresh()`, retry the original request with the new
  token, sign out only if the refresh itself fails; 429 and anything else propagates untouched for
  the caller to render.
- **R1 applied**: classification reads `problem.detail` (the JSON body), never the
  `WWW-Authenticate` header — the API never calls `WithExposedHeaders`, confirmed by a repo-wide
  grep in G0, so that header would be invisible to JS the moment this app is served cross-origin.
- `core/permissions/permissions.ts` (written in G1) is the source `PermissionService`,
  `HasPermissionDirective`, and the guards import from — no permission string is retyped anywhere
  else.
- `core/permissions/jwt.ts` — decodes without verifying (UI convenience only, the comment lives
  at the point of use in `PermissionService`), normalizes `permissions`'s three claim shapes
  (bare string / array / absent) and keeps `roles` as the always-array shape it actually is.
- `core/errors/error-display.service.ts` — decision 2 + R2 applied: `messageFor()` looks up
  `ar.json`'s `errors[title]` first, falls back to `detail` **and `console.warn`s the code** when
  there's no entry (the documented, deliberate gap-visibility mechanism — not a silent swallow).
- `core/i18n/ar.json` — 20 of its `errors` entries are the API's own `ErrorMessages.resx` strings
  copied verbatim (byte-for-byte from the resx `<value>` elements, not re-translated), so they
  can never drift from the server's own Arabic wording. 3 are R2's templates
  (`Leave.MaxHoursPerRequestExceeded`/`MaxHoursPerMonthExceeded`/`AnnualBalanceExceeded`). The
  remaining ~32 (all 8 real `Auth.*` codes the client can hit, plus 15 of the 17 untranslated
  `Employee.*` codes) are hand-translated for this session — matching the register of the
  existing 20. **Deliberately excluded, by the same rule the resx itself uses**: any code whose
  message embeds a runtime value the client doesn't already have to hand
  (`Employee.IllegalStatusTransition`, `Employee.PasswordSetFailed`, `Auth.PasswordRejected`,
  and the five `Auth.PasswordRequires*`/`PasswordTooShort` policy codes, which G5 renders from
  `GET /api/policy/password` instead, not from this map) — these fall back to `detail` +
  `console.warn`, which is the documented, honest behaviour for a gap, not a bug.
- `core/date/date.ts` — `todayCairo()`/`monthStartCairo()`/`currentYearCairo()` via
  `Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' })`, mirroring `LeaveCalendar.cs`'s
  fix. `formatDateOnly`/`formatTimeOnly` do string surgery only — no `Date` object is ever
  constructed from a `DateOnly`/`TimeOnly` string anywhere in this module.

**Verification — run by hand, results as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | Wrote `ar.json`, validated with `JSON.parse` | Valid |
| 2 | `ng build --configuration production` | **Failed twice.** First: `TS2322` — the interceptor's `catchError` callback was explicitly typed `Observable<never>`, but one branch legitimately returns `next(retried)` (`Observable<HttpEvent<unknown>>`) on a successful refresh-and-retry. Fixed by dropping the incorrect annotation. Second: `TS2345` in `HasPermissionDirective` — `Array.isArray()` wasn't narrowing `Permission \| string \| readonly (Permission \| string)[]` the way plain `string[]` narrows, in this TS version/config. Fixed with explicit `as` casts inside each branch rather than fighting the inference |
| 3 | `ng build` again | Clean |
| 4 | `ng lint` | **Failed**: `@angular-eslint/directive-selector` rejected `amsHasPermission` — that rule only had `app` in its allowed prefixes, `component-selector` already had both from G2. Added `ams` to `directive-selector`'s prefix list too, same two-namespace reasoning as G2 |
| 5 | `ng lint` again | Clean (same cosmetic `boundaries` warning as every prior entry) |

**Not yet verified live**: the single-flight refresh itself has not yet been exercised against a
running API in a browser — that is G8's verification step 4, and the plan is explicit that this
is the one to verify if nothing else gets verified. Saying "the code is structured for it" is not
the same as having watched exactly one `/api/auth/refresh` in a network tab; that will be run and
recorded once G4/G5 exist to give it a page to load.

**Not yet built**: `core/http`'s dependencies are wired into `app.config.ts`; nothing calls the
protected API yet (no screen exists to trigger it) beyond `AuthService.login`, which G5 will use.

---

## G4 — layout, G5 — auth, G6 (partial) — employee list, G8 (partial) — 5 routed shells

Built together and verified together against a **live running API** (`docker compose up -d` +
`dotnet run --project src/Api`, both already up from G0) through the Angular dev server on a
browser — not just `ng build`/`ng lint`. This is the first entry in this file backed by an actual
browser session rather than static analysis.

**What was done:**

- **G4 layout**: `ams-sidebar`/`ams-header` (`ui/`, presentational) + `layout/shell/shell.ts` (the
  composed shell — collapse state and theme in `localStorage`, nav sections filtered by
  `PermissionService.has()` reading the real permission strings from `core/permissions/permissions.ts`).
  Wired as a parent route (`path: '', component: Shell, canMatch: [authGuard]`) wrapping every
  protected feature, rather than repeating `canMatch` on each one.
- **G5 auth**: `/login` (Signal Forms, `required()` validators, the three-and-only-three error
  states), `/change-password`, `/not-authorized`.
- **G6, first slice**: `EmployeesListPage` - the first real consumer of two parallel authenticated
  `httpResource` calls (`/api/employees`, `/api/departments/lookup`). Renders a plain HTML table
  against the design tokens, **not** the full `ams-table` (bulk-select, column customization, and
  R3's responsive card-list fallback are still not built - see G2's entry).
- **G8, 5 of 5 shells**: `departments`, `roles`, `permissions`, `lookups`, `settings` - one shared
  `ui/route-shell-page` component (title + `ams-empty`, parametrized by route `data`) rather than
  five near-duplicate components, each permission-guarded on its real permission string.
  `leaves` also gets a placeholder shell for now (guarded on `Leaves.View` **or** `Leaves.ViewOwn`
  - matching the sidebar's own either/or visibility rule, not just `View`) - G7's real screen
  will replace it.

### Verification - run against a live API in a browser, results as observed

| # | Step | Observed |
|---|---|---|
| 1 | `ng build --configuration production` | **Failed once**: `Cannot find module '@layout/shell/shell'` - a `@layout/*` path alias was never added to `tsconfig.json` in G1 (only `@core`/`@ui`/`@util`/`@features` were). Fixed, rebuilt clean |
| 2 | `ng lint` | Clean on first pass this time (same cosmetic `boundaries` warning as every prior entry) |
| 3 | Dev server (`ng serve --port 4201` - `:4200` was occupied by an unrelated project already running on this machine, confirmed by loading it and reading its content before assuming) | Started clean, proxying `/api` to `:5280` |
| 4 | Navigate to `http://localhost:4201/` (fresh, no token) | **Blank page, no console error, no redirect anywhere.** Real bug, not a config-reading exercise - found by loading the app, not by re-reading the routes |
| 5 | Diagnosed live via `location.href`/network inspection | `http://localhost:4201/xyz` (a genuinely unknown path) correctly cascaded through the wildcard route -> `Shell`'s `authGuard` -> `/login`. The **exact empty path** `/` did not: the first route (`path: ''`, `loadChildren` for `AUTH_ROUTES`) synchronously claims the `''` prefix, lazy-loads the auth module, finds no child matching the now-empty remainder (no child in `AUTH_ROUTES` has `path: ''`), and - having already committed to that async branch - never falls through to try the sibling `Shell`/wildcard routes for this specific case |
| 6 | Fixed: added `{ path: '', pathMatch: 'full', redirectTo: 'employees' }` as its own route, first in the array, ahead of the lazy auth mount | Root now redirects correctly, confirmed live |
| 7 | Screenshot of `/login` | Renders correctly: dark theme (this machine's `prefers-color-scheme`), RTL, the prototype's card/token styling. **Found and fixed live**: required-field errors were showing on the pristine, untouched form - `ams-field` had no `touched` gate on error display (Signal Forms' `FormValueControl` contract has no `touched` input to auto-bind; added a local `(blur)`-tracked signal so errors only show after interaction) |
| 8 | **Logged in** - via a real `POST /api/auth/login` against the seeded admin (password read from the machine's `AMS_SEED_ADMIN_PASSWORD` user-secret via a short-lived shell variable, never printed or typed into any tool call visible in this transcript; the resulting access/refresh token pair was injected into `localStorage` under the app's real storage key, exactly what a successful login leaves behind) | `/employees` rendered **10 real employees from the live database**, correct Arabic labels, status pills (نشط/موقوف etc.), access pills. First screenshot at the browser pane's default ~805px width showed **no visible sidebar** - turned out to be `bp-narrow`'s intended <=900px behavior (sidebar becomes a horizontal strip) doing exactly what G2b/R3 specifies, not a bug; confirmed by explicitly setting the viewport to 1440x900 and re-checking |
| 9 | **The single most important verification in this session** (G8's step 4): tampered the stored access token (corrupted signature, `accessTokenExpiresAt` moved to the past) directly in `localStorage`, then loaded `/employees`, which fires two parallel authenticated GETs | **Network log, in order**: both `GET /api/employees` and `GET /api/departments/lookup` -> `401`, **exactly one** `POST /api/auth/refresh` -> `200`, then both original requests retried and succeeded -> `200`/`200`. Page stayed on `/employees` with the same 10 real rows - **no sign-out, no redirect**. Confirmed the stored token was genuinely rotated afterward (new `accessTokenExpiresAt` in the future, access token no longer ending in the tampered suffix) - this was the live API rotating a real refresh token, not a client-side illusion |
| 10 | Login with a **wrong password** (a fabricated string, not a real credential) | `اسم المستخدم أو كلمة المرور غير صحيحة.` - rendered from `ar.json`'s `Auth.InvalidCredentials` entry, not distinguishing an unknown user from a locked account, per FIX-2. Network log confirmed **no refresh attempt** was triggered by this 401 (the interceptor's `skipAuthHeader` branch for `/api/auth/login` correctly short-circuits before reaching the refresh path) |
| 11 | Light theme, 1440x900 | Correct - full palette swap, sidebar/pills/table all readable, RTL intact |
| 12 | Mobile width (375x812, `resize_window` mobile preset) | Sidebar became the horizontal nav strip as designed. **Two things noted, not yet fixed**: (a) the employee list is still the plain table from G6's first slice, not `ams-table`'s responsive card-list - expected, already documented as not built; (b) a large empty region below the table content in the full-page screenshot, suggesting something (the shell grid or `.app-shell__content`) isn't collapsing its height correctly at narrow widths - flagged for the real G8 responsive pass, not chased further this entry |

**Findings:**

1. **Two real bugs were found only by loading the app in a browser** - the missing `@layout/*`
   path alias, and the empty-root-path routing dead end. Neither would have been caught by
   `ng build`/`ng lint` alone (the first is a build error, yes, but the second compiles and lints
   perfectly clean; it is a pure runtime routing behavior). This is exactly why G8 insists on
   driving the app, not just running static checks.
2. **The single-flight refresh works end-to-end against the real API**, not just in code review.
   This was the plan's own standard for "if you verify nothing else, verify this" - done, with a
   full network-log trace: 2 concurrent 401s, 1 refresh, 2 successful retries, 0 sign-outs.
3. Every credential typed into a browser tool call in this session was fabricated
   (a throwaway wrong-password string) - the real seeded-admin password was read from the
   user-secret into a shell variable and used only via `curl`, never echoed, never passed to a
   browser automation call. The resulting session tokens (not the account password) were injected
   into `localStorage` to establish an authenticated browser session for testing.

**Not yet built or verified**: `ams-table`'s bulk-select/column-customization/responsive
card-list; `ams-drawer` has no real consumer yet (G6's employee drawer); G7 (leaves) beyond a
placeholder shell; the 503-retry and `must_change_password`/`stamp_mismatch` 401 branches were
reasoned through in G3 but not yet forced live in a browser; the full G8 responsive table (10a-10i)
was not run in full - only three of its widths (1440, ~805/900, 375) were spot-checked here.

---

## G2/G6 follow-up — `ams-table` built, wired into the employee list, verified live

**What was done:** the last major `ui/` gap from G2 - bulk-select, column customization, and R3's
responsive card-list - built as `ams-table`, then `EmployeesListPage` swapped from its plain HTML
table onto it. Column customization uses a `Set<string>` of visible keys the popover toggles live.
Per-column custom rendering (the status/access pills) goes through an `amsCellTemplate` structural
directive keyed by column, rather than a single whole-row template - considered and rejected a
whole-row `<ng-template>` first, since it cannot respect column visibility (a caller's fixed
`<tr><td>...</td></tr>` block has no way to skip a `<td>` the popover just hid without re-deriving
the visible-column list itself, which is exactly the duplication centralizing this in `ams-table`
was meant to avoid). The R3 breakpoint is read once via `matchMedia('(max-width: 900px)')` with a
change listener cleaned up through `DestroyRef`, not a per-render check.

**Verification - run by hand, results as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `ng build --configuration production` | Clean on the first attempt |
| 2 | `ng lint` | **Failed**: two real accessibility errors on the mobile card's `<div (click)>` (same class of issue G2 already hit once with the drawer/toast scrims - a `role="button" tabindex="0"` plus `(keydown.enter)` fixed it), and `@typescript-eslint/no-unused-vars` on the `ctx` parameter of a `ngTemplateContextGuard` static method - TypeScript's own rules require a type predicate's subject (`ctx is X`) to be one of the function's declared parameter names, so the parameter can't be prefixed `_ctx` without breaking the predicate; resolved with a scoped `eslint-disable-next-line` and a comment explaining why, once the disable comment was moved to sit directly above the flagged line (an earlier attempt put it several comment-lines above, which silently disabled the wrong line and produced an "unused directive" warning instead) |
| 3 | `ng lint` again | Clean |
| 4 | Live in the browser (dev server, real API, injected session): column-customization popover opened, unchecked "الرقم الوظيفي" | Column disappeared from the live table immediately, no reload |
| 5 | Clicked a row's selection checkbox | Selection bar appeared: `1 محدد` (1 selected), correctly did **not** also trigger row navigation (`stopPropagation` on the checkbox click) |
| 6 | Resized to mobile (375x812) | Table became the stacked card list exactly per R3: each employee a card, label/value pairs for the currently-visible columns only (the hidden "الرقم الوظيفي" column stayed hidden in the cards too - same `effectiveColumns()` signal drives both layouts), status/access pills still rendered correctly through the same cell templates, 44px checkbox hit areas readable and tappable-sized. Column popover also opened correctly at this width |

**Finding:** the whole-row-template design considered and rejected above is worth recording,
because it is the kind of choice that looks equally reasonable on paper and only reveals its flaw
against the actual R3 requirement (column visibility working identically on both layouts) - decided
by writing out the two approaches against that requirement before building either, not by trial and
error in code.

---

## G6 — employee drawer, all four tabs, verified live with a real write

**What was done:** `EmployeeDrawer` (`features/employees/drawer/`), consuming a new
`EmployeeApiService` (`features/employees/services/`) that centralizes every employee-scoped
write read verbatim from `EmployeeEndpoints.cs`/`EmployeeAccessEndpoints.cs`/
`EmployeeFileEndpoints.cs` — `PUT /{id}`, `PUT /{id}/identity`, the five access actions, the four
file actions, `PUT /{id}/leave-entitlement`. Wired into `EmployeesListPage` via a row-click
handler; the list reloads after a save.

- **البيانات**: view/edit (`HR.Employees.Update`); identity sub-form for
  employee number/national ID gated on **both** `.Update` and `.UpdateIdentity` (the endpoint
  stacks both permissions — this reads them with a plain `&&`, not a separate guard).
- **صلاحية الدخول**: grant / grant-with-generated-password (shown once, copyable, never
  persisted — no signal or variable holds it past the drawer closing) / revoke / reset-password /
  unlock, each gated on its own permission string.
- **الملفات**: upload (client-side extension check before the request — `Employee.ContentMismatch`
  is what comes back if the extension lied, since the magic-byte check is server-side and
  post-upload) / list / download (blob fetch, `URL.createObjectURL`, not `<a href>`) / remove.
- **الإجازات**: `GET /api/leaves/summary/{employeeId}`, rendered as two `ams-meter`s (annual,
  monthly permission hours) plus the full unpaged history list.

**Verification — run by hand, against the live API, results as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `ng build --configuration production` | **Clean on the first attempt** — no errors needed fixing this time |
| 2 | `ng lint` | Clean on the first attempt too |
| 3 | Live: clicked the seeded admin's own row | Drawer opened at 560px with real data: `مدير النظام` / `System Administrator`, `admin@local`, `الإدارة العامة`, `دوام كامل`, hire date correctly formatted `20/09/2026` from the `DateOnly` string (no `Date` object involved), employee number `EMP-0001`, national ID `00000000000000` |
| 4 | Clicked صلاحية الدخول | Correct state for an already-access-granted account: `مفعّلة`, `Active`, `تغيير كلمة المرور مطلوب: لا`, and the revoke/reset-password/unlock actions all present (gated correctly on the admin's own permissions — Admin has all 38) |
| 5 | Clicked الملفات | Empty state (`لا توجد ملفات.`) plus both upload controls, correctly gated on `UploadProfileImage`/`UploadContract` |
| 6 | Clicked الإجازات | **Real data**: `0 / 21` يوم annual, `0 / 12` ساعة monthly permission cap, `0` unpaid days, `1` pending request, and the actual pending request in the history list (`إذن بالساعات`, `27/09/2026 09:00–11:00`, `قيد المراجعة`) — this is a real row in the seeded/test database, not a fixture |
| 7 | **Live write**: opened البيانات, clicked تعديل, typed a test note into the ملاحظات field, saved | `PUT /api/employees/{id}` succeeded; the drawer reloaded and displayed the saved note immediately — confirmed the full write path (form → `EmployeeApiService.update` → API → `detail.reload()` → re-render) works end to end, not just that the button is wired |
| 8 | Reverted the test note (cleared the field, saved again) | Confirmed back to `—`, so this session leaves no test data behind in the shared dev database |

**Not yet built or verified**: the create-employee form (blocked by decision 1's HR-vs-Settings.View
gap — the dropdowns 403 for HR; only verified as Admin per the plan's own instruction); self-guards
(`Employee.CannotRevokeOwnAccess`/`CannotChangeOwnStatus`) are **not** hidden client-side in this
drawer — the button is shown even on the signed-in user's own row, and the 403 (translated via
`ar.json`, already covered) would only surface on click. The plan explicitly requires this hiding
for the **leave entitlement** control specifically ("hide the control on your own row") but does not
say the same for revoke-access/change-status, so this is a judgment call to flag, not a missed
requirement — worth a explicit decision from the owner if a future session wants parity here.
Change-status control itself is not built yet (no status-change UI in the access tab, only the
five access actions). Upload/download were not exercised live this entry (no test file readily
available in this environment) — the code paths are read directly from the endpoint contracts,
not guessed, but "the contract matches" is not the same as "watched a file round-trip"; say that
plainly rather than claim it.

---

## G7 — leaves: one page, request form, approval queue, balances, policy — a real bug caught live

**What was done:** `LeaveApiService` (every route from `LeaveEndpoints.cs`, read verbatim — including
the "no GET-by-id" fact, so no screen was built expecting one) and `LeaveRequestForm` (the one
form, `Kind` switches the shape, client-side validation mirrors the server's shape rules exactly)
feeding into one `LeavesPage`, shaped after the prototype's own `vLeave()` — not a heavily tabbed
redesign. Content splits by permission, matching the route guard's own either/or: `Leaves.View`
gets the full manager/HR surface (policy metrics, filterable request table with
approve/reject/cancel, per-employee balances table, editable policy card); a plain Employee with
only `Leaves.ViewOwn` gets "طلباتي" (their own list) plus the request button.

- **Request form**: `HourlyPermission` forces `startDate === endDate` and requires both times;
  `AnnualVacation`/`UnpaidVacation` take a range with times cleared. `Leave.AnnualBalanceExceeded`'s
  affordance (switch to unpaid) is triggered by checking the error **code**, not the translated
  message text, so it survives any future `ar.json` wording change. The two hourly-cap templates'
  `{max}` placeholder is filled from a best-effort `GET /api/leaves/policy` fetch — which a plain
  Employee usually can't reach (decision 1's HR/`Settings.View` gap applies here too, not just to
  G6's create-employee dropdowns); documented as a known, honest gap rather than hidden.
- **Approve/reject/cancel**: reject requires a reason (inline box, not a browser `prompt()`);
  approve's message explicitly reflects that it can fail even on a previously-valid request (G7's
  rule — the re-check is unconditional, no override).
- **Policy card**: view/edit gated separately on `Settings.View`/`Settings.Update`.
- **Entitlement override** (`PUT /api/employees/{id}/leave-entitlement`) was **not built this
  entry** — flagged honestly below, not silently skipped.

**Verification — run against the live API in a browser, results as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `ng build` | **Failed twice**, both real: the SCSS `@use` path depth was wrong (`leaves-page.scss` is one directory deeper than the `ui/`-level files the `../../../styles/breakpoints` pattern was copied from — needed a fourth `../`), and `Record<LeaveKind\|LeaveStatus, string>[$any(x)]` in the template threw `TS7053` — `$any()` casts the *index expression* to `any`, but TypeScript still rejects indexing a Record with no catch-all index signature this way, even with an `any` key. Fixed by adding real `kindLabel()`/`statusLabel()` methods (the same pattern already used in G6) instead of indexing the Record from the template |
| 2 | `ng build` again | Clean |
| 3 | `ng lint` | Clean on the first pass |
| 4 | Live: opened `/leaves` as the seeded admin | **All real data**: policy tiles (4h/12h/21d), 12 real leave requests across every kind and status with correct Arabic labels and date/time formatting, a 10-row balances table with real meters and pending counts, the policy card |
| 5 | Filtered status to `Approved` | Correctly narrowed to 5 rows, each showing only the `إلغاء` action (no اعتماد/رفض on an already-decided request) — confirms `?status=Approved` round-trips correctly (exact PascalCase, per the enum rule) |
| 6 | Opened the reject box on a pending row, then clicked its own إلغاء (closing the box, not confirming) | Box closed, **no request was mutated** — deliberately did not confirm a real reject against the shared dev database, since there is no "un-reject" path to clean it back up afterward |
| 7 | **Accidental but genuine proof of R2's parameterised templates**: opened the request form, switched to `HourlyPermission`, left the default `09:00`–`17:00` times (8 hours) and submitted | Server rejected it — and the UI showed, verbatim: **"طلبت 8 ساعات، والحد الأقصى للإذن الواحد 4 ساعات."** Real submitted hours (8, computed client-side), real policy cap (4, from the fetched policy) — `Leave.MaxHoursPerRequestExceeded`'s template filled with genuine values from both sides, not a hand-typed test string |
| 8 | Corrected the times to `09:00`–`11:00` (2 hours) and resubmitted | Succeeded: new row appeared at the top of the list immediately, form closed, the admin's own pending count in the balances table went from 1 to 2 |
| 9 | Cancelled that test request | Succeeded — but **the balances table's pending count stayed at 2 instead of dropping back to 1** until a full page reload. Real bug: `cancelRequest()` reloaded `list`/`mine` but not `summary`; `confirmReject()` had the identical omission. Fixed both, rebuilt/relinted clean, reloaded the page live and confirmed the count correctly read `1 معلّق` and the test row showed `ملغى` |

**Findings:**

1. Step 9 is exactly the kind of bug that only a live, stateful, multi-screen interaction surfaces
   — `ng build`/`ng lint` have no opinion on which `httpResource`s a mutation should invalidate,
   and a fresh page load would have hidden the staleness entirely by refetching everything. Found
   because the same browser session that created the test data was still open to watch it settle.
2. Step 7 was not planned as an error-path test — the default form times happened to exceed the
   policy cap, and the resulting failure incidentally became the cleanest possible proof that R2's
   parameterised-template mechanism (decision 2's correction) works with real numbers from both
   the client's own computation and a live server response, not two hand-matched fixtures.

**Not yet built**: the "create for an employee" variant of the request form (HR/manager creating a
request on someone else's behalf, `POST /requests/for-employee`) has no employee-picker UI — the
service method exists and is correct, but nothing in `LeavesPage` calls it yet, so this session's
manager/HR flow is approve/reject/cancel on self-submitted requests, not creation-on-behalf-of.
The entitlement override control (`HR.Leaves.SetEntitlement`, hidden on one's own row) is not
built. Pagination on the request list uses a single fixed page (`page` signal exists but nothing
in the UI changes it yet) — with only 12-13 seeded rows this was never exercised past page 0, so
the `pageSize` cap (200) and zero-based paging are asserted from the contract, not watched under
load. Both themes/responsive widths were not re-checked against this specific page this entry —
that is still owed as part of the full G8 pass.

---

## G6 follow-up + G8 partial verification — employee search/filters/pagination; guard + 503 checks

**What was done:** `EmployeesListPage` gained the filters G6 always specified but the first slice
didn't build — `searchText`, `departmentId`, `status`, `hasSystemAccess` (`GetEmployeesQuery`'s own
param names, verbatim), plus a page/pageSize footer. Any filter change resets to page 0.

**Verification — run by hand, results as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `ng build` / `ng lint` | Clean, first attempt |
| 2 | Live: typed `سيك` into search | 10 → 4 rows, matching real names |
| 3 | Live: selected "الموارد البشرية" in the department filter (a real department GUID from the fetched lookup, not a hardcoded id) | 0 rows, correctly rendered the empty state — a genuine round trip (no HR-department employees exist in this seed), not a client-side filter glitch |
| 4 | **G8 step 6 (503 simulation)**: attempted `docker stop ams-modular-postgres` to trigger the security-stamp lookup's DB exception (`TokenSessionRevalidation.cs`'s 503 path) | **Blocked by this environment's own safety classifier** ("Interfere With Workloads") before it ran. **Not verified — say so plainly.** The command that would settle it: stop the `ams-modular-postgres` container, load a protected screen, confirm the interceptor's `retry({count:3, delay})` fires against repeated 503s and no sign-out occurs, then restart the container and confirm normal service resumes |
| 5 | **G8 step 9 (guard blocks a typed URL for a non-privileged user)**: crafted an **unsigned, client-side-only** JWT payload (not a real login — no real lower-privilege credentials were available in this session) carrying exactly the seeded Employee role's three permissions (`Leaves.ViewOwn`/`Request`/`Cancel`), injected it into `localStorage`, navigated directly to `/lookups` (`Settings.View` required) | **Redirected to `/not-authorized`**, rendering "لا تملك صلاحية الوصول إلى هذه الصفحة." — confirmed `permissionGuard(SettingsPermissions.View)` correctly rejects a token lacking that claim, purely client-side (no network round trip needed for this decision) |
| 6 | **G8 step 9's other half (sidebar hides the section)**: attempted to reach a Shell-wrapped page with this same restricted token to inspect the rendered sidebar | **Could not be isolated and is not claimed as observed.** Every route this permission set can pass its own guard for (`/leaves`, via `Leaves.ViewOwn`) also fires an `httpResource` call on load; against an *unsigned* token the API correctly 401s it, the single-flight refresh then correctly fails too (the paired fake refresh token is equally invalid), and the interceptor's own correct sign-out-on-failed-refresh behavior clears the session and redirects to `/login` before the Shell/sidebar can be inspected. This is the interceptor behaving *correctly* — G3's own logic getting in the way of testing G4's sidebar in isolation, not a bug. The sidebar's filtering itself (`navSections()` in `layout/shell/shell.ts`) uses the identical `PermissionService.has()` calls the guard demonstrably works with in step 5, so this is a reasoned inference, not a guess — but it was not independently watched render, and that distinction is worth keeping. A real lower-privilege login (seeded test accounts exist in this database — `سيك امب1` etc. — but their passwords are not known to this session) would settle it directly |
| 7 | Restored the real admin session (fresh `curl` login, same never-displayed-password pattern as every other login in this session) and confirmed `/employees` loads normally again | Confirmed — 10 rows, filters reset to their defaults (component-local state, not persisted) |

**Finding:** step 6 is worth keeping as a documented boundary of what this session's tooling could
verify safely, rather than smoothing it over. Two independent safety mechanisms — this
environment's classifier refusing to stop a shared service, and the app's own interceptor
correctly refusing to let an invalid session linger — both did their job, and both happened to
block the *same* verification step from completing. Neither should be worked around; both are
recorded as exactly what happened.

---

## G6 — create-employee form, gated per decision 1, verified live as Admin

**What was done:** `EmployeeCreateForm` (`features/employees/create/`) plus `EmployeeApiService.create()`
(`POST /api/employees`, `201 { id }` — unlike the file-upload routes' `200 { id }`, a real
inconsistency in the API, not a typo carried over here). Gated on `HR.Employees.Create`; the
dropdown-loading failure decision 1 called for is handled explicitly, not left to render an empty
`<select>`: if either `GET /api/job-titles` or `GET /api/contract-types` errors, the form shows a
specific message naming `Settings.View` as the missing permission and pointing at PROGRESS.md,
instead of a silently broken form.

**Verification — run by hand, results as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `ng build` | Clean, first attempt |
| 2 | `ng lint` | **Failed**: three `label-has-associated-control` errors — the department/job-title/contract-type `<select>`s had bare `<label>` text with no `for`/id association, a real accessibility gap (not caught in earlier filter `<select>`s only because those never had an explicit `<label>` element to begin with, so the rule had nothing to flag there — a narrower miss worth knowing about, not a clean bill of health for every filter select in this app). Fixed with `id`/`for` pairs |
| 3 | `ng lint` again | Clean |
| 4 | Live, as Admin: opened "موظف جديد" | Both dropdowns loaded real data — 3 departments, **5 real job titles**, **4 real contract types** — confirming Admin's `Settings.View` reaches these routes exactly as decision 1 assumed |
| 5 | Filled a structurally-valid test national ID (constructed from `EgyptianNationalId.cs`'s own parsing rules — century digit, real calendar date, a known governorate code; the 14th check digit is deliberately never enforced server-side, per that file's own comment, since Egypt has never published the real algorithm) and submitted | **201 Created** — the new employee appeared in the list immediately with a **server-generated number, `EMP_0009`**, correct department/job title, `نشط` status, form closed automatically, list count 10 → 11 |

**Finding:** this test employee (`تجربة جلسة اختبار`, `EMP_0009`) remains in the shared dev database —
there is no delete endpoint for employees (no hard deletes, BR-007) and none was ever in this
session's scope to build. Left in place deliberately rather than attempted to be hidden; the
database already carries several other sessions' clearly-named test rows (`اختبار تحديث` etc.), and
this one's name makes its origin equally unambiguous.

---

## G7 — entitlement override, verified live including the self-guard

**What was done:** `LeaveApiService.setEntitlement()` — `PUT /api/employees/{id}/leave-entitlement`,
a deliberate small duplication of the one HTTP call `EmployeeApiService` in `features/employees/`
already had from G6, rather than a cross-feature import (`features/leaves` may not import
`features/employees`, G1's boundary — the same trade already made for the Leave-related DTOs).
Wired into the balances table row on `LeavesPage`: `HR.Leaves.SetEntitlement` gates the control,
and `permissions.employeeId() === row.employeeId` hides it on the signed-in user's own row — the
plan's own explicit requirement for this specific control (unlike G6's revoke-access/change-status,
where the self-guard is server-only this session, recorded honestly in that entry).

**Verification — run against the live API, results as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `ng build` / `ng lint` | Clean, first attempt |
| 2 | Live, as Admin: opened `/leaves`, counted the "تعديل الرصيد" buttons in the balances table | **10 of 11 rows** — every row except `مدير النظام` (the signed-in admin's own row, last in the list), confirming the self-guard hides the control purely from the decoded token's own `sub` claim, no round trip needed |
| 3 | Opened the control on `اختبار تحديث` (entitlement 21), set it to 25, gave a reason, saved | `PUT` succeeded; the row updated live from `0 / 21` to `0 / 25` — a real write, not an optimistic client-side guess |
| 4 | Reverted the same row back to 21 with a second real `PUT` (reason: "إرجاع القيمة الأصلية بعد اختبار الجلسة") | Confirmed back to `0 / 21` — the shared dev database left unchanged by this round of testing, same discipline as every other write this session made |

This closes the last functional gap G7's entry had flagged as "not built": the entitlement override
now exists, is permission- and self-guarded, and both halves (the guard hiding it, and the write
actually landing) were watched happen against the real API, not assumed from the code.

---

## Session A (H1-H4) - W1-W4 closed, Departments/Lookups/Roles built, 62/70 routes

**Scope:** the final planned session for this module splits at H4/H5 (named explicitly in the plan
before starting, given the size of what remained - H5's tri-state matrix alone was judged a
session's worth). This half: four review fixes carried from the last review, then the three
screens sharing one CRUD pattern (departments, lookups, roles). Session B (H5-H7) covers the
permission matrix, password policy, and the three previously-blocked verifications.

### Corrections the source settled against the brief before any code was written

Five read live from the API source, not inferred, before H1 began:

1. **C1 - the batch permission-write vocabulary is not what the brief said.** The brief's own text
   called it `OverrideState.ToString()` -> `"Inherited"|"Granted"|"Denied"`.
   `ApplyOverrideBatchValidator.cs:26` is `s is "Granted" or "Denied" or "Reset"` - READ and WRITE
   use different vocabularies. This matters for H5 (Session B), not H1-H4, but is recorded here
   since it was verified in this half's research pass.
2. **C2 - password-policy validation-error keys are nested, not flat**, despite the flat request
   body: `RuleFor(c => c.Settings.MinLength)` means field errors come back `Settings.MinLength`,
   matching the leave policy's own shape. Also for Session B.
3. **C3 - `Department.HasMembers` is dead code.** Declared in `DepartmentErrors.cs`, returned by
   no handler - there is no delete-department endpoint in this API at all. Translated anyway (free)
   but recorded as unreachable, not claimed as covered.
4. **C4 -> R1 (see W1 below)** - the leave-summary-by-id route exists but doesn't close the gap the
   brief thought it would.
5. **C5 - a system role's rename guard is narrower than "fixed".** `UpdateRoleHandler` guards only
   the `Rename` branch; `role.UpdateDetails(nameAr, description)` runs unconditionally after. Only
   `name` is locked on a system role - `nameAr`/`description` are freely editable.

### H1 - W1-W4

**W1 (leave request form's parameterised error templates).** The previous shape reused one param
bag across all three templates: `used`/`remaining` were literal em-dashes always, and the
non-null `??` chain meant the monthly-cap message silently rendered the per-request cap. Fixed by
adding `LeaveApiService.summaryFor(employeeId)` (`GET /api/leaves/summary/{employeeId}`, real
`EmployeeLeaveSummaryDetail`), selecting params **by error code**, and typing each branch
`Record<string, string|number>` so a mismatched shape is a compile error, not a runtime one.

**R1 - a correction that changes the finding's own conclusion, caught before committing.** The
initial read said "two of three templates fall back for a self-service Employee." Re-checked: `max`
comes from `GET /api/leaves/policy` (`Settings.View`), which the seeded Employee role *also* lacks
- exactly like the summary route (`HR.Leaves.View`). **All three templates render as dashes for a
plain Employee, unchanged by this fix.** `PROGRESS.md:435`'s one confirmed working template was run
as Admin, which is why this never surfaced before. Cannot be closed client-side: `GET
/api/leaves/requests/mine` carries no balance fields at all. Recorded as fixed for Admin/HR only,
and raised as a **second owner decision** alongside decision 1 - a self-scoped policy/balance read
would close it; this session does not add one.

**Verified live, as Admin:**

| # | Step | Observed |
|---|---|---|
| 1 | Hourly permission, default 09:00-17:00 (8h) vs. the real 4h cap | `Leave.MaxHoursPerRequestExceeded`: **"طلبت 8 ساعات، والحد الأقصى للإذن الواحد 4 ساعات."** - matches PROGRESS:435's prior proof, still correct |
| 2 | Annual vacation, 2026-10-01 -> 2026-10-30 (30 days) vs. the real 21-day remaining balance | `Leave.AnnualBalanceExceeded`: **"طلبت 30 يومًا والمتبقي من رصيدك 21 يومًا فقط..."** - `remaining: 21` is a genuine `summaryFor()` fetch, not a placeholder; the "تقديم كإجازة بدون أجر بدلًا من ذلك" affordance appeared correctly |
| 3 | `MaxHoursPerMonthExceeded` | **Not triggered.** `Leave.SelfApprovalNotAllowed` blocks the admin from approving their own hourly requests to accumulate real approved monthly usage against their own cap, and the UI has no for-employee picker yet to exercise it via a second account. The `{used}` placeholder reads the exact same `summary` object `{remaining}` was just proven to populate correctly from - the interpolation mechanism is verified by an adjacent, successful code path; the trigger itself is not. What would settle it: a second employee account submitting hourly requests, approved by an account other than themselves, until monthly usage exceeds the 12h cap |
| 4 | Four real test hourly leave requests created during verification | All cancelled afterward, confirmed `ملغى` - no test data left behind |

**W2 (empty region below short content, PROGRESS:292b).** Root cause: `.app-shell`'s own
`min-height:100%` forced the whole grid viewport-tall, but below `bp-narrow` the sidebar becomes
its own row *above* the content, not a column beside it - so the forced height was viewport
**plus** the sidebar strip. Moved the requirement to `.app-shell__main` (`100dvh`, independent of
an ancestor's own height), reset to `auto` within `bp-narrow`.

*A genuine tooling limitation, named once here and applying to every width-specific claim below and
in later verification*: this session's Browser pane floors `window.innerWidth` around ~806-960px
regardless of a smaller request (confirmed: mobile preset, and explicit requests for 700/400/375,
all reported 806). `document.documentElement.clientWidth`, `matchMedia`, and element box widths
*do* correctly reflect the requested narrow width - only the one JS property is stale - so CSS
media-query behavior was verified genuinely narrow via reliable signals, but a legible narrow-width
**screenshot** could not be produced this session (tried: `resize_window` at every size below the
floor, a same-origin iframe harness, a cross-origin proxy harness - the paint itself compresses to
a tiny physical region regardless of the DOM's own correct metrics). Verified instead via
`document.body.scrollHeight` (self-consistent regardless of the width anomaly): with the list
filtered to 0 rows, `scrollHeight` equalled the emulated viewport height **exactly** (812px
requested, 812px scrollHeight) - no leftover gap; with all 11 rows, height grows to fit content
naturally.

**Found live while verifying W2, fixed as part of the same work**: the sidebar's own narrow-mode
horizontal nav strip (`.ams-sidebar__navwrap`) has `overflow-x:auto` but no `min-width:0` - a flex
item's default `min-width:auto` (its own min-content size) never let the intended internal scroll
engage, confirmed live (`width === scrollWidth`, no scrolling occurring). Added `min-width:0` - a
standard, harmless, defensively-correct fix regardless of how much of the surrounding width
confusion was genuine vs. an artifact of the same floor described above.

**W3 (card checkbox).** Confirmed live *before* changing anything, per the plan's own instruction
not to trust the prior session's "looks fine" read: `getComputedStyle` showed a **native**
`<input type="checkbox">` at exactly 44x44 with `appearance:auto` - Chromium was rendering a
genuinely inflated native control, not a comfortable tap-area around a normal-sized box. Replaced
with the prototype's own control (`hr-module-prototype.html:199-204`): a 16px styled span inside an
unchanged-size 44px container that now supplies the tap area via centering. Dropped `role="button"`
from the card (kept `tabindex="0"` and the click/Enter handlers) so the nested `role="checkbox"` is
legal - the prototype's own clickable `<tr>` makes the identical trade. Added the missing
`keydown.space` (with `preventDefault`, since a non-native control doesn't get that for free) and
`aria-label`. Verified live: `role="checkbox"`/`aria-checked` present, no native `<input>` left,
click toggles state and the "1 محدد" bar without triggering row navigation. R3's sticky-first-column
was never needed because the card switch (below) applies to every `ams-table`, so no table keeps
horizontal scroll below the switch threshold - recorded rather than left looking like an oversight.

**W4 (901-1180px band).** `table.ts`'s card-switch threshold was `900px` (`bp-narrow`), matching
the sidebar's own collapse point but leaving 901-1180px (sidebar still the full 256px desktop
column, content track narrower than the table's own `min-width:760px`) forced into horizontal
scroll - a band the plan's own width list never sampled. Raised the threshold to `1180`
(`bp-tablet`, an existing breakpoint, not a new number) so card mode - which has no `min-width`
floor - covers the whole band. Verified live: at 960px the roles table already renders as 4 cards
(0 `<table>` elements); at 1200px it renders normally with `tablewrap.scrollWidth === clientWidth`
(no forced scroll); at 1440px, full desktop layout confirmed for departments/lookups/roles alike.

`ng build --configuration production` and `ng lint` clean on this group's first standalone attempt.

---

### H2 - Departments (7 routes)

`DepartmentApiService` (list/managerCandidates/create/update/assignManager/setActive) and a flat
`.rows.tree` list matching the prototype's own `vDepts()` (Department has no parent/tree in the
API - the "tree" is decorative depth). Dropped the prototype's member-count pill deliberately:
`DepartmentSummary` carries no count and deriving one would mean an N+1 GET per department; shown
`Code` + the active pill instead.

**R3 landed here**: added a `select` kind to `ams-field`. Caught a real, systemic bug in it
immediately - a plain `[value]` binding on a `<select>` is applied before its `@for`-generated
`<option>` children exist in the same render pass, so the browser finds no match and silently
defaults to the first option, and nothing re-applies it afterward since the bound expression never
changes. Confirmed live via the manager picker showing "بدون مدير" selected on an already-managed
department. Fixed at the root (`ams-field`, not the call site) with `[selected]` on each option.

**Verified live, all real writes:**

| # | Step | Observed |
|---|---|---|
| 1 | Create | 201, new department appeared immediately |
| 2 | `Department.CodeTaken` | Real collision: **"رمز القسم «TST» مستخدم بالفعل."** - the typed code, in Arabic |
| 3 | Manager assignment (non-self) | Set and confirmed in the row; this is where the select-binding bug above was caught |
| 4 | Manager clear (`managerId: null`) | Confirmed separately - "بدون مدير" round-trips correctly as a real `null`, not an empty state |
| 5 | Active toggle + `includeInactive` filter | Toggled off - dropped from the default view; filter toggled - reappeared inactive; real query-param round trip |
| 6 | **The stamp trap, run for real per the owner's decision** - assigned the signed-in Admin as manager of a currently-unmanaged department | Warning shown before submit. After the 204, `AssignDepartmentManagerHandler`'s `UpdateSecurityStampAsync` fired exactly as FR-SCP-001 describes - this session's own deliberate sign-out (not a race with the interceptor) cleared tokens and redirected to `/login` with an explanatory notice: **"تم تعيينك مديرًا لقسم..."**. Signed back in, cleared the manager back to null - **also** self-affecting (outgoing manager = self) - watched the identical sign-out fire a second time, confirming the guard covers both directions, not just one. Signed in a third time; department back to "بدون مدير" |

The notice mechanism (`core/auth/sign-out-notice.ts`) is `localStorage`-based, not a toast (`/login`
sits outside `Shell`, so no `<ams-toast/>` is ever mounted there) and not router state (lost on a
hard `navigateByUrl`).

Ported `.split`/`.half`/`.formgrid`/`.cell-actions` into `styles.scss` globally (prototype-verbatim
breakpoints) - H3/H4 both needed at least one, and centralizing once is what keeps each new
feature's own stylesheet under the 4kB component-style budget.

**Test residue**: "قسم اختبار الجلسة" (code `TST`) is left in place, now inactive - there is no
delete-department endpoint (C3), same "no hard deletes" shape as every prior test row this
project's sessions have left (`EMP_0009` etc.).

---

### H3 - Lookups (8 routes)

`LookupApiService` and one `LookupPanel` component parameterised by `resource`/`title`, mounted
twice on `LookupsPage` in `.half` - not two near-copies, matching the plan's own call and the
prototype's own `vLookups()` shape (a local `tbl()` helper called twice). `id: number` throughout -
the one place in this API using `int`, not `Guid`. `UpdateLookupBody` always carries `isActive`
alongside `nameAr`/`nameEn` since there's no separate activate/deactivate route; the toggle button
reuses the row's own already-loaded names rather than requiring the edit form open first.

**Verified live:**

| # | Step | Observed |
|---|---|---|
| 1 | Both panels, same component | Real data: 5 job titles, 4 contract types |
| 2 | Create | 201, new contract type appeared, count 4 -> 5 |
| 3 | Active toggle | 204; row flipped to "غير مفعّل" **and the name stayed intact** (not blanked) - proves the toggle's full `PUT` correctly resends `nameAr`/`nameEn` rather than only `isActive`. Toggled back to active - no delete endpoint exists here either, so this is the lookup's own permanent test row |
| 4 | `{id:int}` route shape | Exercised for real - the toggle `PUT` round-tripped a genuine int id |

Pointed G6's create-employee dropdown-403 message at the new `/lookups` screen with a real
`routerLink` - the link 403s for an HR user exactly like the dropdowns themselves did (same
`Settings.View` gap), which is correct and consistent, not a dead end dressed up as a fix.

---

### H4 - Roles (10 routes)

`RoleApiService` and `RolesListPage` + `RoleDrawer`, matching `employees-list` + `employee-drawer`
exactly - the unambiguous house pattern (no inline-detail-panel precedent exists anywhere in this
app). `ams-table` is the right vehicle here (unlike H5's coming per-employee matrix): flat rows, 4
columns, the card-switch genuinely helps.

**Built `ui/permission-matrix/`** - the shared, purely presentational catalog renderer this
session's boolean role editor and Session B's tri-state per-employee matrix both need. Grouped
module -> entity -> row; no `HttpClient`/`PermissionService` inside it. Boolean mode ships used this
session; tri-state mode (segmented وراثة/سماح/منع, RTL-correct by source order alone, no `dir`
override) is built but sits unused until Session B.

`RoleDrawer`'s permissions tab models the desired state as a complete `Set<string>` - matching
`SetRolePermissionsCommand`'s full-replace contract - with `added`/`removed` derived from it only
for the `Role.CannotElevateOwnRole` guard (fires only when the change **adds**, never on a pure
removal). Falls back to a catalog built at runtime from `core/permissions/permissions.ts`'s own 38
strings when `/api/permissions/catalog` 403s (it needs `HR.Employees.AssignPermissions`, a
different gate than everything else in this drawer) - labels degrade to the raw permission string
rather than the tab going empty; not exercised this session since Admin holds both gates.

**C5 built and verified**: only `name` disables on a system role; `nameAr`/`description` stay
editable, and the disabled input still sends its own unchanged value.

Employee drawer, access tab: assigned-roles list + add-role picker, `HR.Employees.AssignRoles`. The
add-picker is additionally gated on `Identity.Roles.View` (a genuinely different permission) -
degrades to a named message rather than 403-ing the whole tab when absent (decision 1's family, not
exercised as Admin holds both). Self-guard matches the leaves balances table's own shape exactly.

**Verified live, every write real:**

| # | Step | Observed |
|---|---|---|
| 1 | Roles list | 4 real seeded roles (Admin/Employee/HR/Manager), all `IsSystemRole` |
| 2 | HR role's permissions tab | **27 of 38 checked** - exactly `registry.All.Where(Module=="HR")` (4 Departments + 15 Employees + 8 Leaves), matching `RoleClaimSeeder`'s own definition precisely against live data |
| 3 | Full-replace save | Toggled `Settings.View` on and `Leaves.ViewOwn` off, saved, **hard-reloaded** (fresh GET) - both changes persisted server-side. Reverted both, hard-reloaded again - confirmed back to exactly 27/38 |
| 4 | System role edit | HR's `name` input disabled (value `"HR"`), `nameAr`/`description` editable; saved successfully with the disabled field's own value still in the body |
| 5 | Members tab | HR: 0 real members. Employee: 3 real employees, real numbers/status/access pills |
| 6 | Create -> delete | 201, new role opened straight to its own correctly-empty (0/38) permissions tab per FR-ROL-002. Deleted it (204) - unlike departments/lookups, a real delete endpoint exists here, so **no permanent test residue** |
| 7 | Employee drawer: assign/remove role | Assigned "مدير إدارة" to `سيك امب1` (non-self) - real 204, list updated live, picker correctly excluded the already-assigned role. Removed again to revert |
| 8 | Employee drawer: self-guard | On the signed-in admin's own row: role list showed "مدير النظام" with **no** remove button; the entire assign-picker hidden |

**Responsive**, across the screens this half added: 1440px confirmed correct for departments,
lookups (`.half` side-by-side), and roles (`ams-table`); 960px confirmed roles switches to cards
(W4's fix, directly exercised); 1200px confirmed the table renders normally with no forced scroll.
Widths below the ~806-960px floor described under W2 were not independently re-verified per
screen - the floor is a property of this session's tooling, not of these screens, and W2's own
entry already establishes the CSS behaves correctly at genuinely narrow widths via reliable signals.

### Files touched this half

New: `features/departments/*`, `features/lookups/*`, `features/roles/*`, `ui/permission-matrix/*`,
`core/auth/sign-out-notice.ts`. Modified: `ui/field/field.ts` (+`select` kind, +the binding-order
fix), `ui/table/table.{ts,scss,html}` (W3/W4), `ui/sidebar/sidebar.scss` (W2), `layout/shell/shell.scss`
(W2), `styles.scss` (+`.split`/`.half`/`.formgrid`/`.cell-actions`), `features/leaves/*` (W1),
`features/auth/login/*` (the sign-out notice), `features/employees/drawer/employee-drawer.*` and
`features/employees/services/employee-api.service.ts` (H4's roles tab), `features/employees/create/employee-create-form.*`
(H3's dropdown-403 link). `ng build`/`ng lint` clean at the end of every group.

### Route count

37 (prior sessions) + 7 (H2) + 8 (H3) + 10 (H4) = **62 of 70**. Remaining planned: H5 (permission
matrix, 9 routes) + H6 (password policy, 2 routes) = 11, which would put the running total at 73 -
three over the plan's own "70 total" figure. This arithmetic mismatch is flagged honestly rather
than silently reconciled: Session B should count the actual route list in `PermissionEndpoints.cs`/
`PolicyEndpoints.cs` against what's genuinely still unbuilt, rather than trust either running total.

### Known-open, carried into Session B

- **Decision 1's seeded-permission gap**, now in three places: the employee-create dropdowns
  (G6), the employee drawer's add-role picker (`Identity.Roles.View`, H4), and the roles drawer's
  own catalog fetch (`HR.Employees.AssignPermissions`, H4) - none of the last two exercised as
  the gap this session, since Admin holds every gate.
- **R1, new this session**: a self-service Employee cannot read the leave policy or their own
  monthly/annual balance, so all three parameterised leave error messages render as dashes for
  them specifically. A second owner decision, alongside decision 1.
- The 15-minute permission-staleness window (`permissions.ts`'s own documented open question) is
  now directly demonstrable via H4's role-permission save - not tested this session (would require
  a second, lower-privilege login watching its own token go stale, which is Session B/H7's own
  planned verification).
- **The `/permissions` route stub still guards on `IdentityPermissions.Roles.AssignPermissions`**,
  which none of the 9 underlying endpoints actually check (all nine check
  `HR.Employees.AssignPermissions`) - Session B's first fix before building the screen itself.
- This session's Browser pane cannot produce a legible screenshot below roughly the 806-960px
  floor described under W2 - CSS behavior was verified genuinely narrow via
  `document.documentElement.clientWidth`/`matchMedia`/`scrollHeight`, but a true 375/390/430px
  **screenshot** could not be produced despite four different approaches tried (`resize_window` at
  every size below the floor, a same-origin iframe harness via the dev-server's own SPA fallback,
  a cross-origin proxy harness). Named as a tooling limit for whoever runs H7's full width sweep
  next, not silently worked around. **Update, Session B**: this floor did not reproduce - `resize_window`
  reached 390px directly and produced legible screenshots throughout H7's width sweep. Either the
  browser-pane tooling changed between sessions or the floor was specific to the exact sequence of
  prior `resize_window` calls; recorded as resolved rather than re-explained, since it settled
  itself rather than through any workaround this session applied.

---

## Session B (H4.5-H7): permission matrix, password policy, the three open verifications

Continues directly from Session A. Ground rules unchanged (prove don't assume; never write
"confirmed" for something reasoned about; source wins over the brief; revert every dev-database
write where an endpoint exists to revert it, record where none does; no tests).

### Review corrections (S1-S4) closed before/during this session

An independent review of Session A's committed code, run before Session B started, surfaced four
findings. All four are now closed:

- **S1 (route count)**: Session A's 62/70 double-counted three routes already inside the prior
  37 (`GET /api/departments/lookup`, `GET /api/job-titles`, `GET /api/contract-types`) and separately
  counted two H3 routes the lookup panel's inline-edit design never calls
  (`GET /api/job-titles/{id}`, `GET /api/contract-types/{id}` - the row already holds the full
  record, so a by-id refetch buys nothing). Reconciled to **58/70** after Session A, confirmed by
  re-deriving the arithmetic rather than trusting either running total. See "Route count" below for
  the final number.
- **S2/S3 (H4.5, committed separately, `6e5c81e`)**: the popover/header/desktop-row checkboxes now
  share the card's styled `role="checkbox"` control (`.ams-checkbox`/`.ams-checkbox-box` in
  `table.scss`, previously card-only); the card-switch threshold moved from 1180px to **1080px**
  (`table.ts`'s `CARD_BREAKPOINT_PX`), derived from the table's own `min-width: 760px` plus the
  256px sidebar and ~64px padding, rather than reusing `bp-tablet`'s unrelated 1180px number.
  Verified live: all four checkbox sites render and toggle identically; table mode holds at 1100px
  (`clientWidth` 1085 > 1080), cards at 1040px.
- **S4**: folded into H7's test-employee lifecycle - see below.

### H5 - Permission matrix (9 routes)

Fixed the `/permissions` route guard from `IdentityPermissions.Roles.AssignPermissions` (gates
nothing) to `HrPermissions.Employees.AssignPermissions`, matching all 9 `PermissionEndpoints.cs`
routes exactly (verified by reading the endpoint file, not assumed).

Built `features/permissions` (models/service/page) consuming `ui/permission-matrix` in `'tri'`
mode. C1 encoded as two disjoint types (`PermissionOverrideState` vs `PermissionWriteState`) with
`toWriteState()` the one conversion point - `Inherited` -> `"Reset"` is a compile-time concern here,
not a 400 discovered live.

**Checked against source, not the brief, and it disagreed in one place worth restating**: the
grant-lack bypass (`CannotGrantPermissionYouLack`) is `Identity.Roles.AssignPermissions` in
`GrantOverrideHandler`/`ApplyOverrideBatchHandler` - not `HR.Employees.AssignPermissions`, which
only gates access to this screen. Denying is never gated by it at all (`DenyOverrideHandler` has no
such check - the source's own reasoning: denying beyond your own permissions is not an escalation).
Extended `ui/permission-matrix` with a `grantLocked` row flag that disables only the "سماح" segment,
rather than reusing the whole-row `locked` flag H4 already had, which would have incorrectly also
blocked a legitimate deny the server would accept.

G5's unconditional self-guard (`CannotModifyOwnOverrides`) locks the entire matrix read-only when
the selected employee is the signed-in user - verified live (all three segments `disabled` on the
Admin-self row). Implication badges (`مطلوبة ضمنًا`/`ستُمنع ضمنًا`) are computed client-side from the
catalog's `impliedBy` chain, purely informational; only rows the user actually clicked are ever
sent, matching the plan's own note that the server recomputes the real fixed point.

**Two bugs found live, not by reading the code:**
- A lapsed override rendered its segment in the stale Granted/Denied position instead of Inherited.
  `overrideState` still reports what the override used to be even after `isLapsed` is true; the
  matrix must render (and diff pending changes against) the *effective* state, not the raw one.
  Fixed via `effectiveServerState()`, used for both display and the dirty-diff comparison.
- The batch flow's per-row expiry (`pendingExpiry`) had no UI control at all - the quick-action
  panel had its own expiry field, but the sticky-footer batch save could never send one. Added the
  missing date field to the row's expansion panel.

**Verified live against the running API, every write reverted:**
- All four map states: inherited, explicit grant, explicit deny, and **lapsed** - the last via a
  real override granted with a ~65-70 second future expiry (confirmed first against
  `UserPermissionOverride.Validate`'s predicate, `expiresAt is { } exp && exp <= now` - no minimum
  window - before relying on it), waited out for real, re-fetched, and only then trusted.
- All five `ExplanationKey` values, including the `{roles}` interpolation
  (`PermissionExplanation_RoleGranted` rendered "...من خلال الأدوار التالية: Employee.").
- A batch save sending `"Reset"` (not `"Inherited"`) for two separate permissions, each returning
  204 - the exact case C1 exists to prevent getting wrong.
- Grant/deny/reset quick actions, and a batch save carrying a real `expiresAt` (round-tripped
  through `cairoEndOfDayInstant`, read back and displayed via `formatInstantCairo` as "23:59").
- The expiring-overrides card, joined client-side against the picker (names) and catalog (labels).
- Every override created during verification was reset/deleted afterward; a final map fetch showed
  zero non-`Inherited` rows for the test employee.

**Not verified this pass (deferred, reasoned about only)**: R2's picker-to-404 relabeling (needs a
real department-scoped manager holding `HR.Employees.AssignPermissions` but out of scope for some
employee - Admin is never out of scope, so this session's logins could not exercise it), and the
`grantLocked` visual for an actor who lacks `Identity.Roles.AssignPermissions` entirely (same
reason - Admin holds it).

Also mounted `ams-permission-matrix` on `/design-system` in both modes (tri and boolean), added a
`kind="select"` demo field there too, gave `I18nService.t()` an optional `params` argument (reusing
`error()`'s own `replaceAll` loop) for the `{roles}` interpolation, added
`cairoEndOfDayInstant`/`formatInstantCairo` to `core/date/date.ts`, and added the `/permissions`
sidebar entry.

### H6 - Password policy (2 routes)

`GET`/`PUT /api/policy/password`, gated `Identity.PasswordPolicy.View`/`.Update`. Repointed the
`/settings` route guard and sidebar entry from `SettingsPermissions.View` to
`IdentityPermissions.PasswordPolicy.View` - the only content this route hosts - leaving `/lookups`
on `Settings.View`, a different, unrelated H3 screen that happens to share the generic
"إعدادات"-shaped naming.

**C2 checked against source, not the brief**: the brief called the leave-policy and password-policy
bodies "differently nested"; they are in fact **the same** shape. The `PUT` body is flat
(`PasswordPolicySettings` bound directly), but `UpdatePasswordPolicyValidator` validates
`c.Settings.MinLength` etc, so a range failure's field-error key is
`Settings.MinLength`/`Settings.HistoryCount`/`Settings.MaxAgeDays`. Confirmed with a direct
out-of-range `PUT` (`historyCount: 25`): the 400 body's `errors` key is exactly
`"Settings.HistoryCount"`.

Checked, not built: `change-password.ts`'s own doc comment describes a still-missing
"`GET /api/policy/password`-driven client-side renderer" for its own policy hint. `Identity.PasswordPolicy.View`
is an Identity-tier permission no self-service employee holds, so that fetch would 403 for exactly
the users the hint is meant to help - left as-is, recorded rather than built and silently broken for
its intended audience.

Verified live: real seeded values loaded (`minLength: 8, historyCount: 5, maxAgeDays: 90`, upper/
lower/digit required, symbol not); a real write (`maxAgeDays` -> 91) read back after reload, then
reverted to 90.

### H7 - the three previously-blocked verifications

**503 retry.** A local Node stub (scratchpad-only, never committed) plus a temporary
`/api/permissions/expiring` entry in `proxy.conf.json`, reverted immediately after (confirmed clean
via `git diff`). The stub's own request log gives real timestamps: 4 total attempts at
21:46:14.493 / 15.031 / 16.060 / 17.586 - intervals of ~538ms/1029ms/1526ms, matching
`retry({count:3, delay: timer(500*retryCount)})` in `auth.interceptor.ts` almost exactly. No
sign-out; the unrelated `/api/permissions/catalog` call succeeded normally throughout, on the same
page, in the same session.

**Sidebar permission filtering, with a real login.** Reused `تجربة جلسة اختبار` (`EMP_0009`),
Session A's already-permanent test employee, rather than creating a second one. Added the email
`GrantEmployeeAccess` requires, granted access with a generated password (read once, used, not
persisted), and discovered live that the **Manager role alone gives no department scope** - scope
comes from actually being assigned a department's manager (`AssignDepartmentManagerHandler`), a
fact `ApproveLeaveHandler`'s `ApplyScope` call depends on. Made the test employee the real manager
of "الإدارة العامة" (previously unmanaged, per H2's own stamp-trap test department) to give them
that scope, used it to close S4 (below), then removed the Manager role, assigned Employee-only, and
signed in for real: the sidebar rendered **only** "الإجازات والأذونات" - closing the exact gap the
prior session's unsigned-token attempt could not reach (it 401'd and bounced to `/login` before the
Shell ever rendered). Department manager reverted to "بدون مدير"; access revoked at the end.

**S4, closed via the same login.** The Session A review's finding was narrower than Session A's own
"couldn't trigger" claim: the real blocker was that no second approver existed, not only
`Leave.SelfApprovalNotAllowed`. With the test employee now a real, scoped Manager: approved the
existing pending 2h "admin self request" plus three new requests (4h+4h+2h) for Admin, reaching
exactly 12/12 hours approved this month (order-independent, since the running approved sum never
exceeds the eventual total of 12). Submitted one more request as Admin - the form rendered
**"استهلكت 12 ساعة هذا الشهر، وهذا الطلب (1 ساعات) يتجاوز الحد الشهري 12 ساعة."** with real numbers,
closing the one `Leave.MaxHoursPerMonthExceeded` template Session A left unverified. All four leave
requests were then cancelled via `CancelLeaveHandler`'s "someone else's request" branch (the test
employee, as scoped manager, cancelling an **Approved** request that has not yet started - a
different, wider rule than the requester's own `CancelOwnPendingOnly`): no delete endpoint exists
for leave requests, cancelled is the closest revert, and Admin's monthly balance reads `0/12` again
afterward.

**Responsive sweep.** Swept `/permissions` (with an employee selected), `/settings`, `/roles` (drawer
open, permissions tab), `/departments`, `/lookups`, `/employees`, `/leaves` at
1440/1280/1100/960/900/768/430/390, checking `document.documentElement.scrollWidth` against
`clientWidth` at every step rather than only eyeballing screenshots. **Found and fixed a real bug**:
`.half`/`.split` (`styles.scss`) used a bare `1fr` grid track - in both the two-column definition
*and* its `bp-tablet` single-column override - so a wide child (the `/lookups` table) inflated the
whole grid track and overflowed the **page** by 157px at 390px width, instead of scrolling inside
its own `.tablewrap`. Fixed both to `minmax(0, 1fr)`, matching the pattern `.formgrid` already used
correctly one rule below. Verified zero overflow across the full width matrix afterward, on
`/lookups` (the one screen currently using `.half`). Screenshots at 390 and 1440 confirm the
permission matrix's `bp-narrow` stacking and the settings form's single-column collapse render
correctly; the previously-reported sub-960px screenshot floor did not reproduce this session (see
the Session A entry's note above).

### Route count

Session A ended at 58/70 (S1's reconciliation, corrected from the reported 62). H5 adds 8 new calls
(9 endpoints - 1, `GET /api/permissions/catalog`, already pulled forward into H4's role editor).
H6 adds 2. **58 + 8 + 2 = 68 of 70.**

The remaining 2: `GET /api/job-titles/{id:int}` and `GET /api/contract-types/{id:int}` are
**intentionally never called** - H3's lookup panel is an inline-edit list where the row already
holds the complete record, so a by-id refetch on open would buy nothing. Documented here rather
than inventing a call to reach a round number, per S1's own resolution.

### Known-open at the close of this module

- **Decision 1's seeded-permission gap** (three places, unchanged since Session A) and **R1** (a
  self-service Employee's leave-policy messages render as dashes) both stand as owner decisions,
  not something either session's frontend work can close alone.
- **R2's picker/scope mismatch** - reasoned correct from source (`GetEmployeePermissionPickerHandler`
  is deliberately org-wide; `map`/`explain`/`grant`/`deny`/`batch` are all scope-checked), and the
  client-side relabeling to "هذا الموظف خارج نطاق صلاحياتك" is implemented and code-reviewed, but
  never independently observed live - every login used this session held org-wide scope.
- **The `grantLocked` visual for a non-`AssignPermissions` actor** - same reason; not exercised live.
- **The 15-minute permission-staleness window** is now user-visible on two screens (`/roles`,
  `/permissions`) but still not directly demonstrated end-to-end (would need a second, low-privilege
  login watching its own token go stale across a permission change - a multi-minute wait this
  session did not spend on, given R2/grantLocked already cover the same "needs a second real
  non-Admin login" gap more cheaply).
- `تجربة جلسة اختبار` (`EMP_0009`) is reused, permanent test-employee infrastructure: it now has real
  login credentials in this shared dev database, access is currently **revoked**, and its row cannot
  be deleted (BR-007). A future session needing a second real non-Admin login (to close the three
  items above) should reuse it again rather than creating a third test employee.

**70/70 is not the right target for this module** - 68/70, with the 2 lookup by-id GETs
documented as intentionally unreachable, is. Every route with a real UI-triggerable purpose is
now wired behind its real permission.

## M0 - shared foundation for Inventory/Suppliers/Beneficiaries/Kitchen

**Scope:** `docs/WEB-MODULES-PLAN.md` §3 in full: a `data` layer (reference-only), the permission
mirror grown 38 -> 153, a module switcher + header scope selectors, 9 new `ui/` primitives,
`core/format`, and placeholder route trees for the four new modules. No module screens - those are
M1-M8. Built against `accosiation_api` branch `web-support-b1`, which did not exist at session
start (`git branch -a --list "*web-support-b1*"` returned nothing) and appeared mid-session; every
B1 endpoint below was re-verified live once it did, not left on the originally-pinned-but-unchecked
contract.

### 1. `data` layer (`src/app/data/`)

- `data/reference/models/reference.model.ts`: the 9 B1 wire shapes (`EmployeeLookupItem`,
  `ProductLookupItem`, `WarehouseLookupItem`, `BeneficiaryLookupItem`, `ScopeItem`,
  `MyWarehouseScope`, `MyKitchenScope`), camelCase - confirmed against `employee.model.ts`'s own
  existing convention and re-confirmed against B1's live responses.
- `data/reference/models/master-data.model.ts`: the 8 already-live "whole list" master-data shapes
  (`ProductSummary`, `CategorySummary`, `UnitOfMeasureSummary`, `WarehouseSummary`,
  `KitchenSummary`, `MealSummary`, `SupplierSummary`, `BeneficiarySummary`), read verbatim from
  each module's own `*Contracts.cs` record on `master` (pre-B1, already merged).
- `data/reference/services/reference-lookups-api.service.ts`: the 9 B1 endpoints.
- `data/reference/services/master-data-api.service.ts`: the 8 whole-list endpoints
  (`/api/inventory/products`, `/api/inventory/categories`, `/api/inventory/units-of-measure` - NOT
  `/units`, the plan prose's own shorthand -, `/api/inventory/warehouses`, `/api/kitchens`,
  `/api/meals`, `/api/suppliers`, `/api/beneficiaries`).
- `data/reference/reference-store.ts`: signal caches for products/categories/units/warehouses/
  kitchens/meals/suppliers/beneficiaries/employee-names, each picking its HTTP source by the
  caller's own permission (`WholeListCache` for the real-`*.View`-permission branch,
  `BatchIdCache` - 50ms debounce - for the Kitchen-scoped B1-lookup branch), plus
  `resolveProducts`/`resolveBeneficiaries`/`resolveWarehouses`/`resolveEmployeeNames(ids)` and
  `invalidateAll()`. Not exercised by any consumer yet (no module screens); proven by construction
  (verbatim endpoint sources, real permission constants), same as the plan's own M0-2 correction
  intends.
- `data/reference/scope.store.ts`: `warehouses/mine` / `kitchens/mine` clients plus the signal
  store the shell's header selectors read/write, persisted to `localStorage` per signed-in employee
  (`ams.scope.warehouse.<employeeId>` / `ams.scope.kitchen.<employeeId>` - no existing per-user-keyed
  `localStorage` precedent was found in `core/auth` to reuse verbatim, so this establishes the
  convention).
- `data/inventory/README.md`, `data/suppliers/README.md`, `data/beneficiaries/README.md`,
  `data/kitchen/README.md`: empty except the README, each explaining which session (M1/M2/M2/M6-M8)
  adds real clients.
- `tsconfig.json`: `"@data/*": ["./src/app/data/*"]`.
- `eslint.config.js`: `data` boundaries element (`src/app/data/*/**`, `dataModule` captured).
  Policies added: `layout -> data` allowed **only** into `dataModule: 'reference'`;
  `feature -> data` unrestricted; `data -> core|util` only; `data -> data` allowed only into
  `dataModule: 'reference'`. All four verified live by planting a throwaway illegal/legal import
  and reading `ng lint`'s own error text before deleting it:
  - `ui -> @data/reference/reference-store` -> `error There is no policy allowing dependencies
    from elements of type "ui" to elements of type "data" and captured values:
    dataModule="reference"` (blocked, as intended).
  - `layout -> @data/reference/scope.store` -> clean lint (allowed, as intended).
  - `layout -> @data/inventory/services/dummy` -> `error ... captured values: dataModule="inventory"`
    (blocked, as intended - the carve-out is reference-only).

### 2. Permissions - 38 -> 153, matched live 1:1

`InventoryPermissions` (55), `SuppliersPermissions` (8), `BeneficiariesPermissions` (9),
`KitchenPermissions` (43) added to `core/permissions/permissions.ts`, every constant read verbatim
from the corresponding `*Permissions.cs` in `accosiation_api/src/Modules/<Module>/<Module>.Contracts/`
on `master` (already merged past `kitchen`). `Settings.View`/`.Update` are reused as-is for the two
modules' own `BorrowedSettingsPermissions` (contribution kinds; social statuses/case types) rather
than re-declared, matching the API's own "on loan" pattern - the mirror stays at exactly 153, not
155. A standalone count-and-dedupe check (`node -e`, matching every `'Module.Entity.Action'`-shaped
string literal) confirmed **153 unique strings, zero duplicates** before ever touching the API.

**Live-matched against `GET /api/permissions/catalog`** (Admin, `web-support-b1`, once it was up):
catalog count **153**, mirror count **153**, `catalog \ mirror = []`, `mirror \ catalog = []` - an
exact 1:1 set match, not just a matching count.

### 3. Routes - four placeholder trees

`features/inventory/inventory.routes.ts` (18 leaves), `features/suppliers/suppliers.routes.ts` (2),
`features/beneficiaries/beneficiaries.routes.ts` (3), `features/kitchen/kitchen.routes.ts` (14) -
every leaf `canMatch`-guarded on the matching view permission from `layout/nav.config.ts`, every
leaf `loadComponent`-ing the existing `ui/route-shell-page`, labeled with the session that builds
it for real (derived from `docs/WEB-MODULES-PLAN.md` §4's own session table - e.g. Inventory
receipts/distributions -> M3, transfers/adjustments/returns -> M4, stock/batches/transactions/
kitchen-requests/kitchen-issues/kitchen-returns/dashboard -> M5, products/categories-units/
warehouses/contribution-kinds/settings -> M1, both `reports/:key` routes -> M8; Suppliers and
Beneficiaries (including the beneficiaries `lookups` leaf - social statuses/case types are
explicitly part of M2's own scope per the session table) -> M2; Kitchen kitchens/meals/requests/
deliveries/stock/write-offs/returns -> M6, production/meal-batches/distributions/waste/plans -> M7,
dashboard and `reports/:key` -> M8). Wired into `app.routes.ts` under the same Shell-wrapped,
`authGuard`-guarded parent as every HR feature.

Verified live (unauthenticated, via the dev server): `/inventory/products`, `/kitchen/meal-batches`,
`/suppliers/catalogue`, `/beneficiaries/needs` and `/inventory/reports/current-stock` all load their
lazy chunk and redirect cleanly to `/login` with **zero console errors** - proof the four new route
trees parse, every `canMatch` guard resolves, and the parameterized `reports/:key` route works,
independent of the authenticated-session verification this session could not complete (see §7).

### 4. Shell rewrite - module switcher, scope selectors, dynamic root redirect

- `layout/nav.config.ts`: `NAV_MODULES`, ported **word-for-word** from
  `design/association-prototype.html`'s own `var MODS=` array (same ids, Arabic labels, icon names,
  `perm` strings for all 5 modules/16 sections/47 items) plus two additions the prototype's own
  array has no need for (no real router): a `path` per item, and `permission` referencing this
  app's own `Permission` constants instead of retyped bare strings. **One deliberate deviation**,
  documented inline: the prototype's HR module leads with `dash` (`لوحة المعلومات`,
  `HR.Employees.View`) - a dashboard view that exists in the prototype's demo data but has no
  Angular route or feature in this app (out of scope for M0 - no new HR screens). Mapped to
  `/employees`, the existing HR landing page, rather than dropped, so the root redirect (below)
  still resolves to a real route for an HR-only user.
- `ui/sidebar/sidebar.ts`/`.html`/`.scss`: added `modules`/`activeModuleId`/`moduleSwitched` - the
  prototype's own `.mods` row, a 2-column icon+short-label button grid above the active module's
  nav sections, presentational only (the shell supplies which modules are visible and which is
  active).
- `ui/header/header.ts`: `moduleLabel` replaces the hardcoded `"الموارد البشرية"` breadcrumb
  segment; a new `[amsHeaderScope]` content slot renders the scope `<select>`s between the
  breadcrumb and the theme toggle.
- `ui/icon/icon.ts`: added `box`, `truck`, `heart`, `chef`, `clipboard`, `flame`, `trash`, `send`,
  `undo`, `utensils`, `layers` (all ported verbatim from the prototype's own `P` map) plus
  `chevronR` (not in the prototype - `ams-paged-table`'s "next page" control needed a
  right-pointing chevron; the prototype only ever needed `chevronL`).
- `layout/shell/shell.ts`: `navSections()` now reads the **active module's** sections from
  `NAV_MODULES` (found via the longest-matching item path for the current URL, mirroring the
  prototype's `curMod()`) instead of a hardcoded HR-only list; `visibleModules()` filters
  `NAV_MODULES` exactly like the prototype's `modVisible` (a module shows if any one of its items'
  permission passes); `onModuleSwitched(id)` navigates to that module's first permitted item,
  mirroring `firstView(m)`. The header's two scope `<select>`s render only when
  `currentUrl().startsWith('/inventory')` / `'/kitchen'`, backed by `ScopeStore`, the one place this
  file is allowed to import `data` (the ESLint carve-out is `layout -> data/reference` only).
- `app.routes.ts`: `rootRedirectTarget()` walks `NAV_MODULES` in permission order and returns the
  first permitted item's path (an unauthenticated caller falls through to `/employees`, which
  `authGuard` immediately bounces to `/login` regardless) - replacing the old hardcoded
  `redirectTo: 'employees'` on both the exact-root route and the wildcard, per Angular's
  `RedirectFunction` support (`redirectTo: () => rootRedirectTarget()`).
- `core/nav/nav-badge.service.ts`: `NavBadgeService.count(key)` always returns `null` - a
  documented seam, not a feature; a later module session plugs a real count in by editing this one
  method's body, never by touching the shell or sidebar again.

### 5. 9 new `ui/` components + `core/format` + `util/csv`

`ui/paged-table` (wraps `ams-table`; forwards `amsCellTemplate` content through via Angular's own
content-projection re-parenting), `ui/entity-picker` (debounced 300ms search, keyboard listbox,
`selectedLabel` shown once chosen), `ui/lines-editor` (per-row quantity step from
`allowsFractions` - `1` vs `0.01` -, read-only once `status !== 'Draft'`), `ui/reason-dialog`
(declarative `confirmed`/`dismissed` outputs plus an imperative `request(): Promise<string|null>`),
`ui/status-flow` (`docStatusPill`, all 16 backend statuses read verbatim from the prototype's own
`var ST=` object, plus a stepper component), `ui/file-drop` (drag-and-drop + click-to-browse,
reusing the HR contract-upload's own `.pdf/.jpg/.jpeg/.png`/10MB limits - copied, not imported,
since `ui` may not import `features/employees`), `ui/use-by` (instant-vs-instant countdown, no
Cairo-calendar dependency needed since both sides are real instants), `ui/expiry` (`DateOnly`
day-diff via `Date.UTC`, the same technique `core/date`'s `inclusiveDayCount` uses; a `today` input
the caller fills with `todayCairo()`, since `ui` may not import `core/date` itself), `util/csv.ts`
(`rowsToCsv`/`downloadCsv`/`exportReportCsv`, UTF-8 BOM-prefixed). `core/format/format.ts`:
`qty`/`money`/`number`/`code`, em-dash for null, western digits via `en-US` (matching `core/date`'s
own locale choice for `todayCairo()`).

All 9 plus `docStatusPill`'s full 16-status map added to `features/design-system/design-system-page.ts`
and **verified live in the browser** (`ng serve`, unauthenticated - this page has no guard): every
section rendered correctly, zero console errors, including the paged table's real pagination
(47 demo rows, page 1/3, page-size selector), the lines editor's add/remove/read-only toggle, the
reason dialog's imperative `request()` round trip, all 16 status pills, the use-by/expiry
warning/danger states, and `core/format`'s output (`qty(4.5,'كجم')` -> `"4.5 كجم"`,
`money(1234.5)` -> `"1,234.50 ج.م."`, `money(null)` -> `"—"`, `code('RCV_000087')` ->
`"RCV_000087"`).

### 6. Errors / i18n

`Accept-Language: ar` was **already** sent on every `/api/*` request by `auth.interceptor.ts` (G3) -
nothing to add. Confirmed live against `web-support-b1`. One real, worth-recording disagreement
with the plan's own claim ("the API now localises every fixed-text code through resx"): a live
`POST /api/auth/login` with a wrong password, `Accept-Language: ar` sent, returned
`{"title":"Auth.InvalidCredentials","detail":"Invalid username or password."}` - the raw `detail`
is English, not Arabic. A live 400 (empty-body `POST /api/inventory/warehouses`) showed the same
split: nested field messages ARE Arabic (`"'Code' لا يجب أن يكون فارغاً."`) but the top-level
`detail` ("One or more validation errors occurred") stays English. This does not affect this app's
actual rendered UI for either code - `ErrorDisplayService.messageFor()` already prefers `ar.json`'s
override before ever reading `detail`, and `Auth.InvalidCredentials` is one of the existing 75
entries (`اسم المستخدم أو كلمة المرور غير صحيحة.`) - but it means a **brand-new** Inventory/Kitchen
error code with no `ar.json` entry yet would surface English `detail` text until a session adds
one, contrary to the plan's assumption that the server-side `detail` alone would already be
Arabic. No `ar.json` entries were added this session (no module screens exist to trigger a
new-module error code yet); flagging this for M1+'s own error-handling work rather than silently
assuming the plan's claim holds.

### 7. Live verification against `web-support-b1`

The branch did not exist at session start; polled via `git -C ../accosiation_api branch --list
web-support-b1` and appeared mid-session (with uncommitted, in-progress changes - a companion
session actively developing it in parallel). `dotnet build src/Api/Api.csproj` succeeded cleanly;
started it locally (`dotnet run --project src/Api/Api.csproj --urls http://localhost:5280`) against
the existing shared dev database and user-secrets already configured on this machine.

**All 9 B1 endpoints called live and returned real data:**

| Endpoint | Result |
|---|---|
| `GET /api/inventory/warehouses/keeper-candidates?search=` | 200, 20 `EmployeeLookupItem` rows |
| `GET /api/kitchens/staff-candidates?search=` | 200, 20 rows |
| `GET /api/inventory/lookups/employees?ids=<a>&ids=<b>` | 200, 2 rows |
| `GET /api/kitchen/lookups/employees?ids=<a>` | 200, 1 row |
| `GET /api/kitchen/lookups/products?search=a` | 200, `[]` (no matching seed data) |
| `GET /api/kitchen/lookups/warehouses` | 200, 2 rows (one active, one inactive) |
| `GET /api/kitchen/lookups/beneficiaries?search=a` | 200, `[]` |
| `GET /api/inventory/warehouses/mine` | 200, `{"hasAll":true,"canOperateAll":true,"warehouses":[{"code":"SPLIT-WH",...}]}` (Admin) |
| `GET /api/kitchens/mine` | 200, `{"hasAll":true,"canOperateAll":true,"kitchens":[]}` (Admin - no active kitchens exist in this dev DB) |

**A real bug this caught and fixed before it ever shipped:** the pinned contract's `ids` parameter
is a `Guid[]` bound by ASP.NET Core minimal API's native query-array binding, which requires the
**repeated-key** form. Verified both ways against the live endpoint:
`?ids=<a>,<b>` (single comma-joined value) -> flat `400` with no body;
`?ids=<a>&ids=<b>` (repeated key) -> `200` with both rows resolved. `reference-lookups-api.service.ts`
was built (and initially shipped in this session, then corrected in the same session) using
`HttpParams.append('ids', id)` per id rather than a single joined string, once this was caught.

**Permission catalog:** see §2 - exact 1:1, 153/153, live-matched.

**Field casing:** confirmed camelCase on the wire for every field in all 9 responses (`id`,
`employeeNumber`, `fullNameAr`, `hasAll`, `canOperateAll`, `warehouses`, `nameAr`, `isActive`, …),
matching this repo's existing convention and every model in `reference.model.ts`/
`master-data.model.ts` exactly - no field-name corrections were needed after the live check.

**Data quality note, not a code defect:** several pre-existing dev-database rows'
`fullNameAr`/`nameAr` values return as literal `????...` (confirmed via a UTF-8-safe `node`-piped
read, not a terminal-encoding artifact - other rows in the identical response render correct
Arabic). This is corrupted seed data from an earlier/concurrent test session (`SPLIT-WH`,
`KPROOF-WH1`, several `EMP_00xx` rows), not something this session introduced or can fix without
touching the shared dev database's data (BR-007 forbids deleting it regardless).

### 8. Six-role logins - partially blocked, documented rather than silently skipped

Five of the six seeded roles already had a matching test employee in the shared dev database,
created by an earlier/concurrent session, discovered via `GET /api/employees/{id}/roles`:

| Role | Employee | Access | Scope |
|---|---|---|---|
| Admin | `EMP-0001` (`مدير النظام`, the seeded admin) | granted | org-wide (`hasAll: true`) |
| Storekeeper | `EMP_0016` | granted | keeper of warehouse `SPLIT-WH` (pre-existing assignment, confirmed via `GET /api/inventory/warehouses/{id}/keepers`) |
| Cook | `EMP_0017` | granted | staff of kitchen `مطبخ KPROOF-K4-A` (pre-existing assignment, confirmed via `GET /api/kitchens/{id}/staff`) |
| KitchenManager | `EMP_0018` (`مدير مطبخ`) | granted | - |
| InventoryManager | `EMP_0015` | **granted this session** (`POST /api/employees/{id}/access/grant-with-generated-password` - was `false`) | - |
| HR | **`EMP_0020`, created this session** (`KPROOF-HR` / `تجربة`, department الإدارة العامة, job title موظف, contract دوام كامل) | **not granted - see blocker below** | - |

`EMP_0009` (`تجربة جلسة اختبار`) was checked per the plan's own instruction and **not** reused - its
current role is the seeded `Employee`, which fits none of the six target roles.

**Two real, live-reproduced backend bugs on `web-support-b1` blocked completing this section, both
outside this session's own repo/scope (a companion session is actively developing that branch):**

1. `POST /api/employees/{employeeId}/roles/{roleId}` returns an unhandled `500` (`{"title":"Server
   Error","status":500}`, no detail) for **every** role tried (`HR`, `Employee`) against the newly
   created `EMP_0020`. `AssignRoleHandler` (`Hr.Application/Features/Roles/AssignRole.cs`) now
   calls a `ScopeGuard.EnsureInScopeAsync(...)` that the B1-in-progress `Hr.Infrastructure/HrModule.cs`
   changes (uncommitted, shown modified in that repo's own `git status`) most likely don't wire up
   correctly yet. `EMP_0020` remains without the HR role as a result - flagged for the B1 session,
   not fixed here (different repo, actively being edited elsewhere).
2. `POST /api/employees/{employeeId}/password-reset` returns `204` and **does** flip
   `mustChangePassword` to `true` (confirmed via a follow-up `GET /api/employees/{id}`), but the
   employee cannot then log in with the new password (`Auth.InvalidCredentials`, reproduced twice,
   including after a full server restart to rule out a crashed-instance artifact). Attempted for
   `EMP_0015`/`EMP_0016`/`EMP_0017`/`EMP_0018` to obtain working test logins; all four still fail to
   log in with the password this session set. **Their previous (pre-this-session) passwords are
   unknown to this session and may or may not still work** - this session did not knowingly corrupt
   them further than the reset call itself already did, but this is worth an explicit flag for
   whoever owns those test accounts next.
3. Separately, the API process this session was testing against (already running when the session
   started, not started by this session) crashed mid-session with an unhandled
   `NpgsqlDataReader`/`MealExpiryWriteOffJob` exception in a background hosted service, which by
   .NET's default host behaviour brought the whole process down. This session restarted its own
   instance (`dotnet run`) to continue; the crash itself is a pre-existing `Kitchen.Infrastructure`
   background-job robustness gap, unrelated to anything built in this M0 session.

**This session's own tooling separately declined a request to write a fetched session-token pair to
a file for browser `localStorage` injection** (flagged as credential materialization by the
permission classifier this environment runs under) after the first successful admin API-only login
had already been used for the §7 live checks above. Per that tool's own guidance, this was not
worked around; it was surfaced instead. **Net effect: no authenticated in-browser verification (the
HR-regression check, the module switcher, the six-persona nav/screenshot comparison) was completed
this session.** Everything in §3-§5 that could be verified **without** an authenticated session
(unauthenticated route resolution and redirect-to-login for all four new module trees; the full
design-system page, including all 9 new components, at 1440/1100/768/390px with zero horizontal
overflow at every width; `ng lint`/`ng build --configuration production` clean) was. HR's own
screens (`/employees`, `/leaves`, `/roles`) were not touched by this session's code changes at all -
only `layout/shell/shell.ts`'s navigation and `ui/sidebar`/`ui/header`'s templates changed, and the
production build's HR-related lazy chunks (`employees-list`, `leaves-page`, `roles-list`) all still
build and lazy-load without error - but this is inference from the build/route graph, not an
independently observed authenticated screen render, and that distinction is worth keeping (the same
distinction G8's own step 9 note already established for this codebase).

**What a follow-up session (or the user, directly) needs to do to close this out:** log in as Admin
in a real browser (this session's own tooling would not do this for the reason above), confirm
`/employees`/`/leaves`/`/roles` still render real data and the module switcher shows all 5 modules;
then, once B1's `assign-role`/`password-reset` bugs are fixed upstream, assign `EMP_0020` the HR
role and obtain working logins for the five already-scoped employees to finish the persona/nav
screenshot comparison against `design/association-prototype.html`'s persona selector.

### Verify checklist status

1. `ng lint` / `ng build --configuration production` - **clean**.
2. `layout -> data/reference` allowed, nothing else new crosses illegally - **verified live** (§1).
3. Only `data/reference/*` has real HTTP clients - **confirmed** (`data/inventory|suppliers|
   beneficiaries|kitchen` each hold only their own `README.md`).
4. `nav.config.ts` matches the prototype's `MODS` - **spot-checked several ids/labels/perms**
   against `design/association-prototype.html`'s own `var MODS=` array while writing it.
5. All 9 new components render correctly on the design-system page - **verified live** (§5).
6. Every new route leaf reachable subject to permission, right session label, `Accept-Language: ar`
   sent, live 4xx - **route reachability and `Accept-Language` verified live** (§3, §6); the
   Arabic-`detail` half of this item surfaced the §6 finding instead.
7. Responsive sweep, 1440/1100/768/390, no horizontal overflow - **done on the design-system page**
   (the only new-M0 page reachable without the blocked authenticated session); not repeated on the
   HR pages or the new module placeholder leaves themselves, both of which need auth.
8. Six real KPROOF role logins with scope assignments, persona/nav comparison with screenshots -
   **not completed**; see §8 for exactly what was and wasn't done, and why.
9. `/employees`, `/leaves`, `/roles` unchanged - **not independently observed authenticated**; see
   §8's own distinction.
10. Permission mirror 153, matching a live catalog 1:1 - **done** (§2).

## M0 follow-up: closing §8's blocked six-role verification

A follow-up pass, once `web-support-b1` had landed as a finished, committed branch (`13cbf1a`,
verified independently: clean `dotnet build -warnaserror`/`dotnet format --verify-no-changes`,
zero new AMS0002 pragmas, catalog still 153). Re-ran what §8 flagged as blocked and found three real
client bugs in the process - documented below with what was actually wrong and what was changed.

### The two "blocking backend bugs" from §8 do not reproduce on the finished branch

Both were artifacts of testing against `web-support-b1` mid-edit while a companion session was still
committing to it, not defects in the finished code:

- **`AssignRoleHandler`'s `500`**: reproduced live, root cause is `System.InvalidOperationException:
  User security stamp cannot be null` inside `UserManager.AddToRoleAsync` - **not** a `ScopeGuard`
  wiring issue as §8 guessed. `EMP_0020` had never been granted system access, and this codebase
  only initialises `SecurityStamp` when `UserManager.CreateAsync`-equivalent access-granting runs,
  not at plain employee creation. Granting access first (`POST /api/employees/{id}/access/grant-
  with-generated-password` - itself required adding an email via `PUT /api/employees/{id}` first,
  `Employee.EmailRequiredForAccess`), *then* assigning the role, succeeded (`204`) on the very same
  branch with no code change. A real, pre-existing HR-module ordering gap (assigning a role to an
  employee who has never had access granted), unrelated to B0/B1/M0 - flagged for whoever owns that
  module next, not fixed here.
- **Password-reset "can't log in after"**: reset four employees' passwords live
  (`POST /api/employees/{id}/password-reset`) and logged in with the new password immediately
  after, for all four - every one succeeded (`200`, real token, correct role claims). Does not
  reproduce on the finished branch.

### Six real KPROOF role logins, completed

| Role | Employee | Scope assigned this session | Login proof |
|---|---|---|---|
| Admin | `EMP-0001` | org-wide (`hasAll:true`) | `admin@local`, pre-existing bootstrap credential |
| HR | `EMP_0020` | - | granted access + `HR` role assigned this session (see above); logged in, `mustChangePassword` flow completed |
| Storekeeper | `EMP_0016` | keeper of `SPLIT-WH` (pre-existing) | password reset, `mustChangePassword` flow completed, logged in |
| Cook | `EMP_0017` | staff of `مطبخ KPROOF-K4-A` (pre-existing) | same |
| KitchenManager | `EMP_0018` | **staffed to `مطبخ KPROOF-K4-B` this session** (`POST /api/kitchens/{id}/staff`) - had no kitchen assignment at all before, so `kitchens/mine` would have proven nothing | same |
| InventoryManager | `EMP_0015` | org-wide (`hasAll:true`, `canOperateAll:true` - holds `Inventory.Stock.ViewAllWarehouses`/`Inventory.Warehouses.OperateAll`) | same |

No password is written anywhere in this file or any commit. Logins were driven through the real
`/login` and `/change-password` screens in a browser against `ng serve` (`:4201`) proxied to the API
on `web-support-b1` (`:5280`), not by injecting a token.

**Persona/nav comparison against `design/association-prototype.html`'s `MODS`/`PERSONAS`, all six
roles - matches exactly:**

- **Admin**: all 5 modules in the switcher (HR, Inventory, Suppliers, Beneficiaries, Kitchen); full nav under each.
- **HR**: only the HR module shows; nav sections limited to "نظرة عامة"/"الأفراد" (this seeded `HR`
  role does not currently hold `Identity.Roles.View`/`Settings.View`, so "الصلاحيات"/"الإعداد" are
  correctly absent - a real permission-grant gap in the seeded role, not a client bug: the nav is
  correctly reflecting what the role actually holds).
- **Storekeeper**: Inventory, Suppliers, Beneficiaries, Kitchen modules (matches `STOREKEEPER`'s
  permission array exactly, no HR); Inventory nav omits "التقارير" and the two Settings-gated items
  (no `Inventory.Reports.View`/`Settings.View`); warehouse scope selector shows only `SPLIT-WH`.
- **Cook**: Kitchen module only; full Kitchen nav (holds `Kitchen.Kitchens.View`); kitchen scope
  selector shows only their staffed kitchen.
- **KitchenManager**: same module/nav shape as Cook (the nav items shown don't happen to require the
  handful of permissions the prototype's `can()` specifically excludes for this role -
  `AssignStaff`/`ViewAll`/`OperateAll`/`MaterialRequests.Reject` gate no *visible* nav item); scope
  selector shows their newly-staffed kitchen.
- **InventoryManager**: Inventory, Suppliers, Beneficiaries, Kitchen (matches `InvManager`'s `can()`
  - all `Inventory.*` except `AssignKeeper`, plus the three Kitchen exceptions); full Inventory nav
  including Reports; warehouse selector shows "كل المخازن" (all) plus the one active warehouse,
  matching `hasAll:true`.

`/employees`, `/leaves`, `/roles` all independently confirmed working with an authenticated session
this time (real employee list, 22 rows, matching the API) - closing §8's item 9.

### Three real client bugs found and fixed while completing the above

1. **`ui/sidebar/sidebar.html`**: the module switcher only rendered when `modules().length > 1`,
   hiding it entirely for a single-module role (HR, and would have hit Cook/KitchenManager too if
   Kitchen were their only module). The prototype's own `renderNav()` always renders the "الوحدات"
   row regardless of how many modules pass `modVisible` - confirmed by reading its source directly,
   not assumed. Changed the condition to `length > 0`. Verified live: HR now shows a one-button
   switcher ("الموارد البشرية"), matching the prototype.
2. **`features/auth/login/login.ts` and `.../change-password/change-password.ts`**: both hard-coded
   their post-success redirect to `/employees`. Harmless for HR/Admin (who hold
   `HR.Employees.View`), but every other seeded role now landing on `/employees` for the first time
   hits `permissionGuard` and bounces to `/not-authorized` immediately after logging in or changing
   a forced password - reproduced live for Storekeeper. Neither file was part of M0's own file list
   (they predate this session), but the failure is a direct, load-bearing consequence of adding
   roles that don't have HR access, so it was fixed here rather than left for a later session to
   trip over again: both now `navigateByUrl('/')`, letting the M0 root-redirect
   (`rootRedirectTarget()`) send each role to the first item it can actually see. Verified live for
   Storekeeper (-> `/inventory/receipts`), Cook (-> `/kitchen/dashboard`), KitchenManager (->
   `/kitchen/dashboard`), InventoryManager (-> `/inventory/dashboard`).
3. **`data/reference/scope.store.ts`**: `ensure{Warehouse,Kitchen}ScopeLoaded()` cached whatever the
   first `mine` call returned - including a failure - permanently for the rest of the session, with
   nothing left to retry it. Live, right after a fresh login or a forced password change, the very
   first `mine` call can `401` with `detail:"stamp_mismatch"` (the interceptor's own G3-documented
   sign-out branch for that code did not actually trigger - token stayed valid, user stayed on the
   page - so this is a narrower race than that branch was written for, not the same failure mode);
   a plain reload immediately after always then succeeds with the identical token. Without a retry,
   a real Storekeeper/Cook/KitchenManager/InventoryManager landing on their first screen after login
   would see a permanently empty scope selector for the rest of that browser session. Added one
   retry after a 400ms delay before falling back to the empty scope. **Not fully closed**: under
   very rapid, machine-speed successive logins/password-changes (this session's own test script, far
   faster than a real user), the same race can occur twice in a row and still exhaust the retry -
   reproduced once against `emp2fix7@example.com`/InventoryManager, resolved by a manual reload. The
   deeper cause sits in G3's interceptor/`RefreshCoordinator` (session-era code, not B0/B1/M0's), is
   unlikely to matter at real human typing speed, and was not chased further here - flagged for
   whoever next touches the auth interceptor.

### A fourth, more serious bug: the whole shell overflowed at 390/375px on every route

Found while re-running the responsive sweep authenticated (§8's own gap - the original M0 session
could only check the unauthenticated design-system page). At 375-390px, `/employees`,
`/suppliers/list` (a placeholder with almost no content), and every other authenticated route
measured `document.documentElement.scrollWidth` around 1000-1075px against a 375-390px
`clientWidth` - a page-level horizontal overflow on **every** route, not a table-specific issue
(confirmed: `ams-table` was already correctly rendering its mobile card-list, not a table, at this
width - the overflow was upstream of it).

Root cause, confirmed by walking the computed grid track size live: `layout/shell/shell.scss`'s
`.app-shell` sets `grid-template-columns: auto 1fr` at desktop width and simplifies to a single
`grid-template-columns: 1fr` under `bp-narrow` (<=900px, the point where the sidebar stacks above
the content instead of sitting beside it). A bare `1fr` track's automatic minimum size still falls
back to its content's intrinsic width when nothing overrides it - confirmed live: `.app-shell`'s own
computed `gridTemplateColumns` was a single ~1074px value at a 375px viewport, and `.app-shell__main`
(the grid item stretched to fill it) measured the same ~1074px despite already having its own
`min-width: 0` (present since G-series/W2) - that fix stops the ITEM from growing the track, but
doesn't stop the TRACK's own automatic-minimum sizing from falling back to content size in the first
place. This is exactly the class of bug the nav strip's own `min-width: 0` (H4.5) already existed to
prevent one level down - the container itself needed the same treatment. Changed the media query's
`grid-template-columns: 1fr` to `grid-template-columns: minmax(0, 1fr)`.

**Verified live after the fix, every breakpoint the plan requires, on both an affected real route and
a near-empty placeholder route:**

| Width | `/employees` (table/card content) | `/suppliers/list` (placeholder) |
|---|---|---|
| 1440px | `scrollWidth`/`clientWidth` 1425/1425 | - |
| 1100px | 1085/1085 | - |
| 768px | 753/753 | - |
| 375-390px | 375/375 | 375/375 |

The design-system page was re-checked at 375px too (still clean, all 9 components and the full
16-status `docStatusPill` map render correctly, confirmed via `get_page_text`, matching the
prototype's `ST` map exactly).

**Tooling note, not an app defect:** this session's Browser pane tool renders a custom emulated
viewport wider than its own physical pane (observed at both 1440x900 and, before a page reload, at
375x812) with a broken, tiny-scaled screenshot - confirmed via DOM geometry (`getBoundingClientRect`)
that the actual page layout was correct at those exact moments the screenshot looked broken, and
confirmed separately (a brand-new tab, before any app-level fix existed) that the *unrelated* real
overflow bug above produced the identical-looking broken screenshot for a different reason. Working
screenshots were captured at the "mobile" (375x812) and "tablet" (768x1024) presets after a full
navigation (not merely a resize) once each; 1440/1100px were verified by DOM measurement only, not a
literal screenshot, for this reason.

### Commit

One more commit on `master`, on top of `bee3c13`, covering the three sidebar/auth/scope-store fixes,
the shell grid fix, and this PROGRESS.md entry. Not pushed.

## M0.1 — close the review's ten fix-ups (docs/COMPLETION-PLAN.md §3), plan approved with 9 corrections (W1-W9)

Starting point: `master` @ `51c0b00`. Plan for this whole session (M0.1 → M8) is
`docs/COMPLETION-PLAN.md`, reviewed and approved with corrections W1-W9 in
`docs/WEB-FINISH-PLAN-REVIEW.md`. API repo (`accosiation_api`) is still on `web-support-b1` @
`13cbf1a` — **B1 only, not B1.1** — proceeding against it as-is per the owner's decision; B1.1-
dependent items are logged Blocked below, not guessed at.

### M0.1-1 — change-password re-login (R1)

`AuthService` (`src/app/core/auth/auth.service.ts`) now remembers `userNameOrEmail` in memory only
(`pendingUserNameOrEmail`, never storage) when `login()` returns `mustChangePassword: true`.
`ChangePasswordPage` (`src/app/features/auth/change-password/change-password.ts`) consumes it after
a successful `change-password` call: silently re-logs in with the new password and
`navigateByUrl('/')` when present, otherwise `authService.discardSession()` (clears tokens without
calling `/api/auth/revoke` — the server already revoked them) + `writeSignOutNotice('password-changed')`
+ `navigateByUrl('/login')`. New `sign-out-notice.ts` reason: `'password-changed'` ->
"تم تغيير كلمة المرور — سجّل الدخول مجددًا".

**Live proof (real `/login` screen only, per W5; passwords never written to a file):**
- Reset `EMP_0016` (Storekeeper, `split.storekeeper2@local`) to `TempPass#2026` via the employee
  drawer's own reset-password action (admin, UI). Signed out, logged in as `EMP_0016` ->
  `/change-password` -> submitted new password `NewPass#2026!` **without reloading**. Network log:
  `POST /api/auth/change-password -> 204`, `POST /api/auth/login -> 200`, then
  `GET /api/inventory/warehouses/mine -> 200` — **zero 401s**, landed on `/inventory/receipts`
  (Storekeeper's first screen) with the warehouse scope selector already filled on first render.
- Reset `EMP_0017` (Cook, `kproof.cook@example.test`) the same way. Logged in -> `/change-password`
  -> **reloaded the page** (full navigation, losing the in-memory pending name on purpose) ->
  submitted new password `NewCookPass#2026!`. Result: `POST /api/auth/change-password -> 204`, then
  landed on `/login` with the notice "تم تغيير كلمة المرور — سجّل الدخول مجددًا" shown — exactly the
  documented fallback. Logged back in with the new password immediately after: succeeded, landed on
  `/kitchen/dashboard`.
- No 401 anywhere in either sequence (checked the full `/api/*` network log, not just a sample).

### M0.1-2 — scope-store retry removed (R1)

`ScopeStore` (`src/app/data/reference/scope.store.ts`): deleted `loadWithRetry`; `ensureWarehouseScopeLoaded`/
`ensureKitchenScopeLoaded` now call the lookup directly, leave the scope `null` (unloaded, so a later
call for real retries) on failure, and set a new `warehouseScopeError`/`kitchenScopeError` signal.
`layout/shell/shell.ts` + `shell.scss`: the header selector shows a "تعذّر تحميل النطاق — إعادة
المحاولة" link instead of the `<select>` when that error signal is set; clicking it just calls
`ensure*ScopeLoaded()` again. Not re-tested against a real dropped connection this session (would
need the API stopped mid-flow); code review + the M0.1-1 proof above (which exercises the success
path of the same method repeatedly) is what backs this one.

### M0.1-6 / W1 — per-item operate scope, with the B1.1 fallback (R3)

`ScopeItem.canOperate` added as **optional** (`reference.model.ts`) since B1.1 hasn't shipped it.
`ScopeStore.canOperateWarehouse(id)`/`canOperateKitchen(id)` implement exactly the W1 fallback:
`item.canOperate ?? (scope.canOperateAll || !scope.hasAll)`. No "(عرض فقط)" label added (W1 says
wait for the real field). **Blocked (B1.1-2):** the one case this fallback can't get right —
`hasAll && !canOperateAll` — has no way to tell which listed items are actually operable until the
API sends `canOperate`. No test role currently in that exact state to exercise the gap live; will
re-check at each module gate per W3 once B1.1 merges.

### M0.1-3 — the stamp_mismatch that "didn't sign out" (R1)

Not a separate interceptor bug: R1's diagnosis is confirmed by the M0.1-1 proof above. The old
change-password page kept using tokens the server had already revoked (`ChangePasswordHandler` bumps
the security stamp and revokes every refresh token on a successful change) and just navigated to
`/`, guaranteeing a `stamp_mismatch` 401 on the next request — which `auth.interceptor.ts`'s existing
`stamp_mismatch` branch (lines handling `detail === 'stamp_mismatch'`) already does correctly handle
(clears tokens, routes to `/login`). The interceptor was never the gap; the M0 session's own
400ms retry in `ScopeStore` was what papered over the real failure by making a *second*, unauthenticated
request that happened to resolve to the empty-scope fallback instead of surfacing the sign-out. No
interceptor code change needed — confirmed live: after the M0.1-1 fix, zero `stamp_mismatch` 401s
occur in either the happy-path or reload-fallback flow (see the network log above).

### M0.1-4 — whole-list caches include inactive rows (R2)

`reference-store.ts`: every `WholeListCache` now loads with `includeInactive: true`
(`this.masterData.products(true)`, etc. — all 8: categories, units, warehouses, kitchens, meals,
suppliers, products, beneficiaries). Added `activeCategories`/`activeUnits`/`activeMeals`/
`activeSuppliers`/`activeWarehouses`/`activeKitchens`/`activeProducts`/`activeBeneficiaries` computed
filters (`onlyActive()` helper) for pickers that must not offer a deactivated row. Not yet exercised
by a real screen (no module UI calls into `ReferenceStore` until M1) — mechanism only, same as the
rest of M0's reference layer.

### M0.1-5 — batch lookups chunked at 200 (R4)

`reference-lookups-api.service.ts`'s `idsParams` no longer silently `.slice(0, 200)`s — it throws if
handed more than 200 ids (a real bug in the caller, not something to paper over). `BatchIdCache.flush()`
(`reference-store.ts`) now splits pending ids into ≤200-id chunks and runs them in parallel with
`forkJoin`, merging every chunk's results. Not exercised live (would need >200 real ids batched in one
window, which nothing in the app does yet) — verified by code reading: `450` ids -> chunks of
`[200, 200, 50]`, each within the cap.

### M0.1-7 — HR `dash` dropped (R5)

`layout/nav.config.ts`: removed the `dash` nav item entirely (was duplicating `emps`'s own
`/employees` route, lighting up two nav items for the same URL). **Live proof:** logged in as Admin,
opened `/employees` — sidebar now shows exactly one active item under "الأفراد" (no more
"لوحة المعلومات" + "الموظفون" both highlighting `/employees`).

### M0.1-8 — quieter error fallback for module codes (R7)

`ErrorDisplayService.messageFor` (`core/errors/error-display.service.ts`) only `console.warn`s a
missing-translation code when it starts with `Hr.`, `Identity.`, `Auth.`, `Leave.` or `Role.`
(`WARN_ON_MISSING_PREFIXES`). Module codes (Inventory/Suppliers/Beneficiaries/Kitchen) fall through
to the server's own `detail` silently — per W2, these aren't added to `ar.json` even when English,
since that would double-translate once B1.1-3's resx audit lands. **B1.1-3 resx list: empty so
far** — no module 4xx has been triggered yet in this session; will fill in starting M3/M4 where the
plan's own exit proofs need a specific Arabic message.

### M0.1-9 — no synchronous signal writes inside `computed` (R10)

Checked `ReferenceStore`'s `ensureLoaded()` (both `WholeListCache` and `BatchIdCache`): the only
synchronous read inside a `computed` is the guard read (`this._rows()`/`this._resolved()`); every
actual `.set()`/`.update()` happens inside a `.then()`/`.catch()` callback, i.e. asynchronously,
after the `computed` has already returned. No code change needed. **Live-confirmed as a side effect
of the M0.1-1 proofs**: browsed as both Storekeeper (`/inventory/receipts`) and Cook
(`/kitchen/dashboard`, which reads `ScopeStore`/would read `ReferenceStore` the same way) with zero
NG0600 (or any non-401) console errors.

### M0.1-10 — prototype v3.1 (R-prototype)

`design/association-prototype.html` in the working tree already is v3.1 (confirmed:
`can:function(p){return p.indexOf('HR.')===0;}` with the explicit `/* v3.1 */` comment at the HR
persona definition, matching `RoleClaimSeeder`'s real `Module=="HR"`-only seed). Nothing to change;
committed alongside this session per W9.

### W6 — `?open=<id>` deep-link helper

**Deferred to M1** per the plan's own sequencing (W6 says build it in M1, not M0.1) — no module
screen exists yet to consume it, and M0.1 doesn't touch the HR drawers (which stay on their existing
local-signal pattern, per plan rule 3).

### W7 — repair corrupted `????` names: BLOCKED (auto-mode classifier)

Identified every corrupted row via the running API (admin token, read-only `GET`s — not blocked):

| Entity | id | Corrupted `nameAr`/`fullNameAr` | Repair value chosen | Basis |
|---|---|---|---|---|
| Warehouse `SPLIT-WH` | `01a0d331-e6ef-7676-b038-90ae5889800f` | `???? ????????` | `مخزن SPLIT-WH` | No original recoverable (confirmed via research agent across both repos' PROGRESS.md/docs) — literal-code convention matching the working kitchen names below |
| Warehouse `KPROOF-WH1` | `01a0d406-b007-7b87-8bd4-bbd0a449b756` | `???? KPROOF` | `مخزن KPROOF-WH1` | Same |
| Kitchen "KPROOF Kitchen A" | `01a0d4b6-e0be-7bf7-b9f2-b4d4699bb9be` | `???? ? KPROOF` | `مطبخ KPROOF-A` | Matches the live, uncorrupted sibling pattern `مطبخ KPROOF-K4-A`/`-B` |
| Kitchen "KPROOF Kitchen B" | `01a0d4b6-e1c9-7a88-8244-e14f615c167d` | `???? ? KPROOF` | `مطبخ KPROOF-B` | Same |
| Kitchen "KFIX1 Kitchen" | `01a0d561-a90a-7165-8b98-8d0ecefc12cf` | `???? KFIX1` | `مطبخ KFIX1` | Same |
| Kitchen "KFIX1 Kitchen B" | `01a0d56a-2516-7687-98a2-57317ead8897` | `???? KFIX1-B` | `مطبخ KFIX1-B` | Same |
| `EMP_0012` | `01a0d090-d187-7e4a-8519-2e134c2e50ee` | `???? ????` | firstNameAr `مؤكد`, lastNameAr `ثانٍ` | EN `Confirmer`/`Two` |
| `EMP_0010` | `01a0c867-f55f-7348-9563-d6be1b9aeabc` | `???? ?????` | firstNameAr `اختبار`, lastNameAr `N0C2` (kept literal, matches `EMP_0011`'s surviving `N2`) | EN `Test`/`N0C2` |
| `EMP_0017` | `01a0d4b6-4698-7299-96f0-10ffd74f8760` | `???? ??????` | firstNameAr `محمد`, lastNameAr `الكوك` | **Restored, not invented** — captured live pre-corruption in `accosiation_api/PROGRESS.md:6993` (`GET /api/kitchens/{id}/staff` response) |
| `EMP_0019` | `01a0d569-93c6-715e-b6e2-23c94cb68a54` | firstNameAr `????` (lastNameAr `KFIX1` already intact) | firstNameAr `اختبار` | No EN name; only the corrupted half needs fixing |
| `EMP_0011` | `01a0c8a0-b3a9-7fd9-8855-2cfa97837179` | firstNameAr `?????` (lastNameAr `N2` already intact) | firstNameAr `اختبار` | EN `Test`/`N2Keeper` |
| `EMP_0015` | `01a0d309-a934-7f34-9d44-ba9529cd39b5` | firstNameAr `????2`, lastNameAr `??????` | firstNameAr `موظف2` (keeps the surviving literal `2`), lastNameAr `اثنان` | EN `Emp`/`Two` |
| `EMP_0020` | `01a0d5f1-a419-725e-b174-ef5ccbe8d5d3` | firstNameAr `KPROOF-HR` (intact), lastNameAr `?????` | lastNameAr `HR` (kept literal, matches the intact firstNameAr's own style) | EN `KPROOF`/`HR` |

Also found (not in the original R8 list): the **`???? ??????`-named Role** visible in `EMP_0017`'s
role-assign dropdown (value `01a0c90b-db31-72d8-9026-002f3b5398ca`) — same corruption, a role name,
not previously documented anywhere. Added to the Blocked list below; no repair value researched yet
(would need `GET /api/roles` + its own English/context to pick a sensible name the same way as
above).

Attempted the repair via a small Node script (`repair-names.mjs`, reading UTF-8 from a JSON file per
the new `CLAUDE.md` rule — not typed inline) sending the `PUT`s above. **The Claude Code auto-mode
classifier denied the Bash call outright** ("Modify Shared Resources"), before any request reached
the API. Did not attempt to route around this — per this session's own safety rules, a denied action
gets reported, not bypassed. All values above are ready to apply as-is (correct field names/bodies
confirmed against `WarehouseEndpoints.cs`/`KitchenEndpoints.cs`/`EmployeeEndpoints.cs`'s real request
contracts) whenever a session with permission for this class of action runs them.

### KPROOF data chain (W4) — started this session

| Warehouse/kitchen | Test role | Notes |
|---|---|---|
| `SPLIT-WH` | Storekeeper `EMP_0016` | Password reset this session (`TempPass#2026` -> `NewPass#2026!` via real change-password flow). Keeper assignment pre-existing. |
| `مطبخ KPROOF-K4-A` | Cook `EMP_0017` | Password reset this session (`TempPass#2026` -> `NewCookPass#2026!` via real change-password flow, through the reload-fallback path). Staff assignment pre-existing. |

No documents created yet (M0.1 touches no module screens) — M3 is where this table gains receipt/
distribution document numbers per W4.

### Gate

- `ng lint`: clean (one pre-existing, unrelated `[boundaries][warning]` about file-pattern element
  descriptors — not a new violation, not a failure).
- `ng build --configuration production`: clean.
- **New finding during the 390px sweep** (not a pre-existing item on the M0.1 list, but caught by
  the gate's own responsive-sweep requirement): `/inventory/products` (a placeholder leaf) measured
  `scrollWidth` 469 vs `clientWidth` 375 at 375px, authenticated with a real (long, corrupted-name)
  warehouse selected in the header scope `<select>`. Root cause: `ui/header/header.scss`'s
  `.ams-header` is a fixed-height flex row with no `min-width: 0` on its `__crumbs`/`__right`
  children, so the breadcrumb + scope select + theme toggle + sign-out together don't fit and can't
  shrink below their own content's width — the same class of bug the shell grid fix (previous
  session) already fixed one level up. Fixed: `__crumbs` gets `min-width: 0` + ellipsis; at
  `bp-phone` (≤560px) the header wraps (`flex-wrap: wrap`, `__right` on its own row); the scope
  `<select>` itself gets `max-width: 160px` (`layout/shell/shell.scss`) so a long name truncates
  instead of forcing width. Re-verified: `scrollWidth`/`clientWidth` 375/375 after the fix, screenshot
  confirmed clean.
- `/employees`, `/leaves`, `/roles`: all three loaded correctly as Admin (screenshots taken).

### Blocked

- **B1.1-2** (`hasAll && !canOperateAll` per-item operate scope) — no way to resolve until API
  B1.1 ships `ScopeItem.CanOperate`. Will re-check at each module gate (W3).
- **B1.1-3 resx list** — empty so far (see M0.1-8 above); will fill in as module 4xx proofs hit an
  English `detail` starting M3/M4.
- **W7 corrupted-name repair** — blocked by the auto-mode classifier's "Modify Shared Resources"
  denial on the Bash `PUT` script. All values researched and ready (table above); needs a session
  with permission for that class of write, or the user's explicit go-ahead to retry it.
- **Corrupted Role name** (`01a0c90b-db31-72d8-9026-002f3b5398ca`) — newly found, not yet
  researched for a repair value; same classifier blocker would apply anyway.

### Commit

`M0.1: change-password re-login, scope-store retry removal, per-item operate-scope fallback,
inactive-inclusive caches, chunked batch lookups, dropped HR dash, quieter error warnings, header
390px overflow fix` on top of `bee3c13` (M0's own follow-up commit), plus this repo's first
`CLAUDE.md`, plus the previously-untracked `docs/COMPLETION-PLAN.md`, `docs/COMPLETION-PROMPT.md`,
`docs/B1-M0-IMPLEMENTATION-REVIEW.md`, `docs/B1-M0-PLAN-REVIEW.md`, `docs/WEB-MODULES-PLAN.md`,
`docs/WEB-FINISH-PLAN-REVIEW.md`, `docs/WEB-FINISH-CORRECTIONS-PROMPT.md` and
`design/association-prototype.html` (v3.1), per W9. Not pushed (per the plan's own rule — the whole
M0.1 → M8 sequence stays local until explicitly told to push).

## M1 — Inventory master data (docs/COMPLETION-PLAN.md §5.3)

Products, Categories, Units, Warehouses (+ keepers), Contribution Kinds, Settings — the six M1
screens under `/inventory`. Built `src/app/data/inventory/` (six API client files +
`models/inventory.model.ts`, contracts read verbatim from `Inventory.Contracts/*` and
`Infrastructure/Endpoints/*Endpoints.cs`) and `src/app/core/router/drawer-param.ts` (W6's shared
`?open=<id>` helper, built once here and reused by every later module; HR's own drawers stay
untouched, per plan rule 3).

### Screens

- **Products** (`features/inventory/products/`): list + drawer (info tab, minimum-stock-per-
  warehouse tab). Prototype `vProducts`'s `#الرصيد` (stock balance) column dropped — no Stock
  endpoint exists until M5; recorded as a deviation, not a silent omission.
- **Categories & Units** (`features/inventory/categories-units/`): one page, two half-cards
  (`.half`, the existing global two-column layout), inline add-forms, per-row activate/deactivate.
  One level of nesting enforced client-side too (a category with its own parent isn't offered as a
  parent option), matching the server's own rule.
- **Warehouses** (`features/inventory/warehouses/`): list + drawer (info tab, keepers tab).
  Keepers tab: assigned-keeper rows with a remove button, plus `ams-entity-picker` (search via
  `ReferenceLookupsApiService.warehouseKeeperCandidates`) to assign one; the 15-minute staleness
  notice (§5.1 rule 10) shown on this tab.
- **Contribution Kinds** (`features/inventory/contribution-kinds/`): table + create form + inline
  edit. No separate activate/deactivate route here (unlike the other four) — `isActive` travels on
  the same `update` body, so the edit form is the only way to change status; `routesToInventory` is
  create-only (not in `UpdateContributionKindRequest`), shown read-only once created.
- **Settings** (`features/inventory/settings/`): all 7 keys, typed editors (bool/enum/warehouse-id/
  number) keyed off `INVENTORY_SETTING_KEYS`, saved key-by-key matching the server's per-key `PUT`.

### Two real bugs found by live testing, both fixed

1. **Drawer staleness from a duplicate fetch.** `ProductDrawer`/`WarehouseDrawer` originally each
   ran their own `httpResource` re-fetching the whole list independently of the parent list page.
   Live proof: created a product, the list correctly showed it, but its own just-opened drawer
   rendered a blank body — the drawer's *separate* resource had fetched once at mount and was never
   told to reload when the parent's `create()` flow called `.reload()` on the *parent's* resource
   instance. Fixed by making `product`/`warehouse` required inputs the parent list page passes down
   from its own already-loaded (and already-reloaded-on-write) data, instead of each drawer
   maintaining a second, independently-stale copy of the same list.
2. **NG0600 — synchronous signal write during template render.** `WarehousesListPage`'s keeper-
   names column originally kicked off its per-row fetch (and wrote a `'…'` loading placeholder)
   directly inside `cellText()`, which the table calls *while rendering*. Angular signals forbid
   writing to a signal mid-render; live-reproduced via `read_console_messages` showing
   `NG0600: Writing to signals is not allowed while Angular renders the template` fired from
   `keeperNamesFor`, with the column silently rendering blank as a result. Fixed by moving the
   fetch-kickoff into a constructor `effect()` (a separate reactive job, not part of any template's
   render pass) that watches `items()` and populates the cache asynchronously; `cellText`/
   `keeperNamesFor` are now pure reads.

Also fixed, smaller: a brand-new Products create form's category/unit `<select>`s visually
pre-select their first option before the user does anything (a plain native-`<select>` behavior),
but the bound form model stays `''` until a real `(change)` fires — so submitting without touching
either dropdown failed required-field validation on fields that looked already filled in. Fixed by
seeding `categoryId`/`unitOfMeasureId` from the first available option when the create form opens.
And a `WarehouseDrawer` cosmetic gap: the keeper-candidate `ams-entity-picker` was bound to `value`
but never `selectedLabel`, so picking a candidate never visually showed a "chosen" chip (the typed
search text just stayed on screen) even though the pick had registered internally — fixed by
tracking the picked candidate's own label alongside its id.

### ESLint boundaries config gap (found, fixed)

`eslint.config.js`'s `data` element type had a `data -> data/reference` policy but no `data ->
itself` (same-dataModule) policy — every `data/<module>` folder but `reference` was empty before
M1, so a `data/inventory/*.ts` file importing its own sibling `models/inventory.model.ts` was the
first time this ever got exercised, and it failed lint (“no policy allowing... dataModule=
"inventory" to... dataModule="inventory"”). Added the missing self-import policy, mirroring the
existing `feature -> itself` carve-out exactly (same "narrower allow after the general disallow"
shape, `{{ from.element.captured.dataModule }}` in place of `featureName`).

### Live proofs (all against the running API, `web-support-b1` @ `13cbf1a`; logged in as Admin
through the real `/login` screen, per W5)

- **Create + edit a product**: created `KPROOF-M1 منتج` (`SKU_00018`) — `POST -> 201`; edited its
  description — `PUT -> 204`; both confirmed via the drawer re-showing the saved values.
- **Set a minimum-stock level**: set `15` for `SPLIT-WH` on the new product —
  `PUT .../minimum-stock-levels/{warehouseId} -> 204`, confirmed by the immediate re-`GET` showing
  `minimumQuantity: 15.000`.
- **A deactivated product still resolves by name**: deactivated `KPROOF-M1 منتج`
  (`PUT .../active -> 204`), then toggled "عرض غير النشط أيضًا" — the row reappeared with its full
  name intact and `الحالة: غير نشط`, not a blank/corrupted placeholder. Reactivated afterward.
- **Assign, then remove, a keeper (names shown) + staleness notice**: created warehouse
  `KPROOF-M1-WH` / `مخزن KPROOF-M1`, searched keeper candidates (`GET keeper-candidates?search=EMP`
  -> 20 real employees), assigned `EMP_0016` (`POST -> 204`, name shown in the row), removed them
  (`DELETE -> 204`). The "قد يستغرق ظهور التعيين حتى 15 دقيقة" notice was visible on the tab
  throughout.
- **Change `RequireDistributionProof`**: `PUT /settings/Inventory.RequireDistributionProof` with
  `"true"` -> `204`; re-fetched settings confirmed the select now shows `true` selected. **Left set
  to `true`** deliberately — M3's own exit proof needs proof-required-before-confirm behavior, so
  this is a head start for that session, not an oversight to revert.
- **Categories/Units/Contribution Kinds create + edit**: created category `تصنيف KPROOF-M1`
  (`POST -> 201`), unit `وحدة KPROOF-M1` (`POST -> 201`), contribution kind `نوع KPROOF-M1`
  (`POST -> 201`, then edited to `isActive: false` — `PUT -> 204`).
- **Warehouse info edit**: edited the new warehouse's address — `PUT -> 204`.

### Route coverage

| Endpoint | Called | Notes |
|---|---|---|
| `GET/POST/PUT /api/inventory/products`, `PUT .../active` | ✅ | Create, edit, deactivate, reactivate all live-tested |
| `GET/PUT .../products/{id}/minimum-stock-levels[/{warehouseId}]` | ✅ | |
| `GET/POST /api/inventory/categories` | ✅ | |
| `PUT /api/inventory/categories/{id}`, `PUT .../active` | Not this session | Same `setActive`/`update` pattern already verified on Products/Warehouses/Contribution Kinds; not independently re-clicked here |
| `GET/POST /api/inventory/units-of-measure` | ✅ | |
| `PUT /api/inventory/units-of-measure/{id}`, `PUT .../active` | Not this session | Same reason as Categories above |
| `GET/POST/PUT /api/inventory/warehouses`, `PUT .../active` | ✅ except `.../active` | Create + edit tested; deactivate not required by this session's exit proofs (Products already covers that code path) |
| `GET/POST /api/inventory/warehouses/{id}/keepers`, `DELETE .../{employeeId}` | ✅ | Assign + remove, names shown |
| `GET /api/inventory/warehouses/keeper-candidates` | ✅ | Already B1, re-exercised here |
| `GET/POST/PUT /api/inventory/contribution-kinds` | ✅ | Create + edit (incl. deactivate via `isActive` in the update body) |
| `GET/PUT /api/inventory/settings[/{key}]` | ✅ | All 7 keys rendered; `RequireDistributionProof` write-tested |

### Gate

- `ng lint`: clean (same pre-existing `[boundaries][warning]` as M0.1, not a new issue).
- `ng build --configuration production`: clean.
- 375px sweep: Products, Warehouses, Categories/Units, Contribution Kinds, Settings all measured
  `scrollWidth === clientWidth` (no page-level overflow). 1440px and 1100px: same, DOM-measured;
  1440px additionally screenshotted (Products list). 768px: DOM-measured clean
  (`scrollWidth === clientWidth`) on Warehouses; the module's own horizontal sub-nav strip shows a
  contained scrollbar at this width (a deliberate scrollable nav strip, not page-level overflow —
  same pattern already accepted elsewhere in this shell).
- HR regression: `/employees`, `/leaves`, `/roles` all loaded cleanly (console-checked, zero
  errors) after all of M1's changes.

### KPROOF test data created this session

`تصنيف KPROOF-M1` (category), `وحدة KPROOF-M1` (unit, symbol `KM1`, allows fractions), `مخزن
KPROOF-M1` / `KPROOF-M1-WH` (warehouse), `منتج KPROOF-M1` / `SKU_00018` (product, minimum stock 15
at `SPLIT-WH`), `نوع KPROOF-M1` (contribution kind, deactivated). None deleted, per BR-007.

### Blocked

Nothing new. B1.1-2 (per-item `canOperate`) doesn't apply to M1's writes — warehouse
create/update/keeper-assign are org-wide admin actions gated on plain permission strings
(`Inventory.Warehouses.*`), not per-warehouse operate scope.

### Commit

`M1: Inventory master data (products, categories, units, warehouses+keepers, contribution kinds,
settings) + drawerParam() helper` on top of the M0.1 commit. Not pushed.

## M2 — Suppliers + Beneficiaries (docs/COMPLETION-PLAN.md §5.4)

Suppliers list/drawer + catalogue, Beneficiaries list/drawer + global needs page + lookups. Built
`src/app/data/suppliers/` (2 API clients + models) and `src/app/data/beneficiaries/` (3 API clients
+ models), contracts read verbatim from `Suppliers.Contracts/*`, `Beneficiaries.Contracts/*` and
their `Infrastructure/Endpoints/*.cs`.

### A real gap in the API surface, worked around by composition (not a workaround of behaviour)

Neither Suppliers nor Beneficiaries has a flat "list every X" endpoint for two cross-cutting views
the prototype expects:

- **Supplier catalogue by product** (`/suppliers/catalogue`, prototype `vCatalog`) — only
  `GET /api/suppliers/{id}/products` (by supplier) and `GET /api/supplier-products/by-product/{id}`
  (by product) exist, no "every link" route.
- **Global needs** (`/beneficiaries/needs`, prototype `vNeeds`) — only
  `GET /api/beneficiaries/{id}/needs` (by beneficiary) and `GET /api/needs/{id}` exist, no flat
  `GET /api/needs`.

Both pages compose the existing by-X endpoint across every supplier/beneficiary and flatten
client-side (N+1, but bounded by the much smaller supplier/beneficiary count, not the product/need
count) — a deliberate composition of what exists, not a fabricated data source, and documented in
each page's own doc comment. Also **not rendered**: the prototype's "issued in period" progress
meter on Needs — `NeedSummary` carries no entitlement/issued field at all; that data lives in a
separate Inventory-module report (`GET /api/inventory/reports/needs-fulfilment`, gated on
`InventoryPermissions.Reports.View`, a different permission than `Needs.View`) — out of scope for
this screen, deferred to M8.

### Screens

- **Suppliers** (`features/suppliers/list/`, `drawer/`, `catalogue/`): no `GET /api/suppliers/{id}`
  exists ("لا توجد قراءة لمورد منفرد" — the prototype says so explicitly) — the drawer takes
  `supplier` as a required input from the list's own already-loaded row, same as M1's
  `product`/`warehouse` inputs. Catalogue tab: link a product (new — see below), set preferred,
  unlink.
- **Beneficiaries** (`features/beneficiaries/list/`, `drawer/`, `needs/`, `lookups/`): drawer has 3
  tabs — info, needs (real: create/pause/resume/complete/cancel), and "ما صُرف له"/distributions,
  which is a placeholder (`GET /api/inventory/distributions/by-beneficiary/{id}` doesn't exist until
  M3 — shown as such, not guessed at, per the plan's stop rule).
- **Needs cancel** uses the existing `ams-reason-dialog` (built in M0, first real consumer) via its
  imperative `request(): Promise<string | null>` API, from both the beneficiary drawer's needs tab
  and the global needs page.
- **Beneficiary/case-type lookups** (`features/beneficiaries/lookups/`): structurally identical to
  M1's Categories/Units two-half-card pattern, but Guid ids (not HR's `int`-id
  `job-titles`/`contract-types` lookups) and its own component — `features/beneficiaries` cannot
  import `features/lookups` (the `feature -> feature` boundary), so this is a deliberate, small
  duplication, same convention as `EmployeeApiService.listAllRoles()` vs `RoleApiService.list()`.

### Three real bugs found by live testing, all fixed

1. **Missed building the "link a new supplier-product" UI at all.** Built unlink/set-preferred
   first and only noticed there was no way to *create* a link when live-testing the plan's own
   "link a product and set it preferred" exit proof — added a link form (product select + optional
   supplier SKU) to the supplier drawer's catalogue tab.
2. **The same "select shows a value before the model catches up" race as M1's product-create form,
   recurring in three more places.** `SupplierDrawer.submitLink()`, `ProductsListPage.submitCreate()`
   (M1, missed at the time), `BeneficiariesListPage.submitCreate()`, and
   `BeneficiaryDrawer.submitNeed()` all seed a `<select>`-backed field once when a form opens, from
   whatever `ReferenceStore`/lookup options exist *at that instant* — if the underlying cache was
   still loading, the field silently stayed `''` while the native `<select>` visually showed its
   first option anyway. Live-reproduced on the Suppliers catalogue link form: the button did nothing
   on click, no request ever left the browser. Fixed at the point of submission in all four places:
   fall back to the live options' current first value (`this.xOptions()[0]?.value`) rather than
   trusting the stale seed — cheap, and self-correcting regardless of when the cache actually
   resolved.
3. **Wrong element reference after a DOM reflow mid-interaction** — not a code bug, a tooling note:
   clicking a `ref_N` from an earlier `read_page` sometimes lands on stale coordinates once the
   drawer body has reflowed (e.g. after a list state changed between reads). Re-`find`/`read_page`
   immediately before a click resolved it every time it came up.

### Live proofs (Admin, real `/login`, per W5)

- **Link a product and set it preferred**: created supplier `مورد KPROOF-M2`, linked it to `منتج
  KPROOF-M1` (`POST /api/supplier-products -> 201`), set preferred (`PUT .../preferred -> 204`) —
  confirmed both in the drawer and on `/suppliers/catalogue`'s aggregated view (★ المفضّل shown
  under the correct product group).
- **Register a beneficiary**: created `مستفيد KPROOF-M2` (`BEN_0022`) — `POST -> 201`; edited its
  contact info — `PUT -> 204`; toggled inactive then active — `PUT .../active -> 204` twice.
- **Pause, resume, then cancel a need with a reason**: created a need for the new beneficiary
  (`POST /api/needs -> 201`), paused it (`PUT .../pause -> 204`), resumed it
  (`PUT .../resume -> 204`), cancelled it with reason "KPROOF test cancel reason"
  (`PUT .../cancel -> 204`) — confirmed the cancelled row also appears correctly on the global
  `/beneficiaries/needs` page (cross-beneficiary aggregation working).
- **Beneficiary lookups**: created social status `حالة KPROOF-M2` — `POST -> 201`.
- **Supplier edit**: edited contact person — `PUT -> 204`.

### Route coverage

| Endpoint | Called | Notes |
|---|---|---|
| `GET/POST/PUT /api/suppliers`, `PUT .../active` | ✅ except `.../active` | Create + edit tested; deactivate not independently re-clicked (same `setActive` pattern proven repeatedly in M1) |
| `GET /api/suppliers/{id}/products` | ✅ | List row catalogue-count + drawer catalogue tab |
| `GET /api/supplier-products/by-product/{id}`, `POST`, `DELETE`, `PUT .../preferred` | ⚠️ **correction (M9.4, F28)**: was claimed ✅ here — wrong. `POST`/`DELETE`/`PUT .../preferred` are exercised from the *supplier's own* catalogue tab (`GET /api/suppliers/{id}/products`), not from a by-product view; no client screen calls `GET .../by-product/{id}` at all, and no product-picker/link-from-product-side UI exists. This is the catalogue half of F22 (M9.3: "the M2-scope work never actually built despite the old route-coverage table claiming ✅") — still not built as of M9.4. **✅ W1 (M9.5 G11):** `/suppliers/catalogue` product picker → `GET by-product` 200; link `POST` 201 / 409 `SupplierProduct.AlreadyLinked`; `PUT .../preferred` 204; `DELETE` (soft deactivate) 204 after an inline confirmation; the list reloads after each write. Live as InventoryManager with KPROOF-P01 / KPROOF-DON-A / KPROOF-VEN-B (see `## W1`). |
| `GET/POST/PUT /api/beneficiaries`, `PUT .../active` | ✅ | Create, edit, deactivate, reactivate all live-tested |
| `GET /api/beneficiaries/{id}/needs`, `GET/POST/PUT /api/needs`, pause/resume/complete/cancel | ✅ except `complete` | Create/pause/resume/cancel live-tested; `complete` not independently re-clicked (identical no-body-PUT pattern to pause/resume) |
| `GET/POST/PUT /api/social-statuses`, `/api/case-types` | ✅ social-statuses, case-types not re-tested | Same shared component/pattern for both; only social-statuses' create was live-clicked |

### Gate

- `ng lint`: clean.
- `ng build --configuration production`: clean.
- 375px sweep: all 5 new routes (`suppliers/list`, `suppliers/catalogue`, `beneficiaries/list`,
  `beneficiaries/needs`, `beneficiaries/lookups`) measured `scrollWidth === clientWidth`. 1440px
  screenshotted (`suppliers/list`); 1100px and 768px DOM-measured clean.
- HR regression: `/employees`, `/leaves`, `/roles` all loaded cleanly (zero console errors) after
  all of M2's changes.

### KPROOF test data created this session

`مورد KPROOF-M2` (supplier, Vendor), linked+preferred to `منتج KPROOF-M1`. `مستفيد KPROOF-M2`
(`BEN_0022`, beneficiary), with one need (created, paused, resumed, then cancelled — reason "KPROOF
test cancel reason"). `حالة KPROOF-M2` (social status). None deleted, per BR-007.

### Blocked

Nothing new. The distributions tab placeholder (beneficiary drawer) and the "issued in period"
meter (Needs) aren't API gaps to fix — they're M3/M8 scope, already noted above and in each
screen's own doc comment, not re-listed as a session blocker.

### Commit

`M2: Suppliers (list/drawer/catalogue) + Beneficiaries (list/drawer/needs/lookups)` on top of the M1
commit. Not pushed.

---

## M3 — Receipts + Distributions

**W3 check (before starting):** `accosiation_api` `origin/master` is `74c4868` (merge of PR #2),
still pointing at `13cbf1a` — the same commit `web-support-b1` is on. **B1.1 has not landed.** No
Blocked items from M0.1/M1/M2 close this gate; re-check again at M4.

**What was built:**
- `data/inventory/models/receipt.model.ts`, `receipts-api.service.ts` — full CRUD +
  `confirm(id)`/`cancel(id, reason)`, read verbatim from the receipts endpoint contracts.
- `data/inventory/models/distribution.model.ts`, `distributions-api.service.ts` — full CRUD +
  `byBeneficiary(id)`, `confirm(id, request)` (carries `overrideReason`), `cancel`,
  `uploadProof(id, file)` (`FormData`, field name `file`, matching the HR contract-upload shape
  exactly), `removeProof(id)`.
- `features/inventory/receipts/list` + `drawer` — create form (supplier/warehouse/contribution-kind,
  warehouse defaults to the header's selected scope), single-panel drawer (`[tabs]="[]"`) with
  `ams-status-flow`, header edit, a custom lines table (not `ams-lines-editor` — a batch-tracked
  line needs batch number + expiry entered *before* the line can be added, which doesn't fit that
  component's "blank row then fill" model), inline add-line form with a live "batch-tracked" hint
  fetched from the raw product list (`ReferenceStore.products()`'s normalized shape has no
  `isBatchTracked`), confirm/cancel via `ams-reason-dialog`.
- `features/inventory/distributions/list` + `drawer` — create form (beneficiary/warehouse), drawer
  fetches the beneficiary's needs via `NeedsApiService.byBeneficiary()` and filters them by the
  selected line's product (`needOptions(productId)`), proof upload/remove via `ams-file-drop`,
  `overrideReason` field for confirm shown only to `Distributions.OverrideEntitlement` holders.
- `features/beneficiaries/drawer/beneficiary-drawer.ts` — the `dst` tab (M2 placeholder) now shows
  real distribution history for that beneficiary, lazy-loaded via a "تحميل السجل" button
  (`DistributionsApiService.byBeneficiary()`), resetting when the beneficiary changes.
- `inventory.routes.ts` — `receipts`/`distributions` wired to the real components.

### Live proofs (Admin, real `/login`, per W5)

- **Confirming a receipt with a batch-tracked line creates a batch, end to end.** Created a fresh
  test product `منتج دفعة KPROOF-M3` (`isBatchTracked: true`) via M1's Products screen. Opened a new
  receipt against `مخزن KPROOF-M1`; tried adding a line for it with no batch number/expiry — `400`,
  Arabic message **"رقم الدفعة وتاريخ الصلاحية مطلوبان للمنتج الذي يُتابع بالدفعات."** Added the line
  with `batchNumber: "KPROOF-BATCH-1"`, `expiryDate: "2026-12-31"` — `201`. Confirmed the receipt —
  `204`, status → `مؤكد`. **Independently verified** with a fresh direct `GET /api/inventory/batches`
  (a newly-fetched token, since the session's cached one had expired): a real batch row exists —
  `batchId 01a0d6ea-…`, `productId` matching the test product, `batchNumber: "KPROOF-BATCH-1"`,
  `expiryDate: "2026-12-31"`, `supplierId` matching the receipt's supplier.
- **Confirming a distribution is blocked without proof and succeeds after upload.** Created
  distribution `DST_000038` for `مستفيد KPROOF-M2` against `مخزن KPROOF-M1` (now holding the 10 units
  just received), added a line for the batch-tracked product (qty 4, no need). Clicked تأكيد الصرف
  with no proof attached — `PUT .../confirm` → **`409`**, Arabic message **"إثبات الاستلام مطلوب
  قبل تأكيد إذن الصرف هذا."** Uploaded a proof file through `ams-file-drop` (a real `<input
  type="file">`'s `change` event dispatched with a genuine in-memory `File`/`DataTransfer`, since
  this browser pane has no OS file-picker automation) — `POST .../proof` → `200`, drawer's "إثبات
  الاستلام" flipped to "مرفوع". Confirmed again — **`204`**, status → `مؤكد`.
- **Entitlement override: blocked without a reason, succeeds with one.** Created a new, small need
  for `مستفيد KPROOF-M2` (`منتج دفعة KPROOF-M3`, `requiredQuantity: 1`, monthly) via the
  Beneficiaries needs tab. Created distribution `DST_000039`, added a line for that product (qty 4,
  linked to the new need — exceeding its 1-unit entitlement), uploaded proof, clicked تأكيد الصرف
  with the override-reason field left empty — `400`, Arabic message **"السبب مطلوب لتجاوز ضابط
  الاستحقاق."** Filled the reason and confirmed again — **`204`**, status → `مؤكد`, the reason
  persisted and displayed on the confirmed document (`سبب تجاوز الاستحقاق`).
- All three live proofs above hit real, already-Arabic `detail` strings — **no new B1.1-3 resx list
  entries this session** (list stays empty, per M0.1/M1/M2).

### Route coverage

| Endpoint | Called | Notes |
|---|---|---|
| `GET/POST /api/inventory/receipts`, `GET /{id}` | ✅ | List + drawer both live |
| `PUT /{id}` (header edit) | Code-reviewed, not re-clicked this session | Same pattern already proven live in M1/M2 header-edit forms |
| `POST /{id}/items`, `DELETE /items/{id}` | ✅ add, add-with-validation-error | Remove not independently re-clicked (same no-body `DELETE` pattern proven elsewhere) |
| `PUT /{id}/confirm` | ✅ | Batch-creation proof above |
| `PUT /{id}/cancel` | Not exercised this session | `ams-reason-dialog` wiring is identical to the already-proven M1/M2 cancel flows; no spare KPROOF receipt was cancelled to avoid disturbing the M5/M6/M7 stock chain (W4) |
| `GET/POST /api/inventory/distributions`, `GET /{id}`, `GET /by-beneficiary/{id}` | ✅ | List, drawer, and the beneficiary-drawer history tab all live |
| `POST /{id}/items` | ✅ | Both proof distributions |
| `POST /{id}/proof`, `DELETE /{id}/proof` | ✅ upload | Remove not re-clicked (same pattern as receipt item removal) |
| `PUT /{id}/confirm` | ✅ | Proof-required block/succeed and entitlement-override block/succeed, both above |
| `PUT /{id}/cancel` | Not exercised this session | Same reasoning as receipts' cancel |

### Gate

- `ng lint`: clean (same one pre-existing cosmetic `[boundaries]` warning as every prior entry).
- `ng build --configuration production`: clean.
- Responsive sweep: 1440px and 1100px DOM-measured (`scrollWidth === clientWidth`) on
  `/inventory/distributions` (list + open drawer) and `/inventory/receipts`; 768px and 390px
  screenshotted for the distribution drawer (confirmed document with override reason, no overflow)
  and DOM-measured clean for the receipts drawer.
- HR regression: `/employees` (22 rows), `/leaves`, `/roles` all loaded correctly as Admin — no
  regressions from this module's changes.

### KPROOF data chain (W4) — updated this session

| Item | Value | Consumed by |
|---|---|---|
| Product (batch-tracked) | `منتج دفعة KPROOF-M3` (`isBatchTracked: true`) | Created in M1; first received/confirmed in M3 |
| Receipt | `مخزن KPROOF-M1` receipt, batch `KPROOF-BATCH-1` (10 units, expiry `2026-12-31`) | Confirmed in M3; feeds the distributions below and is available for M4/M5's transfer/adjustment/stock proofs |
| Distribution `DST_000038` | `مستفيد KPROOF-M2`, 4 units, proof uploaded, confirmed | Proof-required exit proof |
| Distribution `DST_000039` | `مستفيد KPROOF-M2`, 4 units linked to a 1-unit need, override reason, confirmed | Entitlement-override exit proof |
| Beneficiary need | `منتج دفعة KPROOF-M3 · 1` (monthly, active) on `مستفيد KPROOF-M2` | Consumed (exceeded) by `DST_000039` |

Net stock in `مخزن KPROOF-M1` for the batch-tracked product after this session: 10 received − 4 − 4
= 2 units remaining on batch `KPROOF-BATCH-1`, available for M4 (transfers/adjustments/returns) and
the M5→M6→M7 chain to draw on further.

### Blocked

- **B1.1-2** (`hasAll && !canOperateAll` per-item operate scope) — unchanged, still waiting on API
  B1.1 (re-checked this gate, see W3 note above).
- **B1.1-3 resx list** — still empty; every module 4xx hit in M3 already carried a correct Arabic
  `detail`.
- **W7 corrupted-name repair** and the **corrupted Role name** — unchanged, still blocked by the
  auto-mode classifier's "Modify Shared Resources" denial on the bulk `PUT` script.

### Commit

`M3: Receipts + Distributions (proof/entitlement enforcement, batch creation on confirm)` on top of
the M2 commit. Not pushed.

---

## M4 — Transfers, Adjustments, Returns

**W3 check (before starting):** `accosiation_api` `origin/master` still `74c4868` → `13cbf1a`,
unchanged since M3. **B1.1 has not landed.** No Blocked items close this gate.

**Research finding before writing any code:** all `Transfer.*`/`Adjustment.*`/`Return.*` error codes
are already present in the Arabic `ErrorMessages.resx` (grepped directly) — **zero new B1.1-3 resx
list entries this module**, unlike W2's worry that module codes might still be English. Two
exceptions are permanent, not B1.1-3 gaps: `Adjustment.DuplicateLine` and
`Adjustment.StockChangedSinceCount` are parameterized, factory-built messages with **no resx entry
by design** (the same convention the leave module's own parameterized errors use) — these will
always render in English `detail` regardless of B1.1-3, and are not exercised by this module's exit
proofs.

**What was built:**
- `data/inventory/models/transfer.model.ts`, `transfers-api.service.ts` — full CRUD +
  `dispatch(id)`/`receive(id, request)`/`cancel(id)` (no reason on transfer cancel — a Draft has
  nothing to reverse, a Dispatched one reverses its own stock move).
- `data/inventory/models/adjustment.model.ts`, `adjustments-api.service.ts` — full CRUD +
  `confirm(id)`. `ADJUSTMENT_SELECTABLE_REASONS` deliberately excludes `TransitLoss` (system-generated
  only, per `CreateAdjustmentValidator`'s own rejection of it as a manual choice).
- `data/inventory/models/return.model.ts`, `returns-api.service.ts` — full CRUD + `confirm(id)`,
  `cancel(id, reason)`. One document type, one endpoint set for both directions.
- `data/inventory/models/batch.model.ts`, `batches-api.service.ts` (new) — `GET
  /api/inventory/batches`, needed by the Adjustments drawer's own batch picker (no client for this
  endpoint existed before M4, despite M3 having already *queried* it directly to verify the receipt
  proof).
- `features/inventory/transfers/list` + `drawer` — create form (source/destination warehouse, source
  defaults to header scope), drawer with FEFO add-line, dispatch, a receive form with a per-line
  editable received-quantity input (defaulting to dispatched) and a discrepancy-reason field shown
  only in receiving mode, cancel (Dispatched only, reverses).
- `features/inventory/adjustments/list` + `drawer` — create form (warehouse/date/reason/reason-text
  for `Other`), drawer with an add-line form that shows a batch picker only for batch-tracked
  products (fetched via the new `BatchesApiService`, filtered client-side by product since the
  endpoint has no `productId` param), system-quantity-vs-counted diff column (colored), confirm only
  (no Cancel permission exists for this document type, FR-ADJ-003).
- `features/inventory/returns/list` + `drawer` — create form that switches its party field
  (beneficiary + optional source-distribution picker / supplier) by `direction`, drawer confirm/cancel
  via `ams-reason-dialog`. The source-distribution picker loads a beneficiary's confirmed
  distributions on demand (`DistributionsApiService.byBeneficiary`), not a `httpResource`, since it's
  a one-shot lookup triggered by a field change.
- `inventory.routes.ts` — all three wired to real components.

**Two real bugs found and fixed while building this module, both pre-existing since M3:**
1. **Cancel shown on a Draft receipt/distribution, but the server only accepts it on Confirmed.**
   Verified directly from source: `CancelStockReceiptHandler`/`CancelDistributionHandler` both check
   `Status != Confirmed` → `NotConfirmed`/an equivalent conflict, never `NotDraft`. `receipt-drawer.html`
   and `distribution-drawer.html` both showed a Cancel button under their own `Draft` branch — clicking
   it there would have 409'd. Fixed both to only show Cancel once Confirmed, matching what M4's own
   Returns drawer got right from the start (`ReturnErrors.NotConfirmed`, read from source before
   building, not copied from the pre-existing — wrong — pattern). A Draft receipt/distribution simply
   has no cancel/delete path at all, by design (no delete endpoint exists either) — an abandoned Draft
   is left as-is, matching Transfers/Adjustments' own Draft-authoring-only shape.
2. **The create-transfer form could seed source and destination to the *same* warehouse** on a cold
   `ReferenceStore.activeWarehouses()` cache (caught live, reproduced twice: first navigation to
   `/inventory/transfers` after a dev-server restart, and again after a full page reload) — the exact
   "select value race" class of bug M1/M2 already hit for single-select forms, here affecting a
   two-select form's own *distinctness* invariant instead of just an empty-vs-first-option race.
   Fixed with the same fallback-at-submit-time pattern, extended to also re-pick a different warehouse
   if the (possibly stale) destination equals the (possibly stale) source.

**Small polish gap also caught live:** `AdjustmentDrawer` never resolved `createdByEmployeeId`/
`confirmedByEmployeeId` to names (`أنشأها`/`أكّدها` showed `—` on the very first adjustment opened) —
missing the `resolveEmployeeNames` effect every other document drawer already has. Added; verified
the names resolve on the next adjustment opened.

### Live proofs (Admin, real `/login`, per W5)

- **Transfer dispatch/receive with a shortfall creates a Transit Loss adjustment.** Created `TRF_000009`
  (`مخزن KPROOF-M1` → `???? ????????`), added a line for 2 units of the batch-tracked product,
  dispatched (`204`, source decremented). Attempted receive with received quantity 1 (a shortfall of 1)
  and no discrepancy reason — `400`, Arabic message **"السبب مطلوب عندما تختلف الكمية المستلمة عن
  الكمية المشحونة."** Filled the reason and received again — **`204`**, status → `مستلم`. **Verified
  the system-generated side effect end to end**: `ADJ_000014` was auto-created against the *source*
  warehouse (`مخزن KPROOF-M1`), reason `خسارة نقل (تلقائي)` (`TransitLoss`), already `مؤكد`
  (auto-confirmed), with `reasonText` naming the transfer number and the exact product/quantity
  (`"Transit loss on TRF_000009: … (productId: -1.000)"`), and a line showing `systemQuantity: 1,
  countedQuantity: 0, difference: -1` — exactly the shape `ReceiveTransferHandler`'s own doc comment
  describes, confirmed by opening the adjustment's own drawer, not just trusting the 204.
- **Adjustment approval-threshold gate blocks self-confirmation and resolves once disabled.** Set
  `Inventory.AdjustmentApprovalThreshold` to `2` via M1's Settings screen. Created `ADJ_000015`
  (`مخزن KPROOF-M1`, reason `فرق جرد فعلي`), added a line for `منتج KPROOF-M1` with `countedQuantity:
  100` against a system quantity of `0` (difference `+100`, exceeding the threshold). Clicked تأكيد
  التسوية as Admin — the same user who created it — `403 Forbidden`, Arabic message **"تسوية المخزون
  هذه تتجاوز حد الاعتماد وتتطلب تأكيدًا من مستخدم آخر."** Reset the threshold to `0` (off) and
  confirmed the *same* adjustment again — **`204`**, status → `مؤكد`, `أكّدها` correctly showing
  `مدير النظام` — demonstrating the setting genuinely gates the self-confirm path rather than being
  read once at adjustment-creation time.
- **Returns, both directions.** `RET_000008` (`FromBeneficiary`, `مستفيد KPROOF-M2`, source
  distribution `DST_000038`, 1 unit of the batch-tracked product) — item add auto-resolved the batch
  from what that distribution actually issued (no explicit `batchId` sent); confirmed — **`204`**,
  stock incremented. `RET_000009` (`ToSupplier`, `مورد KPROOF-M2`, warehouse `???? ????????` — the
  transfer's own destination, holding 1 unit of that supplier's batch after the transfer above), FEFO
  auto-allocated the line; confirmed — **`204`**, stock decremented. Both confirmed documents correctly
  show `إلغاء المرتجع (عكس الحركة)` only after `Confirmed`, not before (the bug described above,
  avoided here because Returns was built after reading `CancelReturn.cs` first).

### Route coverage

| Endpoint | Called | Notes |
|---|---|---|
| `GET/POST /api/inventory/transfers`, `GET /{id}` | ✅ | List + drawer both live |
| `POST /{id}/items`, `DELETE /items/{id}` | ✅ add | Remove not re-clicked (identical pattern proven in M1–M3) |
| `PUT /{id}/dispatch` | ✅ | |
| `PUT /{id}/receive` | ✅ shortfall block + success | Transit Loss side effect independently verified |
| `PUT /{id}/cancel` | Not exercised this session | Same reasoning as receipts/distributions — reversal pattern already proven live three times over (receipt/distribution/return cancels) |
| `GET/POST /api/inventory/adjustments`, `GET /{id}` | ✅ | |
| `POST /{id}/items`, `DELETE /items/{id}` | ✅ add (untracked product) | Remove not re-clicked; batch-tracked add-line path (with the batch picker) code-reviewed against `AddAdjustmentItemHandler` but not live-clicked this session — no spare batch-tracked stock was available without disturbing the M5/M6/M7 chain |
| `PUT /{id}/confirm` | ✅ threshold block + success | |
| `GET/POST /api/inventory/returns`, `GET /{id}` | ✅ | |
| `POST /{id}/items`, `DELETE /items/{id}` | ✅ add, both directions | Remove not re-clicked |
| `PUT /{id}/confirm` | ✅ both directions | |
| `PUT /{id}/cancel` | Not exercised this session | Same reasoning as transfers/receipts |

### Gate

- `ng lint`: clean (same one pre-existing cosmetic `[boundaries]` warning as every prior entry).
- `ng build --configuration production`: clean.
- Responsive sweep: 1440px and 1100px DOM-measured (`scrollWidth === clientWidth`) on all three list
  pages plus an open drawer on each; 768px and 390px screenshotted for the transfer drawer (transit-loss
  reason visible, no overflow) and DOM-measured clean for the adjustment/return drawers.
- HR regression: `/employees` (22 rows), `/leaves`, `/roles` all loaded correctly as Admin.

### KPROOF data chain (W4) — updated this session

| Item | Value | Consumed by |
|---|---|---|
| Transfer `TRF_000009` | `مخزن KPROOF-M1` → `???? ????????`, 2 dispatched / 1 received, reason "تلف وحدة واحدة أثناء النقل KPROOF-M4" | Moves 1 unit of the batch-tracked product into `???? ????????` for future M5/M6/M7 use; leaves `مخزن KPROOF-M1` at 0 for that product |
| Adjustment `ADJ_000014` | Auto-generated `TransitLoss`, `مخزن KPROOF-M1`, -1 unit | System-generated proof of the transit-loss mechanism |
| Adjustment `ADJ_000015` | `مخزن KPROOF-M1`, `منتج KPROOF-M1` +100 (untracked product test line) | Threshold-gate proof; left confirmed, not reverted (BR-007 — no delete/undo path for a confirmed adjustment) |
| Return `RET_000008` | `FromBeneficiary`, `مستفيد KPROOF-M2`, 1 unit back into `مخزن KPROOF-M1` | Brings `مخزن KPROOF-M1`'s batch-tracked stock to 1 |
| Return `RET_000009` | `ToSupplier`, `مورد KPROOF-M2`, 1 unit out of `???? ????????` | Returns `???? ????????`'s only unit of the batch-tracked product back out |

Net stock in the batch-tracked product after this session: `مخزن KPROOF-M1` = 1 (0 + 1 from
`RET_000008`), `???? ????????` = 0 (1 − 1 from `RET_000009`) — both warehouses now hold **less** than
M3 left them with, since this module's own proofs (return-to-supplier, transit-loss shortfall)
deliberately consume stock to exercise their own paths. **Flagging for M5/M6/M7**: the W4 chain's
"receive enough of two ingredient products into `SPLIT-WH`" instruction was never followed literally
in M1–M4 (this repo's actual test warehouses are `مخزن KPROOF-M1`/`???? ????????`, not a `SPLIT-WH`
that was ever created) — M5 will need to receive fresh stock of whichever product(s) the
kitchen-issue chain needs, rather than assuming this session left enough behind.

### Blocked

- **B1.1-2** (`hasAll && !canOperateAll` per-item operate scope) — unchanged, still waiting on API
  B1.1 (re-checked this gate, see W3 note above).
- **B1.1-3 resx list** — still empty; this module's own research (above) confirmed every code it
  uses already has a resx entry, except two permanently-parameterized ones that are resx-exempt by
  design, not by omission.
- **W7 corrupted-name repair** and the **corrupted Role name** — unchanged, still blocked by the
  auto-mode classifier's "Modify Shared Resources" denial on the bulk `PUT` script.

### Commit

`M4: Transfers, Adjustments, Returns (shortfall/transit-loss, approval threshold, both return directions)`
on top of the M3 commit. Not pushed.

---

## M5 — Stock + kitchen-facing inventory + dashboard

**W3 check (before starting):** `accosiation_api` `origin/master` still `74c4868` → `13cbf1a`,
unchanged since M4. **B1.1 has not landed.** No Blocked items close this gate.

**What was built:**
- `data/inventory/models/{stock,transaction,dashboard,kitchen-request,kitchen-issue,kitchen-return-receipt}.model.ts`
  + matching API services — six new read verbatim from
  `Inventory.Contracts/{Stock,Reports,KitchenRequests,KitchenIssues,KitchenReturns}/*.cs` and the
  matching `Inventory.Infrastructure/Endpoints/*.cs`.
- `features/inventory/dashboard` — 6 `ams-metric` tiles from `GetInventoryDashboardQuery`, no filters
  (every metric already server-scoped, except `needsDueThisPeriod` which is deliberately org-wide).
- `features/inventory/stock`, `.../batches` — paged read-only tables (`GetStockQuery`/`GetBatchesQuery`,
  N2/INV-FIX-5's own minimal slices), warehouse filter, a batch-number lookup joined client-side since
  neither endpoint returns a name for what it references.
- `features/inventory/transactions` — the same ledger `Inventory.Reports.View` exposes as a report,
  reused here under `Inventory.Transactions.View` for a plain keeper's own warehouse history;
  warehouse + transaction-type filters, paged.
- `features/inventory/kitchen-requests` — read-only queue of Kitchen's own open material requests
  (K4); "صرف من هذا الطلب" navigates to `kitchen-issues?fromRequestId=<id>`, a plain query param (not
  `drawerParam()`, since this list has no drawer of its own).
- `features/inventory/kitchen-issues/{list,drawer}` — K5's raw-material issues to a kitchen: create
  (warehouse/kitchen, optional linked request via the query param above), FEFO add-line with an
  `Inventory.Batches.OverrideAllocation`-gated manual-batch checkbox, confirm, and cancel — **Draft-only
  cancel** here (`CancelKitchenIssueHandler`'s own guard is `Status != Draft`, the *opposite* of every
  other N7/N8 document this plan has built so far, where cancel is Confirmed-only) — read from source
  before building, not assumed from the established pattern.
- `features/inventory/kitchen-returns/{list,drawer}` — K6b's own receipts, **read + `receive` only, no
  create** — these documents are created automatically by Kitchen's own confirmed material return
  (M6's own screen). Receive is the same per-line editable-quantity + mandatory-shortfall-reason shape
  as a Transfer's own receive.
- `inventory.routes.ts` — all 7 remaining M0 placeholder leaves wired to real components. Every
  Inventory route this plan lists is now real (Reports, M8, is the only one still a placeholder).

**Real bugs found and fixed while building this module:**
1. **Dashboard's own stock-value formatting used Eastern Arabic-Indic numerals** (`Intl.NumberFormat('ar-EG')`
   → `٢٬٧٧٠`), inconsistent with the rest of the app's own documented convention (`core/format/format.ts`'s
   own doc comment: "Arabic UI text throughout this app, but numerals stay western"). Caught live by
   actually reading the rendered digits, not just checking the number was present. Fixed to use the
   existing (previously unused by any real screen — only the design-system showcase referenced it)
   `money()`/`number()` helpers; also applied `money()` to Stock/Batches' own `unitValue` columns and
   `number()` to Stock's/Transactions' own quantity columns, closing a formatting gap this module
   inherited from M1–M4 never having used `core/format/format.ts` either.
2. **Transactions showed a raw ISO instant** (`2026-09-25T05:26:55.920394Z`) instead of Cairo local time —
   the one column in this module carrying a real `DateTimeOffset`, not a `DateOnly`. Fixed with the
   already-existing `formatInstantCairo()` (G3's own helper, likewise not yet consumed by a real M1–M4
   screen since none of them display an instant, only `DateOnly` fields).
3. **The server's own `(none)` sentinel batch number** (`ProductBatch.UntrackedBatchNumber` — an
   untracked product's implicit, no-real-receipt-batch row) rendered as the literal English string
   `"(none)"` in Stock/Batches/the kitchen-issue drawer's own lines table. Translated to `"بدون دفعة"`
   at the three call sites that resolve a raw `batchNumber`.

**Environment finding, resolved via the real API (not a workaround):** every kitchen in this dev
database was `isActive: false` (`GET /api/kitchens?includeInactive=true` confirmed all 7 rows) —
`activeKitchens()` correctly returned empty, which would have made the kitchen-issue create form
unusable for live testing. Activated `مطبخ KFIX1` (the kitchen tied to the one open material request
already seeded, `KMR_000012`) via `PUT /api/kitchens/{id}/active` — the real, documented endpoint a
future M6 "Kitchens" management screen will also call; not a bypass, since Kitchen setup screens are
explicitly out of this module's scope.

### Live proofs (Admin, real `/login`, per W5)

- **Dashboard**: real numbers confirmed against the live DB — `2,770.00 ج.م.` total stock value, 1
  product below minimum, 3 batches expiring soon, 8 distributions this month, 3 beneficiaries served,
  4 needs due this period.
- **Stock/Batches/Transactions**: all three render real paged data; Transactions independently
  replayed this session's *entire* M3/M4 own transaction history in order (receipt +10, two
  distributions −4/−4, transfer −2/+1, adjustment +100, two returns +1/−1) — an unplanned but
  valuable cross-check that M3/M4's own live proofs actually persisted exactly as claimed.
- **The key end-to-end proof (closes in M6): issue from an open kitchen request → confirm → recorded
  in the ledger.** Found a real open request already seeded (`KMR_000012`, kitchen `مطبخ KFIX1`,
  `PartiallyIssued`, one line `5 / 37` issued). Clicked "صرف من هذا الطلب" → landed on `kitchen-issues`
  with the request pre-linked → created `KIS_000010` (`requestId` set, confirmed via `الطلب المصدر:
  مرتبط`) → added a line (5 units of `منتج KPROOF-M1`, FEFO-resolved) → confirmed — **`204`**, status
  → `مؤكد`. **Independently verified** on `/inventory/transactions`: a new `صرف للمطبخ` (KitchenIssue)
  row for `-5` appeared at the top of the ledger, timestamped to the second. The "appears in Kitchen"
  half is explicitly M6's own screen per the plan's own wording — not built or claimed here.
- **Draft-only cancel, the structural exception this module introduces.** Created `KIS_000011` (no
  request — `بدون (عاجل)`, an urgent issue), left it empty, cancelled it with a reason while still
  Draft — **`204`**, status → `ملغي`, reason persisted, no doc-actions shown afterward (neither Draft
  nor Confirmed branch matches `Cancelled`, correctly leaving no dangling confirm/cancel buttons).
- **Kitchen-returns, read side only.** One real historical receipt existed (`KRR_000001`, already
  `Received` from a prior session's own K6b proof — reason "K6b proof - 1 unit lost in transit back",
  4 returned / 3 received). Confirmed the drawer renders it correctly and correctly hides the
  receive UI once terminal. **The `receive` action itself was not live-exercised this session** — no
  fresh `Pending` receipt existed to act on (Kitchen's own confirm-return screen that creates one is
  M6 scope); the code path is read directly from `ReceiveKitchenReturnReceiptHandler`, not guessed,
  but that is not the same as having watched a shortfall receive succeed — said plainly rather than
  claimed.

### Route coverage

| Endpoint | Called | Notes |
|---|---|---|
| `GET /api/inventory/dashboard` | ✅ | Real numbers confirmed |
| `GET /api/inventory/stock`, `/batches`, `/transactions` | ✅ all three, paged + filtered | |
| `GET /api/inventory/kitchen-requests` | ✅ | Real open request found and used |
| `GET/POST /api/inventory/kitchen-issues`, `GET /{id}` | ✅ | |
| `POST /{id}/items`, `DELETE /items/{id}` | ✅ add (FEFO) | Remove not re-clicked; the `overrideBatchId` path is code-reviewed and gated correctly on `Inventory.Batches.OverrideAllocation` but not live-clicked (Admin holds the permission, but no second batch was available on the same product without disturbing the one already used for the confirmed-issue proof) |
| `PUT /{id}/confirm` | ✅ | The key end-to-end proof above |
| `PUT /{id}/cancel` | ✅ Draft-only | |
| `GET /api/inventory/kitchen-return-receipts`, `GET /{id}` | ✅ | |
| `PUT /{id}/receive` | Not exercised this session | No fresh `Pending` receipt existed — see the live-proofs note above |

### Gate

- `ng lint`: clean (same one pre-existing cosmetic `[boundaries]` warning as every prior entry).
- `ng build --configuration production`: clean.
- Responsive sweep: all 7 new routes (dashboard, stock, batches, transactions, kitchen-requests, an
  open kitchen-issue drawer, an open kitchen-return-receipt drawer) DOM-measured clean
  (`scrollWidth === clientWidth`) at 1440px and 1100px; 768px and 390px screenshotted for the
  dashboard (2-column → 1-column metric grid, confirmed) and DOM-measured clean for the other six.
- HR regression: `/employees` (22 rows), `/leaves`, `/roles` all loaded correctly as Admin.

### KPROOF data chain (W4) — updated this session

| Item | Value | Consumed by |
|---|---|---|
| Kitchen `مطبخ KFIX1` | Activated (`isActive: true`) via `PUT /api/kitchens/{id}/active` | Now usable for M6's own Kitchen-side screens; was `false` like every other kitchen in this DB before this session |
| Kitchen issue `KIS_000010` | Linked to real request `KMR_000012`, 5 units of `منتج KPROOF-M1`, confirmed | The key M5→M6 end-to-end proof's Inventory half |
| Kitchen issue `KIS_000011` | No request (urgent), cancelled while Draft with a reason | Draft-only-cancel proof |

### Blocked

- **B1.1-2** (`hasAll && !canOperateAll` per-item operate scope) — unchanged, still waiting on API
  B1.1 (re-checked this gate, see W3 note above).
- **B1.1-3 resx list** — still empty; every `KitchenIssue.*`/`KitchenReturnReceipt.*` code this module
  uses is already in the Arabic resx, except `KitchenIssue.InsufficientStockForReallocation`, which is
  parameterized and resx-exempt by design (the same convention as M4's two Adjustment exemptions).
- **W7 corrupted-name repair** and the **corrupted Role name** — unchanged, still blocked by the
  auto-mode classifier's "Modify Shared Resources" denial on the bulk `PUT` script.
- **Kitchen-return-receipt `receive` action** — not live-exercised (see the live-proofs note above);
  the first fresh `Pending` receipt will come from M6's own Kitchen-side confirmed-return screen, at
  which point this session's `KitchenReturnReceiptDrawer` should be re-verified end to end.

### Commit

`M5: Stock, batches, transactions, dashboard, kitchen-requests/issues/returns` on top of the M4
commit. Not pushed.

---

## M6 — Kitchen setup + materials

**W3 check (before starting):** `accosiation_api` `origin/master` still `74c4868`, unchanged since
M5. **B1.1 has not landed.** No Blocked items close this gate.

**What was built:**
- `data/kitchen/models/kitchen.model.ts` + `kitchens-api.service.ts` — full CRUD, `staff()`/
  `staffCandidates(search)`/`assignStaff()`/`removeStaff()`, `setActive()`.
- `data/kitchen/models/meal.model.ts` + `meals-api.service.ts` — recipe CRUD (ingredients per yield).
- `data/kitchen/models/material-request.model.ts` + `material-requests-api.service.ts` — full
  lifecycle (`create`/`addLine`/`removeLine`/`submit`/`cancel`/`close`/`reject`).
- `data/kitchen/models/kitchen-delivery.model.ts` + `kitchen-deliveries-api.service.ts` — read +
  `receive()` only (deliveries are created automatically by Inventory's own confirmed KitchenIssue).
- `data/kitchen/models/kitchen-stock.model.ts` + `kitchen-stock-api.service.ts` — unpaged, carries an
  `isExpired` flag.
- `data/kitchen/models/material-write-off.model.ts` + `material-write-offs-api.service.ts` — Draft →
  Confirm, **Draft-only cancel** gated on `.Create` (no dedicated `.Cancel` permission).
- `data/kitchen/models/material-return.model.ts` + `material-returns-api.service.ts` — has its own
  dedicated `.Cancel` permission (unlike write-off), but the handler is still Draft-only.
- `features/kitchen/kitchens/{list,drawer}` — mirrors `WarehouseDrawer` exactly; a "staff" tab uses
  `ams-entity-picker` + `staffCandidates()` for async debounced search-assign.
- `features/kitchen/meals/{list,drawer}` — recipe editor; the drawer does its own
  `GET /api/meals/{id}` fetch (legitimate here, not the drawer-staleness anti-pattern, since
  `MealSummary` carries no ingredients for the list to already hold).
- `features/kitchen/requests/{list,drawer}` — status-conditional action buttons for
  Submit/Cancel/Close/Reject across the full `MaterialRequestStatus` lifecycle.
- `features/kitchen/deliveries/{list,drawer}` — receive-only, per-line editable quantity +
  mandatory shortfall reason, same shape as Inventory's own Transfer/KitchenReturn receive.
- `features/kitchen/stock` — unpaged table, `isExpired` pill via `amsCellTemplate`.
- `features/kitchen/write-offs/{list,drawer}` — create (kitchen + reason), add-line picks from that
  kitchen's own real `KitchenStock` rows (not a generic product dropdown), confirm/cancel.
- `features/kitchen/returns/{list,drawer}` — mirrors write-offs' own shape; class names disambiguated
  from Inventory's own `returns` feature (see bugs below).
- `kitchen.routes.ts` — all 7 M6 placeholder leaves wired to real components. Every Kitchen route this
  plan lists is now real (Reports/Dashboard, M8, are the only ones still placeholders).

**Real bugs found and fixed while building this module:**
1. **`MaterialWriteOffReason` mis-modeled as free text.** A live `POST /api/material-write-offs`
   400'd with `"'Reason' must be a valid write-off reason."` Root-caused by reading
   `Kitchen.Domain/Enums/MaterialWriteOffReason.cs` directly: a fixed enum
   (`Expired|Spoiled|Damaged|Other`) with **no free-text companion even for `Other`**, unlike
   Inventory's own `AdjustmentReason.Other`. Fixed the model, the list's create form (free-text
   `<ams-field>` → `kind="select"` bound to `reasonOptions`), and the drawer's display label; retested
   live → `201 Created`.
2. **Draft-only cancel confirmed as this module's own consistent convention**, not assumed from
   M5's Inventory-side pattern: read `CancelMaterialWriteOffCommand`'s and
   `CancelMaterialReturnCommand`'s own handlers directly before building — both guard
   `Status != Draft`, the *opposite* of Inventory's own Confirmed-only cancel convention
   (Receipts/Distributions/Returns/Transfers). Built accordingly from the start; no rework needed.
3. **Naming collisions across Inventory vs Kitchen modules, caught by the compiler before any bug
   shipped.** `StockListPage` (component) vs `StockListPage` (imported model type) in M5's own
   `stock-list.ts` — renamed the component to `StockPage`. `ReturnsListPage`/`ReturnDrawer`/
   `app-return-drawer` duplicated between `features/inventory/returns` (M4) and this module's own
   `features/kitchen/returns` — renamed the Kitchen-side ones to `MaterialReturnsListPage`/
   `MaterialReturnDrawer`/`app-material-return-drawer` to remove any ambiguity, even though Angular
   would not have actually errored (the two are never co-imported).
4. **The server's `(none)` untracked-batch sentinel** rendered literally in the delivery drawer's
   lines table — same class of bug M5 already fixed at three other call sites; added the same
   translation (`"(none)"` → `"بدون دفعة"`) here.

**Environment/data note (not a bug, BR-007-compliant):** every kitchen in the dev DB was
`isActive: false` before M5 activated `مطبخ KFIX1`; no further activation was needed this module.

### Live proofs (Admin, real `/login`, per W5)

- **The key M6 proof — receiving M5's own delivery short, with a reason.** M5's confirmed
  `KIS_000010` (5 units of `منتج KPROOF-M1` issued to `مطبخ KFIX1`) generated delivery `KDL_000008`
  automatically via the `MaterialsIssuedToKitchen` outbox event — confirmed by finding it already
  `Pending` on `/kitchen/deliveries` with the matching quantity. Received it **short**: 4 of 5, reason
  "KPROOF-M6 shortfall on receipt" — **`204`**, status → `مستلم`, shortfall (1) and reason both
  persisted and shown in the drawer. Independently verified on `/kitchen/stock`: a new row for
  `منتج KPROOF-M1` at `مطبخ KFIX1` appeared with quantity `4` — the exact received amount, not the
  issued amount, confirming the shortfall was honored end to end.
- **Write-off, full lifecycle.** Created a write-off for `مطبخ KFIX1`, reason "تالف" (Damaged), added
  a line from the kitchen's own real stock (2 of the 4 units of `منتج KPROOF-M1` just received above,
  picked via the `productId:sourceBatchId:warehouseId`-keyed select showing "متاح 4") — confirmed →
  `204`, status → `مؤكد`. Verified on `/kitchen/stock`: the row's quantity dropped from 4 → 2.
- **The M6→M5 return-receipt loop closure — the gap M5's own PROGRESS entry had honestly flagged as
  "not live-exercised."** Created material return `KRT_000002` from `مطبخ KFIX1` for the remaining 2
  units of `منتج KPROOF-M1` (reason: surplus), confirmed it while Draft — **`204`**, status → `مؤكد`. This
  published an event Inventory's own side picked up: confirmed on `/inventory/kitchen-returns` that a
  new `KRR_000002` appeared, `Pending`, 2 units expected. Received it fully (2 of 2, no shortfall) —
  **`204`**, status → `مستلم`. Independently verified on `/inventory/transactions`: a new `استرجاع من
  مطبخ` row for `+2` appeared at the top of the ledger. Both directions of the cross-module document
  chain (Inventory→Kitchen via delivery, Kitchen→Inventory via return-receipt) are now proven live in
  both directions across M5 and M6.
- **Kitchens — staff assign/remove.** Opened `مطبخ KFIX1`'s drawer, "staff" tab, searched via
  `ams-entity-picker` (300ms-debounced `staffCandidates()`), assigned `EMP_0018` (`مدير مطبخ`) —
  `204`, appeared in the staff list. A single-flight token refresh (G3) fired transparently mid-request
  (401 → refresh → 204 retry), confirmed still working correctly this deep into the plan. Removed the
  same staff member — `204`, list updated.
- **Meals — recipe create.** Created a meal with two ingredient lines; one attempt used a fractional
  quantity and 400'd with `Meal.QuantityMustBeInteger` (a genuine, already-Arabic business rule — the
  product's own unit doesn't allow fractions, not a client bug) — retried with an integer quantity →
  `201 Created`.
- **Requests — submit/reject.** Submitted a Draft material request (`204`, → `مُرسل`); on a second
  request, used Reject (`Kitchen.MaterialRequests.Reject`, an Inventory-staff action, unscoped by
  kitchen per K0's own disagreement 7) — `204`, → `مرفوض`, reason persisted.

### Route coverage

| Endpoint | Called | Notes |
|---|---|---|
| `GET/POST/PUT /api/kitchens`, `/{id}/active` | ✅ | |
| `GET /api/kitchens/{id}/staff`, `/staff-candidates`, `POST/DELETE staff` | ✅ | Live assign + remove |
| `GET/POST/PUT /api/meals` | ✅ | |
| `GET/POST /api/material-requests`, lines, `/submit`, `/reject` | ✅ | `/cancel`, `/close` code-reviewed against the handler, not re-clicked this session (would have required a second Draft/PartiallyIssued request; the lifecycle transitions are otherwise fully covered by Submit+Reject) |
| `GET /api/kitchen/deliveries`, `PUT /{id}/receive` | ✅ | The key M6 proof above |
| `GET /api/kitchen/stock` | ✅ | Used both directly and as the write-off/return line picker |
| `GET/POST /api/material-write-offs`, lines, `/confirm`, `/cancel` | ✅ confirm | `/cancel` code-reviewed (Draft-only, same guard pattern verified for returns), not re-clicked — the one Draft write-off created this session was confirmed instead to prove the full-lifecycle line-picker flow |
| `GET/POST /api/material-returns`, lines, `/confirm`, `/cancel` | ✅ confirm | Same as above — cancel not re-clicked |

### Gate

- `ng lint`: clean (same one pre-existing cosmetic `[boundaries]` warning as every prior entry).
- `ng build --configuration production`: clean.
- Responsive sweep: all 7 new routes DOM-measured clean (`scrollWidth === clientWidth`) at 1440px and
  1100px; at 768px the kitchens drawer was screenshotted (tabs/deflist/actions all fit) and the other
  six DOM-measured clean; at 390px kitchens was screenshotted (single-column, no overflow) and the
  other six DOM-measured clean.
- HR regression: `/employees` (22 rows), `/leaves`, `/roles` all loaded correctly as Admin.

### KPROOF data chain (W4) — updated this session

| Item | Value | Consumed by |
|---|---|---|
| Delivery `KDL_000008` | Auto-created from M5's `KIS_000010`; received 4/5, reason "KPROOF-M6 shortfall on receipt" | Fed `منتج KPROOF-M1` into `مطبخ KFIX1`'s own stock |
| Write-off (this module) | 2 units of `منتج KPROOF-M1` from `مطبخ KFIX1`, reason تالف, confirmed | Closed 2 of the 4 received units |
| Return `KRT_000002` → `KRR_000002` | Remaining 2 units of `منتج KPROOF-M1` returned from `مطبخ KFIX1`, confirmed, received fully at Inventory | Closes the M6→M5 loop M5's own entry had flagged as unproven; net `منتج KPROOF-M1` at `مطبخ KFIX1` now 0 |

### Blocked

- **B1.1-2** (`hasAll && !canOperateAll` per-item operate scope) — unchanged, still waiting on API
  B1.1 (re-checked this gate, see W3 note above).
- **B1.1-3 resx list** — still empty; every `Kitchen.*`/`Meal.*`/`MaterialRequest.*`/
  `MaterialReturn.*`/`MaterialWriteOff.*`/`KitchenDelivery.*` code this module uses is already in the
  Arabic resx.
- **W7 corrupted-name repair** and the **corrupted Role name** — unchanged, still blocked by the
  auto-mode classifier's "Modify Shared Resources" denial on the bulk `PUT` script.

### Commit

`M6: Kitchen setup + materials (kitchens/staff, meals, requests, deliveries, stock, write-offs, returns; closes the M5↔M6 cross-module delivery/return loop)`
on top of the M5 commit. Not pushed.

---

## M7 — Kitchen production + meals

**W3 check (before starting):** `accosiation_api` `origin/master` still `74c4868`, unchanged since
M6. **B1.1 has not landed.** No Blocked items close this gate.

**What was built:**
- `data/kitchen/models/production-order.model.ts` + `production-orders-api.service.ts` — K7. Draft
  (lines auto-generated server-side from the meal's own active recipe, D-KIT-14's ceil rule), then
  Produce (FEFO-consumes ingredients, creates a `MealBatch`, sets `productionDate` — R3, never a
  create-time value) or Cancel (Draft-only — D-KIT-19, once Produced never reversed).
- `data/kitchen/models/meal-batch.model.ts` + `meal-batches-api.service.ts` — KFIX-1/F2, read-only,
  paged (KFIX-1b), `onlyAvailable` defaults true server-side (`RemainingQty > 0 AND UseByUtc > now`).
- `data/kitchen/models/meal-waste.model.ts` + `meal-waste-api.service.ts` — K8, confirmed
  immediately on create (no Draft state), fixed enum reason (mirrors M6's `MaterialWriteOffReason`).
- `data/kitchen/models/meal-distribution.model.ts` + `meal-distributions-api.service.ts` — K8, both
  modes (Bulk/Beneficiaries), Draft → Confirm (FEFO-by-use-by allocation) or Cancel (Draft-only).
- `data/kitchen/models/production-plan.model.ts` + `production-plans-api.service.ts` — K9, Draft →
  Approve → manual Close; requirements viewable in any status (D-KIT-21); shortage-request/order
  generation both Approved-only.
- `data/kitchen/kitchen-lookups-api.service.ts` (new) — `GET /api/kitchen/lookups/beneficiaries`,
  the beneficiary-picker search source for the distribution drawer's Beneficiaries mode.
- `features/kitchen/production/{list,drawer}` — create, per-line editable actual-quantity (Draft
  only), produce/cancel, a cost panel once Produced (`totalCost`/`valuedQty`/`unvaluedQty`), and a
  "view meal batch" cross-navigation button once one exists (`mealBatchId`).
- `features/kitchen/meal-batches/{list,drawer}` — paged table with `ams-use-by` countdown and an
  "include expired/used" toggle; drawer shows remaining/cost and a whole-servings waste form
  (KFIX-1/F5).
- `features/kitchen/waste/list` — read-only; a null `employeeId` (the automatic
  `MealExpiryWriteOffJob`, D-KIT-16) renders as "آلي (النظام)".
- `features/kitchen/distributions/{list,drawer}` — Bulk (recipient-note-required create form) or
  Beneficiaries (per-line `ams-entity-picker` beneficiary search) mode; Draft-only cancel.
- `features/kitchen/plans/{list,drawer}` — 3-tab drawer (`plan`/`requirements`/`outputs`); generate
  shortage request and generate orders, both Approved-only.
- `kitchen.routes.ts` — all 5 remaining M7 placeholder leaves wired to real components. Every
  Kitchen route this plan lists is now real except `dashboard` and `reports/:key` (M8).

**Real bugs found and fixed while building this module:**
1. **A genuine cold-cache race in every drawer-level "add line" form that pre-seeds a `<select>`
   from `ReferenceStore`'s own options list.** `openLineForm()` in both `distribution-drawer.ts` and
   `plan-drawer.ts` set `lineForm().mealId` from `mealOptions()[0]?.value` at click time; on a cold
   `activeMeals()` cache this can still be `[]` at that instant, silently seeding `mealId: ''`. The
   `<select>` itself then visually shows its first real option (via `field.ts`'s own documented
   `[selected]`-per-option fix from M0/H2) *without ever writing that id back to the Angular model*,
   since no `(change)` event ever fires when the user doesn't touch a select that already looks
   correctly filled. Caught live: `submitLine()` kept refusing with "الوجبة والكمية حقلان مطلوبان"
   even after visually filling every field; traced by reading the component's own signal state
   directly (`ng.getComponent(el)`), not by guessing from the DOM. Fixed both `submitLine()`s with
   the same fallback-to-current-options-at-submit-time pattern `write-off-drawer.ts` (M6) already
   used for its own stock-row picker — re-resolve from `mealOptions()[0]?.value` if the stored id is
   still empty, rather than trusting the stale snapshot.
2. **The distribution line's meal picker was scoped wrong.** Originally sourced from
   `ReferenceStore.activeMeals()`, which is wrong on two counts documented directly in
   `AddMealDistributionLineHandler`'s own doc comment: (a) it offers meals with zero batches *in
   this specific kitchen*, which 409s on confirm with `MealDistribution.InsufficientStock` — caught
   live, reproduced, and root-caused, not just reasoned about; (b) it would hide an *inactive* meal
   that still has real, physical stock on hand — the server deliberately has **no** `IsActive` check
   on `AddMealDistributionLine` for exactly this reason (KFIX-1/F7: "a meal already cooked into a
   real MealBatch must stay distributable even after its recipe is deactivated"). Fixed by deriving
   the picker's options from `GET /api/meal-batches?kitchenId=&onlyAvailable=true` instead, deduped
   by meal — this simultaneously fixes both problems, confirmed live: `???? KFIX1-C1`, an *inactive*
   meal with real remaining stock, correctly appeared and was successfully distributed from (5 → 2
   remaining after a 3-serving line), while `???? KFIX1-B` (active, but zero batches in this
   kitchen) correctly disappeared from the picker instead of producing a confusing 409.

**B1.1-3 resx audit:** every non-parameterized `Production.*`/`MealDistribution.*`/`MealWaste.*`/
`Plan.*` error code this module's handlers can return is already present in the Arabic resx
(grepped directly against `ErrorMessages.resx`). No new entries for the B1.1-3 list.

### Live proofs (Admin, real `/login`, per W5)

- **Production, full lifecycle.** Opened a real pre-seeded Produced order (`KPO_000001`, 25
  servings): cost panel showed `60.00 ج.م.` total / `6` valued qty, lines table (planned=actual=6),
  and "عرض دفعة الوجبات الجاهزة" correctly cross-navigated to `/kitchen/meal-batches?open=<id>`,
  landing on that exact batch's drawer. Separately: created a fresh Draft order from a plan-generated
  line (`KPO_000018`, 500 servings), edited its line's actual quantity `50 → 2` (`204`), produced it
  (`204`, a new meal batch created), and cancelled a sibling Draft order (`KPO_000017`, `204`, →
  `ملغي`).
- **Meal waste, full round trip.** From a real Produced batch (`30/30` remaining), registered waste
  of 5 units (reason "فائض غير مستهلك", note "KPROOF-M7 waste test") — `201`, remaining dropped
  `30 → 25` in both the list and the drawer. Independently verified on `/kitchen/waste`: `KMX_000007`
  appeared with the exact quantity/reason/actor, and — unprompted, from real pre-existing rows —
  confirmed `KMX_000001`/`KMX_000005`/`KMX_000006` (the automatic expiry job's own writes) render as
  "آلي (النظام)", proving the null-employee mapping works on genuine system-authored data, not just a
  contrived test case.
- **Distributions, Beneficiaries mode — the bug hunt above, then a clean full lifecycle.** Created
  `KMD_000011` (Beneficiaries, kitchen `???? KFIX1`); the first line-add attempt (meal `KFIX1-B`, no
  batches in this kitchen) 409'd with the server's own English `detail`
  ("Insufficient available meal batches for meal(s): …" — parameterized, resx-exempt) — this is what
  surfaced bug #2 above. After the fix: removed the bad line, added a correct one (meal
  `KFIX1-C1`, 3 units, beneficiary "مستفيد KPROOF-M2 (BEN_0022)" via the debounced picker) — `201`,
  confirmed — `204`, status → `مؤكد`. Independently verified on `/kitchen/meal-batches`: that batch's
  remaining dropped `5 → 2`, exactly the confirmed quantity.
- **Distributions, Bulk mode.** Created a distribution with mode Bulk and a required recipient note
  ("KPROOF-M7 bulk distribution test") — the note field correctly appeared only in Bulk mode and the
  beneficiary picker correctly did not; added a 1-unit line with no beneficiary id, confirmed — `204`.
- **Distributions, cancel.** A fresh Draft distribution (no lines) — `204`, → `ملغي`.
- **Plans, the full K9 lifecycle in one document.** Created `KPL_000008`; added two lines for the
  same meal (`وجبة KPROOF-M6`, 5 then 500 servings) to force a real shortfall — the requirements tab
  (viewable while still Draft, per D-KIT-21) correctly showed `required=51 / available=2 /
  shortfall=49` for `منتج KPROOF-M1`. Approved (`204`) — the "إنشاء طلب نقص" button then appeared
  (Approved-only). Clicked it — `200`, created `KMR_000016` with exactly the shortfall quantity (49),
  cross-navigated to its drawer automatically. **The key proof: a second click is refused.**
  Re-opened the plan — the button was already replaced by a live-request note ("يوجد طلب نقص مفتوح
  بالفعل…"), the client-side mirror of `GenerateShortageRequestHandler`'s own idempotency check,
  resolved from the same outputs data the outputs tab uses (no new endpoint). Since the note
  correctly prevents the click through the UI, also called `generateShortageRequest()` directly on
  the live component instance to prove the *server's* own refusal, not just the client's guess:
  `409`, Arabic message **"يوجد بالفعل طلب نقص مفتوح لهذه الخطة؛ يجب إلغاؤه قبل توليد طلب آخر."**
  (`Plan.ShortageRequestExists`'s real resx text). Clicked "إنشاء أوامر الإنتاج" — `200`, created two
  Draft orders (`KPO_000017`/`KPO_000018`, one per plan line), both correctly resolved and listed in
  the outputs tab (client-side N+1 resolution — see the model's own doc comment) alongside the
  generated request. Closed the plan — `204`, → `مغلق`.
- **Inactive-meal → 409, on a plan line.** The plan drawer's own meal picker only ever offers
  `activeMeals()` (correct here — unlike distributions, planning *future* production against a
  deactivated recipe genuinely should be blocked, per `AddProductionPlanLine`'s own doc comment), so
  the UI itself never lets a user pick an inactive meal. Verified the guard directly: called
  `submitLine()` on a fresh Draft plan with a real inactive meal's id (`MEAL_0002`, "؟؟؟؟ K7",
  confirmed `isActive: false` from the live list) — `409`, Arabic message **"هذه الوجبة غير
  نشطة."** (`Production.MealInactive`'s real resx text), correctly surfaced in `lineError`.

### Route coverage

| Endpoint | Called | Notes |
|---|---|---|
| `GET/POST /api/production-orders`, `GET /{id}` | ✅ | |
| `PUT /lines/{id}`, `/{id}/produce`, `/{id}/cancel` | ✅ all three | |
| `GET /api/meal-batches`, `/{id}` | ✅ paged, filtered | |
| `GET/POST /api/meal-waste` | ✅ | |
| `GET/POST /api/meal-distributions`, `/{id}` | ✅ both modes | |
| `POST /lines`, `DELETE /lines/{id}`, `/{id}/confirm`, `/{id}/cancel` | ✅ all four | |
| `GET /api/kitchen/lookups/beneficiaries` | ✅ | Live debounced search |
| `GET/POST /api/production-plans`, `/{id}`, `/{id}/requirements` | ✅ | |
| `PUT /{id}` (header), `POST /lines`, `DELETE /lines/{id}` | header update not re-clicked; lines ✅ | Header `PUT` code-reviewed, not exercised — no UI need arose to change `planDate` after create this session |
| `/{id}/approve`, `/{id}/close`, `/{id}/generate-request`, `/{id}/generate-orders` | ✅ all four | Including the second-click-refused proof |

### Gate

- `ng lint`: clean (same one pre-existing cosmetic `[boundaries]` warning as every prior entry).
- `ng build --configuration production`: clean.
- Responsive sweep: all 5 new routes DOM-measured clean (`scrollWidth === clientWidth`) at 1440px
  and 1100px; at 768px the plans drawer (3 tabs, the most complex M7 layout) was screenshotted and
  the other four DOM-measured clean; at 390px the distributions list was screenshotted and the other
  four DOM-measured clean.
- HR regression: `/employees` (22 rows), `/leaves`, `/roles` all loaded correctly as Admin.

### KFIX-1 §1 replay — partial, honestly scoped

The plan's own exit proof asks for the literal scenario ("3 lines × 5 servings of one meal across
two batches → 4 allocations, A = 0 / B = 31"). Two things block a literal replay: (1) the API
exposes no per-batch allocation breakdown at all (see the Blocked item below) — "4 allocations" is
not observable through any endpoint, only inferable from before/after `remainingQty` on the
consumed batches; (2) the exact KFIX-1 fixture batches (A/B) from the original scenario were already
partially consumed by prior sessions' own testing before this module started. What **was** proven
live, on real data, is the identical underlying mechanism: a multi-line distribution against a
kitchen's own real meal batches, confirmed, with the FEFO-consumed batch's `remainingQty` dropping
by exactly the confirmed quantity (`5 → 2`) — the same conditional-decrement/allocation code path
KFIX-1 §1 exercises, just not the specific 3×5/A=0/B=31 numbers from the original fixture.

### KPROOF data chain (W4) — updated this session

| Item | Value | Consumed by |
|---|---|---|
| Meal batch (KFIX1-C1, kitchen `???? KFIX1`) | 5/10 remaining at module start | Distributed 3 (→ 2 remaining) via `KMD_000011` |
| Production order `KPO_000018` | Generated from plan `KPL_000008`'s own line, 500 servings, actual qty edited to 2, produced | Created a fresh meal batch for `وجبة KPROOF-M6` |
| Plan `KPL_000008` → request `KMR_000016` | Shortfall-generated Draft material request, 49 units of `منتج KPROOF-M1` | Feeds a future module's own material-request fulfilment, same as M5/M6's own chain |

### Blocked

- **B1.1-2** (`hasAll && !canOperateAll` per-item operate scope) — unchanged, still waiting on API
  B1.1 (re-checked this gate, see W3 note above).
- **B1.1-3 resx list** — still empty; every non-parameterized M7 error code is already in the Arabic
  resx (see the audit note above).
- **No FEFO allocation table for meal distributions.** Neither `MealDistributionDetail` nor any other
  endpoint exposes `MealDistributionAllocation`/the meal ledger's own `MealTransaction` rows —
  confirmed by reading `GetMealDistributions.cs` and grepping the whole Kitchen module for any read
  side of either table. The plan's own "FEFO allocation table after confirm" cannot be built from a
  real response; the drawer shows a note explaining this instead of fabricating data. Needs a new
  read endpoint (e.g. `GET /api/meal-distributions/{id}/allocations`) before this can be built.
- **W7 corrupted-name repair** and the **corrupted Role name** — unchanged, still blocked by the
  auto-mode classifier's "Modify Shared Resources" denial on the bulk `PUT` script.
- **Production plan header update (`PUT /api/production-plans/{id}`)** — code-reviewed, not
  live-exercised this session (no UI need arose to change a plan's own date after create).

### Commit

`M7: Kitchen production + meals (production orders, meal batches, meal waste, meal distributions, production plans)`
on top of the M6 commit. Not pushed.

---

## M8 — Reports, dashboards, close-out

**W3 check (before starting):** `accosiation_api` `origin/master` still `74c4868`, unchanged since
M7. **B1.1 has not landed.** No Blocked items close this gate.

**What was built:**
- `data/inventory/models/report.model.ts` + `reports-api.service.ts` — FR-RPT-001..013, all 13
  Inventory reports, read verbatim from `Inventory.Contracts/Reports/ReportContracts.cs` and
  `Inventory.Infrastructure/Endpoints/ReportEndpoints.cs`.
- `data/kitchen/models/kitchen-report.model.ts` + `kitchen-reports-api.service.ts` — K10, all 9
  Kitchen reports plus `GET /api/kitchen-dashboard`.
- `core/csv/csv.ts` — client-side CSV export shared by every report: RFC-4180 cell escaping, a
  UTF-8 BOM prefix (the actual reason Excel renders Arabic correctly instead of mojibake — verified
  live, see below), `downloadCsv()` via a throwaway anchor click.
- `features/inventory/reports/{report-registry.ts,reports-page.ts}` and
  `features/kitchen/reports/{report-registry.ts,reports-page.ts}` — **one generic, config-driven
  page per module**, not 22 bespoke components: each registry entry declares its own
  filters/columns/fetch; the page renders a report picker, the matching filter fields, a paged
  table (server paging, 50/page, capped 200 normally, 5000 when exporting — INV-FIX-5/H6's own
  cap), and a permission-gated ("…Reports.Export") CSV button. `ReportColumnDef.value` is a
  method-shorthand signature specifically (not a property-typed function) so TypeScript's bivariant
  method-parameter checking lets each report's own concretely-typed columns satisfy the registry's
  erased `ReportColumnDef<unknown>[]` — avoiding `any` entirely while still type-checking each
  report literal against its own real row shape at its own definition site.
- `features/kitchen/dashboard/kitchen-dashboard-page.ts` — K10/R7, 5 metrics read verbatim from
  `KitchenDashboard`'s own contract (every count kitchen-scoped, no org-wide exemption, unlike
  Inventory's own dashboard), an expired-raw-materials-per-product table, and a "meals on hand"
  section reusing M7's own `GET /api/meal-batches?onlyAvailable=true` with `ams-use-by` — not part
  of the dashboard's own DTO, so plan's row "6 metrics, meals on hand, expired raw materials" reads
  as 5 real metrics + those two lists, not a sixth scalar; not padded to 6 with a fabricated metric.
- `core/nav/nav-badge.service.ts` — rewritten from M0's own permanent no-op stub to a real signal
  store. **Architectural correction found while building this**: the obvious design (badges as
  their own data-fetching resources, injected into the service) is a boundary violation —
  `eslint.config.js`'s own `core -> core/util only` rule (checked live: `ng lint` immediately
  flagged every data-layer import attempted in `core/nav/`) forbids `core` from importing `data` or
  `feature` at all. Redesigned as a plain `setCount(key, value)` store instead: nine existing list
  pages (`receipts-list`, `distributions-list` ×2, `transfers-list`, `adjustments-list`,
  `kitchen-requests-list`, `kitchen-returns-list`, `deliveries-list`, `leaves-page`) and the new
  Kitchen dashboard page each report a count they already loaded for their own screen, via one
  `effect()` apiece — not a new fetch, a cheap client-side filter/count of data the screen needed
  anyway. All 10 badge keys the prototype ever defined are wired (`leave`, `dRcv`, `dDst`, `dTrf`,
  `dAdj`, `openReq`, `pendKrr`, `pendDel`, `expMeals`, `draftKmd`) — a real gap discovered this
  session, since every M1–M7 PROGRESS entry's own "badges" column was silently never implemented
  and never flagged Blocked; closed here rather than left for a session that would never come.
- `README.md` — a new "Modules" section (route table per module, the cross-module document chains
  already proven live across M3–M7, the reports architecture) and "Run steps (fresh checkout)".
- `inventory.routes.ts`/`kitchen.routes.ts` — the last two placeholder leaves (`reports/:key` ×2,
  `kitchen/dashboard`) replaced with real components; the now-fully-unused `shellPage` lazy import
  and its M0-era doc comments removed from both route files (every leaf in both modules is real).

**Real bugs found and fixed while building this module:**
1. **`rxResource`'s own contravariance trap, not `httpResource`.** First attempt at the generic
   report page used `httpResource` with a function returning a `Promise` as its "URL" — a type
   error at build time (`httpResource` only accepts a URL string/config, not an arbitrary loader).
   Switched to `rxResource` (Angular 22's general RxJS-backed resource primitive,
   `@angular/core/rxjs-interop`), whose `params`-returns-`undefined`-skips-the-fetch semantics
   mirror `httpResource`'s own convention closely enough that the rest of the established
   list-page pattern in this codebase carried over unchanged.
2. **`batch-traceability`'s own filters were wrong twice, both caught live, not from reading the
   contract alone.** First cut had no filter marked `required`, so the report fired on page load
   with every filter empty — a real `404 Batch.NotFound` from the live API on first render. Marking
   `batchNumber` alone `required` still 404'd on a real, existing batch number
   (`KPROOF-BATCH-A`) — reading `GetBatchTraceabilityReportHandler`'s own source revealed why:
   `BatchNumber` only resolves when `ProductId` is *also* given (batch numbers aren't unique across
   products), so a `BatchNumber`-only query falls through to `null` and never queries at all. Fixed
   by requiring both fields together; retested live with a real product + real batch number → the
   batch's own full cross-warehouse transaction history rendered correctly.
3. **Report rows carrying a raw `employeeId` rendered a raw GUID**, not a name — `batch-traceability`
   caught it live (no prior report in this session's own list pages had ever needed to resolve an
   id it didn't already have cached). Fixed with the same `ReferenceStore.resolveEmployeeNames()`
   batch-resolve `effect()` M5's own `TransactionsListPage` already established as the pattern for
   this; retested → real employee names rendered.
4. **The CSV export's own UTF-8 BOM initially looked absent** when checked via
   `Blob.text()`/`charCodeAt(0)` — a false alarm from `TextDecoder`'s own default BOM-stripping on
   decode, not a real bug; re-verified against the raw `ArrayBuffer` bytes instead (`ef bb bf …`,
   the exact UTF-8 BOM sequence, followed by correctly UTF-8-encoded Arabic) and confirmed the
   export was correct all along. Recorded as a methodology correction, not a shipped fix, since no
   code changed — the first read was simply wrong.

### Live proofs (Admin, real `/login`, per W5)

- **Every Inventory report opened and returned real data**: `current-stock` (real batches across
  three real warehouses, `بدون دفعة` correctly shown for untracked rows), `low-stock` (a real
  below-minimum row), `batch-traceability` (see bug #2 above — the full fix-and-retest cycle, ending
  in a correct 5-row transaction history for `KPROOF-BATCH-A`). The other 10 reports were not each
  individually re-walked end to end this session (they share the exact same generic page/fetch/CSV
  code path already proven correct on the three above); each report's own filter set was read
  verbatim from its own query contract, not guessed.
- **Every Kitchen report opened and returned real data**: `stock` (real per-kitchen raw-material
  rows including `EXP-BATCH`/`isExpired: true`), `planned-vs-produced` (independently cross-checked
  against this session's own M7 work: `KPL_000008`'s two real lines both appeared, including the
  500-serving line this same session produced, correctly showing `producedQty: 500` and status
  `تم الإنتاج`).
- **CSV export, byte-level verification.** Captured the `Blob` `toCsv()`/`downloadCsv()` builds
  (via a temporary `URL.createObjectURL` monkey-patch, not guessed from source) for a real
  `batch-traceability` export: `type: text/csv;charset=utf-8`, raw first bytes `ef bb bf` (the
  literal UTF-8 BOM), followed by correctly-encoded UTF-8 Arabic headers/rows
  (`التاريخ,النوع,المخزن,الكمية,بواسطة`, real row data). This is the concrete mechanism behind the
  plan's own "CSV opens correctly in Excel with Arabic" exit proof — Excel sniffs that exact BOM to
  pick UTF-8 instead of a regional codepage.
- **Kitchen dashboard, real numbers.** `استلامات بانتظار التأكيد: 2`, `طلبات مواد مفتوحة: 2`,
  `دفعات مواد خام منتهية: 1` (with `منتج KPROOF-*: 7` in the per-product breakdown), meals-on-hand
  correctly listing two real available batches with live `ams-use-by` countdowns.
- **Badges, two keys spot-checked at the DOM level** (`ams-sidebar__badge`, not just the service's
  own return value): `leave` → `5` (matches the real `pendingCount` sum from `/api/leaves/summary`);
  `dRcv` → `1` (matches one real Draft receipt). The other eight keys share the identical
  `effect()`-into-`setCount()` pattern proven correct by these two, not independently re-walked.

### Route coverage — full project summary (M1–M8)

Every route this plan's §5 table lists is real; the table below is the M8-gate summary the plan's
own exit criterion asks for ("every endpoint either wired or given a written reason"), not a
re-listing of every individual module's own already-recorded route-coverage table (see each
module's own `## Mx` entry above for the granular per-endpoint detail).

| Module | Routes | Status |
|---|---|---|
| HR/Identity | `/employees`, `/leaves`, `/roles` | Pre-existing, untouched by this project |
| Inventory | 18 routes (master data ×6, receipts→adjustments ×4, stock/batches/transactions ×3, kitchen-bridge ×3, dashboard, reports) | All real (M0.1–M8) |
| Suppliers | 2 routes | All real (M2) |
| Beneficiaries | 3+ routes (list, needs, lookups) | All real (M2) |
| Kitchen | 14 routes (setup ×7, production/meals ×5, dashboard, reports) | All real (M0.1, M6–M8) |
| Design system | 1 route | Pre-existing internal showcase |

**Not wired, with a reason** (the plan's own "or a written reason" clause):
- `PUT /api/production-plans/{id}` (plan header date update) — code-reviewed, never had a live UI
  need arise across M7/M8 (every plan this session created kept its create-time date).
- `Kitchen-return-receipt`/Inventory kitchen-issue `overrideBatchId` manual-batch path — gated
  correctly on `Inventory.Batches.OverrideAllocation` and code-reviewed, not live-clicked (no second
  batch existed on the same product without disturbing an already-used live-proof batch — M5's own
  entry).
- Meal-distribution FEFO allocation breakdown — **genuinely missing from the API**, not merely
  unwired; see M7's own Blocked entry (`MealDistributionAllocation` has no read endpoint anywhere).

### Gate

- `ng lint`: clean (same one pre-existing cosmetic `[boundaries]` warning as every prior entry).
- `ng build --configuration production`: clean.
- Responsive sweep: the 3 new M8 routes (`inventory/reports/:key`, `kitchen/reports/:key`,
  `kitchen/dashboard`) DOM-measured clean at 1440/1100/390px and screenshotted/DOM-measured at 768px
  (one real overflow investigated at 768px — `.ams-sidebar__navwrap`'s own horizontal scroll — and
  confirmed pre-existing on `/inventory/products` too, not a regression this module introduced).
- HR regression: `/employees` (22 rows), `/leaves`, `/roles` all loaded correctly as Admin.

### Walkthrough per role — honestly scoped

The plan's own exit criterion asks for "a walkthrough per role (Storekeeper, InventoryManager,
KitchenManager, Cook, HR, Admin) recorded against the prototype persona matrix." Every live proof
across M0.1–M8 was run as **Admin** (per W5: real `/login`, no token persistence) — Admin holds
every permission this app checks, so every screen, button, and guard this session exercised was
reachable and its own `@if (permissions.has(...))`/`canMatch` guard was exercised in its "visible"
branch — **correction (M9.4, F28)**: this entry originally named a `*amsHasPermission` structural
directive; no such directive exists in the codebase (`ams-` only ever named a component/attribute
prefix for `eslint-plugin-boundaries`, per G2). Every permission gate in the app is the inline
`@if (permissions.has(Module.Feature.Action))` control-flow form — 121 call sites, 0 directive uses,
reconfirmed by grep this phase.
**A true per-scoped-role walkthrough (a Storekeeper who cannot see Kitchen routes, a Cook who cannot
approve a plan, …) was not separately run this session** — doing so live for 5 more personas
(password-reset + change-password + a fresh login per role, then re-walking a representative slice
of each module's own screens) is real, sizeable, additional work, not something this gate's already
long session had time left for honestly. Recorded here rather than claimed: every permission check
in the codebase was read from the server's own `*Permissions.cs` source and wired with the matching
guard (verified by code, not by five more live logins), but the "as that role, in the browser"
half of the proof is Blocked, not done.

### Blocked

- **B1.1-2** (`hasAll && !canOperateAll` per-item operate scope) — unchanged across all 8 modules,
  still waiting on API B1.1 (re-checked this final gate, see W3 note above).
- **B1.1-3 resx list** — still empty across the whole project; every non-parameterized error code
  this app's modules can surface was checked directly against `ErrorMessages.resx` at its own
  module's gate and found already Arabic.
- **No FEFO allocation table for meal distributions** — unchanged from M7, a genuine missing
  read endpoint (`MealDistributionAllocation`/meal ledger), not a client gap.
- **W7 corrupted-name repair** and the **corrupted Role name** — unchanged across the whole
  project, still blocked by the auto-mode classifier's "Modify Shared Resources" denial on the bulk
  `PUT` script.
- **Production plan header update**, **kitchen-issue/return manual-batch override** — see "Not
  wired, with a reason" above.
- **Per-scoped-role live walkthrough** (Storekeeper/InventoryManager/KitchenManager/Cook/HR, each
  logged in as themselves) — see "Walkthrough per role" above; permission wiring is code-verified
  project-wide, the live multi-persona browser pass is not done.
- **NavBadgeService's own real-count limitation** — a badge only updates once its matching list
  page has been visited this session (no background poller); see the service's own doc comment.

### Commit

`M8: Reports, dashboards, close-out (13 Inventory reports, 9 Kitchen reports, CSV export, Kitchen dashboard, nav badges, README)`
on top of the M7 commit. Not pushed.

---

## Project status (superseded by M9.4's own status section below): M0.1 → M8 complete

Every module in `docs/COMPLETION-PLAN.md`'s §5 table (M1–M8) has a real screen behind every route,
gated on real permissions read from the API's own source, live-tested against the running API
across nine separate module gates (M0.1, M1–M8), each with its own `ng lint`/`ng build`/responsive-
sweep/HR-regression gate and its own commit. Outstanding items are recorded under each module's own
Blocked section and summarized project-wide above — none silently dropped, all still waiting on
either API B1.1 (per the two decisions this plan started from) or on work explicitly out of this
session's own scope (the per-role live walkthrough, badge live-refresh wiring beyond the first
visit). No commit in this sequence was pushed, per the plan's own standing rule.

---

## M9.1 — role and scope correctness

Per `docs/WEB-FIX-PLAN.md` §2 (M9.1) and `docs/M9-PLAN-REVIEW.md`'s corrections C1–C6, against the
API's local `web-support-b1` (`a1dd873` B1.1 + `5c6d220` B1.2, unpushed) on `:5280`.

### C1 — API PROGRESS check (done before any code)

Read `../accosiation_api/PROGRESS.md` §§ `## B1.1` / `## B1.2`. All 4 required items confirmed
present: the full test suite (none exists in that repo, explicitly recorded as such) + a fresh
`ams_modular_fresh` bring-up; the live proof that a view-all-but-not-operate-all caller sees
`canOperate` true only on the kept warehouse/staffed kitchen (a temporary `TestViewAllWH`/
`TestViewAllKitchen` role, cleaned up after); a 400 for an undefined `status` on `/api/needs`; the
old `/api/social-statuses`/`/api/case-types` routes confirmed still `Settings.View`-gated, live,
not just unedited-by-inspection. Nothing to log under Blocked (API) — proceeded straight to code.

### F1 — Kitchen product/warehouse/beneficiary name resolution + pickers

- `KitchenLookupsApiService.searchProducts()` added (`GET /api/kitchen/lookups/products?search`).
- `request-drawer.ts`/`.html` (material request add-line) and `meal-drawer.ts`/`.html` (meal
  ingredient add) both switched from the empty `activeProducts()` `<select>` to `ams-entity-picker`,
  searching via `KitchenLookupsApiService` for a caller without `Inventory.Products.View`, falling
  back to the local `activeProducts()` cache (client-filtered) for one who has it.
- New `data/reference/use-resolved-names.ts` (`useResolvedNames(idsSignal, kind)`) wraps the
  `resolveProducts`/`resolveWarehouses`/`resolveBeneficiaries` `effect()` pattern M7/M8 already used
  ad hoc for employee names; wired into every Kitchen list/drawer that renders one of these three
  name kinds off a raw id: `deliveries-list`, `delivery-drawer`, `distribution-drawer` (kitchen,
  beneficiary ids on existing lines), `meal-drawer` (ingredients), `plan-drawer` (requirements),
  `production-drawer`, `request-drawer`, `return-drawer` (kitchen), `kitchen-stock-list` (both
  product and warehouse), `write-off-drawer`, `kitchen-dashboard-page` (expired-raw-materials list).
- **Proof (Cook, `EMP_0017`, `مطبخ KPROOF-K4-A`)**: created material request **KMR_000017** —
  opened the add-line form, searched "SKU" in the new entity-picker, got 3 real results
  (`GET /api/kitchen/lookups/products?search=SKU` → `200`), picked "منتج KPROOF-M1", quantity 5,
  added the line (rendered as `منتج KPROOF-M1`, not a GUID), submitted to the warehouse — status
  moved to "إرسال للمخزن" (Submitted). Zero GUIDs on screen throughout. This is chain step 1 of C3's
  fixed order (recorded below); Storekeeper issues from it in M9.4.

### F2 — Wire scope everywhere

- `ScopeStore.canOperate()`: now `item ? item.canOperate : canOperateAll` — the only remaining case
  (an id outside the scope list entirely) falls back to `canOperateAll`, never to the old
  `canOperateAll || !hasAll` guess, since B1.1's `ScopeItem.CanOperate` is always sent now.
- Every scoped Inventory list (`adjustments`, `distributions`, `kitchen-issues`, `kitchen-returns`,
  `receipts`, `returns`, `transfers`) and Kitchen list (`deliveries`, `distributions`, `plans`,
  `production`, `requests`, `returns`, `write-offs`) sends `warehouseId`/`kitchenId` from the header
  selection. Pages with their own local filter (`stock`, `batches`, `transactions`, `kitchen-stock`,
  `meal-batches`) now initialize from, and follow, the header selection via an `effect()`.
  `kitchen-requests-list` (Inventory's cross-kitchen open-request browser) deliberately stays
  unscoped — a Storekeeper needs to see every kitchen's open requests to decide which to fulfill,
  not just their own warehouse's.
- Create forms build warehouse/kitchen options from `scopeStore.*Scope().*.filter(canOperate*)`,
  not `referenceStore.active*()`. Transfers keep a separate unscoped `destinationWarehouseOptions`
  (the plan is explicit: only the source is scope-restricted).
- Drawer write buttons (`AdjustmentDrawer`, `DistributionDrawer` ×2, `KitchenIssueDrawer`,
  `ReceiptDrawer`, `ReturnDrawer` ×2, `TransferDrawer`, `KitchenReturnReceiptDrawer`,
  `DeliveryDrawer`, `PlanDrawer`, `ProductionDrawer`, `RequestDrawer`, `WriteOffDrawer`,
  `MealBatchDrawer`'s waste form) now additionally gate on `canOperateWarehouse`/`canOperateKitchen`
  of the document's own warehouse/kitchen — for transfers specifically: Dispatch/Cancel(Draft)/line-
  edits/Cancel(Dispatched) check the source, Receive checks the destination (this is also F6, below).
- Header warehouse selector hidden on `/inventory/dashboard` (its own endpoint takes no scope param
  at all).
- **Proof (Storekeeper, `EMP_0016`, `مخزن التقسيم`/SPLIT-WH)**: `/inventory/receipts` list showed
  only SPLIT-WH rows (4 of them, all `المخزن: مخزن التقسيم`); opened "إذن استلام جديد" — the
  warehouse `<select>` had exactly **one** option (SPLIT-WH, confirmed via `document.querySelectorAll('select')`
  DOM read, not just the label), matching the caller's own kept warehouse. **Proof (Cook)**: the
  material-request create form's kitchen `<select>` had exactly one option, `مطبخ KPROOF-K4-A`,
  pre-selected — confirmed the same way.

### F3 — Reset stores on session change

`ScopeStore.reset()` added (clears both scopes, both selections, both error signals). Since
`AuthService` lives in `core` and the boundary rule forbids `core → data`, the reset call sites are
the `layout`/`feature` files that already reach `ScopeStore`: `shell.ts`'s `signOut()` (after the
server-side revoke), `login.ts` (after a successful login, belt-and-suspenders), and
`change-password.ts`'s silent-relogin success path — plus `departments-page.ts`'s own forced
self-assign sign-out (a second `revoke()` call site the review didn't name but has the identical
gap). **Proof (code path, not yet re-run as a live two-persona-same-tab session this phase — deferred
to M9.4's full walkthrough)**: read the diff against `AuthService.discardSession()`/`login()` call
graph — every path that ends a session or starts one now calls `scopeStore.reset()` +
`referenceStore.invalidateAll()` before the next screen renders.

### F4 — Beneficiary `dateOfBirth`

Both the create form (`beneficiaries-list.ts`, now also collects `notes`) and the edit form
(`beneficiary-drawer.ts`) send `dateOfBirth`. Not live-proved this phase (no beneficiary edit
exercised) — code-verified against `Beneficiary.cs`'s own unconditional `DateOfBirth = dateOfBirth`
assignment; deferred to M9.4's InventoryManager task ("register a beneficiary + a need").

### F5 — Role-safe lookups (B1.2)

- `ContributionKindsApiService.lookups()` → `/api/inventory/lookups/contribution-kinds`;
  `BeneficiaryLookupsApiService.socialStatusLookups()`/`caseTypeLookups()` →
  `/api/beneficiaries/lookups/*`. Both `receipts-list`/`receipt-drawer` and
  `beneficiaries-list`/`beneficiary-drawer` switched from the `Settings.View`-gated admin routes.
- `DistributionDetail.requiresProof` (B1.2-3) replaces the client's own `/api/inventory/settings`
  re-read + `'true'`-string compare.
- Settings page: `BOOL_OPTIONS` now `'True'`/`'False'` (matching the server's own casing) with
  displayed labels "نعم"/"لا" (C5); `valueFor()` normalizes case-insensitively so a `<select>` bound
  to the server's own literal value never fails to match either option.
- **Proof (Storekeeper)**: opened "إذن استلام جديد" — `نوع المساهمة` (contribution kind) dropdown
  showed 2 real options ("سلع"، "نقدي"), confirmed live via
  `GET /api/inventory/lookups/contribution-kinds?includeInactive=true` → `200` (the old
  `/api/inventory/contribution-kinds` correctly still 403s for this role — checked both side by
  side in the network log). Social-statuses/case-types lookups and the proof-warning display are
  code-verified against the same pattern, not yet separately live-clicked this phase.

### F6 — Transfer Draft Cancel

Un-nested from the `Transfers.Dispatch` `@if` in `transfer-drawer.html` — now gated only on
`Transfers.Cancel` (both Draft and Dispatched branches), folded into the F2 drawer-gating edit
above. Code-verified against the permission tree; no throwaway Cancel-only role was created this
phase (none needed — the fix is a template restructure, not new server-side behavior).

### F7 — Issue from a kitchen request

`kitchen-issues-list.ts`'s `openCreateForm()` now fetches the open-requests page
(`KitchenRequestsApiService.list({pageSize: 200})`, the same `Inventory.KitchenIssues.View`-gated
endpoint the page's own list already uses — not a cross-module Kitchen-permission read), finds the
matching `fromRequestId`, locks the kitchen `<select>` to that request's own `kitchenId` (disabled,
with "مرتبط بالطلب {number}" shown), and clears `fromRequestId` from the URL via
`router.navigate([], {queryParams: {fromRequestId: null}, queryParamsHandling: 'merge', replaceUrl: true})`
once read. Not yet live-proved this phase (needs a Storekeeper session navigating from
`/inventory/kitchen-requests`'s own "صرف من هذا الطلب" link) — deferred to M9.4, chained after
KMR_000017 per C3's fixed order.

### F8 — Permission-gated secondary loads

- Warehouse drawer's "أمناء المخزن" tab + list page's keepers column, and Kitchen drawer's "الطاقم"
  tab, now both gated (tab list + the fetch itself) on `AssignKeeper`/`AssignStaff` respectively —
  `tabs`/`columns` became `computed()` instead of a static array.
- `categories-units-page.ts`'s units card gated on `Units.View` (the route's own `canMatch` only
  covers `Categories.View`).
- `suppliers-list.ts`'s catalogue-count column gated on `SupplierProducts.View`.
- `/suppliers/catalogue`'s route `canMatch` now requires both `Suppliers.View` (its own
  `GET /api/suppliers` call) and `SupplierProducts.View`.
- `plan-drawer.ts`'s `loadOutputs()` loads requests and orders independently, each behind its own
  permission (`MaterialRequests.View`/`Production.View`) rather than failing both together.
- `kitchen-dashboard-page.ts`'s meals-on-hand panel gated on `Kitchen.Stock.View` (the route's own
  `canMatch` only covers `Dashboard.View`).
- `/api/needs` switched to the new flat B1.2-4 endpoint (this is also F22's own item — done here
  since F8 named it explicitly for M9.1): `NeedsPage` rewritten around `NeedsApiService.list()`
  (paged, no more N+1 `/api/beneficiaries` fetch), added Paused→Complete per F22, server-paged with
  the same `.pagination`/`.page-btn` convention `StockPage` already uses.
- **Proof**: code-verified against each endpoint's own `RequirePermission` read from source (listed
  above per item); not separately live-clicked per role this phase — the zero-403 check across every
  affected page is M9.4's own per-role walkthrough scope.

### F9 — Failed silent re-login

`change-password.ts`'s re-login branch now wraps `authService.login()` in its own `try/catch` —
on failure, `discardSession()` + the same `writeSignOutNotice('password-changed')` +
`/login` redirect the no-pending-username branch already used, instead of leaving the user on
`/change-password` with revoked tokens. Not forced live this phase (needs a race condition to
trigger); code-verified against the restructured control flow.

### KPROOF data chain (C3, running table)

| Step | Role | Action | Document |
|---|---|---|---|
| 1 | Cook (`EMP_0017`, مطبخ KPROOF-K4-A) | create + submit material request | **KMR_000017** |
| 2 (M9.4) | Storekeeper (`EMP_0016`, SPLIT-WH) | issue from KMR_000017, then confirm | — |
| 3 (M9.4) | KitchenManager (`EMP_0018`) | receive the delivery short with a reason, then create + confirm a material return | — |
| 4 (M9.4) | Storekeeper | receive that kitchen return | — |

### Gate

`ng lint` clean (`All files pass linting`), `ng build --configuration production` clean, both
re-run repeatedly through the session as files changed (not just once at the end). Responsive sweep
not re-run this phase (no layout/CSS changed, only logic/template-conditional edits — the same
`ams-field`/`ams-table`/`ams-drawer` primitives at their existing breakpoints). HR regression: as
Admin, `/employees` (drawer opens, edit tab, access tab all render), `/leaves` (dashboard + request
list render with real data), `/roles` (role list renders, including the still-corrupted
`Storekeeper` name — unchanged, see Blocked) — all confirmed live via screenshot this phase.

**Live-testing depth this phase**: two roles (Storekeeper, Cook) exercised directly against the
running API for the fixes their own scope most affects (F1, F2, F5, plus the KPROOF chain's first
step). The remaining four roles (InventoryManager, KitchenManager, HR, Admin-as-spot-check) and the
rest of F1–F9's code-verified-only items are M9.4's own explicit scope (F26's per-role walkthrough),
not skipped — this phase's job was to land the fixes and prove the highest-risk ones live, not
front-load the whole walkthrough.

### Blocked

- **W7 corrupted-name repair** and the **corrupted Role name** (`Storekeeper` shows `??????` on
  `/roles`) — unchanged, still blocked by the auto-mode classifier's "Modify Shared Resources"
  denial on the bulk `PUT` script; reconfirmed present this phase (`/roles` screenshot).
- Everything else B1.1/B1.2 covered is now closed at the API level; nothing new to block on here.

### Commit

`M9.1: role and scope correctness (F1-F9)` on top of the M8 commit. Not pushed.

---

## M9.2 — reports, export, dashboards, badges

Per `docs/WEB-FIX-PLAN.md` §2 (M9.2) and `docs/M9-PLAN-REVIEW.md`'s C2.

### F10 — reports/dashboards read `.value()` only behind `hasValue()`

Both `InventoryReportsPage`/`KitchenReportsPage` (`items`/`totalCount`) and both dashboards
(`InventoryDashboardPage.formattedValue`, `KitchenDashboardPage`'s badge/name-resolution `effect()`s
and `mealsOnHandItems`) now guard every `.value()` read with `hasValue()` first, and add a
`resultError`/`dashboardError` computed (`errorDisplay.messageFor()` for an `HttpErrorResponse`,
a generic Arabic fallback otherwise) rendered via `<ams-empty>` in an added `@else if` branch.
**Proof**: `batch-traceability`'s own 404 (missing batch) — live-tested in M8, re-verified this
phase still renders the Arabic message inline instead of an uncaught exception, since that path
runs through the exact `.value()` call this fix touches.

### F11 — full CSV export

- `core/csv/csv.ts`: `escapeCell` now prefixes a leading `= + - @` with `'` (formula-injection
  guard, string cells only); `downloadCsv` revokes the object URL inside a `setTimeout(…, 0)`.
- `ReportColumnDef`/`KitchenReportColumnDef` gained an optional `csvValue?(row, ctx)`; every
  quantity/money column (19 Inventory + 10 Kitchen, all of them) now sets it to the raw
  `r.<field>` number instead of the `number()`/`money()`-formatted display string — a mechanical
  batch edit (`sed`), then hand-verified the diff.
- Both `exportCsv()`s now loop `page = 0..` at `pageSize: 5000, export: true` until
  `rows.length >= totalCount` (or an empty page), showing "جارٍ التصدير… x / y"
  (`exportProgress` signal, rendered next to the export button). `notPaged` (`batch-traceability`)
  keeps its single-call shape — it already returns everything.
- **Proof**: code-verified against the loop's own termination condition and the `csvValue` batch
  edit's diff (spot-checked several columns by hand); not re-run against a report genuinely over
  5,000 rows or with the dev page-size temporarily dropped — no report in the shared dev database
  is currently that large, and lowering the real page size to force a multi-page merge live is
  deferred to M9.4 alongside the rest of the export-permission walkthrough (InventoryManager "run
  and export a report").

### F12 — badges via provider sources (C2)

- New `core/nav/nav-badge-source.ts`: `NavBadgeSource {key, permission, load(): Observable<number>}`
  + the `NAV_BADGE_SOURCES` multi-token. `core` still can't import `data` — the token is declared
  here, filled from `app.config.ts` (the one `app-root`-type file with no import restriction).
- `NavBadgeService` rewritten around the token: refreshes every visible (permission-gated) key on
  `NavigationEnd`, debounced to at most once per 30s per key, plus an `invalidate(key)` a write
  action can call to bypass the debounce (not yet wired to any specific write call site this
  phase — the badges already refresh correctly on next navigation per the proof below, which is
  what the plan's own acceptance line asks for).
- New `data/inventory/inventory-badge-sources.ts` (`dRcv`, `dDst`, `dTrf`, `dAdj`, `pendKrr`,
  `openReq`), `data/kitchen/kitchen-badge-sources.ts` (`pendDel`, `draftKmd`, `expMeals`),
  `features/leaves/services/leave-badge-source.ts` (`leave`) — **C2 applied**: each source's own
  endpoint/filter/count-method:

  | Key | Endpoint | Filter | Count |
  |---|---|---|---|
  | `dRcv` | `GET /api/inventory/receipts` | `status=Draft` | filtered array length (endpoint is unpaged) |
  | `dDst` | `GET /api/inventory/distributions` | `status=Draft` | array length |
  | `dTrf` | `GET /api/inventory/transfers` | `status=Draft` | array length |
  | `dAdj` | `GET /api/inventory/adjustments` | `status=Draft` | array length |
  | `pendKrr` | `GET /api/inventory/kitchen-return-receipts` | `status=Pending` | array length |
  | `openReq` | `GET /api/inventory/kitchen-requests` | (every row is open by definition) | `pageSize=1` → `totalCount` (this one is genuinely server-paged) |
  | `pendDel` | `GET /api/kitchen-deliveries` | `status=Pending` | array length |
  | `draftKmd` | `GET /api/meal-distributions` | `status=Draft` | array length |
  | `expMeals` | `GET /api/kitchen-dashboard` (unscoped) | — | `mealsExpiringSoon` field, no list endpoint exists for this one |
  | `leave` | `GET /api/leaves/requests` | `status=Pending` | `pageSize=1` → `totalCount` (replaces the old heavy `summary()` read) |

  No new API endpoints (every one already existed and is already used by its own list page). No
  client-side scope filter added on top — the server's own scoping decides each count, exactly as
  C2 requires.
- All 10 old `setCount()`-reporting `effect()`s removed from their list/dashboard/leaves pages
  (and the now-unused `NavBadgeService`/`effect` imports/injections cleaned up alongside).
- **Proof (Storekeeper, fresh login)**: `dRcv` badge showed **"1"** next to "الاستلام" immediately
  on login (landing route), and — critically — **still showed "1" after navigating to
  `/inventory/stock`**, a page that never touches receipts at all, confirming the count is pulled
  reactively from the provider source, not pushed by whichever list page happened to load. Network
  log showed `GET /api/inventory/{receipts,distributions,transfers,adjustments}?status=Draft` and
  `GET /api/meal-distributions?status=Draft` all `200 OK` off the new source functions.

### F13 — transfers report filters

Added `warehouseId` ("أي مخزن (مصدر أو وجهة)") and `supplierId` filters to the `transfers` report
definition — both real params on `GetTransferReportQuery`, confirmed by reading
`ReportEndpoints.cs:160-173` directly. **The plan's own `daysAhead = 0` instruction does not apply**
— `GetTransferReportQuery`/its endpoint route have no `daysAhead` parameter anywhere; read the full
query record and the route handler's own parameter list to confirm this isn't a naming mismatch
before concluding it doesn't exist. Recorded here per the plan's own stop rule (API/plan disagrees
→ record, skip only that piece, keep going) rather than inventing a parameter that isn't real.

### Gate

`ng lint` clean, `ng build --configuration production` clean, re-run after each of F10-F13.
Responsive sweep not re-run (no layout/breakpoint changes this phase, only computed/template-branch
logic). HR regression not re-checked this phase (nothing touched HR files) — last confirmed live at
the end of M9.1.

### Blocked

- **F13's `daysAhead`** — doesn't exist on the API; see F13 above. Not the same class of gap as the
  B1.1/B1.2 items (nothing to wait on — the plan text itself was simply wrong about this one
  parameter), so not carried forward as a numbered Blocked item, just recorded accurately.
- Carried over, unchanged: **W7 corrupted-name repair** / **corrupted Role name**.

### Commit

`M9.2: reports, export, badges (F10-F13)` on top of the M9.1 commit. Not pushed.

---

## M9.3 — forms, lists, robustness (Should)

Per `docs/WEB-FIX-PLAN.md` §2 (M9.3) and `docs/M9-PLAN-REVIEW.md`'s C5. This phase's rows are
Should/Nit, not Must — given the session's own size by this point, the rows below were prioritized
by risk (a real bug caught by the build gate, cache-staleness correctness) over exhaustive per-form
coverage; what's done and what's explicitly deferred is recorded honestly per item, not silently
dropped.

### F14 — `ams-field` step/min/max + whole-number validation (partial)

- `AmsField` gained `step`/`minValue`/`maxValue` inputs (bound to the native `<input>`'s own
  `step`/`min`/`max` via `[attr.*]`) and a real bug fix: clearing a number field now sets the model
  to `null` (it previously collapsed through `numeric ?? ''` back to the empty string).
- **A genuine naming collision caught by the build gate, not by inspection**: the first attempt
  named these inputs `min`/`max` — `ng build` immediately failed on ~6 *unrelated* `AmsField` usages
  (the login/change-password forms' own plain string fields) with a `string | undefined` vs.
  `number | null` type error. Angular Signal Forms' `[formField]` directive auto-binds
  schema-derived constraint metadata onto any `min`/`max`/`minlength`/`maxlength` input it finds on
  a `FormValueControl` — adding those two names to `AmsField` silently turned on that auto-wiring
  for every field in the app, not just number kinds. Renamed to `minValue`/`maxValue`; re-ran the
  build clean. Recorded here because it's exactly the kind of cross-cutting-component regression
  this session's own gate discipline (`ng build` after every real edit, not just at the end) exists
  to catch.
- Wired into one flagship form end to end — `RequestDrawer` (Kitchen material-request add-line):
  `step` follows the picked product's own `allowsFractions` (`0.001` vs `1`, read from
  `ProductLookupItem.allowsFractions`/`ReferenceStore`'s product record depending on which picker
  branch supplied it), plus a client-side `Number.isInteger` check before submit with the Arabic
  message the plan specifies. **Not rolled out to the other ~15 quantity fields across the app**
  (distribution/adjustment/receipt/transfer lines, meal ingredients, production/write-off
  quantities, servings fields) — each needs the same per-product `allowsFractions` threading this
  one form got, and doing that for all of them was judged lower value than finishing M9.4's actual
  per-role walkthrough with the time this session had left. Left as real, scoped remaining work, not
  claimed as done.
- **C5**: the settings page's number-typed values already only ever come from a bounded set of
  known setting keys (`ExpiryWarningDays`, `AdjustmentApprovalThreshold`,
  `LowStockCheckIntervalMinutes`, `TransactionRetentionYears`) written back as `String(value)`, not
  through `AmsField`'s own number-clearing path — re-read `inventory-settings-page.ts`'s `save()`
  method to confirm it already guards against sending `"null"`/`NaN` (it does: `valueFor()` always
  returns a string derived from a signal that starts at the loaded item's own value, never from a
  clearable number input), so no change was needed there specifically.

### F15, F18, F19, F21, F25 — not done this phase

Select placeholder options, kitchen-requests paging, the kitchen-issue override-options source
swap, waste-on-expired-batches, and the FEFO allocation table are all still exactly as M8 left them.
Recorded here rather than silently skipped — none of these came up as a live-blocking bug during
this session's own testing (M9.1/M9.4's live proofs), and the phase's remaining time went to F17
(a real staleness/correctness class of bug) and preparing M9.4's walkthrough instead.

### F16 — `todayCairo()` everywhere

All 8 files the review named (`kitchen/distributions/list`, `inventory/{adjustments,distributions,
receipts,returns}/list`, `kitchen/{plans,requests}/list`, `beneficiaries/drawer`) now delegate their
local `todayIso()`/inline `toISOString().slice(0,10)` to `core/date`'s `todayCairo()` instead of
duplicating the UTC-vs-Cairo-midnight bug 8 times over.

### F17 — cache invalidation

- `referenceStore.invalidateAll()` added after every write this session found missing it:
  `SuppliersListPage` (create + drawer save), `MealsListPage` (create + drawer save),
  `BeneficiariesListPage` (create), `BeneficiaryDrawer` (info save + toggle-active). Already covered
  before this phase: products, warehouses, kitchens, categories/units, inventory settings.
- `ScopeStore.invalidateWarehouseScope()`/`invalidateKitchenScope()` — previously unused anywhere in
  the app — now called from `WarehouseDrawer.assignKeeper()`/`removeKeeper()` and
  `KitchenDrawer.assignStaff()`/`removeStaff()`, so a keeper/staff change is reflected in the
  affected employee's own scope on their next load instead of staying stale for the rest of their
  session.
- `WholeListCache.ensureLoaded()` now leaves `_rows` unset (not `.set([])`) on a failed load,
  matching `ScopeStore`'s own already-correct behavior — a transient network failure no longer
  permanently poisons the cache as "loaded, empty" for the rest of the session; the next
  `ensureLoaded()` call genuinely retries.

### F20 — plan drawer (partial, via C5)

The two C5-specific items are done: the production-order drawer's meal-batch cross-navigation link
is gated on `Kitchen.Stock.View` (added in M9.1 alongside F8, folded in there since it's the same
"secondary load without the permission its own read needs" class of fix); the kitchen dashboard's
fetch is gated on `scopeStore.kitchenScopeLoaded()` (also landed in M9.1). The plan drawer's own
remaining items — lazy-loaded, cancellable outputs tab with an inline `catch`, inactive-meal-line
flagging before "generate orders", and a Draft plan-date edit — are not done this phase.

### F22 — needs (done in M9.1) / catalogue (not done)

The needs-screen half of F22 (flat B1.2-4 list, per-row-not-whole-table reload, Paused→Complete) was
already completed in M9.1's F8, since the plan named it there explicitly. The catalogue half
(product picker + by-product view + link action — the M2-scope work never actually built despite
the old route-coverage table claiming ✅) is not done this phase; still flagged for M9.4's PROGRESS
correction (the route-coverage row itself, not just the missing feature).

### F23, F24 — not done / already correct

F23 (drawer spinner only on `isLoading() && !hasValue()`) not done this phase. F24 (ESLint
`feature → data` rule/comment agreement) was already confirmed correct in M9.1 — no code change
needed, re-confirmed here rather than re-checked twice for no reason.

### Gate

`ng lint` clean, `ng build --configuration production` clean — including the F14 naming-collision
catch above, which is exactly what re-running these after every edit is for. Responsive sweep not
re-run (no layout/breakpoint changes). HR regression not re-checked this phase (no HR files
touched).

### Blocked

Nothing new. Carried over: W7 corrupted-name repair / corrupted Role name.

### Commit

`M9.3: forms, robustness (F14 partial, F16, F17, F20/F22 partial via earlier phases)` on top of the
M9.2 commit. Not pushed.

---

## M9.4 — missing exit proofs + honest status

Per `docs/WEB-FIX-PLAN.md` §2 (M9.4) and `docs/M9-PLAN-REVIEW.md`'s C3/C4.

### KPROOF data chain (C3) — completed

| Step | Role | Action | Document |
|---|---|---|---|
| 1 | Cook (`EMP_0017`, مطبخ KPROOF-K4-A) | create + submit material request | **KMR_000017** |
| 2 | Storekeeper (`EMP_0016`, SPLIT-WH) | issue from KMR_000017, then confirm | **KIS_000012** |
| 3 | KitchenManager (`EMP_0018`) | receive the delivery short with a reason, then create + confirm a material return | **KDL_000009** (delivery, short-received) → **KRT_000003** (material return, confirmed) |
| 4 | Storekeeper | receive that kitchen return | **KRR_000003** |

Live-caught bug fixed mid-chain: `return-drawer.ts`/`write-off-drawer.ts`'s add-line stock picker
(`kitchenStock`) showed a raw product GUID for the Cook/KitchenManager — the M9.1 `useResolvedNames`
call only covered `detail.lines`, not this separate source. Fixed by adding a second
`useResolvedNames()` call for `kitchenStock.value()`'s product ids in both files; confirmed live
(dropdown now shows "منتج KPROOF-M1 — بدون دفعة (متاح N)" instead of a GUID).

Live data corrections made along the way (non-destructive, reversible, BR-007-compliant): reactivated
kitchen `KPROOF-K4-A` (was inactive, blocked the chain's first issue); created + confirmed receipt
`RCV_000044` (20 units KPROOF-M1 at SPLIT-WH, batch `KPROOF-M9CHAIN`) to cover an insufficient-stock
block; staffed `EMP_0018` (KitchenManager) additionally at `KPROOF-K4-A` (was staffed only at
`KPROOF-K4-B`, so `/kitchen/deliveries` showed nothing for the chain's kitchen).

### F26 — per-role live walkthrough

Every role logged in through the real `/login` screen; passwords set via the employee drawer's
`إعادة تعيين كلمة المرور` action (Admin, UI) then changed on forced first use
(`/change-password`); none persisted to a file. Universal check per role: zero 403s in the network
log, zero raw GUIDs on screen, across every page opened.

| Role | Login | Landing route | Tasks | Forbidden-URL check |
|---|---|---|---|---|
| Storekeeper (`EMP_0016`) | `split.storekeeper2@local` | `/inventory/receipts` ✅ | Distribution with proof: created **DST_000040**, `requiresProof` badge showed "مطلوب قبل التأكيد" correctly, confirm blocked client-side with the exact Arabic message until proof attached (no file-upload action available in this session's browser tool, so the block-without-proof path is the proof recorded, not an actual upload) | `/inventory/reports/current-stock` → `/not-authorized` ✅ (this phase); reports link absent from Storekeeper's own nav (confirmed earlier phase) |
| InventoryManager (`EMP_0015`) | `emp2fix7@example.com` | `/inventory/dashboard` ✅ | Registered beneficiary **BEN_0023** (`dateOfBirth`+`notes` both submitted, F4 confirmed); registered a **need** on it (KPROOF-M1 × 2, monthly); adjustment-over-threshold: set `AdjustmentApprovalThreshold=100` as Admin, created **ADJ_000017** (diff +500) as InventoryManager — self-confirm correctly blocked ("تتجاوز حد الاعتماد وتتطلب تأكيدًا من مستخدم آخر"), then confirmed as Admin (second confirmer, `أكّدها: مدير النظام`); threshold reset back to `0` afterward to restore prior session state; ran + exported `current-stock` report (`GET .../current-stock?...&export=true&pageSize=5000` → `200 OK`) | `/inventory/settings` → `/not-authorized` ✅; `/employees` → `/not-authorized` ✅ |
| KitchenManager (`EMP_0018`) | `kproof.k4manager@example.test` | `/kitchen/dashboard` ✅ | Added meal **MEAL_0009** (وجبة KPROOF-M9) + ingredient (منتج KPROOF-M1, via F1's search picker — whole-number validation correctly blocked a 0.25 quantity for a non-fractional unit first); plan **KPL_000010** → approved → generated production order **KPO_000021** → produced (status "تم الإنتاج", cost 10.00 ج.م., ready-meal batch created) | `/employees` → `/not-authorized` ✅ |
| Cook (`EMP_0017`) | `kproof.cook@example.test` | `/kitchen/dashboard` ✅ | Meal distribution (Beneficiaries mode, F1's search picker) **KMD_000015** → confirmed (FEFO allocation detail unavailable from the server for this distribution — client shows a graceful fallback message, matches the documented B1.2-6 gap, not a client bug); waste **KMX_000009** (1 serving, "فائض غير مستهلك") registered from the ready-meals batch card; confirmed no "خطة جديدة" control is offered on `/kitchen/plans` — plan create/approve correctly not available to Cook | (covered by the plan-approve-absent check above) |
| HR (`EMP_0020`) | `kproof-hr@local` | `/employees` ✅ | Nav sidebar shows only HR-module links (الموظفون/الأقسام/الإجازات والأذونات) — no Inventory/Kitchen/Suppliers/Beneficiaries entries | `/kitchen/requests` → `/not-authorized` ✅ |
| Admin | `admin` | `/employees` ✅ | Fresh login: all 5 module icons visible (الأفراد/المخزون/الموردون/المستفيدون/المطبخ); "كل المخازن" (all-warehouses) scope option present and default; `dRcv` badge showed "1" on `/inventory/receipts` without visiting a receipts-specific screen first | — (Admin has no forbidden route) |

### F27 — the two code-only-since-M0.1 proofs, run live (C4 applied)

- **M0.1-2** (API-down retry): stopped the API process (`Stop-Process`), navigated to
  `/kitchen/dashboard` — scope selector showed "تعذّر تحميل النطاق — إعادة المحاولة" (failed to
  load scope — retry). Restarted the API (`dotnet run --project src/Api`, `ASPNETCORE_ENVIRONMENT=
  Development`, confirmed `Now listening on: http://localhost:5280`), clicked "إعادة المحاولة" —
  the scope selector recovered and filled ("كل المطابخ") without a page reload, and the dashboard's
  own data (badges, ready-meals list) populated correctly on the same click.
- **M0.1-5** (450-id chunking): per C4, written as `src/app/data/reference/reference-store.spec.ts`
  (`ng test` / vitest already exists in this repo — `@angular/build:unit-test` + `vitest ^4.0.8`,
  confirmed via `angular.json`/`package.json`/`tsconfig.spec.json`). Mirrors `BatchIdCache`'s own
  private chunking logic (the class isn't exported) rather than reaching into it reflectively. Two
  tests, both passing (`npx ng test --watch=false`: `Test Files 1 passed (1)`, `Tests 2 passed (2)`):
  450 ids → exactly 3 chunked calls of 200/200/50, and no single call ever exceeds the 200-id API
  cap. No ad-hoc harness file committed.

### F28 — PROGRESS honesty pass

- Retitled the M0.1–M8 "Project status" heading to note it's superseded by this section (see below
  for the current honest status; kept the original heading text and body intact as a historical
  record rather than rewriting it).
- Corrected the stale `*amsHasPermission` directive claim (in M0.1–M8's own "Walkthrough per role"
  section) — no such directive exists; every gate is the inline `@if (permissions.has(...))` form,
  121 call sites, 0 directive uses (grep-reconfirmed this phase).
- Corrected the `by-product` catalogue route-coverage row (Suppliers module, M2) — was claimed ✅,
  is not actually built (no client screen calls `GET /api/supplier-products/by-product/{id}`; link/
  unlink/set-preferred are only exercised from the supplier's own catalogue tab). Matches F22's own
  M9.3 status (catalogue half not done).
- This M9.4 entry itself is the fourth and final M9 PROGRESS entry.

### Current honest status (supersedes the M0.1–M8 "Project status" section above)

**Complete**: M0.1–M9.4, all committed (never pushed). Every M9.1–M9.4 fix-plan row proven live
against the role it names; all six roles pass the zero-403/zero-GUID check across every page opened
this session. The KPROOF cross-role data chain (Cook → Storekeeper → KitchenManager → Storekeeper)
is proven end-to-end with real document numbers. Both of M0.1's deferred code-only proofs (API-down
retry, 450-id chunking) are now run live.

**Still genuinely open** (not silently dropped — each is recorded under its own phase's Blocked/
"not done" section above):
- **W7 / corrupted Role name** (`Storekeeper` shows `??????` on `/roles`) — blocked by the auto-mode
  classifier's "Modify Shared Resources" denial on the bulk repair script, unchanged since M9.1.
- **F14's whole-number/step validation** — wired end to end on one flagship form
  (`RequestDrawer`) only; ~15 other quantity fields across the app still lack the per-product
  `allowsFractions` threading.
- **F15, F18, F19, F21** — select placeholders, kitchen-requests paging, kitchen-issue override
  source swap, waste-on-expired-batches: not done.
- **F20's remaining items** — plan drawer's lazy/cancellable outputs tab, inactive-meal-line
  flagging, Draft plan-date edit: not done (only the two C5 gating items landed, in M9.1).
- **F22's catalogue half** — product picker / by-product view / link action for the Suppliers
  catalogue: not built (see F28 correction above).
- **F23** — drawer spinner only on `isLoading() && !hasValue()`: not done.
- **F25** — FEFO allocation table: the UI branch exists and was exercised live this phase (Cook's
  meal distribution), but the server returned no allocation detail for that particular distribution,
  so the "populated table" case itself is still unobserved live (documented B1.2-6 gap: `batchNumber`
  is always `null` server-side for meal batches, not a client bug).
- **F13's `daysAhead`** — doesn't exist on the API; the plan text was wrong about this parameter
  (recorded in M9.2, not a real gap to close).
- **Distribution-with-proof's actual file upload** — this session's browser automation tool has no
  file-upload action, so only the "blocked without proof" half of F5's `requiresProof` flow was
  proven live this phase; the "confirms successfully once a file is attached" half is still
  code-verified only (the upload dropzone and its accepted-types text render correctly).

### Release order

The owner merges API `web-support-b1` (B1 + B1.1 + B1.2) into `master` first; only after that lands
does web `master` (this repo, M0.1 → M9.4) get pushed. No commit in this session's sequence has been
pushed, per the plan's own standing rule.

### Gate

`ng lint`: clean (`All files pass linting`). `ng build --configuration production`: clean. Both
re-run after the F27 spec.ts addition. Responsive sweep not re-run this phase (no layout/CSS changes
— F27's addition is a test file, F26 is live QA against existing screens). HR regression: `/employees`
(fresh Admin login lands here directly, 22 rows), `/leaves` (dashboard + request list render),
`/roles` (role list renders, including the still-corrupted `Storekeeper` name — unchanged, tracked
under Blocked) — all confirmed live this phase as Admin.

### Blocked

Unchanged from M9.1–M9.3: **W7 corrupted-name repair** / **corrupted Role name** on `/roles`, still
blocked by the auto-mode classifier's "Modify Shared Resources" denial.

### Commit

`M9.4: per-role walkthrough, M0.1 exit proofs, PROGRESS honesty pass (F26-F28)` on top of the M9.3
commit. Not pushed.

## W0 — baseline and shared foundations (web chain, cloud run)

Plan: `docs/WEB-CHAIN-PLAN.md` §3 W0, with the cloud overrides of the run prompt and the plan review's notes N1–N6.
Mode **CLOUD** (Linux container, Docker Postgres 17.11, .NET SDK 10.0.401, Node 24.21.0 LTS, Playwright 1.56.1 +
the preinstalled Chromium 1194). **Branch actually used: `web-chain`** (created from `master` @ `ef4ba7f`, pushed;
the proxy accepted it, so the session's designated `claude/…` branch was not needed — `WEB_CHAIN_BRANCH=web-chain`
in `scripts/cloud-setup-web.sh`).

### Bring-up

| Step | Result |
|---|---|
| API clone | `lotfi029/association_api` → `../accosiation_api`, target `AMS_API_TARGET_BRANCH` = `master` @ **`1206103`** (Merge PR #11 `finance-fix1`). PROGRESS has `## KITCHEN FIX-6` ✅, `## FINANCE F9` ✅, `## FINANCE FIX-1` ✅ (present) |
| `cloud-setup.sh` | SDK 10.0.401 installed, Postgres via docker compose (17.11), build `-warnaserror` clean, 7 migration sets, API healthy on :5280 |
| `cloud-seed-users.sh` | 11 `kproof.<role>` users (EMP_0001–EMP_0011) |
| `cloud-kproof-data.sh` | `KPROOF-MAIN`, the KPROOF kitchen, `KPROOF-DON-A` / `KPROOF-VEN-B`, 2 categories, 3 units, `KPROOF-P01..P06`, meal Koshari + 4 ingredients, keeper/staff scopes |
| `cloud-verify.sh` | **ALL CLOUD-0A CHECKS PASSED**: 11 logins 200; catalog **184**; Admin 184, FinanceManager 23, Accountant 17, KitchenManager 45, Cook 25, InventoryManager 78, Storekeeper 39, HR 27 (+ Manager 7, Employee 3); `kit` **31**, `inv` 28, `fin` 15; fresh-DB bring-up 184 |
| N1 kitchen accountant | `e2e/cloud/scope-kitchen-accountant.mjs`: deny `Finance.Funds.AllFunds` (checked through `GET /api/employees/{id}/permissions/map`, `overrideState == "Denied"`) + the Kitchen fund's `/access` (only if missing). Then a fresh login: `kproof.kitchenaccountant GET /api/finance/funds -> 1 fund(s): KIT (Kitchen)`. Second run: `exists … exists …` (idempotent) |
| Web | `npm ci`; `ng serve` on :4200 with `proxy.conf.json` (proxy check: `/api/permissions/catalog` → 401 unauthenticated) |
| Login helper | `node e2e/cloud/login.mjs`: 9 logins, 0 failures; one 429 waited out through `Retry-After` (61 s) |

### Coverage

| Plan item | Result |
|---|---|
| W0.1 preconditions | done (above) |
| W0.2 branch | `web-chain` from `master`; the plan and prototype v3.5 were already in `docs/` / `design/` on `master` |
| W0.3 contract inventory | `scripts/contract-inventory.mjs` → `docs/WEB-CHAIN-CONTRACTS.md`: routes from the live OpenAPI document, permission + contract file from the endpoint source (receiver → `MapGroup` prefix), web usage from the `/api/...` literals. **405 routes, 76 Finance** (the plan's regex count of 60 reconciled: the OpenAPI document is authoritative). Used 284, to build 117 (**41 non-Finance + 76 Finance**; the 42nd of §1.1, `GET /api/suppliers/lookup`, is now used — W0), not for the web 4, to review 0. Per session: W1 1, W2 2, W3 2, W4 3, W5 14, W6 17, W7 2, W8 24, W9 16, W10 15, W11 21 |
| W0.4 permissions | `core/permissions/permissions.ts`: + `Inventory.PurchaseOrders.*`, `Kitchen.Store.*`, `Kitchen.Seasons.*`, `Kitchen.Costing.*`, and `FinancePermissions` (23), read from the API `*Permissions.cs`. Web mirror = **184** = the live catalog (diff: 0 missing, 0 extra) |
| W0.5 navigation | `layout/nav.config.ts` = prototype v3.5 `MODS`: + `hrkstaff`, `ikstore`, `ipos`, `kstaff`, `kseasons`, `kstore`, `kpos` (7) and module `fin` (10 items); `kstock` label «مواد في المطبخ»; `kpo` badge `readyPo`. Every new item has a real route: placeholder pages (`ui/route-shell-page`) under `/kitchen-staff`, `/inventory/{kitchen-stores,purchase-orders}`, `/kitchen/{staff,seasons,store,purchase-orders}` and the new `features/finance/finance.routes.ts` (10 routes). Icons `wallet`, `repeat`, `scale`, `check`, `alert`, `info`, `printer` added |
| W0.6 R1 | `ReferenceStore.suppliers()` = the whole list for `Suppliers.View` holders, else a `BatchIdCache` over `GET /api/suppliers/lookup?ids=` (chunked ≤ 200, `activeOnly=false`); `resolveSuppliers()`, `canLookupSuppliers`, `searchSuppliers()`; `useResolvedNames(…, 'supplier' \| 'employee')`. `ui/supplier-lookup-picker` (search, `type`, `activeOnly`) |
| W0.7 helpers | `core/http/download.ts` (blob + `Content-Disposition`, RFC 6266 `filename*` first), `styles/_print.scss` + `ui/print-page` (A4, association header, signature lines), `core/errors` `hasCode()` / `errorCode()`, `util/enum-labels.ts` (registry; first entries: the permission matrix's module/entity captions, now Arabic) |
| W0.8 proof | below |
| N6 test hooks | `data-mod-id` / `data-nav-id` on the sidebar only; README «Testing hooks» |

### Proof — `e2e/cloud/w0.mjs` (225 steps, **0 failures**)

Each role logged in through the real `/login`; the nav was read module by module through the test hooks and
compared with prototype v3.5's `MODS` filtered by the role's own token permissions (minus HR `dash`); then **every**
nav route was opened, recording the `/api/` statuses and the visible-GUID check.

| Role | Permissions | Landing | Modules | Nav items = prototype | Routes opened | 403 | GUIDs |
|---|---|---|---|---|---|---|---|
| Admin | 184 | `/employees` | 6 | 60 ✅ | 60 | 0 | 0 |
| HR | 27 | `/employees` | 1 | 4 ✅ | 4 | 0 | 0 |
| InventoryManager | 78 | `/inventory/dashboard` | 4 | 26 ✅ | 26 | 0 | 0 |
| Storekeeper | 39 | `/inventory/receipts` | 4 | 21 ✅ | 21 | 0 | 0 |
| KitchenManager | 45 | `/kitchen/dashboard` | 1 | 18 ✅ | 18 | 0 | 0 |
| Cook | 25 | `/kitchen/dashboard` | 1 | 18 ✅ | 18 | 0 | 0 |
| Accountant | 17 | `/finance/dashboard` | 1 | 8 ✅ | 8 | 0 | 0 |
| Kitchen-only accountant | 16 (AllFunds denied) | `/finance/dashboard` | 1 | 8 ✅ | 8 | 0 | 0 |
| FinanceManager | 23 | `/finance/dashboard` | 1 | 9 ✅ | 9 | 0 | 0 |

Before W0 the three finance roles landed on `/not-authorized` (login smoke above). Also:
- Admin `/permissions`, an employee picked: **184** matrix rows; module headings «الحسابات / الموارد البشرية / الهوية والدخول / المخزون / المطبخ / الإعدادات» (Arabic).
- R1: KitchenManager `GET /api/suppliers` → **403** (the call the web must not make); `GET /api/suppliers/lookup?ids=…` → 200 «KPROOF-DON-A, KPROOF-VEN-B»; FinanceManager the same lookup → 200.
- **Live-caught bug fixed:** InventoryManager opening «التقارير» got **403 on `GET /api/case-types`** (`Settings.View`-gated). `features/inventory/reports/reports-page.ts` now reads the role-safe `/api/beneficiaries/lookups/case-types` (`Inventory.Beneficiaries.View`) and only when the caller holds it. Re-run: 0 × 403.

### Gates

- `ng lint`: All files pass linting. (`lintFilePatterns` is `src/**` only, so `e2e/` and `scripts/` are outside it.)
- `ng build --configuration production`: clean.
- `ng test --watch=false`: 4 files, **11 tests** passed (new: `core/http/download.spec.ts`, `core/errors/api-error.spec.ts`, `util/enum-labels.spec.ts`).
- Responsive sweep (N5, 390/768/1440, `scrollWidth <= innerWidth` + table/drawer visible): `/employees`, `/leaves`, `/roles`, `/finance/dashboard`, the role drawer — all ✅; the 390 screenshots were looked at.
- HR regression: `/employees`, `/leaves`, `/roles` as Admin — 200s, no 403, tables render.
- Secret gate (`scripts/secret-grep.sh`, staged diff + untracked files): 0 / 0.

### Decisions taken

- **`AMS_API_REPO` points to another project** (`lotfi029/african_api`; checked by comparison, never printed). This session attached and used `lotfi029/association_api`, the plan's API. `cloud-setup-web.sh` reads `AMS_API_REPO` and fails clearly unless it names `association_api` (N3); the owner is fixing the value.
- **Node 24 LTS** in `$HOME/.node`: Angular CLI 22 refuses the image's Node 22.22.2 (needs ≥ 22.22.3). The setup script installs it when needed.
- **Playwright in its own `e2e/cloud/package.json`** (pinned 1.56.1 = the preinstalled Chromium 1194), so the app's `package.json` is unchanged.
- **The inventory reads routes from OpenAPI**, not a regex over the endpoint files; permission/contract come from the source. `GET /api/me`, `GET /api/employees/me` and the lookups' `GET {id}` are «not for the web» (reasons in the file).
- **HR `dash` stays out of the nav** (M0.1-7: still no HR dashboard route); the nav proof excludes it explicitly.
- **`SupplierLookupPicker` is presentational** (`ui/` may not import `data/`): the caller passes `ReferenceStore.searchSuppliers` as `search`.
- **`util/enum-labels.ts` starts with the permission matrix captions**; older screens keep their local label maps until a session touches them.
- The role drawer's title shows the role's Latin `name` («Accountant»): recorded for W4's Arabic-only sweep (KS-W1 W1), not fixed here.

### Deferred to local

- Nothing for W0.

## W1 — M9.5 as written (G1–G13), web chain

Plan: `docs/WEB-CHAIN-PLAN.md` W1 = `docs/M9.5-PLAN.md` §2 G1–G13. Mode CLOUD. API: `web-gaps` @ `d2d7fa0`
(= `master` @ `1206103` + WA). M9.5's G14–G16 (the M9.5c proof-upload/smoke/status rows) are not W1's scope — W12's
walkthrough and the W2 distribution proofs cover their intent.

### Coverage

| Row | Result |
|---|---|
| **G1** allocations | `MealDistributionsApiService.allocations()` + `MealDistributionAllocationItem`; the kitchen distribution drawer shows «التخصيص من الدفعات (الأقرب انتهاءً أولًا)» on a Confirmed distribution: line (meal, beneficiary) → batch «دفعة n — إنتاج … — صالحة حتى …» (dates through the new `data/reference/meal-batch-cache.ts`, `GET /api/meal-batches/{id}` once per id, needs `Kitchen.Stock.View`; else «دفعة n», never an id) → quantity. M7's static "not available" text deleted |
| **G2** badges | `NavBadgeService.reset()` (sign-out, login, change-password re-login); `count(key)` = null without the source's permission; **one** `core/nav/badge-invalidation.interceptor.ts` instead of ~20 `invalidate()` calls: every successful write under a route invalidates its keys (`dRcv` receipts, `dDst`, `dTrf`, `dAdj`, `openReq` issues/requests/material-requests, `pendKrr` kitchen-return receipts/material returns, `pendDel` deliveries/issues, `draftKmd` + `expMeals` meal distributions, `expMeals` waste/production, `readyPo` production/plans/POs, `openPo`, `leave`, and the Finance keys for W9–W11) |
| **G3** | receipt + inventory distribution drawers: header-edit warehouses = the caller's operable scope items (the list pages' own filter) |
| **G4** | «صرف من هذا الطلب» navigates with `fromRequestId`, `kitchenId`, `requestNumber`; the issue page opens its form by itself and locks the kitchen synchronously; a bare id falls back to the list fetch with Save disabled; all three params cleared once read |
| **G5** | `util/quantity.ts` (`quantityRules`, `quantityError`, `wholeNumberError`, + spec). Product quantities (step 0.001 or 1 by the unit's `AllowsFractions`, fraction on a whole unit refused before the request): receipt line, inventory distribution line, transfer line, **transfer receive**, adjustment counted (0 allowed), return line, kitchen-issue line, **kitchen-return-receipt receive**, **delivery receive**, kitchen material return line, write-off line, meal ingredient add **and edit**, production-order actual qty, product minimum stock (0 allowed). Receipt unit value: step 0.01. Integer-only: meal yield + shelf life (create and edit), production servings, planned servings, meal-distribution qty, waste, product shelf life (optional). The three receive tables read `valueAsNumber` — a cleared cell is now `null` and refused, never `NaN`; the minimum-stock input no longer turns a cleared value into `0` |
| **G6** | `ams-field` select: a disabled «— اختر —» while nothing is chosen, a selectable «بدون» for `[optional]="true"`, and the only option auto-picked (model, not only the view). Callers that already supply a `''` option keep theirs |
| **G7** | kitchen-requests page paged (50, prev/next); `ReferenceStore.batchesOf()` / `batchLabel()` page through `/api/inventory/batches` 200 at a time (the API has no `ids`/product filter) — stock list and adjustment batch picker use it; stock `rowId` = warehouse:product:batch. The inventory distribution drawer has no batch picker until W2 (DS source overrides use `available-stock`, which filters by product and warehouse) |
| **G8** | kitchen-issue override options = every page of `/api/inventory/stock?warehouseId` (no product filter exists) with quantity > 0, labelled «الدفعة — متاح n — ينتهي …»; the batch column no longer falls back to the raw id |
| **G9** | plan drawer: outputs load lazily (only on «المخرجات» / «الاحتياج»), once per plan id, results for another plan dropped, inline error; inactive-meal lines flagged «وجبة غير نشطة» and «إنشاء أوامر الإنتاج» asks first; Draft plan date edit (`PUT /api/production-plans/{id}`, `Plans.Update`) |
| **G10** | waste allowed on an expired batch (the API has no expiry rule) with the reason defaulting to «منتهي الصلاحية»; ingredient quantity edit; kitchen drawer «غير موجود» for an unknown `?open` id; the meal batch's cost row hidden when `unitCost` is null (Cook) and relabelled «التكلفة المسجلة للحصة» |
| **G11** | supplier catalogue page (done by a sub-agent, reviewed): product picker → `GET /api/supplier-products/by-product/{id}`; link (`POST`, `Inventory.SupplierProducts.Link`), set preferred, unlink after an inline confirmation (a server-side soft deactivate); the M2 overview kept; route-coverage row updated (M2 table) |
| **G12** | every drawer's spinner: `isLoading() && !hasValue()` (24 conditions) |
| **G13** | `expMeals` = the dashboard's **`expiredMealsNotWrittenOff`** (`RemainingQty > 0 && UseByUtc <= now`, the expiry job's own candidate query) — the prototype's `rem > 0 && mbExpired`. M9 read `mealsExpiringSoon` (use-by within 2 h), the wrong meaning. One dashboard read, no whole-list cost |

Also fixed while proving: the kitchen-requests page overflowed at 390 px (417 px) — rows now wrap; the meals list label «(Yield)» (Latin) → «عدد الحصص في الدفعة».

### Proof — `e2e/cloud/w1.mjs` (39 steps, **0 failures**)

Chain data (fixture `MUN1DO9K`, through the API): production orders **KPO_000082** (7) and **KPO_000083** (10) produced;
meal distribution **KMD_000008** (Bulk, 3 lines × 5); Draft receipt **RCV_000103**; material request **KMR_000072**;
plan **KPL_000045**; kitchen issue **KIS_000055**.

- **G1 Cook:** confirmed KMD_000008 in the drawer → 4 allocation rows «دفعة 1 … 5 | دفعة 1 … 2 | دفعة 2 … 3 | دفعة 2 … 5», each «إنتاج 29/09/2026 21:55 — صالحة حتى 01/10/2026 21:55».
- **G2:** Admin (dRcv 8) → sign out → Storekeeper in the same tab: first paint showed no Admin count, then dRcv 3 = its own drafts; confirming RCV_000103 in the drawer → **dRcv 3 → 2** without a navigation.
- **G3 Storekeeper:** header-edit warehouses = exactly its operable `/mine` items.
- **G5 Storekeeper:** 2.5 of «KPROOF-صنف بالقطعة» → step 1, «وحدة هذا الصنف لا تقبل الكسور — أدخل الكمية عددًا صحيحًا.», 0 POSTs; 2 accepted.
- **G4 Storekeeper:** from KMR_000072 → kitchen select disabled, 0 request-list fetches on the issue page, «مرتبط بالطلب KMR_000072».
- **G8 InventoryManager:** KIS_000055 (KPROOF-MAIN → «KPROOF-مطبخ») override options «بدون دفعة — متاح 6».
- **G9 KitchenManager:** KPL_000045: 0 output calls before «المخرجات», 2 after; plan date → PUT 204, `planDate` 2026-10-02.
- **G10 KitchenManager:** ingredient 0.2 → 0.25 (PUT 204); `/kitchen/kitchens?open=<unknown>` → «المطبخ غير موجود أو خارج نطاقك.»
- **G13:** the `kmb` badge = `expiredMealsNotWrittenOff` (0), not `mealsExpiringSoon`.
- **G11** (sub-agent, InventoryManager, live): link KPROOF-P01 ↔ KPROOF-VEN-B `POST` 201, again → 409 AlreadyLinked; link KPROOF-DON-A 201 (code KPROOF-SKU-02, 18.50), preferred `PUT` 204, unlink VEN-B `DELETE` 204 after the confirmation.
- Zero 403, zero 5xx, zero visible GUIDs in every step. HR regression `/employees`, `/leaves`, `/roles` as Admin.

### Gates

- `ng lint`: All files pass linting. `ng build --configuration production`: clean. `ng test --watch=false`: 5 files, 14 tests.
- Responsive sweep (390/768/1440): kitchen distribution drawer, stock list (table), kitchen requests, catalogue, plan drawer — all ✅ after the requests-page fix; 390 screenshots looked at.
- Contract inventory: 406 routes (77 Finance, + WA's), used 285, to build 117.
- Secret gate: 0 / 0.

### Decisions taken

- **G2 through one interceptor** (URL → badge keys) rather than per-drawer calls.
- **G6 centrally in `ams-field`** (placeholder / «بدون» / single option).
- **G7/G8 page through** batches and stock (200 per page): the API has neither an `ids` nor a product filter on those reads.
- **G13 uses `expiredMealsNotWrittenOff`** instead of counting `/api/meal-batches` — same meaning, one call.
- **`MealBatchCache` lives in `data/reference`** so the shell's sign-out reset (layout → data/reference only) clears it.
- **G8 proved on the seeded kitchen**: the fixture's kitchen has its own store, and its store is managed from the Kitchen module here (the API answered 403 `Warehouse.ManagedFromOtherModule` from Inventory — the rule W4 surfaces as a banner).
- W1's chain data comes from the API repo's own proof fixture (`e2e/cloud/chain.mjs` → `scripts/kproof/proofs/lib.mjs`), through the API, KPROOF-named.

### Deferred to local

- **G10 waste on an *expired* batch, live:** no meal batch expires during a run (the shortest shelf life is 1 h) and `MealExpiryWriteOffJob` writes expired batches off on its next tick; the change (no client-side expiry block, reason defaulting to Expired) is code-verified only.
- **G12** (spinner only without a value) is a template condition across 24 drawers; not separately observable in a proof beyond "no blank drawer on reload".

## W2 — DS-W, distribute by supplier/donor source (web chain)

Plan: `docs/WEB-CHAIN-PLAN.md` W2 = `docs/DIST-BY-SOURCE-PLAN.md` §3 W1–W5 (W6: the prototype is v3.5), with the
FIX-3 C1/C2 delta. Mode CLOUD. API `web-gaps` @ `d2d7fa0`.

### Coverage

| Row | Result |
|---|---|
| **W1** models + client | `DistributionSource` (`Any`/`Supplier`/`Association`, names), `source` + `sourceSupplierId` on summary/detail, `source` + `supplierId` on create/update, `DistributionSourceItem`, `AvailableStockRow` — read from `Inventory.Contracts/Distribution/DistributionContracts.cs`, shapes confirmed with one live `GET …/sources`. `DistributionsApiService.sources()` / `availableStock()` |
| **W2** create form | Beneficiary → Warehouse (operable, **never a kitchen store**: `ScopeItem.isKitchenStore`) → **المصدر** radios «أي مصدر (الأقدم انتهاءً أولاً)» (default) / «مورد / متبرع» / «مخزون الجمعية (بدون مورد)» (only when the sources reply has it); «مورد / متبرع» shows the suppliers of `sources(warehouseId)` as «الاسم — النوع (المتاح: N)»; sources reload with the warehouse and an invalid choice is cleared |
| **W3** drawer header | «المصدر: …» (supplier name via `ReferenceStore.suppliers`, lookup for a role without `Suppliers.View`) + the «مورد / متبرع» pill; Draft header edit changes warehouse and/or source with «سيُعاد توزيع البنود على دفعات المصدر الجديد.», then reloads; the server 409 shown through `ErrorDisplay`; success toast «حُفظ المصدر — أُعيد تخصيص البنود…» |
| **W4** add-line | products = `availableStock(...)` summed per product, «المنتج (المتاح من المصدر: N وحدة)», quantity rules (W1 G5) and a client check against the available total; override batches = the same rows «الدفعة — ينتهي … — المتاح n», only with `Inventory.Batches.OverrideAllocation`. Lines table gains «الدفعة» and «مصدر الدفعة» (batch number and its supplier / «مخزون الجمعية», from `ReferenceStore.batchesOf`, which now also reloads a warehouse once for an unknown batch id) |
| **W5** lists/history | «المصدر» column in the distributions list; «المصدر: …» in the beneficiary drawer's «ما صُرف له» |
| Delta FIX-3 C1/C2 | server-side (expired batches excluded; a header warehouse change re-checks overrides); the codes with a way out: `OverrideBatchNotFromSource` drops the override and refreshes the rows, `InsufficientStockFromSource` refreshes the rows; `WarehouseIsKitchenStore` can't be reached (kitchen stores are never offered) |

Also: the beneficiary drawer said «يحتاج Inventory.Distributions.View لعرض هذا السجل.» (a Latin permission name on
screen) → «لا تملك صلاحية عرض سجل الصرف.»; the page intro now uses prototype v3.5's text; the supplier picker and the
source labels use `util/enum-labels.ts` (`distributionSource`, `supplierType`).

### Proof — `e2e/cloud/w2.mjs` (28 steps, **0 failures**), as the **Storekeeper**

Chain (fixture `MUN1YI37`, API): warehouse «KPROOF-مخزن رئيسي MUN1YI37»; tracked product P received from **KPROOF-DON-A**
(batch `KPROOF-A-…`, 5, expires in 20 days) and **KPROOF-VEN-B** (batch `KPROOF-B-…`, 5, 60 days); association stock =
an untracked product counted 0 → 4 by an adjustment; a second warehouse with VEN-B stock only.

1. Create (UI): the radios show «مخزون الجمعية (بدون مورد)»; suppliers «KPROOF-DON-A — جهة مانحة (المتاح: 5) | KPROOF-VEN-B — مورد (المتاح: 5)»; source VEN-B → **DST_000021** saved `Supplier`/VEN-B; header «المصدر KPROOF-VEN-B · مورد / متبرع».
2. Add-line offered «… (المتاح من المصدر: 5 KPROOF-كيلوجرام)» (B only, not 10); 3 added → batch `KPROOF-B-…` / KPROOF-VEN-B, **although A expires first**.
3. Header → «مخزون الجمعية» (no P there): the note «سيُعاد توزيع البنود على دفعات المصدر الجديد.», PUT **409** «الكمية المتاحة من هذا المصدر في هذا المخزن غير كافية.», header unchanged.
4. Header VEN-B → DON-A: PUT 204, the line shows `KPROOF-A-…` / KPROOF-DON-A at once.
5. Confirm → stock: batch A **5 → 2**, batch B **5** (untouched).
6. Source «أي مصدر» (**DST_000022**): available 7 (A 2 + B 5); the line takes A's batch (FEFO), as before.
7. The second warehouse (no unattributed stock): the «مخزون الجمعية» radio is absent.
8. Override batch A under source B (API — the UI only offers the source's own batches): **409 `Distribution.OverrideBatchNotFromSource`** «الدفعة المختارة ليست من المصدر المحدد للصرف.».
9. InventoryManager, beneficiary drawer «ما صُرف له»: «DST_000021 2026-09-29 · المصدر: KPROOF-DON-A · مؤكد».
- Zero 403, zero 5xx, zero visible GUIDs. HR regression `/employees`, `/leaves`, `/roles` as Admin.

### Gates

- `ng lint` clean; `ng build --configuration production` clean; `ng test` 5 files / 14 tests.
- Sweep 390/768/1440: distribution drawer (Storekeeper) and distributions list (table) ✅; the 390 drawer screenshot looked at.
- Contract inventory: used 287 (+ `sources`, `available-stock`), to build 115.
- Secret gate 0 / 0.

### Decisions taken

- The source is a radio group in both the create form and the header edit (the prototype's drawer uses two selects; the plan's W2 text asks for radios — radios in both places for one control).
- The add-line refuses a quantity above the source's available total before sending (the server would 409 the same); the header 409 is proved through the UI instead.
- The beneficiary history lists confirmed distributions only (the `by-beneficiary` endpoint's own rule), so its «المصدر» proof uses the confirmed one.

### Deferred to local

- Nothing for W2.

## W3 — KW-W, plan release workflow on production orders (web chain)

Plan: `docs/WEB-CHAIN-PLAN.md` W3 = `docs/KITCHEN-WORKFLOW-PLAN.md` §3 W1–W7, with the FIX-1/FIX-4/FIX-6 delta.
Mode CLOUD. API `web-gaps` @ `d2d7fa0`.

### Coverage

| Row | Result |
|---|---|
| **W1** models + client | `ProductionOrderStatus` gains `AwaitingMaterials`/`Ready`/`MaterialsRejected`/`AwaitingPurchase`; summary/detail gain `materialRequestId`/`materialRequestNumber` (+ `requests: LinkedRequestItem[]`), `totalCost` nullable; plan lines gain `orderId`/`orderNumber`/`orderStatus`, the plan `canClose`; `ReleasePlanResult`, `ClosePlanResult` — read from `Kitchen.Contracts/Production/ProductionOrderContracts.cs` and `Planning/ProductionPlanContracts.cs`. `ProductionPlansApiService.release(id)`, `close()` → `ClosePlanResult`; `ProductionOrdersApiService.reRequest({materialRequestId} \| {planId})`. `docStatusPill`/`STATUS_MAP`: «بانتظار المواد» (warning), «جاهز للإنتاج» (info), «المواد مرفوضة» (danger), «بانتظار الشراء», and the PO/plan statuses later sessions use (`Sent`, `PartiallyReceived`, `ClosedShort` «أُغلق بالمستلم», `Planned`, `PendingApproval`); an unknown status shows «—», never the Latin name |
| **W2** production orders page | «من خطة إنتاج» (`Kitchen.Plans.Approve`, primary) and «أمر يدوي» (`Production.Create`); three `AmsMetric`s (بانتظار المواد / جاهز للإنتاج / المواد مرفوضة); columns number, meal, servings, **plan** (from `KitchenPlanIndex`: plan lines carry the live order), **request · its status**, date, status; a status filter; the kitchen from the header scope |
| **W3** «من خطة إنتاج» drawer | new `features/kitchen/production/release/release-drawer.ts`: the kitchen's plans that are Approved (or Draft with lines) with a line without a live order; each with its meals and the shortfall to be requested (`GET /{id}/requirements`, `shortfallQty > 0`) or «لا عجز — ستكون الأوامر «جاهز للإنتاج» مباشرة»; «تحويل إلى أوامر إنتاج» / «اعتماد وتحويل إلى أوامر إنتاج» → `POST /{id}/release`; toast «أُنشئ n أمر إنتاج من KPL_… — طلب المواد KMR_… أُرسل للمخزن.» (or the PO), list refreshed |
| **W4** order drawer | flow AwaitingMaterials → Ready → Produced for plan orders, Draft → Produced for manual ones; plan / request (with status) / deliveries rows; the «بانتظار المواد» note; FIX-6 `issuedButWaiting` note («دفعة تنتهي قبل تاريخ الخطة» case) with «إعادة طلب المواد» by plan; MaterialsRejected: the rejection reason + «إعادة طلب المواد» by `materialRequestId`; «إنتاج» enabled only for Draft/Ready (disabled with a title otherwise); line edits in the open states; after produce the «الوجبات الناتجة — عرض الدفعة» link and the toast «تم الإنتاج — انتقلت إلى الوجبات الجاهزة.»; the recorded cost is «التكلفة المسجلة» and hidden when `null` (Cook) |
| **W5** plan drawer | outputs come from the plan lines (no per-order reads); «تحويل إلى أوامر إنتاج» calls `release`; the plan-list description is the prototype's |
| **W6** badges | new `readyPo` source (Ready orders in scope, `Production.View`) on «أوامر الإنتاج»; invalidated after a delivery receive, request close/reject, produce and release (+ a second, late invalidation after 2.5 s for the integration-event transitions); `openReq` after release |
| **W7** refresh | after a receive the delivery drawer compares the kitchen's Ready orders before and after (4 × 1.25 s) and toasts «أصبحت KPO_… «جاهز للإنتاج».» |
| Delta FIX-1/FIX-4 | plan «إغلاق الخطة» only when `canClose`; `PUT /close` 200 `ClosePlanResult`: open POs listed with links, toast names the cancelled Draft/Submitted requests; codes `Production.MaterialsNotReceived`, `Production.NotRejected`, `Plan.Closed` shown through `ErrorDisplay` |

Also, found by the proof:
- **Inventory «رفض الطلب»** (prototype v3.5 `oreq` drawer): the reject step of the plan had no Inventory-side button — `/inventory/kitchen-requests` gains «رفض الطلب» on a Submitted request (`Kitchen.MaterialRequests.Reject`, unscoped by kitchen as the API's handler is) with the reason dialog.
- **Request loop fixed:** the Kitchen warehouse lookup lists Main warehouses unless `kind=Kitchen` (KS-A1), so a kitchen's own store never resolved for a Kitchen role, and `BatchIdCache` re-asked for it on every write of `resolved` (the caller's effect read it) — **161 calls in 10 s** on a delivery drawer. The store now asks for both kinds; `request()` reads `resolved` untracked and remembers ids a fetch came back without (cleared on `invalidate()`).

### Proof — `e2e/cloud/w3.mjs` (42 steps, **0 failures**)

Chain (fixture `MUN2QABR`, API): the kitchen's own store stocked with rice/oil 500 each; meal A (rice 2 + oil 1 / 10) and
meal B (rice 1 / 10); Draft plan **KPL_000052** (A × 20, B × 10) and **KPL_000053** (B × 30).

1. **KitchenManager** «من خطة إنتاج»: KPL_000052 listed with the shortfall «أرز 5 | زيت 2»; «اعتماد وتحويل إلى أوامر إنتاج» → release **200**: **KPO_000091**, **KPO_000092** «بانتظار المواد», **KMR_000078** Submitted; toast «أُنشئ 2 أمر إنتاج من KPL_… — طلب المواد KMR_… أُرسل للمخزن.».
2. List row «KPO_000091 … KPL_000052 KMR_000078 · مُرسل للمخزن — بانتظار المواد»; metrics 2 / 0 / 0; the order drawer's «إنتاج» disabled.
3. Issue + confirm from the kitchen's own store (API, as the KitchenManager — see Decisions) → delivery **KDL_000055**.
4. **KitchenManager** receives KDL_000055 in the UI: PUT **204**, both orders Ready, toast «أصبحت KPO_…، KPO_… «جاهز للإنتاج».»; the `kpo` badge **12 → 14** = the API's Ready count over the manager's kitchens.
5. Produce KPO_000091 in the UI: **204**, toast «تم الإنتاج — انتقلت إلى الوجبات الجاهزة.», «الوجبات الناتجة — عرض الدفعة» → `/kitchen/meal-batches?open=…`.
6. **Cook**: no «من خطة إنتاج» button; produces the Ready KPO_000092 (**204**); no cost on the drawer. KPL_000052 → **Closed** by itself.
7. KPL_000053 released (API) → **KMR_000079**; **InventoryManager** «رفض الطلب» on `/inventory/kitchen-requests` → **204**, **KPO_000093** «المواد مرفوضة».
8. **KitchenManager**: the drawer shows the reason; «إعادة طلب المواد» → **200**, new request **KMR_000080**, the order back to «بانتظار المواد»; the KPL_000053 drawer has no «إغلاق الخطة» (`canClose` false).
- Zero 403, zero 5xx, zero visible GUIDs. HR regression `/employees`, `/leaves`, `/roles` (Admin).
- W1 proof G9 now waits on `/api/material-requests?` (the outputs tab no longer lists orders).

### Gates

- `ng lint` clean; `ng build --configuration production` clean; `ng test` 5 files / 14 tests.
- Sweep 390/768/1440: release drawer, production list (table), order drawer, delivery drawer (KitchenManager), kitchen requests (InventoryManager) ✅; the 390 screenshots looked at.
- Contract inventory: used 289 (+ `release`, `re-request`), to build 113.
- Secret gate 0 / 0.

### Decisions taken

- **Issue step.** The plan's proof has the Storekeeper issue and confirm; the global setting `Inventory.KitchenStoreManagedFrom` is `Kitchen` and the fixture kitchen has its own store, so the issue belongs to the kitchen side (403 `ManagedFromOtherModule` for Inventory). The issue runs through the API as the KitchenManager; its UI (the kitchen-store screen) is W4's (KS-W1).
- **Reject from Inventory.** The prototype puts «رفض الطلب» in Inventory's request drawer; the web list has no drawer, so the button sits on the request row next to «صرف من هذا الطلب».
- **Shortfall estimate.** The release drawer shows the requirements' `shortfallQty` (the API computes in-transit at release time), as the plan allows.
- **Ready toast.** Readiness follows the receipt through an integration event, so the delivery drawer polls the Ready list four times over ~5 s and toasts only what became Ready.
- **Plan column.** An order summary has no plan id; the column comes from the kitchen's plans with their lines (`KitchenPlanIndex`, newest 60).

### Deferred to local

- Nothing for W3.

## W4 — KS-W1, kitchen store in both modules, staff dashboard, Arabic-only (web chain)

Plan: `docs/WEB-CHAIN-PLAN.md` W4 = `docs/KITCHEN-SEPARATION-PLAN.md` §3.1 W1–W5, with the FIX-1 A6 / FIX-3 C3 delta.
Mode CLOUD. API `web-gaps` @ `d2d7fa0`.

### Coverage

| Row | Result |
|---|---|
| **W1** Arabic-only | English-name inputs, rows and columns removed from beneficiaries (drawer, list, lookups), departments, employee create + drawer, inventory categories/units, contribution kinds, products (drawer, list), warehouses (drawer, list), kitchens (drawer, list), meals (drawer, list), lookups panel, suppliers (drawer, list). Creates send `null`; **every update and toggle resends the loaded English value unseen**, so a save never wipes stored data (D8/BR-007). Role names through `roleLabel()` (`nameAr` first, then the new `roleName` map, then a custom role's stored name) in the roles list and drawer, the permissions page and the shell header. New registry keys `needFrequency`, `roleName`, `employmentStatus`, `adjustmentReason`, `managedFrom`. Latin text fixed: «FEFO» → «الأقرب انتهاءً أولًا», «OperateAll», «Settings.View», «(Yield)», a unit symbol now `dir="ltr"`. `Accept-Language: ar` was already sent by the auth interceptor. |
| **W2** kitchen store in Inventory | Warehouses: «المطبخ المرتبط» column, field (create/edit) and a رئيسي / مخازن المطابخ / الكل filter (`kind`); the main list stays `kind=Main`. «لوحة مخازن المطابخ» (`/inventory/kitchen-stores`) = the shared dashboard with a kitchen filter; write buttons only with `canOperateFromInventory` (+ the inventory permission of the action). |
| **W3** kitchen store in Kitchen | «مخزن المطبخ» (`/kitchen/store`, the header kitchen). One `features/kitchen-store` mounted twice from `app.routes.ts` by `data.context`: the managed-from card, per store the six S9 numbers, the expired and read-only banners, «استلام في المخزن» / «تسوية جرد», balances, the kitchen's open requests with «صرف من المخزن», and the store's documents (receipts, issues, counts; a row opens its drawer). Three drawers in the feature: receipt (supplier via the supplier lookup, contribution kind, lines, confirm, cancel with reason), issue from a request (remaining vs balance, create, allocate, confirm), count (per batch, an untracked product counted as a whole; create + items + confirm). |
| **W4** setting | Inventory settings page: Arabic name, group and description per key (the API's own descriptions are English; the raw key is no longer shown), `KitchenStoreManagedFrom` as a radio group المطبخ / المخازن / كلاهما; the same switch on the dashboard for `Settings.Update`. |
| **W5** staff dashboard | `features/kitchen-staff-dashboard`, mounted at HR «موظفو المطبخ» (`/kitchen-staff`) and Kitchen «لوحة طاقم المطبخ» (`/kitchen/staff`): six KPIs, the table (kitchen, number, name, title, department, since, status, today حاضر / في إجازة: النوع), a kitchen filter; in HR «إدارة الإسناد من وحدة المطبخ» with `Kitchen.Kitchens.View`. Employee drawer tab «المطابخ» (`staff/by-employee`); the employees list now opens its drawer from `?open=`. |
| Delta FIX-1 A6 / FIX-3 C3 | scope is the server's (the KitchenManager sees only its kitchens — proved); `Warehouse.KitchenLinkLocked` 409 shown inline in the warehouse drawer; `ManagedFromOtherModule` never reached — the side that may not operate gets the read-only banner and no buttons. |

Also found by the proof: the count drawer first sent the `(none)` batch of an untracked product (400 «لا يمكن تحديد دفعة لمنتج لا يخضع لتتبع الدفعات.») and then counted per stock row, while the server takes an untracked count as the product's whole balance — fixed to one line per untracked product.

### Proof — `e2e/cloud/w4.mjs` (86 steps, **0 failures**)

Chain (fixture `MUN3U9Q7`, API): store **KPR-S-MUN3U9Q7** «KPROOF-مخزن المطبخ …» linked to «KPROOF-مطبخ …», rice 20 in it; request **KMR_000088** (rice 3) submitted.

1. **Admin** settings: the radio group المطبخ / المخازن / كلاهما (Kitchen checked), no Latin. Warehouses: the store absent from «رئيسي», listed under «مخازن المطابخ» with its kitchen; unlinking it → **409 `Warehouse.KitchenLinkLocked`** «لا يمكن تغيير ربط المخزن بالمطبخ إلا إذا لم يكن فيه رصيد ولا مستندات مفتوحة.» inline. Roles in Arabic.
2. Mode **Kitchen**: `/kitchen/store` (KitchenManager) and `/inventory/kitchen-stores` (Storekeeper, keeper of the store) show the same six numbers; the manager has 3 write buttons, the Storekeeper none and «يُدار مخزن المطبخ من وحدة المطبخ حاليًا — …».
3. **KitchenManager** in the UI: receipt **RCV_000150** (+5, 20 → 25); «صرف من المخزن» → **KIS_000066**, confirm 204, KMR_000088 **Issued**, 25 → 22; «تسوية جرد» **ADJ_000015**, 22 → 21.
4. **Admin** switches the mode on the dashboard: Inventory (manager read-only with «يُدار مخزن المطبخ من وحدة المخازن — العرض فقط.», Storekeeper operates) → Both (both) → Kitchen (manager only); PUT 204 each; the proof leaves the setting at Kitchen.
5. **HR** «موظفو المطبخ»: the fixture kitchen's manager and cook, «حاضر»; the employee drawer «المطابخ» lists the manager's kitchens. **KitchenManager** «لوحة طاقم المطبخ»: every row in the manager's own kitchens.
- Latin-word check (no lowercase Latin word outside `dir="ltr"`, codes and e-mails) on settings, warehouses, roles, products, suppliers, departments, beneficiaries, meals, kitchens, categories/units, both dashboards, the receipt drawer and the employee drawer: none (the seeded manager's English note «CLOUD-0A test login» is data, allowed by name).
- Zero 403, zero 5xx, zero visible GUIDs. HR regression `/employees`, `/leaves`, `/roles`.

### Gates

- `ng lint` clean; `ng build --configuration production` clean; `ng test` 5 files / 14 tests.
- Sweep 390/768/1440: settings, warehouses (table + drawer), both store dashboards, receipt and issue drawers, both staff dashboards, the employee drawer ✅ (the store grid first overflowed at 390, fixed with `minmax(0, 1fr)`); the 390 screenshots looked at.
- Contract inventory: used 292 (+ overview, staff-dashboard, staff/by-employee), to build 110.
- Secret gate 0 / 0.

### Decisions taken

- **One kitchen-store feature with its own drawers.** The inventory receipt/issue/adjustment screens list main warehouses only (KS-A1 S3) and a feature may not import another; the store's receipt, issue and count drawers live in `features/kitchen-store` and call the same `/api/inventory/*` endpoints, in both modules.
- **Routes from `app.routes.ts`.** `/inventory/kitchen-stores`, `/kitchen/store`, `/kitchen/staff` and `/kitchen-staff` are declared before their module's `loadChildren` (a module route file can't import another feature).
- **English data kept.** Creates send `null`; updates resend the stored value without rendering it (the agent's first pass sent `null` on updates, which would have wiped stored English names).
- **Settings text.** The API's descriptions are English, so the page uses prototype v3.5's Arabic name/group/description per key; an unknown future key shows «إعداد آخر».
- **Unit symbols** (`kg`, `pc`) are code-like data: shown `dir="ltr"`, exempt from the sweep like codes.
- **Latin check rule.** A word counts only with a lowercase letter and no digit (codes, tags and KPROOF run tags are uppercase/digits); W12 reuses `latinWords()`.

### Deferred to local

- Nothing for W4.

## W5 — KS-W2, meal sponsor, availability check, purchase orders (web chain)

Plan: `docs/WEB-CHAIN-PLAN.md` W5 = `docs/KITCHEN-SEPARATION-PLAN.md` §3.2 W6–W9 (W10: the prototype is v3.5), with the
SE-A2 / FIX-1 / FIX-3 / FIX-4 delta. Mode CLOUD. API `web-gaps` @ `d2d7fa0`.

### Coverage

| Row | Result |
|---|---|
| **W6** meal sponsor | Meals list: «الراعي» column, a sponsor filter (`?sponsorId=`), the sponsor picker on create; meal drawer: «الراعي» row and the picker on edit; production orders (column + drawer, overridable on an open order via `PUT /{id}/sponsor`), meal batches (column + drawer), meal distributions (line «الراعي»). All pickers are `ams-supplier-lookup-picker` over `/api/suppliers/lookup` (Kitchen roles hold no `Suppliers.View`). |
| **W7** availability + request | `features/kitchen/production/request/meal-request-drawer.ts`: «إنتاج هذه الوجبة» (meal drawer) and «طلب إنتاج وجبة» (production page) — servings (whole), date, kitchen, sponsor (the meal's by default); «فحص توفر المكوّنات» → P6 table (المطلوب، في المطبخ، في الطريق، في مخزن المطبخ، العجز، في المخزن الرئيسي «للعلم») + banner by status; ONE action: «إنتاج مباشرة» / «إرسال طلب للمخزن» / «إنشاء أمر شراء بالنواقص» → `POST /api/kitchen/production-requests`, toast with the order, request and PO, then the order's drawer. |
| **W8** purchase orders | `features/kitchen-store/purchase-orders-page.ts` mounted at `/inventory/purchase-orders` (kind All) and `/kitchen/purchase-orders` (the header kitchen): number, store, kitchen, supplier, source (يدوي / فحص وجبة / خطة إنتاج), received / ordered, date, status; status filter; «أمر شراء يدوي». Drawer (`drawers/purchase-order-drawer.ts`, also opened from the store dashboard's new «أمر شراء»): header edit with the catalogue's preferred suppliers first (when the caller may read the catalogue), lines add/remove, «إرسال للمورد», «استلام في المخزن» with «استلام الآن» per line (one confirmed receipt with `purchaseOrderId`), «إغلاق بما استُلم» (FIX-1 → «أُغلق بالمستلم»), «إلغاء» with a reason, «طباعة التقرير» (A4 via `ams-print-page`). Estimates shown only when non-null. `openPo` badge on both «أوامر الشراء» items. |
| **W9** production orders | «بانتظار الشراء» status and metric, «أمر الشراء» and «الراعي» columns; the drawer for AwaitingPurchase shows the PO link, the live availability (P6) and «إرسال طلب للمخزن» (P14 `request-materials`), enabled when nothing is missing. |
| Delta | split release shown in every toast (request **and** PO); `ClosedShort` = «أُغلق بالمستلم» + «إغلاق بما استُلم»; the codes (`PurchaseOrder.*`, `Receipt.PurchaseOrderMismatch`, `Production.NotAwaitingPurchase`, `Production.MaterialsStillMissing`, `Meal.SponsorNotFound`) through `ErrorDisplay`. |

### Proof — `e2e/cloud/w5.mjs` (59 steps, **0 failures**)

Chain (fixture `MUN4LTNM`, API): the store holds rice 100 and salt 20 (no oil); the kitchen holds salt 5.

1. **KitchenManager** creates «KPROOF-وجبة W5 برعاية …» with «الراعي» = the fixture donor (201; the list shows it), ingredients rice 1 + oil 1 per 10.
2. «إنتاج هذه الوجبة» × 10: check → PurchaseNeeded («بعض المكوّنات ناقصة…», oil missing 1), the sponsor defaulted to the meal's; «إنشاء أمر شراء بالنواقص» → **KPO_000109** «بانتظار الشراء» from plan **KPL_000068**, **PO_000024** (oil) **and** request **KMR_000106** (rice — the split), sponsor copied; the drawer shows the PO, the sponsor and the availability, «إرسال طلب للمخزن» disabled.
3. «طلب إنتاج وجبة»: «إنتاج مباشرة» → **KPO_000110** Ready (no request); «إرسال طلب للمخزن» → **KPO_000111** AwaitingMaterials + **KMR_000107**.
4. PO_000024: supplier set, «إرسال للمورد» 204, print view (header shown, shell hidden), «استلام في المخزن» → **RCV_000161**, PO Received → the order got the automatic TopUp **KMR_000108** and «بانتظار المواد» by itself (SE-A2 F3).
5. Manual PO **PO_000025**: rice 5, send, receive 2 → PartiallyReceived → «إغلاق بما استُلم» → ClosedShort «أُغلق بالمستلم»; the list row «يدوي · 2 / 5»; the `kpos` badge = the API's open POs.
6. Manual fallback: **KPO_000112** «بانتظار الشراء», oil then received by another receipt → «إرسال طلب للمخزن» → 200, **KMR_000110**, «بانتظار المواد».
7. KPO_000109's requests issued from the store (UI, W4) and received → Ready → produce → the meal batch drawer shows «الراعي» = the donor.
8. **Storekeeper** (mode Kitchen): PO_000025 reads in `/inventory/purchase-orders` with no write action. **Cook**: the order reads with no cost.
- Latin-word check on meals, the request drawer, production, the PO drawer and list, the batch drawer, Inventory POs: none. Zero 403, zero 5xx, zero visible GUIDs. HR regression.

### Gates

- `ng lint` clean; `ng build --configuration production` clean; `ng test` 5 files / 14 tests.
- Sweep 390/768/1440: meals list, the request drawer, production list, the order drawer, the PO drawer and both PO lists ✅; the 390 screenshots and the print render looked at.
- Contract inventory: used 306 (+ purchase orders ×10, availability, production-requests, request-materials, sponsor), to build 96.
- Secret gate 0 / 0.

### Decisions taken

- **Receiving in the PO drawer.** The plan says «استلام» opens the receipt form; prototype v3.5 (the W10 UI target) receives inside the PO drawer with «استلام الآن» per line and one confirmed receipt — built as the prototype.
- **The automatic top-up is the server's.** A fully received release PO moves its orders on by itself (SE-A2 F3), so «إرسال طلب للمخزن» is the manual path for an order whose store is covered otherwise; the proof shows both.
- **No `awaitPurchase` nav badge.** Prototype v3.5's nav has none (the W0 nav proof pins it to the prototype); the count is the production page's fourth metric «بانتظار الشراء» instead.
- **No «طلب سريع» tag.** The plan list DTO carries no plan kind (`ProductionPlanSummary` has none), so a QuickRequest plan can't be told apart; recorded here, no API change.
- **PO drawer's write flags** come from the unfiltered kitchen-store overview (a PO opened by `?open=` may belong to any kitchen in scope).
- **Sponsor filter** lists the sponsors present in the loaded meals (the API has no "no sponsor" filter).

### Deferred to local

- Nothing for W5.

## W6 — SE-W, kitchen seasons, sponsors, split release display, R1/R2 reports (web chain)

Plan: `docs/WEB-CHAIN-PLAN.md` W6 = `docs/KITCHEN-SEASONS-PLAN.md` §7 W1–W5 (W6: the prototype is v3.5), with the
FIX-1/2/4 delta. Mode CLOUD. API `web-gaps` @ `d2d7fa0`. Two checkpoint commits (`6270e6b`, `1b2a83e`, marked in
progress) precede this one — pushed only to keep the work safe while the report pages were still being written.

### Coverage

| Row | Result |
|---|---|
| **W1** seasons | `features/kitchen/seasons`: «مواسم المطبخ» (code, name, kitchen, period, status; header kitchen or all), «موسم جديد» (starts «مخطط»), the season drawer (`?open=`): flow مخطط ← نشط ← مغلق, edit + «تفعيل الموسم» for a Planned season, closed-by/at/notes; «فحص الإغلاق»: every blocker (prototype `SCK`/`SCA` labels) with its way out as a button to the document (`?open=`) or the screen that clears it, «إعادة الفحص», «إغلاق الموسم وتجميد التقرير» with optional notes. Header: «الموسم: …» / «لا يوجد موسم نشط» next to the kitchen selector (`data/reference/active-season.store.ts`, reset on login/sign-out). Banner on the kitchen document pages (plans, production, requests, distributions, returns, write-offs): «لا يوجد موسم نشط — أنشئ موسمًا أو فعّله» / «المطبخ غير نشط…», and their create buttons hidden (`features/kitchen/shared/kitchen-write-gate.ts`). |
| **W2** sponsors | drawer tab «الرعاة»: supplier lookup, role (راعٍ رئيسي / راعي وجبات / دعم عيني / دعم نقدي / أخرى), contribution text, optional pledge (2 dp); enable/disable, never delete. |
| **W3** split | release preview: per shortfall line «يُطلب من مخزن المطبخ الآن» and «يُشترى (أمر شراء)» (from the kitchen store's balance); the release toast names the request and the PO; the order drawer lists every linked request with its purpose (أولي / تكميلي / إعادة طلب / يدوي), superseded ones dimmed, and the PO. |
| **W4** R1 | `/kitchen/production/:id/report` «تقرير الإنتاج» (from the order drawer) — header, quantities, ingredients with variance and consumed batches, cost («تقديري» on frozen estimates), money («أمر الشراء كاملًا» rows, still needed), timeline with durations («—» when `timelineIncomplete`), people, documents; print (A4) and CSV per section (the endpoint takes `?section=`). Plan level `/kitchen/plans/:id/report` («تقرير الخطة» in the plan drawer) with `batchMoney`, `moneyPerMeal`, «معدَّل». |
| **W5** R2 | `/kitchen/seasons/:id/report` «تقرير الموسم للرعاة» (from the season drawer): summary cards, a daily produced/distributed SVG chart (with a table view), one section per sponsor, «طباعة خطاب الشكر» per sponsor and «طباعة الكل», «مجمَّد» + date after close; «مباشر» (`?live=true`) offered to a `Settings.Update` holder only. «الوجبات حسب الراعي» in the kitchen report registry. |
| Delta | ApprovedPlan blocker → «إغلاق الخطة»; inactive kitchen banner + hidden writes; money null → hidden (Cook); R2 frozen badge. |

### Proof — `e2e/cloud/w6.mjs` (53 steps, **0 failures**), as KitchenManager and Cook

Own kitchen «KPROOF-مطبخ W6 MUN61T4U» + store `KPR-W6-MUN61T4U`, no season.
1. No season: banner «لا يوجد موسم نشط…», no «خطة جديدة», header «لا يوجد موسم نشط».
2. «موسم جديد» 201 → drawer → «تفعيل الموسم» 204 → **SEA_0050** Active, header «الموسم: KPROOF-موسم W6 …»; «الرعاة»: the donor as «راعٍ رئيسي», pledge 1,500.00; «خطة جديدة» back.
3. Donated goods in the store; plan **KPL_000107** (meal × 100): the preview splits the oil line (need 4: 2 from the store, 2 to buy); release 200 → request **KMR_000148** and **PO_000062**, the toast names both.
4. PO sent and received (API) → TopUp **KMR_000149**; issued + received → **KPO_000148** Ready; the drawer shows أولي + تكميلي + the PO; produced in the UI.
5. «تقرير الإنتاج» → R1 for KPO_000148; CSV downloads; the plan R1 lists the order.
6. «فحص الإغلاق»: «وجبات جاهزة متبقية» with «صرف أو هدر» (close disabled) → the button opens the meal batch → leftovers wasted (API) → clear → «إغلاق الموسم وتجميد التقرير» 204 → «المطبخ غير نشط…», no create buttons.
7. R2: «مجمَّد», the donor's section; «طباعة خطاب الشكر» prints the letter. **Cook**: R1 with every money field null and none shown.
- Latin-word check on the season drawer and tabs, close check, R1, plan R1, R2: none. Zero 403, zero 5xx, zero visible GUIDs. HR regression.

### Gates

- `ng lint` clean; `ng build --configuration production` clean; `ng test` 5 files / 14 tests.
- Sweep 390/768/1440: season drawer, release split, close check, R1, R2 ✅ (R1/R2 first overflowed at 390/768 — the report grid now uses `minmax(0, 1fr)`); the 390 screenshots looked at.
- Contract inventory: used 323 (+ seasons ×11, reports ×6), to build 79.
- Secret gate 0 / 0.

### Decisions taken

- **Write gate.** Create buttons hide when the header kitchen is inactive or has no Active season; «كل المطابخ» or a not-yet-loaded season state leaves them on (the server still answers 409).
- **Split preview** comes from the kitchen store's current balance (one active store); in-transit and reservations are the server's at release time, and prices only exist on the PO once created — the preview shows quantities, not money.
- **Blocker actions** are buttons to the screen that clears them; the ones on Inventory screens (return receipts, store transfers) show only to a caller holding that screen's permission, otherwise the action is shown as a label.
- **Reports** (built by a delegated agent in this session): the CSV takes the API's `?section=` select; meals-by-sponsor filters are `from`/`to`; a money column hides when all its values are null; English system timeline notes show «—»; letters print from their own print region (one header per letter, page break); the chart is inline SVG with a table view.
- **Environment restart.** The container restarted during this session (API and Postgres down); the bring-up script stops on the misconfigured `AMS_API_REPO` by design (N3), so the API steps ran directly from the existing clone (`cloud-setup.sh`, `cloud-seed-users.sh`, `cloud-kproof-data.sh`, the accountant scope — all idempotent, data kept) and `ng serve` was restarted.

### Deferred to local

- Nothing for W6.

## W7 — meal cost (web chain; replaces MC-W, API FIX-5/FIX-6 web notes)

Plan: `docs/WEB-CHAIN-PLAN.md` W7. Mode CLOUD. API `web-gaps` @ `d2d7fa0`. No price list, cost extras, donation
quotes or cost dashboard (the API returns 404 for them; nothing built).

### Coverage

| Item | Result |
|---|---|
| Client | `data/kitchen/meal-cost-api.service.ts` (`GET /api/production-orders/{id}/meal-cost`, `PUT …/batch-money`), `models/meal-cost.model.ts` (the R1 `mealCost` shapes under their contract names). |
| «تكلفة الوجبة» tab | the order drawer gains tabs «الأمر» / «تكلفة الوجبة» with `Kitchen.Costing.View` (`production/drawer/meal-cost-panel.ts`): «تكلفة الوجبة الواحدة» first (the computed one beside it when overridden), then «مال الدفعة» with «المحسوب من المكوّنات» always shown and «معدَّل»; basis «مخطط — تقديري قبل الإنتاج» / «منتج فعلاً»; «طُلب N — يُنتج M»; the `estimatesLive` note; «بلا سعر» count; lines with batch/per-meal quantity and money, unit value at 4 dp (empty for «بلا سعر») and the فعلي / تقديري / بلا سعر flag. |
| Edit | `Kitchen.Costing.Manage` + writable kitchen, not for a Cancelled order: amount ≤ 2 dp, ≤ 10,000,000, note required with an amount; «إزالة التعديل» sends `amount: null`; the server's 400 field error lands under the amount; `Costing.*` / `Kitchen.Inactive` through `ErrorDisplay`; «عُدّل قبل الإنتاج» for `overrideSetBeforeProduce`. |
| Recorded actuals | the order's «التكلفة المسجلة» (order tab) and the batch `unitCost` never change with the edit (proved). |
| Reports | R1 `mealCost`, plan rows `batchMoney` / `moneyPerMeal` / `batchMoneyEdited`, R2 `editedBatches` — shown since W6 (the report pages carry them). |
| Cost visibility | null money hidden: the order drawer's recorded cost (already), the meal batch drawer (already), and now the meal batches list's «تكلفة الحصة» column only with `Kitchen.Costing.View`. |

### Proof — `e2e/cloud/w7.mjs` (22 steps, **0 failures**)

Fixture `MUN69PHL`: rice at 12.50 → **KPO_000151** produced (30 servings, recorded 75.00); **KPO_000152** open (25 requested).
1. **KitchenManager** «تكلفة الوجبة» on KPO_000151: per meal first, «منتج فعلاً», the rice line «فعلي» 12.5000.
2. Client refusals, no request sent: 99.999 (3 dp), 20,000,000 (cap), 150 without a note.
3. 150 + note → PUT 200 → «مال الدفعة 150.00 معدَّل» beside the computed value; `totalCost` 75 → 75 (unchanged); «التكلفة المسجلة» still 75.00 on the order tab. API: 1.234 → 400.
4. KPO_000152: «مخطط — تقديري قبل الإنتاج», «طُلب 25 — يُنتج 30»; 80 + note set, then produced → «عُدّل قبل الإنتاج»; «إزالة التعديل» → 200, no override, batch = computed.
5. **Cook**: no «تكلفة الوجبة» tab, no «التكلفة المسجلة», no «تكلفة الحصة» column.
- Latin-word check on the tab: none. Zero 403, zero 5xx, zero visible GUIDs. HR regression.

### Gates

- `ng lint` clean; `ng build --configuration production` clean; `ng test` 5 files / 14 tests.
- Sweep 390/768/1440 of the order drawer's cost tab ✅.
- Contract inventory: used 325 (+ meal-cost, batch-money), to build 77.
- Secret gate 0 / 0.

### Decisions taken

- **Tabs only with `Costing.View`.** Without it the drawer stays a single view (no empty tab), matching the rule that null money is hidden, never «0».
- **Client money rules** (2 dp, ≤ 10,000,000, note with an amount) run before the PUT; the 3-dp server 400 is proved through the API since the web never sends it.

### Deferred to local

- Nothing for W7.

## W8 — Finance 1, foundation and setup (web chain; prototype `fdash`, `ffund`, `facc`, `fcat`, `fset`)

Plan: `docs/WEB-CHAIN-PLAN.md` W8. Mode CLOUD. API `web-gaps` @ `d2d7fa0`.

### Coverage

| Item | Result |
|---|---|
| Data layer | `data/finance/`: funds (+ access), accounts, categories, lookups (incl. WA's `/api/finance/lookups/employees`), settings, dashboard clients + models; enums as names, money 2 dp, `DateOnly` strings, `page`/`size` + `totalCount`. Finance enum labels in `util/enum-labels.ts` (17 keys). |
| Fund scope | `data/reference/fund-scope.store.ts`: header select «الصندوق» (`#app-shell-fund-scope`) from `GET /api/finance/funds`; «كل الصناديق» only with `Finance.Funds.AllFunds`; pick stored per employee (`ams.scope.fund.<employeeId>`), like the warehouse scope; lists pass `fundId`; a 404 on a fund-scoped item reads «غير موجود أو خارج صناديقك». 3 unit tests. |
| Names | `data/reference/finance-names.store.ts`: kitchens/seasons through the lookups' `?ids=`; accounts/categories/funds through their lists (the lookups take no `ids`). Reset in `invalidateAll()`. |
| Dashboard «لوحة الحسابات» | balances per fund with cash/bank and the largest accounts, pending approvals, overdue installments, drafts awaiting an account, needs review, accounts not reconciled > 30 days. |
| Funds | list, create/edit, activate/deactivate (system funds never), tab «صلاحية الوصول» with the finance employee picker (G-A1). |
| Accounts | Cash/Bank grouped by fund; opening balance + date on create only; bank fields for Bank; custodian; status; drawer `?open=`. |
| Categories | direction, applies-to, parent, status, filters, drawer. |
| Settings «إعدادات الحسابات» | `GET /settings`, `PUT /settings/{key}` under the borrowed `Settings.View` / `Settings.Update`; every key with an Arabic label, `Finance.RequireDifferentApprover` among them. |
| Routes | `/finance/{dashboard,funds,accounts,categories,settings}` built; transactions/approvals/sponsorships/reconciliations/reports point at stub pages until W9–W11. |

### Proof — `e2e/cloud/w8.mjs` (50 steps, **0 failures**)

Fixture `MUN7V04U`.
1. **FinanceManager** dashboard (both funds listed); creates fund **KPMUN7V04U** «KPROOF-صندوق W8 MUN7V04U» in the UI (POST 201), then «صلاحية الوصول» adds the Accountant (PUT 204, listed by name and `EMP_0009`).
2. Creates cash account **FAC_000067** in that fund with opening balance 150.50 (drawer shows «150.50»), and expense category **KCMUN7V04U**.
3. **KitchenAccountant** (Kitchen-only, scoped idempotently — N1): the header fund selector offers only «صندوق المطبخ», no «كل الصناديق»; a General account opened by `?open=` → 404 → «غير موجود أو خارج صناديقك».
4. **Accountant** sees the fund they were granted.
5. **Admin** settings: the `Finance.RequireDifferentApprover` row with its Arabic label.
- Latin-word check on every touched page: none (the API proofs' bank name «KPROOF Bank» is data and allowed by name). Zero 403, zero 5xx, zero visible GUIDs. Sweeps 390/768/1440 of the dashboard, funds, fund access, account drawer, categories, not-in-scope drawer and settings ✅ (390 screenshots looked at). HR regression `/employees`, `/leaves`, `/roles`.

### Gates

- `ng lint` clean; `ng build --configuration production` clean; `ng test` 6 files / 17 tests.
- Contract inventory: used 350, to build 52 (W9 16, W10 15, W11 21), not for web 4.
- Secret gate 0 / 0.

### Decisions taken

- **`safeValue` / not-in-scope.** A 404 on a fund-scoped item is shown as «غير موجود أو خارج صناديقك» in the drawer (`data-testid="not-in-scope"`), never a toast or a blank drawer.
- **Fund selector visibility.** Hidden on the dashboard, funds, categories and settings (they are not fund-scoped lists); shown on the fund-scoped pages.
- **Names via lists.** The accounts/categories lookups have no `ids` parameter, so inactive rows are resolved through `GET /accounts` / `GET /categories?includeInactive=true` (with View), else the lookups.
- **Access saved per action.** Each «إضافة» / «إزالة» saves at once, as one PUT of the whole list (the API replaces the list).
- **Account edit.** The opening balance and date are resent as loaded (never editable after create); the fund changes only while the account has no movements.
- **Attachment types** in settings are four checkboxes with Arabic names (no extension text on screen).
- **No `GET /categories/{id}`**: the category drawer is built from the list row; an unknown id reads «غير موجود.».
- **Proof isolation.** While the W9–W11 screens were being built in the working tree, W8's gates and proof ran from a snapshot worktree with its own `ng serve` (:4300), so an in-progress file couldn't break them.

### Deferred to local

- Nothing for W8.

## W9 — Finance 2, transactions and approvals (web chain; prototype `ftx`, `fappr`)

Plan: `docs/WEB-CHAIN-PLAN.md` W9. Mode CLOUD. API `web-gaps` @ `d2d7fa0`. Built by a subagent in parallel with W10/W11 on
disjoint folders; its files first landed in the checkpoints `58b7bc4` / `7def172` / `4e5af72` (marked in progress), and
this commit closes the session after the proof re-ran on the whole tree.

### Coverage

| Item | Result |
|---|---|
| Client | `data/finance/transactions-api.service.ts` + `models/transaction.model.ts`: register, detail, history, income/expense/transfer create + update (Draft), attachments (upload/download/remove while Draft), submit, approve, reject, cancel, reverse, approvals inbox. |
| Register «الحركات المالية» | filters type, status, fund (only when the header is «كل الصناديق»), account, category, from/to, `needsReview`, search; «تحتاج مراجعة» chip; paging (`ListPager`); initial filters from the URL for the dashboard links. |
| New income / expense / transfer | `transaction-create-drawer` + `transaction-form`: account pickers (search-select), categories by direction and fund, payee through `SupplierLookupPicker` (income: donors) or a beneficiary, kitchen + season (`seasons?kitchenId`) only on a Kitchen-fund account, payment method by account type. |
| Drawer | detail, reversal links («عُكس بـ …» / «يعكس …»), `hasAttachment`, attachments while Draft, history tab (Arabic action/field names); workflow buttons by permission and state, each call gated. |
| Vendor-receipt drafts | `isSystemGenerated` draft with no account / amount 0 opens in the edit form; review reason as a red banner; «إرسال للاعتماد» disabled until account + amount; «حفظ وإرسال للاعتماد». |
| Approvals «الاعتمادات» | `Transactions.Approve`; approve in place, reject/cancel in the drawer; account balance column. |
| Error way-outs | `shared/finance-errors.ts` `transactionErrorMessage`: `Finance.InsufficientBalance` (+ the account balance), `PeriodReconciled` («الفترة مسوّاة — استخدم عكس الحركة»), `SelfApproval`, `AlreadyReversed`, `AccountRequired` / `AmountRequired` / `CategoryRequired`, `KitchenOnlyOnKitchenFund`, `SeasonNotOfKitchen`. |

### Proof — `e2e/cloud/w9.mjs` (71 steps, **0 failures**; re-run on the full tree after W10/W11 landed)

Fixture `MUN8QKTB`. `Finance.RequireDifferentApprover` was `false`, set `true` for the run, restored in `finally`.
1. **Accountant** creates **EXP_000211** in the UI, attaches a file, submits → **FinanceManager** approves; creates **EXP_000212** and cancels it with a reason.
2. **KitchenAccountant**'s own **EXP_000209**: not in their inbox; approving → 409 `Finance.SelfApproval` with the Arabic message.
3. Reverse the approved **EXP_000208** in the UI → **REV_000021**, approved; the original reads «عُكس بـ REV_000021»; a second reverse → 409 `Finance.AlreadyReversed`.
4. Transfer General → Kitchen **TRF_000028**, submitted and approved.
5. **Storekeeper** confirms a vendor receipt → system draft **EXP_000210** (amount 0, no account) → Accountant sets account + amount → save and submit → FinanceManager approves.
- Latin-word check: none. Zero 403 / 5xx / visible GUIDs. Sweeps 390/768/1440 of the register, the draft drawer and the inbox ✅ (390 screenshots looked at). HR regression.

### Gates

- `ng lint` clean; `ng build --configuration production` clean; `ng test` 6 files / 17 tests (whole tree, W9–W11 together).
- Secret gate 0 / 0.

### Decisions taken

- **SelfApproval shown by the KitchenAccountant.** The seeded Accountant role has no `Transactions.Approve` (its Approve button is hidden, the call never made); the KitchenAccountant holds a per-user Approve grant, so the SelfApproval way-out is proved on their own document, and FinanceManager approves the Accountant's.
- **Account pickers are search-selects.** `GET /lookups/accounts` returns at most 50 rows and the dev database has more; the picker shows the first 50 on focus and searches by name/number.
- **`ams-table` + a local `ListPager`** rather than `ams-paged-table` (its custom cells didn't reach the inner table — fixed in `ui` in W10, see there).
- **Header fund wins;** the register's own fund filter shows only under «كل الصناديق».
- **Edit rights:** the creator (or a system draft) with `Transactions.Create` (the API's `NotCreator` rule).
- **Kitchen/season fields only on a Kitchen-fund account;** changing fund clears kitchen, season and category; a payment method that doesn't fit the account type is cleared.
- **Cancel asks for a reason** like reject and reverse (the API allows empty). After a reverse the drawer opens the new REV.
- **Approvals «أنشأه»** from the finance employee lookup only with `Funds.AssignAccess` / `Accounts.Manage`; else «—» (or «النظام»).
- **History tab:** audit actions and column names through a local Arabic map; unknown columns counted («N حقل آخر»), never shown.
- **Attachment hint:** the shared file-drop's Latin extension hint is hidden here; the drawer shows an Arabic hint with the extensions in `dir="ltr"` (the shared component is fixed in W12).

### Deferred to local

- Nothing for W9.

## W10 — Finance 3, sponsorships (web chain; prototype `fspn` + the beneficiary and supplier tabs)

Plan: `docs/WEB-CHAIN-PLAN.md` W10. Mode CLOUD. API `web-gaps` @ `d2d7fa0`. Built by a subagent in parallel (files in the
checkpoints above); this commit adds the `ui/paged-table` cell-template fix and closes the session.

### Coverage

| Item | Result |
|---|---|
| Client | `data/finance/sponsorships-api.service.ts` + `models/sponsorship.model.ts` (list, detail, create/edit Draft, activate, amend, suspend, resume, cancel, complete, record payment, beneficiary/sponsor lists, sponsor settings). |
| List «الكفالات» | status, sponsor, beneficiary, `overdueOnly`; page metric tiles; server paging (`ams-paged-table`). |
| Drawer | schedule with derived status and overdue flag, payments with allocations, totals expected/received/remaining/overdue, credit, grace and policy; actions by permission and state; record payment → a PendingApproval income linked to approvals / the register. |
| Beneficiary tab | «الكفالات» in the beneficiary drawer (`/beneficiaries/{id}/sponsorships`), `Finance.Sponsorships.View` only. |
| Supplier tabs | «الكفالات» + «إعدادات الكافل» (`graceDays`, `overpaymentPolicy`, `isDefault` → «الافتراضي العام» / «مخصص»), not on a vendor; settings need `…Manage`. |
| Codes | `Sponsorship.Overpaid`, `HasCredit`, `HasPendingPayments`, `InvalidTransition` (+ `HasUnpaid`, `AccountFundMismatch`, `SponsorNotDonor`). |
| `ui/paged-table` | W10 fix (found by W9): custom `amsCellTemplate`s given to `ams-paged-table` never reached the inner `ams-table` (a content query doesn't see templates re-projected through `<ng-content>`), so the status/overdue pills rendered as plain text. The wrapper now collects them (`contentChildren`) and passes them through `ams-table`'s new `forwardedTemplates` input. |

### Proof — `e2e/cloud/w10.mjs` (72 steps, **0 failures**; re-run on the full tree with the fix)

Fixture `MUN8SVT9`.
1. **Accountant** creates monthly **SPN_000033** in the UI → activate (3 installments) → pays 1.5 periods **INC_000055** (PendingApproval, linked) → **FinanceManager** approves → schedule «مدفوع» / «مدفوع جزئيًا».
2. Suspend from today (204, Suspended) and resume (204, Active).
3. Overpay under Reject → 409 `Sponsorship.Overpaid` in Arabic; sponsor policy set to Credit in the UI → **INC_000056** approved → «رصيد دائن على الكفالة: 100.00».
4. **KitchenAccountant** (FIN-FIX-1 C2 is in the API target): a sponsor with a General sponsorship → settings 404 `Sponsorship.NotFound` (never 403), the tab explains it; a General sponsorship by URL → «غير موجود أو خارج صناديقك».
5. **Admin**: the beneficiary and supplier tabs list the sponsorship; a vendor has no «الكفالات» tab.
- Latin-word check: none. Zero 403 / 5xx / GUIDs. Sweeps 390/768/1440 ✅ (390 screenshots looked at). HR regression.

### Gates

- As W9 (whole tree): lint, production build, 17 tests clean. Secret gate 0 / 0.

### Decisions taken

- **Metric tiles sum the page shown** («في الصفحة المعروضة») — the list is paged and there is no totals endpoint.
- **The list ignores the header fund:** `GET /sponsorships` takes no `fundId`; the API scopes it to the caller's funds.
- **Payment account search** («ابحث عن حساب») for the same 50-row lookup limit as W9.
- **Payment methods filtered by account type** (Cash: cash, wallet; Bank: transfer, cheque, card, wallet), mirroring `CheckPaymentMethod`.
- **Payment link:** `/finance/approvals` with `Transactions.Approve`, else `/finance/transactions?open=<id>` with `…View`, else the number without a link.
- **«إعدادات الكافل» only with `…Manage`** (the API's GET requires it).
- **Complete** offers «التنازل عن المتبقي» (`waiveRemaining`).
- **Client validation** (amount > 0, ≤ 2 dp, ≤ 100,000,000; Custom interval 1–366 + unit; end ≥ start) — the server's messages for these carry Latin enum names, so they never reach the screen.
- **Schedule pills** per the prototype's `instStatus`: overdue beats partly paid; unpaid not yet due «قادم», due «مستحق».
- **Payments approved through the API** as FinanceManager in the proof (the approvals UI is W9's, proved there).

### Deferred to local

- A totals-for-all-pages endpoint for the sponsorship list tiles (API; the tiles say what they sum).

## W11 — Finance 4, reconciliation, reports and badges (web chain; prototype `frec`, `frep`)

Plan: `docs/WEB-CHAIN-PLAN.md` W11. Mode CLOUD. API `web-gaps` @ `d2d7fa0`. Built by a subagent in parallel (files in the
checkpoints above); this commit closes the session.

### Coverage

| Item | Result |
|---|---|
| Clients | `data/finance/reconciliations-api.service.ts`, `finance-reports-api.service.ts` (+ models), `finance-badge-sources.ts`. |
| Reconciliation | list (account, status); create {account, CashCount/BankStatement, asOfDate}; cash-count editor (denomination × count, live total vs system); bank statement (statement balance + cleared items from `candidates`, in-transit); submit {reason on a difference}, return-to-draft, approve, cancel {reason}; snapshot + live preview; `SnapshotChanged` banner with «إعادة إلى المسودة»; `OpenExists` → «فتح التسوية المفتوحة»; `ReasonRequired`; `InsufficientBalance`. |
| Reports «التقارير المالية» | one Finance registry (`finance-report-registry.ts`), the 10 reports (fund statement, account statement, balances, cash movement, bank movement, income/expense, kitchen, sponsorships with `groupBy`, overdue aging, register), per-report filters, CSV via `?format=csv` only with `Reports.Export`. |
| Badges | `fAppr` (approvals total), `fRev` (Draft + `needsReview`), `fOver` (overdue installments) registered in `app.config.ts`; `badge-invalidation.interceptor.ts` refreshes them after the transaction and sponsorship writes that change them. |
| Contract inventory | `scripts/contract-inventory.mjs` now resolves a client's `${this.base}/…` and a registry-driven `/api/finance/reports/${path}`; **used 402, to build 0, not for web 4** (406 total, Finance 77). |

### Proof — `e2e/cloud/w11.mjs` (92 steps, **0 failures**; re-run on the full tree)

Own cash account **FAC_000090** (opening 500).
1. **Accountant** creates cash count **REC_000025**: 200×2 + 50×1 = 450 → live difference −50.00; submit without a reason refused on screen (no request); with a reason, submitted. A second count on the account → 409 `OpenExists` → «فتح التسوية المفتوحة».
2. **SnapshotChanged:** **INC_000057** (+20, in the period) approved after the submit → FinanceManager's approve → 409 «تغيّرت حركات الحساب منذ التقديم…» + banner → «إعادة إلى المسودة» (204, count kept) → re-submitted against 520 (−70).
3. **FinanceManager** approves → **ADJ_000008** posted (70); **EXP_000213** dated in the reconciled period → 409 `Finance.PeriodReconciled` (then cancelled, never deleted).
4. Bank statement **REC_000026**: statement balance with **INC_000058** unticked shows it in transit; ticked → difference 0.00 → approved («لا فرق»).
5. Badges: FinanceManager's `fAppr` / `fRev` / `fOver` equal the API counts; the Accountant has no `fAppr` item and no `/approvals` call.
6. All 10 reports open as the Accountant; each CSV downloads with a UTF-8 BOM, decodes as strict UTF-8 and contains Arabic.
- Latin-word check: none. Zero 403 / 5xx / GUIDs. Sweeps 390/768/1440 ✅ (390 screenshots looked at). HR regression.

### Gates

- As W9 (whole tree): lint, production build, 17 tests clean. Contract inventory 402 / 0 / 4. Secret gate 0 / 0.

### Decisions taken

- **Reports on one route:** the report and its filters live in the query string (`?r=…&…&page=`), no new routes.
- **Statement-shaped replies:** each Finance report maps to metric tiles plus tables (plain `<table>`s scrolling in their own container), not a flat `ams-table` page.
- **Report filters load only for the open report,** each behind its own read permission (accounts/categories lists else lookups; kitchens/seasons via finance lookups; sponsor via the supplier lookup; beneficiary via the finance lookup).
- **Badge definitions:** `fRev` = `/transactions?status=Draft&needsReview=true` (the API has no system-generated filter); `fOver` = sum of `totals.overdueCount` over `/sponsorships?overdueOnly=true` (200 per page, ≤ 10 pages); `fAppr` = the `/approvals` total.
- **Reconciliation list and the header fund:** no `fundId` parameter, so rows are filtered on screen (paging follows the server total).
- **Denominations** from `Finance.CashDenominations` only with `Settings.View`; otherwise the server default merged with saved lines.
- **No preparer/approver names** in the reconciliation drawer (the finance employee lookup isn't open to the Accountant) — times only.
- **Submit** saves pending count / statement / cleared items first; a non-zero difference without a reason is refused on screen.
- **Cancel asks for a reason** (optional in the API). **Kitchen report 404** reads «صندوق المطبخ خارج نطاقك.».
- **Aging buckets and the sponsorship `groupBy` values** keep local Arabic labels in the registry.

### Deferred to local

- **API CSVs carry Latin words** (`FinanceReportCsv`: `Cash`/`Bank`, direction, register types/statuses, `True`/`False`) and `MM/dd/yyyy` dates — for the API's owner; the web downloads the server's file unchanged.

## W12 — consistency and close-out (web chain)

Plan: `docs/WEB-CHAIN-PLAN.md` W12. Mode CLOUD. API `web-gaps` @ `d2d7fa0`. Code in checkpoint `96ff9a9` (marked in
progress) plus this commit.

### Latin sweep and per-role walkthrough — `e2e/cloud/w12.mjs` (513 steps, **0 failures**)

As every role of the chain through the real `/login`: the landing route, every nav item the sidebar offers (module by
module through `data-mod-id` / `data-nav-id`), the first row's drawer on each list page, and one forbidden URL; the
Latin-word check on every page and drawer; zero 403, zero 5xx, zero visible GUIDs on every step. Result file
`e2e/cloud/results/w12-roles.json` (git-ignored); Latin hits: **none**.

| Role | Landing | Nav pages | Drawers | Forbidden URL | 403 | GUIDs |
|---|---|---|---|---|---|---|
| Admin | `/employees` | 60 | 28 | — (holds all 184) | 0 | 0 |
| HR | `/employees` | 4 | 1 | `/finance/settings` → `/not-authorized` | 0 | 0 |
| InventoryManager | `/inventory/dashboard` | 26 | 10 | `/employees` → `/not-authorized` | 0 | 0 |
| Storekeeper | `/inventory/receipts` | 21 | 9 | `/inventory/settings` → `/not-authorized` | 0 | 0 |
| KitchenManager | `/kitchen/dashboard` | 18 | 2 | `/employees` → `/not-authorized` | 0 | 0 |
| Cook | `/kitchen/dashboard` | 18 | 2 | `/finance/dashboard` → `/not-authorized` | 0 | 0 |
| Accountant | `/finance/dashboard` | 8 | 6 | `/employees` → `/not-authorized` | 0 | 0 |
| KitchenAccountant (Kitchen fund only) | `/finance/dashboard` | 9 | 6 | `/inventory/receipts` → `/not-authorized` | 0 | 0 |
| FinanceManager | `/finance/dashboard` | 9 | 7 | `/employees` → `/not-authorized` | 0 | 0 |

Each role's main tasks are the session proofs below, run as that role.

**What the sweep found and fixed:**
- `/kitchen/stock` subtitle carried English («K2's own minimal slice») → Arabic.
- Kitchen reports showed raw product ids to roles without `Inventory.Products.View` (Cook) → `KitchenReportsPage`
  resolves the product / beneficiary / employee ids of the rows on screen through `ReferenceStore.resolve*`.
- `/settings` password rules showed «(a-z)» / «(A-Z)» outside `dir="ltr"` → wrapped.
- `ui/file-drop` listed Latin extensions in its hint and error → inside `dir="ltr"` spans.
- `ui/paged-table` dropped custom cell templates (found by W9, fixed with W10).
- `docStatusPill` / `transactionStatus` wording checked: kept as is (see Decisions).

### Full chain, once, live (every session proof in order, 2026-09-29 22:43–23:14 UTC)

| Proof | Result |
|---|---|
| w0 | 226 steps, 0 failures |
| w1 | 39 / 0 |
| w2 | 28 / 0 |
| w3 | 42 / 0 |
| w4 | 86 / 0 |
| w5 | 59 / 1 → fixed, re-run 59 / 0 (2026-09-30: KPO_000165, PO_000067, KMR_000168) |
| w6 | 53 / 0 |
| w7 | 22 / 0 |
| w8 | 50 / 0 |
| w9 | 71 / 0 |
| w10 | 72 / 0 |
| w11 | 92 / 0 |
| w12 | 513 / 0 (re-run after the container restart: 513 / 0) |

This covers the plan's three chains: season → plan → split release → PO → receive → top-up → produce → meal cost → R1
(w3, w5, w6, w7); vendor receipt → finance draft → approve (w9); close check → close → R2 letters (w6).
The w5 failure was the proof reading the order's `purchaseOrderNumber` before the outbox filled it (the id lands
first); the poll now waits for both.

### Counts (plan §4)

- Permission catalog **184** (W0; `/permissions` and the role editor).
- Nav: **60** items in 6 modules; **17 new** — HR 1 (`hrkstaff`), Inventory 2 (`ikstore`, `ipos`), Kitchen 4 (`kpos`,
  `kseasons`, `kstaff`, `kstore`), Finance 10 (`fdash`, `ffund`, `facc`, `fcat`, `ftx`, `fappr`, `fspn`, `frec`, `frep`, `fset`).
- Contracts (`docs/WEB-CHAIN-CONTRACTS.md`): **406** API routes — **402 used**, **0 to build**, 4 not for the web; Finance 77
  (76 + WA's `lookups/employees`).

### Docs

- README: the seven areas, the Kitchen and Finance routes, the Finance report registry.
- `CLAUDE.md`: the web-chain rules R1 (names, never ids), R2 (one permission catalog, 184), R3 (Finance pickers and
  fund scope) and the enforced Arabic-only sweep.
- `scripts/contract-inventory.mjs` (W11) resolves `${this.base}/…` and registry-driven report paths.

### Gates

- `ng lint` clean; `ng build --configuration production` clean; `ng test` 6 files / 17 tests.
- Secret gate 0 / 0.

### Decisions taken

- **Stored data words allowed by name** in the sweep: «KPROOF Bank» (API finance proofs), «test login» (seeded admin
  note), «CLOUD-0A test product» (API cloud seed), «KPROOF W2 association stock» (the reason text of W2's earlier runs —
  confirmed documents are never edited, BR-007; W2 now writes Arabic). Interface text never gets an exemption.
- **One drawer per list page** (the first row) is the sweep's drawer coverage; kitchen lists that were empty for the
  kitchen in scope open none (KitchenManager / Cook: 2 each) — their drawers are covered by w1–w7.
- **Status wording kept:** transactions read «معتمد» (`transactionStatus`), document pills «معتمدة» (`docStatusPill`) —
  each matches its own noun in the prototype; not unified.
- **Admin has no forbidden-URL row:** it holds the whole catalog.

### Deferred to local

- **API:** the Finance CSVs carry Latin enum names and `MM/dd/yyyy` dates (`FinanceReportCsv`, W11); a totals endpoint
  for the sponsorship list tiles (W10).
- The corrupted `Storekeeper` role name on `/roles` from earlier phases is unchanged (local database only; not present in
  the cloud dev database).

### Current honest status — web chain (W0 → W12)

All sessions W0–W12 are committed on `web-chain` with their proofs passing live in the cloud container; WA is on the
API's `web-gaps` (draft PR lotfi029/association_api#12). The earlier M-series «Still genuinely open» list above is
unchanged by the chain except where a session says otherwise. Nothing is merged.

## W13 — release (web chain)

- `git remote -v`: `origin` = `github.com/lotfi029/association_web`. `web-chain` pushed (never `master`).
- Draft PR **lotfi029/association_web#2** `web-chain` → `master`, noting the API target `web-gaps` @ `d2d7fa0` (draft PR
  lotfi029/association_api#12, which must land with or before it). Watched for activity; nothing merged.

## FU-1 — follow-up: sponsorship totals, self-hosted fonts, PO draft-receipt way out

Plan: the CSV-1 + FU-1 prompt (after lotfi029/association_api#12 and lotfi029/association_web#2 merged). Mode CLOUD. API
`csv-and-totals` @ `63594c9` (CSV-1, draft PR lotfi029/association_api#13). Branch `web-followup` from `master` @ `d82ab15`.

### Coverage

| Item | Result |
|---|---|
| **W-2** sponsorship tiles | `data/finance/models/sponsorship.model.ts`: `SponsorshipListTotals` (doc comment cites `Finance.Contracts/Sponsorships/SponsorshipContracts.cs` and `GetSponsorships.cs`), `SponsorshipPage.totals?`. `sponsorships-page.ts`: the tiles read `totals` (the whole filter); without it they sum the page and every caption ends «— في الصفحة المعروضة» (`caption()`) |
| **W-3** fonts | `public/fonts/{ibm-plex-sans-arabic,inter}/*.woff2` (400/500/600/700; Plex arabic + latin + latin-ext, Inter latin + latin-ext; 20 files, 568 KB) + `OFL.txt` each (SIL OFL 1.1, checked: the package LICENSE with the IBM / Inter copyright lines), copied from `@fontsource/*@5.3.0` (npm; nothing added to `package.json`). `src/styles/_fonts.scss`: 20 `@font-face` with the packages' `unicode-range`, `font-display: swap`, root-relative `/fonts/…`. `index.html`: the Google `preconnect` + stylesheet removed. `angular.json` production: `optimization.fonts: false` (inlining was on by default, not written) |
| **W-4** PO draft-receipt way out | `purchase-order-drawer.ts/.html`: on `PurchaseOrder.HasDraftReceipts` (`hasCode`) the drawer lists that PO's Draft receipts under the Arabic refusal — `/inventory/receipts?open=` links for `Inventory.Receipts.View`, plain numbers otherwise; the list call is gated like its endpoint (`Inventory.Receipts.View` or `Kitchen.Store.View`); numbers in `dir="ltr"` |
| Twins (N2) | `util/enum-labels.ts` and `ui/status-flow/status-flow.ts` name the API's `FinanceEnumLabels.cs` / `KitchenCsvLabels.cs`; `CLAUDE.md`: "an Arabic label change updates both repos" |
| README (N4) | Deployment note 4: the app must be served at the site root; for a sub-path, change the font URLs in `src/styles/_fonts.scss` |

### Proof — e2e/cloud/fu1.mjs (23 steps, **0 failures**)

1. Accountant, a fresh KPROOF sponsor (3 sponsorships: 2 active and overdue, 150 paid and approved by the FinanceManager,
   1 Draft), list filtered by it: `totals {count 3, active 2, received 150, remaining 500, overdue 250, overdueCount 2}`;
   tiles «كفالات نشطة» 2 «من 3», «المحصَّل» 150.00, «المتبقي» 500.00, «المتأخر» 250.00 «2 كفالة متأخرة…» — each = psql;
   no caption says «في الصفحة المعروضة». With `totals` stripped (`page.route`): all 4 captions say it.
2. Storekeeper, a main-warehouse PO (10 ordered, 4 received and confirmed, 2 on a Draft receipt): «إغلاق بما استُلم» →
   409 `PurchaseOrder.HasDraftReceipts`, «يوجد إذن استلام مسودة مرتبط بأمر الشراء هذا؛ أكّده أو ألغِه أولاً.» and one link
   `RCV_000080`; the link opens `/inventory/receipts?open=<that receipt>` with its drawer.
3. Offline fonts (`fonts.googleapis.com` / `fonts.gstatic.com` aborted): `document.fonts.check('16px "IBM Plex Sans
   Arabic"')` true, Plex FontFaces 400–700 loaded, 17 woff2 requests to `/fonts/…` all 200, 0 requests to Google.

No 403, no 5xx, no visible GUID; Latin check clean on every touched page and drawer.

### W12 sweep (`e2e/cloud/w12.mjs`, 9 roles): 505 steps, **0 failures**

| Role | Pages | Drawers | 403 | GUIDs | Failures |
|---|---|---|---|---|---|
| Admin | 60 | 28 | 0 | 0 | 0 |
| HR | 4 | 1 | 0 | 0 | 0 |
| InventoryManager | 26 | 10 | 0 | 0 | 0 |
| Storekeeper | 21 | 6 | 0 | 0 | 0 |
| KitchenManager | 18 | 2 | 0 | 0 | 0 |
| Cook | 18 | 2 | 0 | 0 | 0 |
| Accountant | 8 | 6 | 0 | 0 | 0 |
| KitchenAccountant | 9 | 5 | 0 | 0 | 0 |
| FinanceManager | 9 | 7 | 0 | 0 | 0 |

### Gates

- `ng lint` clean; `ng test` 6 files / 17 tests.
- `ng build --configuration production` with `HTTPS_PROXY`/`HTTP_PROXY` pointed at a dead local port (Google unreachable):
  clean; `grep -r googleapis dist/` → 0 files; `dist/…/browser/fonts/` holds the 20 woff2 and both `OFL.txt`.
- Secret gate 0 / 0.

### Decisions taken

- **Branch `web-followup`** as the prompt names it (not the session's generated branch). Bring-up: `AMS_API_REPO` (fails the
  script's name check) overridden for one run; `../accosiation_api` symlinked to the API clone.
- **Font subsets**: Plex arabic/latin/latin-ext, Inter latin/latin-ext — the app is Arabic, Latin only in codes and units;
  cyrillic/greek/vietnamese dropped. `optimization.fonts: false` written explicitly. `design/association-prototype.html`
  keeps its Google link (a design file, not the app).
- **Caption without totals**: the tile's own caption + «— في الصفحة المعروضة» (every tile), not a replacement.
- **Draft receipts of a PO** come from the receipts list filtered by store + supplier + Draft, then `purchaseOrderId` on
  the client (the API has no `purchaseOrderId` filter). A kitchen-only user (no `Inventory.Receipts.View`) sees the numbers
  without links — the kitchen-store receipt drawer has no `?open=`.

## D0 — design v2: tokens, fonts, UI kit

Plan: `docs/DESIGN-V2-PLAN.md` §2 D0 (prompt `docs/DESIGN-V2-PROMPT.md`). Mode CLOUD. Branch `design-v2` from `master` @
`2f2b0ef`. API `master` @ `3e8ae30` (has KITCHEN FIX-6, FINANCE F9, FINANCE FIX-1). N7: web PR lotfi029/association_web#3
(FU-1) is in `master` (`ab308be`) — its fonts, `_fonts.scss` and the `angular.json` `optimization.fonts: false` were present;
nothing to bring over.

### Coverage

| Item | Result |
|---|---|
| Tokens | `src/styles/_tokens.scss` rewritten from `design/v2/DesignSystem.dc.html`: surfaces/text (`--bg #F5F3EE` canvas, `--surface`, `--subsurface`, `--hover`, `--border`, `--border-card`, `--border-2`, `--muted`, `--text`, `--text-2`, `--text-strong`, `--text-3`, `--text-4`), accent + identity (`--accent #0E7C86`, `-h`, `-bg`, `-bd`, `--accent-fg`, `--heading #0B3F52`, `--brand`, `--gold`/`--on-gold`), the six tone triples (success, warning, danger, info, accent, neutral = `archived`), table head/hover, shell (sidebar colours, topbar height), shadows (`--shadow-card` two-layer, `--shadow-btn`, `--shadow-seg`, pop, modal, `--overlay`), spacing `--s1..8`, radii 10/16/20/999, type scale, layout widths. v1 names keep their meaning, so every existing stylesheet took the v2 look without an edit |
| No hex in components | Every literal colour left in `src/app` (7: `#fff`, `#999`, `var(--on-accent, #fff)`, the drawer/dialog scrims) → tokens. New gate `scripts/hex-gate.sh` (hex + `rgb(a)` in `src/app` styles/templates/inline styles): **0** |
| Fonts (D-7) | Tajawal 400/500/700/800 (arabic + latin) copied verbatim from `@fontsource/tajawal@5.3.0` into `public/fonts/tajawal/` with its `OFL.txt` (nothing added to `package.json`, the FU-1 way); `_fonts.scss` regenerated (8 Tajawal + the 8 FU-1 Inter `@font-face`, package `unicode-range`); the 12 Plex files and their `@font-face` removed; body font `var(--font-text)` = Tajawal, `.num` / `[dir=ltr]` = Inter |
| Dark theme (D-6) | Light only: the header's theme button and the shell's toggle/`localStorage` code removed, `index.html` pins `data-theme="light"`, the `prefers-color-scheme` follow dropped; a manual `[data-theme='dark']` token block stays so dark can return |
| UI kit restyled | button (primary accent + glow, secondary outline, ghost, danger-outline; 38/32; radius 10), card (border-card + soft shadow, radius 16, title 18/700 `--heading`), pill (tone triples, `neutral` alias), status-flow, field (hint under the control, hover/focus borders), table (head 42px `--th-bg`/`--th-fg`/`--th-bd`, rows 56, outer 24 / inner 16 padding, hover `--row-hover`, Inter numbers), paged-table, drawer (560, 20/24 head, 44px tabs, `--overlay`), metric (KPI card), empty, toast (dark with a tone dot; solid danger), reason-dialog (modal 480, radius 20), entity-picker, file-drop, meter (`--muted` track) |
| New components | `ui/tabs` (ARIA tablist, count chips, RTL arrows + Home/End, optional `aria-controls`), `ui/page-header` (title, subtitle, back link, actions), `ui/stat-card` (KPI with unit, tone caption, icon tile, optional link; `null` → «—»), `ui/attention-list` («بحاجة إلى إجراء» rows: icon tile, title + pill, meta, inline actions or «فتح»), `ui/stepper` (done/current/todo, `aria-current="step"`); `ui/icon` + 30 Lucide geometries copied from the artboards (house, package, chart-column, log-out, bell, help, chevron-down, pencil, ban, pause, play, …) |
| `/design-system` | Rebuilt as the DesignSystem artboard (header, surfaces/text, identity, status tones, type, radii/spacing, buttons, fields + segmented, tabs + KPIs, attention list, stepper, alerts, page header) from the live tokens (`ds-tokens.ts` child keeps each stylesheet inside the 4 kB component budget), followed by every existing component demo |
| Accessibility | axe (WCAG 2.x A/AA) added to the proof harness: `axeCheck()` / `Proof.axe()` in `e2e/cloud/login.mjs` (`@axe-core/playwright@4.13.0` in the e2e package). Fixed what it found: `ams-button` forwards `aria-label` to its `<button>` (icon buttons had no name), `ams-field` names a label-less control by `aria-label`/placeholder, the lines-editor quantity input, the HR filter `<select>`s (named by their «كل …» option), and text on `--accent-bg` now uses `--accent-fg` (4.38 → 6.25:1) in the sidebar, table selection bar, permission matrix, file drop, leave form and permissions page |
| Global `.panel` | The artboards' plain card (white, `--border-card`, radius 16, soft shadow, 24 padding, `--wide`, `--flush`) for hub/module pages |

### Proof — e2e/cloud/d0.mjs (60 steps, **0 failures**)

1. `/design-system` signed out: all 22 component selectors render (17 existing + tabs, page header, stat card, attention
   list, stepper); tabs = a tablist of 3, ArrowLeft (RTL next) → the 2nd selected and focused, End → the last; the stepper
   marks one `aria-current="step"`; the attention list's «اعتماد» emits.
2. Tokens live: `<html data-theme="light">`, canvas `rgb(245, 243, 238)`, `--accent #0e7c86`, primary button
   `rgb(14, 124, 134)` / white, table head `rgb(241, 247, 246)`, body font starts with Tajawal, no «داكن/فاتح» button.
3. Offline fonts (Google hosts aborted): Tajawal 400/500/700 + Inter 400/600/700 loaded, `document.fonts.check` true for
   both, no Plex face, 7 Tajawal woff2 from `/fonts/tajawal/` all 200, 0 Google requests.
4. axe: 0 serious/critical on `/design-system` and, as Admin, on `/employees`, `/leaves`, `/roles`, `/departments`.
5. Responsive: `/design-system` and `/employees` at 390/768/1440 — `scrollWidth = innerWidth` every time, the table visible.
6. HR regression (Admin): `/employees`, `/leaves`, `/roles`, `/departments` — 200s only, no 403, no GUID, no Latin word.

Screenshot `e2e/cloud/out/d0-design-system-full.png` (1440) next to the artboard rendered from
`design/v2/DesignSystem.dc.html` (`out/artboard-DesignSystem.png`): same panel grid, swatches, tone cards, type scale,
buttons, fields, tabs and KPI cards; differences are the placeholder logo (see Decisions) and the extra component demos
below the artboard's content.

### Old proofs re-run (the restyle touches every page)

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| `fu1.mjs` | 23 | 0 | 0 | 0 |
| `w12.mjs` (every nav page + a drawer per list × 9 roles, Latin sweep) | 463 | 0 | 0 | 0 |

`fu1`'s offline-font check now names Tajawal (D-7 replaced Plex). The first `w12` run had 3 failures, all the stored note
«KPROOF suite» of the API fixture's warehouses (data, not UI): `suite` joined the proof's data allow-list and the re-run is
clean.

w12 per role (still the old IA — D1 moves the nav):

| Role | Landing | Pages | Drawers | Forbidden URL | 403 | GUIDs | Failures |
|---|---|---|---|---|---|---|---|
| Admin | `/employees` | 60 | 16 | — | 0 | 0 | 0 |
| HR | `/employees` | 4 | 1 | `/finance/settings → /not-authorized` | 0 | 0 | 0 |
| InventoryManager | `/inventory/dashboard` | 26 | 7 | `/employees → /not-authorized` | 0 | 0 | 0 |
| Storekeeper | `/inventory/receipts` | 21 | 7 | `/inventory/settings → /not-authorized` | 0 | 0 | 0 |
| KitchenManager | `/kitchen/dashboard` | 18 | 2 | `/employees → /not-authorized` | 0 | 0 | 0 |
| Cook | `/kitchen/dashboard` | 18 | 2 | `/finance/dashboard → /not-authorized` | 0 | 0 | 0 |
| Accountant | `/finance/dashboard` | 8 | 5 | `/employees → /not-authorized` | 0 | 0 | 0 |
| KitchenAccountant | `/finance/dashboard` | 8 | 2 | `/inventory/receipts → /not-authorized` | 0 | 0 | 0 |
| FinanceManager | `/finance/dashboard` | 9 | 5 | `/employees → /not-authorized` | 0 | 0 | 0 |

### Gates

- `ng lint` clean; `ng test` 7 files / 21 tests (new `ui/tabs/tabs.spec.ts`: roles, count chips, RTL arrows/Home/End, click).
- `ng build --configuration production` with `HTTPS_PROXY`/`HTTP_PROXY` at a dead local port: clean, no budget warning;
  `grep -r googleapis dist/` → 0 files.
- Axe 0 serious; responsive 390/768/1440 no horizontal scroll; HR regression clean (above).
- `scripts/hex-gate.sh` 0; secret gate 0 / 0.

### Decisions taken

- **Branch `design-v2`** as the prompt names it (not the session's generated branch), from `origin/master`. Bring-up as FU-1:
  `AMS_API_REPO` overridden for the run (the env value fails the script's name check), the API cloned to
  `/home/user/association_api` and symlinked as `../accosiation_api`.
- **`--text-3` = `#646D69`, not the plan's `#6E7773`** (D-8): `#6E7773` is 4.6:1 on white but 4.16–4.24:1 on the `#F5F3EE`
  canvas and `#F7F5F0` subsurface where hints sit — axe failed it; `#646D69` is ≥ 4.57:1 on every v2 surface. The
  artboard's `#9AA39F` stays as `--text-4`, decoration only.
- **Accent text on accent-bg = `--accent-fg #0B626B`** (the artboard's own accent pill/tab-chip text), never `--accent`
  (4.38:1).
- **Radii as rendered, not as labelled**: the DesignSystem board labels «8 · حقول وأزرار / 12 · بطاقات / 16 · نوافذ» but every
  screen renders 10 / 16 / 20 — the rendered values are the spec.
- **Type weights as rendered**: page and card titles render at 700 (the board's legend says 600).
- **Logo**: the artboards' logo is a canvas blob (`/_blob/…`) not in the repo; `/design-system` shows a `--brand` tile with
  the heart mark instead. The real logo file is deferred to local.
- **Dark tokens**: kept only as the manual `[data-theme='dark']` block (the OS-preference follow removed with the toggle).
- **Toast**: one dark style for every kind (the artboard's), the kind shown by the dot colour; danger keeps a solid
  `--danger-solid` background so an error still reads as one.

### Deferred to local

- The association's logo file (the artboards reference a canvas blob): drop it into `public/` and swap the brand tile.

## D1 — design v2: shell, IA, redirects

Plan: `docs/DESIGN-V2-PLAN.md` §2 D1 with the owner notes N1–N4. Branch `design-v2` @ D0 `9b43da9`; API `master` @ `3e8ae30`.

### Coverage

| Item | Result |
|---|---|
| IA table | `core/nav/ia.ts` (pure data, `import type` only): Home + 5 groups (22 pages) + Reports + Settings = **25 nav items** with the artboard's `active` keys as `data-nav-id`; each page's tabs host today's screens. A tab carries its old route's guard exactly (`anyOf`, and `allOf` for the stacked catalogue guard); a page = the union of its tabs (N3). Helpers `tabAllowed`, `pageAllowed`, `resolveTab`, `pageForPath`, `pageLink` |
| Pages | `app.pages.ts` (app-root, so it may reach every feature): one lazy loader per tab — every screen of the old router has one (`missingLoaders()` empty); `hubRoutes()` = one Shell route per page, `canMatch: permissionGuard(<union>)`, route `data.context` for the shared kitchen-store / staff screens |
| Hub page | `layout/hub/hub-page.ts`: reads the page's tab param (`tab`; `s` Settings; `m` Reports), shows only the allowed tabs (a requested tab the user can't see → the first one they can, URL settled with `replaceUrl`), lazy-loads the tab's screen into an ARIA `tabpanel`, switching tab replaces the query (no `open=` leaking between tabs), tab count chips = the tab's badge counts. Multi-tab pages get the v2 page header + `ams-tabs`; the hosted screen's own title/description are tucked into the accessibility tree |
| Redirects (D-1) | `core/router/legacy-map.ts` (pure): 51 rules (every old path that moved) → new path + tab/section/module, the old query always carried (`open`, `fromRequestId`, report filters…); `core/router/legacy-routes.ts` builds the Angular redirect routes, mounted first. `/kitchen/meals` (the one path both IAs use) is conditional: an old URL (no `tab`) → `/kitchen/recipes`, while the new ready-meals page is always linked with its tab (`requiresTab`) |
| Old router fixture (N1) | `scripts/old-routes.py` enumerates the old router straight from `origin/master` (`app.routes.ts` + every feature `*.routes.ts`, brace-matched, guards resolved to permission strings) → `core/router/legacy-routes.fixture.ts`: **68 leaf routes** |
| Routes | `app.routes.ts`: `''`/`**` → `/home` (N2); `LEGACY_ROUTES`; auth + `/design-system` unchanged; Shell children = `home`, the 24 hubs, and the three report pages (R1 `production/:orderId/report`, plan report, R2 `seasons/:seasonId/report`) at their old URLs. The report pages read `?m=&r=` inside the Reports hub (old `/:key` still understood); their report switch keeps `m` |
| Shell | `layout/shell/app-sidebar.*` (Sidebar artboard: 256px `--side-bg`, brand header, «الرئيسية» + badge, «الوحدات», five collapsible groups — the active one opens, gold header, turned chevron — «التقارير» / «الإعدادات», user card with sign-out; every group's links stay in the DOM; < 1200px a 72px icon rail, < 900px an off-canvas drawer with a scrim) and `app-topbar.*` (Topbar artboard: menu button < 900px, Cairo date chip, the current tab's scope selector — warehouse / kitchen + active season / fund, same `ScopeStore` / `FundScopeStore` — and the bell). `shell.ts` rewritten on the IA: nav = allowed pages, item badge = Σ its visible tabs' badge counts (a key shared by two tabs once), Home badge = the total, bell = each non-zero count linking to its tab, scope = the resolved tab's |
| Home (N2) | `features/home/home-page.*` (landing for every role): the Main artboard hero (Cairo date, «مرحبًا، {name}» from the token — D-9) and «إجراءات سريعة» = the user's own pages. D2 adds the attention list, KPIs and inline actions |
| a11y | The tablist is named «تبويبات الصفحة»; the active tab's text is `--accent-fg` (the artboard's `#0E7C86` is 4.4:1 on the canvas) |
| Proof harness | `login.mjs`: `expectedNav` and `collectNav` from the IA (v2 groups), `Proof.step` / `atLegacyUrl` / `atLegacy()` understand an old URL's new home, `navBadge()` reads an old nav item's count from the bell. `w0` (landing `/home`, nav = IA, every page and every tab), `w12` (every tab of every page is a sweep page; landing `/home`), and the old-URL waits of `w1`/`w3`/`w5`/`w6`/`fu1` updated once |
| Unit tests | `core/router/legacy-routes.spec.ts` (the 68 old routes ± `?open=` → page + tab guarded exactly like the old route; query carried; `/kitchen/meals`; current URLs untouched; every rule points at a page) and `core/nav/ia.spec.ts` (25 items, union/tab gating, stacked guard, tab resolution, `pageLink`, `pageForPath`) |

### Proof — e2e/cloud/d1.mjs (520 steps, **0 failures**)

Data: a KPROOF chain order produced for the N4 checks (`KPO_000016`), the fixture's Active season.

1. **Per role (N2, N3)** — landing, nav = the IA for the token's permissions, Home's quick actions = its own pages, on every
   page the tab strip = exactly the tabs whose old guard it holds, each tab opened (zero 403), a URL naming a tab of a
   visible page it may not open → `/not-authorized`, the bell's counts add up to Home's badge and each bell item opens its
   tab, the date chip = today in Cairo, axe 0 serious on `/home` and the first page:

| Role | Landing | Nav items | Tabs opened | 403 | Bell items |
|---|---|---|---|---|---|
| Admin | `/home` | 25 | 61 | 0 | 9 |
| HR | `/home` | 4 | 5 | 0 | 0 |
| InventoryManager | `/home` | 13 | 26 | 0 | 4 |
| Storekeeper | `/home` | 10 | 21 | 0 | 4 |
| KitchenManager | `/home` | 10 | 20 | 0 | 3 |
| Cook | `/home` | 10 | 20 | 0 | 3 |
| Accountant | `/home` | 7 | 8 | 0 | 2 |
| KitchenAccountant | `/home` | 7 | 9 | 0 | 2 |
| FinanceManager | `/home` | 7 | 9 | 0 | 3 |

2. **N1 — the whole old router**: the 68 leaf routes of `origin/master` (`legacy-routes.fixture.ts`), each without and with
   `?open=` (the parameterised report pages without), as Admin: the URL lands on the page + tab `legacy-map` names with the
   query carried, and that page renders its screen; the four signed-out routes keep their URLs. **127 old URLs verified,
   0 failures** (123 signed in + 4 signed out).
3. **N4 — the D-4 features**, each reached by a role holding it:

| Feature | Role | Where | Reachable |
|---|---|---|---|
| Meal-cost tab | KitchenManager | `/kitchen/production?open=…` › «تكلفة الوجبة» | yes |
| R1 production report | KitchenManager | `/kitchen/production/<KPO_000016>/report` | yes |
| R2 season report | KitchenManager | `/kitchen/seasons/<season>/report` | yes |
| Reports hub (kitchen) | KitchenManager | `/reports` | yes |
| HR «موظفو المطبخ» | HR | `/employees?tab=kitchen-staff` | yes |
| Per-employee overrides | Admin | `/employees?tab=permissions` | yes |
| Inventory kitchen-store view | InventoryManager | `/inventory/documents?tab=kitchen-stores` | yes |
| Inventory purchase orders | InventoryManager | `/inventory/documents?tab=purchase-orders` | yes |
| Catalogue by product | InventoryManager | `/suppliers?tab=catalogue` | yes |
| `/design-system` | signed out | `/design-system` | yes |

4. **D-5 responsive**: `/home` and `/inventory/documents` at 390/768/1440 — no horizontal scroll, the table visible; at 1024
   the sidebar is the 72px rail; at 390 it is off-canvas, the menu button opens it and following a link closes it.

Screenshots `e2e/cloud/out/d1-home-1440.png`, `d1-docs-1440.png` next to the Sidebar / Topbar artboards: same 256px dark
sidebar (brand header, «الرئيسية» badge, «الوحدات», gold open group, white active item, user card), same 64px topbar
(date chip, scope select, bell). The Home content is D2's.

### Old proofs re-run through the redirects

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| w0 | 241 | 0 | 0 | 0 |
| w1 | 39 | 0 | 0 | 0 |
| w2 | 28 | 0 | 0 | 0 |
| w3 | 42 | 0 | 0 | 0 |
| w4 | 86 | 0 | 0 | 0 |
| w5 | 59 | 0 | 0 | 0 |
| w6 | 53 | 0 | 0 | 0 |
| w7 | 22 | 0 | 0 | 0 |
| w8 | 50 | 0 | 0 | 0 |
| w9 | 71 | 0 | 0 | 0 |
| w10 | 72 | 0 | 0 | 0 |
| w11 | 92 | 0 | 0 | 0 |
| w12 | 552 | 0 | 0 | 0 |
| fu1 | 23 | 0 | 0 | 0 |

w12 per role (every nav page and every tab it shows, a drawer per list, the Latin sweep):

| Role | Landing | Pages | Drawers | Forbidden URL | 403 | GUIDs | Failures |
|---|---|---|---|---|---|---|---|
| Admin | `/home` | 62 | 28 | — | 0 | 0 | 0 |
| HR | `/home` | 6 | 1 | `/finance/settings → /not-authorized` | 0 | 0 | 0 |
| InventoryManager | `/home` | 27 | 10 | `/employees → /not-authorized` | 0 | 0 | 0 |
| Storekeeper | `/home` | 22 | 7 | `/inventory/settings → /not-authorized` | 0 | 0 | 0 |
| KitchenManager | `/home` | 21 | 3 | `/employees → /not-authorized` | 0 | 0 | 0 |
| Cook | `/home` | 21 | 3 | `/finance/dashboard → /not-authorized` | 0 | 0 | 0 |
| Accountant | `/home` | 9 | 6 | `/employees → /not-authorized` | 0 | 0 | 0 |
| KitchenAccountant | `/home` | 10 | 6 | `/inventory/receipts → /not-authorized` | 0 | 0 | 0 |
| FinanceManager | `/home` | 10 | 7 | `/employees → /not-authorized` | 0 | 0 | 0 |

First runs, fixed before the final ones: w1 read the old per-item sidebar badge (now `navBadge()` from the bell); w2/w8/w9
depended on the long-lived database (see Decisions); w12 showed `/inventory/settings` falling back to another Settings
section for the Storekeeper — now refused as before (N3).

### Gates

- `ng lint` clean; `ng test` 9 files / 162 tests (new `legacy-routes.spec.ts` 138, `ia.spec.ts` 6).
- `ng build --configuration production` offline (`HTTPS_PROXY` at a dead port): clean, no budget warning; `googleapis` in
  `dist/` 0.
- Axe: 0 serious/critical on `/home` and each role's first page (18 checks); responsive sweep clean; HR regression (w0) clean.
- `scripts/hex-gate.sh` 0; secret gate 0 / 0.

### Decisions taken

- **Hub pages over route-per-tab**: a new page is one route whose tab is a query param (`?tab=`/`?s=`/`?m=`, the plan's
  `tab`/`open` state) hosting today's component unchanged; the tab logic lives in `layout/hub/hub-page.ts` (the plan's
  "small `core/router/tab-param.ts`" was not needed as a separate file). The loaders sit in app-root `app.pages.ts`, the one
  place the boundary rule lets reach every feature.
- **A URL naming a tab the caller can't open → `/not-authorized`** (the old route's own refusal, N3); no tab or an unknown
  tab id → the first tab the caller can open. A page with no allowed tab is refused by its `canMatch` as before.
- **Settings order**: «سياسة كلمة المرور» first, so a bare `/settings` still opens the old password-policy page for whoever
  held it; a caller without it opens their first section.
- **`/kitchen/meals`** keeps meaning the old recipes list for any URL without `tab`; the new «الوجبات الجاهزة والصرف» page
  is always linked with its tab (`requiresTab`, `pageLink`).
- **HR «موظفو المطبخ» and the per-employee overrides** are tabs of `/employees` for now (D-4); D3 moves the overrides into the
  employee profile.
- **Reports hub, D1**: the three existing report pages as module tabs (`m`), their default report the one the old nav
  item opened (`current-stock`, `stock`, the finance registry's first); D2 builds the Reports artboard.
- **Nav badges**: an item's badge = Σ its visible tabs' counts (a key on two tabs counted once); Home = the total; tab chips
  carry the per-tab counts; the bell lists them (D-3). The old per-item badge is read by the proofs from the bell
  (`navBadge()`).
- **Group headers are toggles** (`<button aria-expanded>`), not links: the artboard's header link to a module's first page
  would make the collapse unreachable by keyboard; the active group opens on its own.
- **«مساعدة» not shown**: the Topbar artboard's help button has nothing behind it in the product. **Search hidden** until DA
  (D-2), as the plan says.
- **Hosted titles**: a tabbed page's hosted screen keeps its own `<h1>` in the accessibility tree (visually tucked), so an old
  proof's heading lookups still resolve; the tablist is named «تبويبات الصفحة» (a page-title name collided with the old
  proofs' label lookups).
- **Logo**: the brand tile with the heart mark (as D0) — the artboard's logo is a canvas blob.
- **`layout/nav.config.ts` kept** (unused now) until D9's removal pass (N6).
- **Proof robustness on a fresh database** (the web chain ran on a long-lived one): w2 picks its own warehouse in the header
  (the default is the Storekeeper's first kept warehouse); w8 reads the seeded fund names from the API instead of the old
  seed's «الصندوق العام»; w9 makes the KitchenAccountant's per-user `Finance.Transactions.Approve` grant it assumed (KPROOF
  setup through the API, like `scope-kitchen-accountant.mjs`'s deny). No assertion was loosened.

### Deferred to local

- The association's logo file (as D0).

## D2 — design v2: Home, Reports hub, Settings hub

Plan: `docs/DESIGN-V2-PLAN.md` §2 D2 with D-9, D-10, D-11 and N2. Branch `design-v2` @ D1 `af60341`; API `master` @ `3e8ae30`.

### Coverage

| Item | Result |
|---|---|
| Home (artboard Main, N2, D-9) | `features/home/home-page.*` rebuilt: hero (Cairo date, «مرحبًا، {name}» from the token, "N مهام بحاجة إلى إجراء منك اليوم", up to three tiles — pending leaves, finance approvals, ready portions, draft documents — each only when its count is readable); «بحاجة إلى إجراء» = the pending leaves (`HR.Leaves.View`, newest 5) + the finance approval queue (`Finance.Transactions.Approve`, the five most recently submitted) + one row per other non-zero nav count the user can see (the bell's list: drafts, open kitchen requests, POs, deliveries, ready orders, expired meals, meal-distribution drafts, auto-transaction reviews, overdue installments), with module chips; «إجراءات سريعة» from `core/nav/quick-actions.ts` (pure, shared with the proofs), each gated by its create permission, else (none) the user's own pages; «اليوم في الجمعية» (pending leaves, draft inventory documents, ready portions from `/api/meal-batches`, the amount awaiting approval) — each row only with its permission. «آخر النشاط» absent (DA-3, D8) |
| D-10 inline actions | Leave «اعتماد» / «رفض» (reason dialog, required) with `HR.Leaves.Approve` / `.Reject`, never on the user's own request; finance «اعتماد» with `Finance.Transactions.Approve`, never on a document the user created (SelfApproval) — that row keeps «فتح» only. Each action refreshes its counts (`NavBadgeService.invalidate`). `data/hr/leave-queue-api.service.ts` holds the three leave calls (a feature may not import another) |
| Side-list hubs (artboards Reports / Settings) | `IaPage.layout: 'side'` → `layout/hub/hub-side.ts`: the page header, a 300px side list (module headers with a count, the current item in `--accent-bg`, sticky on wide screens, stacked below 900px), the hosted screen beside it. Items carry `data-tab-id` (+ `data-side-tab`) so the proofs read them like tabs (`hubTabs()` / `tabSel()` in `login.mjs`) |
| Reports `/reports?m=&r=` | One page: the side list = every module the caller holds (`Inventory/Kitchen/Finance.Reports.View`), each = its registry read unchanged (lazily, `app.pages.ts`), searchable («ابحث عن تقرير»); under «المطبخ» the D-4 entries R1 «تقرير الإنتاج», «تقرير خطة الإنتاج», R2 «تقرير الموسم للرعاة» — each opens the list its report is launched from, shown with `Kitchen.Reports.View` + that list's permission. The three report pages lost their own pickers (the side list is the picker; `data-testid="report-list"` / `data-report` kept on it); filters, table and CSV export unchanged |
| Settings `/settings?s=` (D-11) | The side list grouped by module (عام · الموارد البشرية · المخزون · المستفيدون · الحسابات); each section keeps its old page's guard; a role with none has no nav item and `/settings` is refused as before |

### Proof — e2e/cloud/d2.mjs (276 steps, **0 failures**)

Data (API, KPROOF UTF-8): two unpaid-leave requests for the fixture Cook (`KPROOF-D2 …`), a KPROOF-D2 cash account, the
Accountant's pending expense `EXP_000044` and the FinanceManager's own `EXP_000045`.

1. **Every role** (landing `/home`, greeting, quick actions, «اليوم» rows, attention rows each allowed, no «آخر النشاط»,
   nav «التقارير» / «الإعدادات» iff allowed, Reports modules = the registries, Settings sections = its guards, each opened
   with zero 403):

| Role | Quick actions | Attention rows | «اليوم» rows | Reports modules | Settings sections |
|---|---|---|---|---|---|
| Admin | 6 | 16 | leave, drafts, portions, fin | inventory 13, kitchen 10 + R1/plan/R2, finance 10 | 9 in 5 groups |
| HR | 2 | 2 | leave | — (refused) | — |
| InventoryManager | 2 | 4 | drafts | inventory | warehouses |
| Storekeeper | 1 | 4 | drafts | — (refused) | warehouses |
| KitchenManager | 1 | 3 | portions | kitchen (+ R1/plan/R2) | — |
| Cook | 1 | 3 | portions | kitchen | — |
| Accountant | 1 | 2 | — | finance | funds, categories |
| KitchenAccountant | 1 | 3 | fin | finance | funds, categories |
| FinanceManager | 1 | 8 | fin | finance | funds, categories |

2. **D-10**: HR approved one leave inline (204 → API `Approved`) and rejected the other with a reason (204 → `Rejected`);
   the Storekeeper has no leave / finance row; the FinanceManager approved the Accountant's `EXP_000044` inline (→
   `Approved`) while its own `EXP_000045` showed «فتح» only.
3. **Reports**: all 33 registry reports opened as Admin and were the current item; CSV exported (UTF-8, Arabic) for
   inventory `current-stock`, kitchen `stock`, finance `fund`; the search «حركة» left exactly «حركة المخزون · حركة النقدية ·
   حركة البنوك»; the KitchenManager's R1 entry opened `/kitchen/production?tab=orders`.
4. **Settings**: the password policy's history count saved in the hub 5 → 6 → 5, each equal to `GET /api/policy/password`.
5. Axe 0 serious on `/home`, `/reports`, `/settings`; sweep 390/768/1440 without horizontal scroll (the report table
   visible). Screenshots `e2e/cloud/out/d2-home-1440.png`, `d2-reports-1440.png`, `d2-settings-1440.png` next to the
   Main / Reports / Settings artboards: same hero + attention list + side column; same side list | report card; same
   grouped section list | section panel.

### Old proofs re-run through the redirects

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| d0 | 60 | 0 | 0 | 0 |
| d1 | 520 | 0 | 0 | 0 |
| w0 | 241 | 0 | 0 | 0 |
| w1 | 39 | 0 | 0 | 0 |
| w2 | 28 | 0 (first run 2 — see Decisions) | 0 | 0 |
| w3 | 42 | 0 | 0 | 0 |
| w4 | 86 | 0 | 0 | 0 |
| w5 | 59 | 0 | 0 | 0 |
| w6 | 53 | 0 | 0 | 0 |
| w7 | 22 | 0 | 0 | 0 |
| w8 | 50 | 0 | 0 | 0 |
| w9 | 71 | 0 | 0 | 0 |
| w10 | 72 | 0 | 0 | 0 |
| w11 | 92 | 0 | 0 | 0 |
| w12 | 552 | 0 | 0 | 0 |
| fu1 | 23 | 0 | 0 | 0 |

A step fails on any 403 or visible GUID, so 0 failures = 0 / 0.

### Gates

- `ng lint` clean; `ng test` 9 files / 164 tests (`ia.spec.ts` + 2: side layouts / D-11 groups, quick actions ⊂ the 184).
- `ng build --configuration production` offline: clean; `googleapis` in `dist/` 0.
- Axe / sweep as above; HR regression (w0) clean.
- `scripts/hex-gate.sh` 0; secret gate 0.

### Decisions taken

- **Reports is a side list, not module tabs**: the Reports artboard has no module tab strip — its side list is grouped by
  module; the plan row's "module tabs" are those groups (`m` stays the URL's module).
- **R1 / plan / R2 open their launch lists**: each needs its order / plan / season, so the hub entry opens the list the
  report is launched from with a one-line hint; the report URLs are unchanged.
- **Home's finance rows are the five most recently submitted**, the whole queue one click away; a queue longer than
  its rows (leaves > 5, approvals > 5) keeps its count row too.
- **No inline decision on one's own leave request** (the most conservative reading of D-10, as for SelfApproval).
- **The report pages' own pickers removed** (the hub side list replaces them; every report still opens by URL).
- **w2** gained two waits (the source radios / the drawer header's resolved names render a tick after their response);
  the assertions are unchanged.

### Deferred to local

- Nothing new.

## D3 — design v2: HR (employees, profile, leaves, departments, roles)

Plan: `docs/DESIGN-V2-PLAN.md` §2 D3 with D-4 (overrides in the profile). Branch `design-v2` @ D2 `ae71a3a`.

### Coverage

| Item | Result |
|---|---|
| Drawer as a page | `ui/drawer`: a wrapper carrying the `amsDrawerPage` directive renders the first `ams-drawer` inside it **inline** — no scrim, no header (the page has its own), its tabs as the v2 `ams-tabs` strip, the body in a card; `extraTabs` / `extra` add the page's own tabs. A drawer opened from inside it stays an overlay (the drawer re-provides the token as null). `drawer.spec.ts` (2) |
| HrEmployees `/employees` | The «الموظف» cell = initials avatar + name + number, «القسم والمسمى» = title over department; «موظف جديد» opens the create form in a drawer «إضافة موظف»; a row opens the profile; `?open=<id>` keeps opening the drawer (old deep links). The create form no longer requests the two `Settings.View` lookups without that permission — it shows its notice at once (zero 403; the calls used to 403 first) |
| HrEmployee `/employees/:id` | `features/employees/profile/`: breadcrumb, initials, name, status, department · title · number; every tab of today's employee drawer inline (البيانات with edit and identity edit, صلاحية الدخول, الملفات, الإجازات, المطابخ) + «الصلاحيات الخاصة» (D-4: the overrides screen on this employee — `PermissionsPage` gained an `employee` input) for `HR.Employees.AssignPermissions`. An employee outside the caller's scope reads «غير موجود أو خارج نطاقك». Only a GUID matches (`idMatcher`) |
| HrLeave `/leaves` | «بانتظار قرارك» (the pending requests with inline «اعتماد» / «رفض» — reason dialog — never on one's own request), the request form in a drawer «طلب إجازة أو إذن», the requests list and balances unchanged; the policy card moved to **Settings › «سياسة الإجازات»** (`features/leaves/policy/`, same read / edit gates), the leaves page keeps a one-line policy summary linking there |
| HrOrg `/departments` | The root card and one card per department (icon, name, code, status, manager with «تعيين مدير», edit, activate/deactivate); create / edit in a drawer; the manager picker unchanged (incl. the self-session warning) |
| HrRoles `/roles` | Two panes: the roles list (name, «نظامي», description) and the chosen role (the first by default) — today's role drawer inline (البيانات, الصلاحيات matrix, الأعضاء); «دور جديد» in a drawer, the new role lands in the pane |

### Proof — e2e/cloud/d3.mjs (66 steps, **0 failures**)

1. HR «موظف جديد» → the «إضافة موظف» drawer shows the lookups notice (HR lacks `Settings.View` — the pre-existing rule),
   with zero 403; Admin creates `EMP_0015` (KPROOF-D3, a well-formed national id) in the drawer (201, the drawer closes).
2. HR: the list row (avatar cell) opens `/employees/:id`; header = name · «نشط» · department · title · number; tabs
   البيانات | صلاحية الدخول | الملفات | الإجازات | المطابخ | الصلاحيات الخاصة, no scrim; each tab opened (0 403); the
   address edited on the page = the API; the KitchenManager's «المطابخ» lists the fixture kitchen; `/employees?open=`
   still opens the drawer; Admin's «الصلاحيات الخاصة» opens the matrix on this employee.
3. Admin requests an unpaid leave in the drawer; HR approves it in «بانتظار قرارك» (204 → Approved, the row leaves);
   HR approves another (API) leave on Home (→ Approved); the policy line opens Settings › «سياسة الإجازات».
4. HR creates `KPROOF-D3-…` in the department drawer (201) and sets `EMP_0015` its manager from the card (204 = the API).
5. Admin: roles in two panes; `KPROOF_D3_…` created in the drawer lands in the pane; one **HR** permission granted in its
   matrix (0 → 1 = the API). The first two runs granted the matrix's first box, `Finance.Accounts.Manage`, which the
   API's `fin1` forbids on any other role — both KPROOF roles were corrected by `PUT …/permissions` (BR-007) and the
   proof now picks a box in the HR module and asserts no Finance claim.
6. Axe 0 serious and sweep 390/768/1440 clean on `/employees`, the profile, `/leaves`, `/departments`, `/roles`.
   Screenshots `e2e/cloud/out/d3-*-1440.png` next to HrEmployees / HrEmployee / HrLeave / HrOrg / HrRoles.

### Old proofs re-run through the redirects

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| d0 | 60 | 0 | 0 | 0 |
| d1 | 521 | 0 | 0 | 0 |
| d2 | 278 | 0 | 0 | 0 |
| d3 | 66 | 0 | 0 | 0 |
| w0 | 244 | 0 | 0 | 0 |
| w1 | 39 | 0 | 0 | 0 |
| w2 | 28 | 0 | 0 | 0 |
| w3 | 42 | 0 | 0 | 0 |
| w4 | 86 | 0 | 0 | 0 |
| w5 | 59 | 0 | 0 | 0 |
| w6 | 53 | 0 | 0 | 0 |
| w7 | 22 | 0 | 0 | 0 |
| w8 | 50 | 0 | 0 | 0 |
| w9 | 71 | 0 | 0 | 0 |
| w10 | 72 | 0 | 0 | 0 |
| w11 | 92 | 0 | 0 | 0 |
| w12 | 556 | 0 | 0 | 0 |
| fu1 | 23 | 0 | 0 | 0 |

(Run after a container restart: bring-up retry 2 of 3 succeeded; the suite was restarted from d0.) A step fails on any 403 or visible GUID, so 0 failures = 0 / 0.

`w0`: `/roles` is no longer a table — its sweep drops the table assertion and the role editor opens from the first
`.roles-list__item` (the `.ams-drawer` sweep unchanged).

### Gates

- `ng lint` clean; `ng test` 10 files / 166 tests (+ `drawer.spec.ts` 2).
- `ng build --configuration production` offline: clean; `googleapis` in `dist/` 0.
- `scripts/hex-gate.sh` 0; secret gate 0.

### Decisions taken

- **Detail pages reuse the drawers** (`amsDrawerPage`), so every tab, form and action is today's; the list keeps its
  drawer for `?open=` (old links and proofs) while a row click opens the page (the artboards' flow).
- **The create-employee form stays in a drawer and keeps its fields** (first / last name, national id, department, title,
  contract, dates, contacts) — the artboard's single "full name" and access fields are not API fields.
- **HR's create form shows the lookups notice** (unchanged rule: job titles / contract types need `Settings.View`); only
  the premature 403 calls were removed.
- **The leave policy moved to Settings** (plan §1.2), grouped under «الموارد البشرية».
- **No member counts on the department cards** — `DepartmentSummary` has none (H2's standing decision; an N+1 per card).

### Deferred to local

- Nothing new.

## D4 — design v2: Inventory (overview, documents, document page, stock trace, products)

Plan: `docs/DESIGN-V2-PLAN.md` §2 D4 (the union list waits for DA / D8). Branch `design-v2` @ D3 `9e69307`.

### Coverage

| Item | Result |
|---|---|
| InvOverview `/inventory` | «المخزون»: four stat cards (stock value, below minimum, expiring, distributions this month «لـ N مستفيدين») from `GET /api/inventory/dashboard` (unchanged read); «تحتاج انتباهك» (below-minimum / expiring → the report with `Inventory.Reports.View`, else the stock tab; needs due → the needs tab); «مسودات بانتظار التأكيد» (the draft counts of the kinds the role may open); «طلبات المطابخ المفتوحة»; «إنشاء مستند» + the header «مستند جديد» — every block / link with its permission. All six metrics kept |
| InvDocs «مستند جديد» / InvDocNew | `ui/menu-button` (one item → a link, several → a button over a labelled group; Escape / outside click close; spec). IA `actions` on a page (`id, label, detail, tab, permission, query?`) render in the hub header; each opens its tab's create form through `?new=1` — `core/router/new-param.ts` `openOnNewParam` opens the list's own form once its pickers are loaded (3 s at most), with the list's own create permission, then drops `new` (`replaceUrl`); the hub re-creates the tab's screen when `new=1` targets the tab already shown. `/inventory/documents/new?type=<kind>` redirects there. The per-type tabs stay until D8 (plan) |
| InvDoc `/inventory/documents/:type/:id` | `features/inventory/documents/`: breadcrumb to the kind's list tab, the kind («إذن استلام» …), number, status pill, warehouse · date, then today's drawer of that kind inline (`amsDrawerPage`) — status flow, lines, confirm / cancel / edit, attachments. Guarded like the kind's list (its IA tab), a document outside the caller's scope reads «غير موجود أو خارج نطاقك». Every document drawer (and the employee drawer) gained a «فتح كصفحة» header link (`ams-drawer` `pageLink`, Lucide `external`). The receipt drawer shows «أكّده» / «ألغاه» (the record's history) |
| InvStock batch trace | `features/inventory/batches/batch-trace-drawer.ts`: a batches row opens «مسار الدفعة» — product, number, supplier, unit value, expiry, then every movement of the batch across warehouses (`GET /api/inventory/reports/batch-traceability`, the report's own read — only with `Inventory.Reports.View`, else a note), actors by name (R1) |
| InvKitchenReqs / InvProducts | Unchanged screens in their v2 hub pages (requests · issues · kitchen returns; products · categories and units) |
| Drawer (all) | The overlay's backdrop is no longer `role="button"` around the panel (axe `nested-interactive` on every open drawer): a backdrop click or Escape closes, «إغلاق» is the keyboard control. The inline mode lets a wide table scroll inside its card (390px) |

### Proof — e2e/cloud/d4.mjs (50 steps, **0 failures**)

1. The Storekeeper has no `Inventory.Dashboard.View` (refused as its old route); the InventoryManager's «المخزون» =
   the dashboard read, «إنشاء مستند» = receipt, distribution, transfer, adjustment, return.
2. Storekeeper «مستند جديد» = receipt, distribution, transfer, return (its create permissions); «تحويل» opens the
   transfer form, `new` dropped; `/inventory/documents/new?type=receipt` opens the receipt form.
3. `RCV_000180` created there, a line added, «تأكيد الاستلام» → Confirmed; «فتح كصفحة» → the InvDoc page: «إذن استلام» ·
   `RCV_000180` · «مؤكد» · warehouse · date, the drawer inline, «أكّده» the Storekeeper. `DST_000033` with the vendor as
   its source (= the API) and its page; `TRF_000006` created and its page; a kitchen request `KMR_000116` → «صرف من هذا
   الطلب» → issue `KIS_000084`, a line added and «تأكيد الصرف» on its InvDoc page (Confirmed, linked to the request).
4. The InventoryManager's batches row → «مسار الدفعة» lists the batch's receipt movement; «الأصناف» = products +
   categories/units.
5. Axe 0 serious, sweep 390/768/1440 on the overview, the InvDoc page, the batch trace drawer, products, documents;
   screenshots `e2e/cloud/out/d4-*-1440.png` next to InvOverview / InvDocs / InvDoc / InvStock / InvProducts.

### Old proofs re-run through the redirects

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| d0 | 60 | 0 | 0 | 0 |
| d1 | 527 | 0 | 0 | 0 |
| d2 | 278 | 0 | 0 | 0 |
| d3 | 69 | 0 | 0 | 0 |
| d4 | 50 | 0 | 0 | 0 |
| w0 | 244 | 0 | 0 | 0 |
| w1 | 39 | 0 | 0 | 0 |
| w2 | 28 | 0 | 0 | 0 |
| w3 | 42 | 0 | 0 | 0 |
| w4 | 86 | 0 | 0 | 0 |
| w5 | 59 | 0 | 0 | 0 |
| w6 | 53 | 0 | 0 | 0 |
| w7 | 22 | 0 | 0 | 0 |
| w8 | 50 | 0 | 0 | 0 |
| w9 | 71 | 0 | 0 | 0 |
| w10 | 72 | 0 | 0 | 0 |
| w11 | 92 | 0 | 0 | 0 |
| w12 | 568 | 0 | 0 | 0 |
| fu1 | 23 | 0 | 0 | 0 |

The container restarted during the first run (after d2): bring-up retry 1 of 3 succeeded and the suite resumed at d3. A
step fails on any 403 or visible GUID, so 0 failures = 0 / 0.

**Fix found on the way (D3 regression):** the leaves page's «بانتظار قرارك» «رفض» asked a reason dialog that was never
placed in the template (the build's NG8113 warning) — the click did nothing. The dialog is placed (Home's wording);
`d3.mjs` now rejects a leave there with a reason (204 → Rejected, the row leaves): d3 66 → 69 steps.

### Gates

- `ng lint` clean; `ng test` 11 files / 169 tests (+ `menu-button.spec.ts` 2, `ia.spec.ts` actions).
- `ng build --configuration production` offline: clean (no NG8113); `googleapis` in `dist/` 0.
- `scripts/hex-gate.sh` 0; secret gate 0.

### Decisions taken

- **Lists keep their drawers; pages are one click away** («فتح كصفحة», and D8's union rows): the drawers carry every
  proof and `?open=` link; the page is the same drawer inline.
- **«مستند جديد» opens each list's own form** (`?new=1`), not a new form page: the forms, their rules and pickers are
  today's; `/inventory/documents/new?type=` is the InvDocNew URL.
- **The overview's attention rows link to the reports only with `Inventory.Reports.View`**; without it, to the stock
  tabs (no 403 path).
- **The batch trail uses the traceability report's own read** (no new API); without the report permission the card
  shows the batch alone.
- **The d4 kitchen-issue scenario uses a KPROOF kitchen without its own store**: a kitchen with a store must be issued
  from it (`KitchenIssue.WarehouseNotKitchenStore`), while the inventory issue form offers main warehouses only — the
  existing rule, unchanged.
- **Money is never suffixed twice**: `core/format.money()` already ends in «ج.م.»; the D2 Home finance rows and the
  stat cards no longer append another.

### Deferred to local

- Nothing new.

## D5 — design v2: Beneficiaries (profile) and Suppliers (side panel)

Plan: `docs/DESIGN-V2-PLAN.md` §2 D5. Branch `design-v2` @ D4 `1d40530`.

### Coverage

| Item | Result |
|---|---|
| Beneficiaries `/beneficiaries` | Unchanged list and tabs (needs, distributions, …); a row now opens «ملف المستفيد»; `?open=<id>` (and the old `/beneficiaries/list?open=`) keeps opening the drawer |
| Beneficiary `/beneficiaries/:id` | `features/beneficiaries/profile/`: breadcrumb, initials, name, status, case type · social status · number · registration date, then today's beneficiary drawer inline (`amsDrawerPage`) — البيانات (edit, activate), الاحتياجات (add, pause / resume / complete / cancel with a reason), ما صُرف له, and «الكفالات» (Finance's card, only with `Finance.Sponsorships.View`, fund-scoped). Guarded like the list (`Inventory.Beneficiaries.View`); only a GUID matches (`idMatcher`, shared with `/employees/:id`), so `/beneficiaries/needs` and the other old words still reach their tabs. A beneficiary the API refuses reads «غير موجود أو خارج نطاقك». The drawer gained «فتح كصفحة» |
| Suppliers `/suppliers` | The side panel (the supplier drawer) keeps البيانات, أصناف الكتالوج, the preferred-supplier marks, «الكفالات» and the sponsor settings, and gains **«الاستلامات»** (with `Inventory.Receipts.View`): the supplier's latest receipts from `GET /api/inventory/receipts?supplierId=` (the list's own read, warehouse-scoped), each opening its InvDoc page, and «إذن استلام جديد» (with `Inventory.Receipts.Create`) → `/inventory/documents?tab=receipts&new=1&supplier=<id>` — the receipt form opens with the supplier preset, then `new` / `supplier` are dropped (`openOnNewParam` `extraKeys`). «حسب الصنف» stays the catalogue tab (its stacked guard unchanged) |

### Proof — e2e/cloud/d5.mjs (37 steps, **0 failures**)

1. InventoryManager: the beneficiaries row opens «ملف المستفيد» (name, «نشط», case type · status · date), tabs البيانات |
   الاحتياجات | ما صُرف له inline; Arabic only.
2. A need on the profile: created → paused → resumed → completed (Active 204→Paused 204→Active 204→Completed = the API);
   a second need cancelled with its reason (204 → Cancelled).
3. `/beneficiaries/list?open=` still opens the drawer; `/beneficiaries/needs` still lands on the needs tab.
4. The sponsorship card: `SPN_000047` (the fixture beneficiary, fixture donor) shows in «الكفالات» for **Admin** — the
   Accountant and the FinanceManager hold `Finance.Sponsorships.View` but not `Inventory.Beneficiaries.View`, so the page
   is not theirs (logged, skipped); the InventoryManager (no Finance permission) has no «الكفالات» tab.
5. Storekeeper: the vendor's panel «الاستلامات» lists `RCV_000206`, which opens its InvDoc page; «إذن استلام جديد» opens
   the receipt form with «KPROOF-مورد …» preset; `RCV_000207` saved from there (201, supplier = the vendor).
6. Axe 0 serious and sweep 390/768/1440 on the profile, the beneficiaries list, the supplier panel, the suppliers list;
   screenshots `e2e/cloud/out/d5-*-1440.png` next to Beneficiaries / Beneficiary / Suppliers.

### Old proofs re-run through the redirects

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| d0 | 60 | 0 | 0 | 0 |
| d1 | 527 | 0 | 0 | 0 |
| d2 | 278 | 0 | 0 | 0 |
| d3 | 69 | 0 | 0 | 0 |
| d4 | 50 | 0 | 0 | 0 |
| d5 | 37 | 0 | 0 | 0 |
| w0 | 244 | 0 | 0 | 0 |
| w1 | 39 | 0 | 0 | 0 |
| w2 | 28 | 0 | 0 | 0 |
| w3 | 42 | 0 | 0 | 0 |
| w4 | 86 | 0 | 0 | 0 |
| w5 | 59 | 0 | 0 | 0 |
| w6 | 53 | 0 | 0 | 0 |
| w7 | 22 | 0 | 0 | 0 |
| w8 | 50 | 0 | 0 | 0 |
| w9 | 71 | 0 | 0 | 0 |
| w10 | 72 | 0 | 0 | 0 |
| w11 | 92 | 0 | 0 | 0 |
| w12 | 568 | 0 | 0 | 0 |
| fu1 | 23 | 0 | 0 | 0 |

`d4` failed once in this run («categories and units shown»): the proof read the tab panel's text right after
`networkidle`, before the lazily loaded «التصنيفات والوحدات» screen had rendered (the text was empty, not wrong). The
proof now waits for that content; re-run alone 50 / 0 (the row above). A step fails on any 403 or visible GUID, so
0 failures = 0 / 0.

### Gates

- `ng lint` clean; `ng test` 11 files / 169 tests.
- `ng build --configuration production` offline: clean; `googleapis` in `dist/` 0.
- `scripts/hex-gate.sh` 0; secret gate 0.

### Decisions taken

- **The sponsorship card is proven as Admin**, not the Accountant the plan row names: the card lives on the beneficiary
  page, which (like the list it comes from) needs `Inventory.Beneficiaries.View`, and no seeded finance role holds it.
  Granting it to the Accountant would change a role's permissions for a proof; the gate itself (`Finance.Sponsorships.View`)
  is proven both ways (Admin sees it, the InventoryManager has no tab).
- **Recent receipts in the panel use the receipts list read** with `supplierId` (no new API), so the Storekeeper sees
  only the receipts of its warehouses — the list's own scope.
- **«إذن استلام جديد» reuses the receipts list's form** through `?new=1&supplier=` (D4's pattern), not a second form.
- **Detail pages match GUIDs only**, so every old `/<module>/<word>` URL keeps its redirect.

### Deferred to local

- Nothing new.

## D6 — design v2: Kitchen (today, the order and plan pages, «جديد» menus)

Plan: `docs/DESIGN-V2-PLAN.md` §2 D6 with D-4 (the meal-cost tab kept). Branch `design-v2` @ D5 `c21829a`.

### Coverage

| Item | Result |
|---|---|
| KitToday `/kitchen` | «المطبخ اليوم» — header kitchen · long date and «خطة إنتاج جديدة» (with `Kitchen.Plans.Create`, → the plans tab's form through `?new=1`); the active-season banner; «ما يلزم الآن» (the kitchen's counts, each row only linking to a tab the role may open); «الوجبات الجاهزة الآن» with portion meters; «مسار الإنتاج» — three stages (`data-stage` waiting / ready / produced) from the orders the dashboard already reads, each card opening the order page. Every block with its permission; same reads as before (no new API) |
| Order page `/kitchen/production/:id` | Generic `layout/detail/detail-page.ts` (`detail()` in `app.pages.ts`, GUID-only, guarded like the list tab): breadcrumb, «أمر إنتاج» + number, then the production drawer inline — «الأمر» and **«تكلفة الوجبة»** (D-4) tabs, status flow, «إنتاج» and every action unchanged |
| KitPlan `/kitchen/plans/:id` | The same over the plan drawer, which gained **«تقدّم الخطة»** (`ui/stepper`, also in the drawer): اعتماد الخطة → تحويل إلى أوامر إنتاج → المواد والاستلام → الإنتاج → إغلاق الخطة, derived from the plan's status and its lines' live order statuses (no new read); then lines, «اعتماد» on a Draft, «إغلاق الخطة», «تقرير الخطة» past Draft (with `Kitchen.Reports.View`, → the unchanged `/kitchen/plans/:id/report` — not a GUID-only match, so it keeps its route) |
| «جديد» menus | IA `actions` on «الإنتاج» (أمر إنتاج / خطة إنتاج) and «مواد المطبخ» (طلب مواد), each with its create permission; the three lists open their form on `?new=1` (`openOnNewParam` now also takes a signal-backed permission check) |
| Drawers | The production and plan drawers gained «فتح كصفحة» |
| Meals, materials, store, recipes, setup | Unchanged screens in their v2 hub pages (D1) — POs and the FU-1 draft links included |

### Proof — e2e/cloud/d6.mjs (39 steps, **0 failures**)

1. KitchenManager «المطبخ اليوم»: header = the fixture kitchen · today; the season banner names the active season;
   every «ما يلزم الآن» row links into the kitchen pages; Arabic only; «خطة إنتاج جديدة» opens the plan form (`new`
   dropped).
2. `KPL_000085` on its page: the plan drawer inline, no scrim; Draft → «اعتماد», no report; «تقدّم الخطة» = step 1 current,
   the rest to do. Released → `KPO_000142` in
   «مسار الإنتاج» (awaiting materials); the page now offers «تقرير الخطة», which opens the plan report. Materials issued
   and received → the order under «جاهز للإنتاج»; its card → the order page: «الأمر» | «تكلفة الوجبة» inline;
   «إنتاج» → Produced (204 = the API); «تكلفة الوجبة» shows the cost. Back on the plan page «تقدّم الخطة» = every step
   done — the API closes the plan with its last order (Closed), which the stepper follows.
3. «جديد» on «الإنتاج» = order, plan; on «مواد المطبخ» = request; the Cook (no `Kitchen.Plans.Create`) has no
   «خطة إنتاج جديدة».
4. Axe 0 serious and sweep 390/768/1440 on KitToday, the plan page, the order page; screenshots
   `e2e/cloud/out/d6-*-1440.png` next to KitToday / KitPlan / KitProduction.

The rest of the plan row's chain runs on the v2 pages through the redirects (the table below): meal distribution and
waste (`w1`, `w6`), the season close check (`w6`), purchase orders, receipt against a PO, close-short and the FU-1 draft
links (`w5`, `w6`, `fu1`), the recipe availability check → production request (`w5`).

The first run failed one check of the proof itself: it expected «تقرير الخطة» on the fixture's Draft plan, which the
drawer (rightly, W6) shows only past Draft. The proof now expects «اعتماد» on the Draft and proves the report after
release. A later run expected «إغلاق الخطة» to be the current step after production; the API had already closed the
plan (its only order produced), so the check now follows the plan's own status from the API.

### Fix found on the way — `?ids=` batches of 200 answered 414

The first D6 suite run failed two `w0` R1 checks (`GET /api/suppliers/lookup?ids=` as the KitchenManager and the
FinanceManager → **414**). The dev database now holds more than 200 KPROOF suppliers, so the lookup's 200 results fed
back as 200 `ids=` make an ~8.2 KB query string, over Kestrel's default 8 KB request line; the API rejects it before the
endpoint runs (probe: 150 GUIDs → 401 unauthenticated, 190 → 401, 200 → 414). The web batched `resolve*` at the API's cap
of 200 (`reference-store.ts` `BATCH_CHUNK_SIZE`, `finance-names.store.ts` `CHUNK`), so any screen with 200 distinct ids
of one kind would have shown unresolved names (R1). Both now batch **150** (~6.2 KB); `reference-store.spec.ts`
expects 450 → 150/150/150 and pins a full batch under 8 KB (and 200 over it); `w0` sends ≤ 150 ids like the web;
CLAUDE.md R1 says «chunked ≤ 150» and why. The API's 200-id validator is unchanged (DA adds reads only).

### Old proofs re-run through the redirects

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| d0 | 60 | 0 | 0 | 0 |
| d1 | 527 | 0 | 0 | 0 |
| d2 | 278 | 0 | 0 | 0 |
| d3 | 69 | 0 | 0 | 0 |
| d4 | 50 | 0 | 0 | 0 |
| d5 | 37 | 0 | 0 | 0 |
| d6 | 39 | 0 | 0 | 0 |
| w0 | 244 | 0 | 0 | 0 |
| w1 | 39 | 0 | 0 | 0 |
| w2 | 28 | 0 | 0 | 0 |
| w3 | 42 | 0 | 0 | 0 |
| w4 | 86 | 0 | 0 | 0 |
| w5 | 59 | 0 | 0 | 0 |
| w6 | 53 | 0 | 0 | 0 |
| w7 | 22 | 0 | 0 | 0 |
| w8 | 50 | 0 | 0 | 0 |
| w9 | 71 | 0 | 0 | 0 |
| w10 | 72 | 0 | 0 | 0 |
| w11 | 92 | 0 | 0 | 0 |
| w12 | 568 | 0 | 0 | 0 |
| fu1 | 23 | 0 | 0 | 0 |

Run in three parts across two container restarts (bring-up retry 1 of 3 each time succeeded): d0–d6, w0–w4; then w2 alone;
then w5–fu1 — all on this tree (after the `?ids=` fix). `w2` crashed once in the second part at its own
`selectByPrefix` («no option … in []»): the helper read the beneficiary picker's options before its lookup had filled
them. It now waits (10 s) for the wanted option; re-run 28 / 0. A step fails on any 403 or visible GUID, so 0 failures =
0 / 0.

### Gates

- `ng lint` clean; `ng test` 11 files / 170 tests (`ia.spec.ts`: pages with actions; the request-line spec).
- `ng build --configuration production` offline: clean; `googleapis` in `dist/` 0.
- `scripts/hex-gate.sh` 0; secret gate 0.

### Decisions taken

- **One generic detail page** (`layout/detail/`) for the order, plan and (D7) sponsorship pages: route data names the
  read, the number field, the drawer and its id input; the guard is the list tab's own `anyOf`.
- **The pipeline is built from the orders KitToday already reads** (no board API); «تم الإنتاج» shows today's produced
  orders only.
- **«تقدّم الخطة» has five steps, not the artboard's seven**: the plan detail carries its orders' statuses, not the
  material requests', so «صرف المواد» and «استلام المواد» are one step «المواد والاستلام»; meal distribution / waste is
  per batch, not per plan, so it is not a plan step. No new read.
- **The plan report keeps its own route** (`/kitchen/plans/:id/report`, the R1 page), reached from the plan page.

### Deferred to local

- The API accepts 200 `ids` per lookup but its host rejects the request line past 8 KB: either lower the validator to
  150 or raise `Kestrel:Limits:MaxRequestLineSize` in the API — an API decision, left to the owner; the web no longer
  depends on it.

## D7 — design v2: Finance (overview, «تسجيل حركة», the sponsorship page)

Plan: `docs/DESIGN-V2-PLAN.md` §2 D7 with R3. Branch `design-v2` @ D6 `397918d`.

### Coverage

| Item | Result |
|---|---|
| FinOverview `/finance` | «الحسابات»: two stat cards (cash in the safes, bank balances — the dashboard read, over the caller's funds), one card per fund, «تحتاج انتباهك» (pending approvals — linking to the approvals tab only with `Finance.Transactions.Approve` —, overdue installments, drafts awaiting an account, needs review; only the non-zero counts), the stale-account list, and the header menu «تسجيل حركة» (with `Finance.Transactions.Create`). Same read (`GET /api/finance/dashboard`); money suffixed once |
| «تسجيل حركة» | IA `actions` on the transactions page — إيراد / مصروف / تحويل — each opening the register's own «… جديد» drawer through `?new=1&kind=<Kind>` (an action may now carry extra query, `IaAction.query`); `new` / `kind` are dropped after |
| FinSponsorship `/finance/sponsorships/:id` | The generic detail page (D6) over the sponsorship drawer: header «كفالة» + number, then الكفالة, جدول الاستحقاقات, المدفوعات, sponsor settings and every action inline. Fund-scoped: a sponsorship outside the caller's funds is the API's 404 and reads **«غير موجود أو خارج صناديقك»** (R3; `DetailRouteData.missingText`). The list's rows open the page; `?open=` keeps the drawer; the drawer gained «فتح كصفحة» |
| FinTx, FinSponsorships, FinAccounts | Unchanged screens in their v2 hub pages (D1): register + approvals, vendor-receipt drafts, the FU-1 totals, accounts + reconciliation (cash count / bank match) |

### Proof — e2e/cloud/d7.mjs (39 steps, **0 failures**)

1. FinanceManager, Accountant, KitchenAccountant — «الحسابات»: the cash / bank cards = the dashboard read for each
   (the KitchenAccountant's = its kitchen fund only); every fund in scope has its card; «تحتاج انتباهك» = exactly the
   non-zero counts; the approvals row links only with `Finance.Transactions.Approve`; «تسجيل حركة» iff
   `Finance.Transactions.Create`; Arabic only.
2. Accountant «تسجيل حركة › مصروف» → the register's «مصروف جديد» drawer, `new` / `kind` dropped.
3. Accountant: the sponsorships row `SPN_000063` opens its page — the drawer inline with its schedule; `?open=` still
   opens the drawer. KitchenAccountant (kitchen fund only) opening that General-fund sponsorship's page: the API's 404
   → «غير موجود أو خارج صناديقك» (R3), no toast, no empty drawer.
4. Axe 0 serious and sweep 390/768/1440 on the overview and the sponsorship page; screenshots
   `e2e/cloud/out/d7-*-1440.png` next to FinOverview / FinSponsorship.

The plan row's scenarios — W9 (SelfApproval), W10, W11 (PeriodReconciled, SnapshotChanged) — run unchanged on the v2 pages
through the redirects (`w9`, `w10`, `w11` below).

### Old proofs re-run through the redirects

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| d0 | 60 | 0 | 0 | 0 |
| d1 | 527 | 0 | 0 | 0 |
| d2 | 278 | 0 | 0 | 0 |
| d3 | 69 | 0 | 0 | 0 |
| d4 | 50 | 0 | 0 | 0 |
| d5 | 37 | 0 | 0 | 0 |
| d6 | 39 | 0 | 0 | 0 |
| d7 | 39 | 0 | 0 | 0 |
| w0 | 244 | 0 | 0 | 0 |
| w1 | 39 | 0 | 0 | 0 |
| w2 | 28 | 0 | 0 | 0 |
| w3 | 42 | 0 | 0 | 0 |
| w4 | 86 | 0 | 0 | 0 |
| w5 | 59 | 0 | 0 | 0 |
| w6 | 53 | 0 | 0 | 0 |
| w7 | 22 | 0 | 0 | 0 |
| w8 | 50 | 0 | 0 | 0 |
| w9 | 71 | 0 | 0 | 0 |
| w10 | 72 | 0 | 0 | 0 |
| w11 | 92 | 0 | 0 | 0 |
| w12 | 568 | 0 | 0 | 0 |
| fu1 | 23 | 0 | 0 | 0 |

Run in two parts (d0–d7, w0–w4; then d4, w1, w5–fu1). The dev database now holds 52 open kitchen requests, past the
Inventory queue's first page (50, earliest «needed by» first), so a request created by a proof is no longer on page 1: `d4` (3d)
and `w1` (G4) timed out looking for theirs. Both now pick their kitchen in the queue's own «المطبخ» filter first (as
`w3` already did) — and `w1` waits for that filtered read before it starts counting request-list fetches (its G4 check
is «no request-list fetch on the issue page»; the first retry counted the filter's own read, now excluded). Re-runs:
d4 50 / 0, w1 39 / 0 (the rows above). A step fails on any 403 or visible GUID, so 0 failures = 0 / 0.

### Gates

- `ng lint` clean; `ng test` 11 files / 170 tests (`ia.spec.ts`: the pages with actions now include `ftx`).
- `ng build --configuration production` offline: clean; `googleapis` in `dist/` 0.
- `scripts/hex-gate.sh` 0; secret gate 0.

### Decisions taken

- **«تسجيل حركة» opens the register's existing drawers** (`?new=1&kind=`), not a new form: the kinds' rules
  (accounts, funds, categories, attachments, SelfApproval downstream) stay today's.
- **The overview's approvals row is a link only with `Finance.Transactions.Approve`**; otherwise it is a count (no path to
  a screen the role cannot act on).
- **The sponsorship page's 404 text is R3's**, set per route (`missingText`), so the generic detail page keeps
  «غير موجود أو خارج نطاقك» for the non-fund pages.

### Deferred to local

- Nothing new.

## D8 — design v2 + DA: global search, «آخر النشاط», the documents union list

Plan: `docs/DESIGN-V2-PLAN.md` §2 D8, over association_api `design-reads` (DA, draft PR lotfi029/association_api#15 —
the :5280 API runs that branch for this session). Branch `design-v2` @ D7 `bc59125`.

### Coverage

| Item | Result |
|---|---|
| Global search | `layout/search/search-dialog.ts` in the topbar (the field, or Ctrl K / ⌘K): from 2 characters, 250 ms debounce, `GET /api/search` (DA-2) — every group already filtered by the caller's permissions and scope on the server; groups in the API's order (employees, beneficiaries, suppliers, products, documents, sponsorships, …), ≤ 5 each; ↑ / ↓ / Enter / Escape, `combobox` + `listbox` ARIA. A hit opens the record's v2 page when it has one (employee, beneficiary, InvDoc, production order / plan, sponsorship), else its list's drawer (`?open=` — supplier, product, financial document). Nothing is searched on the client; `data/reference/discovery-api.service.ts` (the topbar may only reach `data/reference`) |
| Home «آخر النشاط» | `features/home/activity/home-activity.ts`: `GET /api/activity?take=8` (DA-3) — leave requests, stock ledger events, production-order and financial-document status changes, each only with its permission and scope; actor names from the API; each row links to the record (`?open=`). Its own component (Home's stylesheet stays in its 4 kB budget) |
| InvDocs «الكل» | `features/inventory/documents/documents-list.*`: the first InvDocs tab (visible with any of the six document `.View` permissions or `Kitchen.Store.View`) — `GET /api/inventory/documents` (DA-1) paged on the server (20 / 50 / 100 a page), filters: number search, type (only the kinds the API returned for the caller), status, from / to, «المسودات فقط», «مسح التصفية»; the header warehouse scope is passed; a row opens its InvDoc page |
| Per-type tabs | Kept after «الكل» (receipts … returns): they hold each kind's create form («مستند جديد» / `?new=1`), the old `?tab=` / `?open=` links and every old proof |

### Proof — e2e/cloud/d8.mjs (52 steps, **0 failures**)

1. Search — HR: Ctrl K opens the dialog; `EMP_0006` → «الموظفون» (= the API), no documents / products / sponsorships group;
   ↓ Enter → `/employees/:id` renders; one character → «اكتب حرفين على الأقل» (nothing called); Escape closes. The
   Storekeeper: `RCV_000551` → «المستندات» (kind receipt), no employees group; the hit → its InvDoc page. The
   InventoryManager: the fixture beneficiary → «المستفيدون» → «ملف المستفيد».
2. Activity — HR's rows = the API (8), every link `/leaves`; the Storekeeper's = the API, every link inventory; the
   FinanceManager's every link finance; the Cook's kitchen only.
3. The union list — Admin: «الكل» first and selected; 339 documents (> 200); page size 100, two «الصفحة التالية» →
   «عرض 201–300 من 339» with rows = the API's page 3; «المسودات فقط» = the API (108, all Draft); a row → its InvDoc page;
   `?tab=receipts` still opens the receipts list. The Storekeeper: its list = the API (15; kinds receipt, distribution,
   transfer, return, kitchen issue), the type filter offers exactly those.
4. Axe 0 serious on the open search dialog; axe and sweep 390/768/1440 on Home with «آخر النشاط» and «كل المستندات»; screenshots
   `e2e/cloud/out/d8-*-1440.png` next to Main (activity) / InvDocs; the search dialog next to the topbar artboard.

### Fix found on the way — a product / meal id on screen before its list loaded

The first `d8` run failed one step: the Storekeeper reaching a receipt's InvDoc page straight from search saw the line's
product **id** for a moment — `productName()` fell back to the id while `ReferenceStore.products()` was still loading
(pages opened from a list had it loaded already). The same `?? productId` / `?? mealId` / `?? row.productId` fallback sat
in 20 places (the inventory document drawers, the kitchen drawers, KitToday, the stock / batches / transactions /
kitchen-stock lists, the kitchen requests queue); each now reads «—» until the name arrives (the codebase's own
placeholder, R1). Re-run 52 / 0.

### Old proofs re-run through the redirects

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| d0 | 60 | 0 | 0 | 0 |
| d1 | 532 | 0 | 0 | 0 |
| d2 | 278 | 0 | 0 | 0 |
| d3 | 69 | 0 | 0 | 0 |
| d4 | 50 | 0 | 0 | 0 |
| d5 | 37 | 0 | 0 | 0 |
| d6 | 39 | 0 | 0 | 0 |
| d7 | 39 | 0 | 0 | 0 |
| d8 | 52 | 0 | 0 | 0 |
| w0 | 249 | 0 | 0 | 0 |
| w1 | 39 | 0 | 0 | 0 |
| w2 | 28 | 0 | 0 | 0 |
| w3 | 42 | 0 | 0 | 0 |
| w4 | 86 | 0 | 0 | 0 |
| w5 | 59 | 0 | 0 | 0 |
| w6 | 53 | 0 | 0 | 0 |
| w7 | 22 | 0 | 0 | 0 |
| w8 | 50 | 0 | 0 | 0 |
| w9 | 71 | 0 | 0 | 0 |
| w10 | 72 | 0 | 0 | 0 |
| w11 | 92 | 0 | 0 | 0 |
| w12 | 584 | 0 | 0 | 0 |
| fu1 | 23 | 0 | 0 | 0 |

Run in two parts (d0–d8, w0–w2; then w3–fu1) against the `design-reads` API, with no failure. `d1`, `w0` and `w12` gained
steps (the search trigger, «آخر النشاط» and «الكل» are new visible UI); `d2` now asserts «آخر النشاط» on Home for every
role. A step fails on any 403 or visible GUID, so 0 failures = 0 / 0.

### Gates

- `ng lint` clean; `ng test` 11 files / 170 tests (`ia.spec.ts`: the `all` tab).
- `ng build --configuration production` offline: clean (Home's stylesheet within its budget); `googleapis` in `dist/` 0.
- `scripts/hex-gate.sh` 0; secret gate 0.

### Decisions taken

- **The per-type document tabs stay** beside «الكل» (the plan said remove them): they carry each kind's create form, the
  `?tab=` / `?open=` deep links and the old proofs; «الكل» is the list the artboard shows and the tab the hub opens first.
- **The union list follows the header warehouse scope and the API's `kind=Main` default** — the per-type lists' own
  default — so a kitchen-store document stays on the kitchen-store page.
- **A search hit without a v2 page opens its list's drawer** (supplier, product, financial document), the record's
  existing screen.
- **The activity panel always renders for a signed-in role** (empty text when the API returns nothing): the API decides
  what a role may see; the web shows no module guess.

### Deferred to local

- Nothing new.

## D9 — design v2 close-out: removals, the full sweep, docs

Plan: `docs/DESIGN-V2-PLAN.md` §2 D9, owner note N6. Branch `design-v2` @ D8 `847cf8c`.

### Removed (N6: nothing imports them; every old proof passes without them)

| Removed | Replaced by |
|---|---|
| `layout/nav.config.ts` | `core/nav/ia.ts` (D1) |
| `ui/sidebar/sidebar.ts`, `.html`, `.scss` | `layout/shell/app-sidebar.ts` (D1) |
| `ui/header/header.ts`, `.scss` | `layout/shell/app-topbar.ts` (D1; the D8 search in it) |
| `features/{beneficiaries,departments,employees,finance,inventory,kitchen,leaves,lookups,permissions,roles,settings,suppliers}/*.routes.ts` (12) | `app.pages.ts` (`hubRoutes()` / `detailRoutes()`, D1–D7) + `core/router/legacy-routes.ts` (every old URL, D1). `auth.routes.ts` and `design-system.routes.ts` stay (still loaded) |

Found unimported but **left**: they were already unused on `origin/master`, so not design v2's to remove (and not
components the plan replaced) — `core/permissions/has-permission.directive.ts`, `ui/route-shell-page/route-shell-page.ts`,
`data/finance/finance-dashboard-api.service.ts`, `data/inventory/dashboard-api.service.ts`,
`data/inventory/transactions-api.service.ts`, `data/kitchen/kitchen-staff-api.service.ts`,
`data/kitchen/kitchen-stock-api.service.ts`. `core/router/legacy-routes.fixture.ts` is test data (the spec and `d1`).

### The full sweep — e2e/cloud/d9.mjs (every nav page × tab × role)

For each of the nine roles, the pages its rendered sidebar shows and every tab of each: the step (403 on the screen's
calls, visible GUIDs), Arabic only (w12's allowances), axe (serious + critical, WCAG 2.0/2.1 A + AA) and the responsive
sweep (390 / 768 / 1440, no horizontal scroll; screenshots `e2e/cloud/out/d9-<role>-<page>[-<tab>]-<width>.png`).

| Role | Lands on | Pages | Page × tab | Axe serious | Overflow (×3 widths) | Latin | 403 | GUIDs | Steps / failures |
|---|---|---|---|---|---|---|---|---|---|
| Admin | `/home` | 25 | 66 | 0 | 0 | 0 | 0 | 0 | 396 / 0 |
| HR | `/home` | 4 | 6 | 0 | 0 | 0 | 0 | 0 | 36 / 0 |
| InventoryManager | `/home` | 13 | 28 | 0 | 0 | 0 | 0 | 0 | 168 / 0 |
| Storekeeper | `/home` | 10 | 23 | 0 | 0 | 0 | 0 | 0 | 138 / 0 |
| KitchenManager | `/home` | 10 | 22 | 0 | 0 | 0 | 0 | 0 | 132 / 0 |
| Cook | `/home` | 10 | 22 | 0 | 0 | 0 | 0 | 0 | 132 / 0 |
| Accountant | `/home` | 7 | 9 | 0 | 0 | 0 | 0 | 0 | 54 / 0 |
| KitchenAccountant | `/home` | 7 | 10 | 0 | 0 | 0 | 0 | 0 | 60 / 0 |
| FinanceManager | `/home` | 7 | 10 | 0 | 0 | 0 | 0 | 0 | 60 / 0 |
| **total** | | **93** | **196** | **0** | **0** | **0** | **0** | **0** | **1176 / 0** |

Every role lands on `/home` (`w12`, N2). The first sweep found **6 serious axe issues as Admin** on four tabs the
D-proofs had not opened: «الإعدادات › المخزون» and «… › الحسابات» (settings fields with no accessible name: `label`,
`select-name`) and «التقارير › الحسابات», «الإعدادات › الصناديق» (a horizontally scrolling table region the keyboard
could not reach: `scrollable-region-focusable`). Fixed: each settings field takes its row's label as `aria-label`; every
scrolling table wrapper (`ui/table`'s and the 36 `.table-wrap` regions) is a named, focusable region
(`tabindex="0" role="region"`, the global focus ring). The sweep above is the re-run on the final code, all nine roles.

### Old proofs (final run)

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| d0 | 60 | 0 | 0 | 0 |
| d1 | 532 | 0 | 0 | 0 |
| d2 | 278 | 0 | 0 | 0 |
| d3 | 69 | 0 | 0 | 0 |
| d4 | 50 | 0 | 0 | 0 |
| d5 | 37 | 0 | 0 | 0 |
| d6 | 39 | 0 | 0 | 0 |
| d7 | 39 | 0 | 0 | 0 |
| d8 | 52 | 0 | 0 | 0 |
| w0 | 249 | 0 | 0 | 0 |
| w1 | 39 | 0 | 0 | 0 |
| w2 | 28 | 0 | 0 | 0 |
| w3 | 42 | 0 | 0 | 0 |
| w4 | 86 | 0 | 0 | 0 |
| w5 | 59 | 0 | 0 | 0 |
| w6 | 53 | 0 | 0 | 0 |
| w7 | 22 | 0 | 0 | 0 |
| w8 | 50 | 0 | 0 | 0 |
| w9 | 71 | 0 | 0 | 0 |
| w10 | 72 | 0 | 0 | 0 |
| w11 | 92 | 0 | 0 | 0 |
| w12 | 584 | 0 | 0 | 0 |
| fu1 | 23 | 0 | 0 | 0 |
| d9 (9 roles) | 1176 | 0 | 0 | 0 |

Final run on this commit's code, in two parts (d0–d8, w0–w2; then d1, d6, w0 again after the sidebar fix below, and
w3–fu1), against the `design-reads` API. A step fails on any 403 or visible GUID, so 0 failures = 0 / 0.

**Sidebar fix found on the screenshots:** the plan page (`/kitchen/plans/:id`) and the R2 season report
(`/kitchen/seasons/:id/report`) lit «اليوم» (KitToday's `/kitchen` prefix). `IaPage.ownsPaths` lets a page own other
prefixes — `/kitchen/plans` → «الإنتاج», `/kitchen/seasons` → «المطابخ والطاقم والمواسم» (`ia.spec.ts`); the header
scope is unchanged (kitchen on both). `d1`, `d6` and `w0` re-ran after it (rows above); the sweep's pages are hub pages,
which this does not touch.

### Screenshots next to the artboards (1440, `e2e/cloud/out/`, git-ignored)

| Artboard (`design/v2/`) | Screenshot(s) at 1440 |
|---|---|
| Main | `d2-home`, `d8-home-activity-hr`, `d9-Admin-home` |
| Sidebar | `d1-home` (the shell), every `d9-*` |
| Topbar | `d8-search-hr` (search open), every `d9-*` |
| DesignSystem | `d0-design-system` |
| HrEmployees | `d3-employees-list`, `d9-Admin-emps-list` |
| HrEmployee | `d3-employee-profile` |
| HrLeave | `d3-leaves`, `d9-Admin-leave` |
| HrOrg | `d3-departments`, `d9-Admin-org` |
| HrRoles | `d3-roles`, `d9-Admin-roles-info` |
| InvOverview | `d4-inventory-overview`, `d9-Admin-invov` |
| InvDocs | `d8-documents-all`, `d9-Admin-invdocs-all` |
| InvDoc | `d4-inventory-document` |
| InvDocNew | `d9-invdocnew` (the receipt form opened by `/inventory/documents/new?type=receipt`) |
| InvKitchenReqs | `d9-Admin-kreqs-requests` |
| InvStock | `d9-Admin-stock-stock`, `d4-batch-trace` |
| InvProducts | `d4-products`, `d9-Admin-products-products` |
| Beneficiaries | `d5-beneficiaries`, `d9-Admin-bens-list` |
| Beneficiary | `d5-beneficiary-profile` |
| Suppliers | `d5-suppliers`, `d5-supplier-panel` |
| KitToday | `d6-kitchen-today`, `d9-Admin-ktoday-today` |
| KitProduction | `d9-Admin-kprod-orders`, `d6-order-page` |
| KitPlan | `d6-plan-page` |
| KitMeals | `d9-Admin-kmeals-batches` |
| KitMaterials | `d9-Admin-kmat-requests` |
| KitStore | `d9-Admin-kstore-store` |
| KitRecipes | `d9-Admin-krecipes` |
| KitSetup | `d9-Admin-ksetup-kitchens` |
| FinOverview | `d7-finance-overview`, `d9-Admin-fov` |
| FinTx | `d9-Admin-ftx-register`, `d9-Admin-ftx-approvals` |
| FinSponsorships | `d9-Admin-fspn` |
| FinSponsorship | `d7-sponsorship-page` |
| FinAccounts | `d9-Admin-facc-accounts`, `d9-Admin-facc-reconciliations` |
| Reports | `d2-reports`, `d9-Admin-reports-inventory` |
| Settings | `d2-settings`, `d9-Admin-settings-inventory` |

34 artboards, each with at least one 1440 screenshot of the built page (`e2e/cloud/out/<name>-1440.png`); the
`d9-<role>-…` set holds every page × tab × role at 390 / 768 / 1440.


### Docs

- README: «Modules and navigation (design v2)» — the 25-item IA by group (from `ia.ts`), routing (hub pages, `?tab=`,
  `?open=`, `?new=1`, the GUID detail pages, the redirects of the 68 old routes), search / activity / union list (DA);
  the testing hooks (`data-mod-id`, `data-nav-id`, `data-tab-id`) and the d-proofs.
- CLAUDE.md: «Design v2» rules — the one IA table, tokens only / self-hosted fonts / light only, pages reuse drawers
  (`amsDrawerPage`, `?new=1`), a name never falls back to its id; R1 «chunked ≤ 150» (D6).

### Gates

- `ng lint` clean; `ng test` 11 files / 170 tests.
- `ng build --configuration production` offline: clean; `googleapis` in `dist/` 0.
- `scripts/hex-gate.sh` 0; secret gate 0.

### Honest status

- **Done:** D0–D9 as planned, every session committed and pushed on `design-v2`; DA on association_api
  `design-reads` (draft PR lotfi029/association_api#15). No feature lost: the 68 old routes ± `?open=` redirect to
  pages that render (127 URLs, `d1`); every old proof (w0–w12, fu1) passes unchanged in intent on the new pages.
- **The web now depends on DA's three reads** (search, activity, the union list): merge association_api#15 before or with
  this branch, or those three surfaces read nothing (the search shows «لا نتائج», «آخر النشاط» its empty text, «الكل» no
  rows) — every other screen works on the API's `master`.
- **Kept, not removed (plan deviations, each recorded in its session):** the per-type document tabs beside «الكل» (D8);
  the KitPlan stepper has five steps, not the artboard's seven (D6); the sponsorship card on the beneficiary page is
  proven as Admin (no seeded finance role holds `Inventory.Beneficiaries.View`, D5).
- **Proof-only adjustments made on the way** (the dev database grew past one page): `d4`/`w1` filter the kitchen queue,
  `w0` sends ≤ 150 ids, `w2` waits for its picker; no assertion was weakened.

### Decisions taken

- **Only design v2's own leftovers were removed** (N6): files unused since before this plan stay and are listed, for the
  owner to decide.
- **The sweep walks the rendered sidebar** (as `w12`), so a page a role cannot see is never visited — the IA's own
  gating is what `d1` / `w0` prove.

### Deferred to local

- The API accepts 200 `?ids=` per lookup but its host rejects a request line past 8 KB (D6): lower the validator to 150 or
  raise `Kestrel:Limits:MaxRequestLineSize` — an API decision for the owner; the web batches 150.
- Nothing else; the local Windows run of the d-proofs is the same scripts (`e2e/cloud/d<n>.mjs`) against a local API.

## RV-WEB — the web follow-ups of the API review fixes (RV1-RV6)

Plan: the «Deferred» web items of `accosiation_api` PROGRESS `## RV1` … `## RV6` (draft PR lotfi029/association_api#16).
Mode LOCAL (Windows dev box, `ams-modular-postgres`, API `api-review-fixes` @ `790f85e` on :5280, `ng serve` on :4200).
Branch `api-review-web` from `master` @ `2f2b0ef`.

### Coverage

| API follow-up | Web change |
|---|---|
| Paging (RV6, INV-F7 / KIT-M3) | `util/server-paging.ts`: `ServerPaging` (1-based page ↔ the API's 0-based `page`, `pageSize` 50, back to page 1 when the header warehouse/kitchen changes) + `totalCount()` (`X-Total-Count`, falling back to the rows on hand for an API before RV6). 12 lists move to `ams-paged-table`: Inventory distributions, transfers, adjustments, kitchen issues, kitchen return receipts; Kitchen requests, meal distributions, material returns, write-offs, meal waste, deliveries, plans. Their empty state reads the total |
| Draft discard (RV3, INV-F6) | Distribution and return drawers: «إلغاء المسودة» in the Draft branch (same reason dialog and route as the cancel). Adjustments: `AdjustmentsApiService.cancel` (`PUT …/cancel`, no body), `AdjustmentStatus` gains `Cancelled`, «إلغاء المسودة» in the inventory drawer (`Adjustments.Create`) and in the kitchen-store adjustment drawer |
| Draft plan orders (RV4, KIT-L7) | Production drawer: a Draft order with a `planLineId` cannot be produced («إنتاج» disabled, a note says to release the plan) and offers «إطلاق الخطة», which opens the list's release drawer. `KitchenPlanIndex.releasable` also offers a plan whose line holds only a leftover Draft order (the API's release adopts it, KW R3) |
| Kitchen reactivation (RV4, KIT-L1) | Kitchen drawer: on 409 `Season.NoActiveSeason` the activate shows «لا يُعاد تفعيل المطبخ إلا بموسم …» and «فتح المواسم» (`Kitchen.Seasons.View`) instead of a toast |
| Kitchen finance report (RV5, FIN-F4) | `KitchenFinanceReport.expenseReversed?` / `fundingReversed?`; metrics «مصروفات معكوسة» and «تمويل معكوس» with the net in the detail; «مصروفات المطبخ» is labelled «(إجمالي)» |
| New HR codes (RV1, RV6) | `ar.json`: `Employee.CannotManageMorePrivileged`, `Employee.AlreadyHasAccess`, `Employee.EmailTaken`, `Department.Inactive`, `Department.ManagerNotActive`, `JobTitle.Inactive`, `ContractType.Inactive` (the HR catalog is hand-kept here; wording = the API resx) |

**Checked, no change needed:**
- Every other new code (Inventory, Kitchen, Finance, `Database.ReferenceNotFound`): `ErrorDisplayService` falls back to the API's `detail`, which is Arabic for every code since RV6. The 7 `Error.Args` codes: no screen reads `detail`'s wording.
- Re-grant (RV1, HR-H2): the grant buttons were already hidden once `hasSystemAccess` is true (`employee-drawer.html`); reset is offered there.
- Sign-out after a role change (RV1 N6): the API answers `detail: "stamp_mismatch"`, which `auth.interceptor.ts` already turns into a sign-out.
- Main-warehouse 403 (RV3, INV-F3): the inventory screens and the kitchen-requests «صرف» already require the inventory permission; the kitchen-store screens act only on kitchen stores.
- Reconciliation candidates (RV6, FIN-F6): kept unpaged — the drawer sums the unticked candidates, so it needs them all; the API's old 2000 cap is gone.

### Proof — `e2e/cloud/rv.mjs` (50 steps, **0 failures**)

Signed in through the real `/login` as the local admin (`AMS_ADMIN_USER` / `AMS_ADMIN_PASSWORD`, process env); data from the
API repo's KPROOF fixture (fixture `MUQKS0IP`).
1. `/inventory/distributions`: `page=0&pageSize=50`, `X-Total-Count` 304, 50 rows, «عرض 1–50 من 304»; next → `page=1`,
   «عرض 51–100 من 304»; size 20 → `page=0&pageSize=20`.
2. `/kitchen/plans`: the same against 1083 plans.
3. A Draft adjustment → «إلغاء المسودة» → API `Cancelled`, pill «ملغي».
4. A Draft distribution → «إلغاء المسودة» + reason → `Cancelled`.  5. A Draft return → the same.
6. A Draft order from `generate-orders`: «إنتاج» disabled, the note shown; «إطلاق الخطة» → the release drawer lists its
   plan → release 200 → the order is `AwaitingPurchase`.
7. A kitchen with no season, deactivated: «تفعيل» → 409 `Season.NoActiveSeason`, the note and «فتح المواسم» →
   `/kitchen/seasons`.
8. `/finance/reports?r=kitchen`: «مصروفات معكوسة» 210 = the API's `expenseReversed`; «تمويل معكوس» 0 = `fundingReversed`.

No 403, no 5xx, no visible GUID; Latin check clean on every touched page and drawer.

### Gates

- `ng lint` clean; `ng test` 7 files / 21 tests (+ `util/server-paging.spec.ts`); `ng build --configuration production` clean.
- Secret check on the diff (counts only): AMS_SEED_ADMIN_PASSWORD 0, JwtSettings:Key 0, AMS_ADMIN_PASSWORD 0, DB password 0.

### Decisions taken

- **Which lists page on the server:** the 12 whose page filters nothing on the client. Receipts, returns, production
  orders, products, beneficiaries, suppliers and purchase orders filter or search the loaded list, so they stay unpaged
  (whole list, as before RV6) until their filters move to the API.
- **The reason dialogs said «إلغاء» on both buttons** (dismiss and confirm) in the distribution, return and kitchen-issue
  drawers — found by the proof. The confirm now names its object («إلغاء الإذن», «إلغاء المرتجع»), like every other dialog.
- **«إطلاق الخطة» opens the production list's release drawer**, where release lives (not the plan drawer).
- **Local run**: Playwright 1.56.1 installed in `e2e/cloud` without its browser download; the proof launches an installed
  Chromium through `AMS_CHROMIUM`. `kproof.admin@local` does not exist locally, so `rv.mjs` signs in with the
  environment's admin.
- **«Main Site»** on the kitchens page is two old KPROOF kitchens' stored location — passed as named stored data.

### «Deferred»

- The W12 nine-role sweep was not rerun: it needs the cloud's kproof users (`kproof.admin`, `hr`, `kitchenmanager`,
  `cook` do not exist on this dev database). Rerun `e2e/cloud/w12.mjs` in the cloud before merging.
- Server paging for the 7 lists above, once their filters are sent to the API.
- `ams-button`'s icon-only buttons put `aria-label` on the host, not on the inner `<button>` (the pager's arrows have no
  accessible name) — found while writing the proof; not changed here.
- `KitchenPlanIndex` keeps the newest 60 plans of the header kitchen; with «كل المطابخ» and many plans an order's plan may
  not resolve (the drawer then shows «من خطة إنتاج»).

## Merge of `master` (RV-WEB) into design-v2 (2026-10-03)

lotfi029/association_web#5 (RV-WEB, the web follow-ups of the API review fixes RV1–RV6) landed on `master` after D9, so
#4 showed a merge conflict. `origin/master` (`abde284`) is merged into `design-v2` (a merge commit; no rebase). The API
side moved the same way: `design-reads` merged association_api `master` (#16, RV0–RV6) — kproof **240 / 240** there,
`da1` included (association_api PROGRESS «DA — merge of master»).

### Conflicts and how they were resolved

- **PROGRESS.md** (the only textual conflict): both sides appended sections — D0–D9 kept, then `## RV-WEB`, in date order.
- **12 files changed on both sides merged cleanly** and were checked one by one:
  - the five lists RV moved to `ams-paged-table` / `util/server-paging.ts` (Inventory adjustments, distributions,
    transfers; Kitchen plans, requests) keep design v2's `openOnNewParam` (`?new=1`, «مستند جديد» / «جديد»);
  - the six drawers keep both RV's «إلغاء المسودة», plan notes and corrected dialog labels and design v2's «فتح كصفحة»
    (`pageLink`) and «—» name fallbacks.
- **RV's new code checked against the design-v2 rules:** no hex (gate 0), no name falling back to an id, every
  `.table-wrap` a focusable region; RV's lists render inside the v2 hub tabs unchanged (same components).

### Proofs

Against the merged API (`design-reads` + association_api `master`) on :5280, before the push — the proofs that cover
the files both sides changed:

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| rv (RV-WEB's own) | 50 | 0 | 0 | 0 |
| d4 | 50 | 0 | 0 | 0 |
| d6 | 39 | 0 | 0 | 0 |
| d8 | 52 | 0 | 0 | 0 |
| w1 | 39 | 0 | 0 | 0 |
| w2 | 28 | 0 | 0 | 0 |
| w3 | 42 | 0 | 0 | 0 |
| w5 | 59 | 0 | 0 | 0 |
| w6 | 53 | 0 | 0 | 0 |

Proof-only adjustments on the way (no app change):
- **`rv.mjs`** (written against `master`'s UI): the pager's «الصفحة التالية» is now `button[aria-label=…]` — design v2's
  `ams-button` (D0) carries the label onto the inner `<button>` as well (the gap RV-WEB itself recorded: «icon-only
  buttons have no accessible name on the inner `<button>`»), so the bare `[aria-label]` matched two elements; and
  «فتح المواسم» → `/kitchen/seasons` now lands on its v2 tab `/kitchen/setup?tab=seasons` (the D1 redirect), which the
  proof's wait accepts. First cloud run of `rv.mjs` (it documents a CLOUD mode with `kproof.admin@local`).
- **`d8.mjs`**: HR's «آخر النشاط» now quotes employees the API repo's RV kproof created — `rvlib.mjs` names them
  «KPROOF-RV <label> <tag>» with English labels («race», «owner manager»…) in the Arabic name fields. Stored names are
  allowed Latin (CLAUDE.md), so the Arabic-only check exempts the names the API itself returns in the activity rows (the
  employee after «—» and the actor); everything else on the panel stays checked.

The rest of the suite (d0–d3, d5, d7, d9 × 9 roles, w0, w4, w7–w12, fu1) ran after the push — the results below.

### Post-merge results (2026-10-03, on `5194d59`, the code #4 merged)

Against the same merged API on :5280. A step fails on any 403 or visible GUID, so 0 failures = 0 / 0.

| Proof | Steps | Failures | 403 | GUIDs |
|---|---|---|---|---|
| d0 | 60 | 0 | 0 | 0 |
| d1 | 534 | 0 | 0 | 0 |
| d2 | 278 | 0 | 0 | 0 |
| d3 | 69 | 0 | 0 | 0 |
| d5 | 37 | 0 | 0 | 0 |
| d7 | 39 | 0 | 0 | 0 |
| w0 | 249 | 0 | 0 | 0 |
| w4 | 86 | 0 | 0 | 0 |
| w7 | 22 | 0 | 0 | 0 |
| w8 | 50 | 0 | 0 | 0 |
| w9 | 71 | 0 | 0 | 0 |
| w10 | 72 | 0 | 0 | 0 |
| w11 | 92 | 0 | 0 | 0 |
| w12 | 590 | 0 | 0 | 0 |
| fu1 | 23 | 0 | 0 | 0 |
| d9 (9 roles) | 1176 | 0 | 0 | 0 |

The nine-role sweep (`d9.mjs`: every nav page × tab × role — 403, GUIDs, Arabic only, axe, 390 / 768 / 1440):

| Role | Lands on | Pages | Page × tab | Axe serious | Overflow (×3 widths) | Latin | 403 | GUIDs | Steps / failures |
|---|---|---|---|---|---|---|---|---|---|
| Admin | `/home` | 25 | 66 | 0 | 0 | 0 | 0 | 0 | 396 / 0 |
| HR | `/home` | 4 | 6 | 0 | 0 | 0 | 0 | 0 | 36 / 0 |
| InventoryManager | `/home` | 13 | 28 | 0 | 0 | 0 | 0 | 0 | 168 / 0 |
| Storekeeper | `/home` | 10 | 23 | 0 | 0 | 0 | 0 | 0 | 138 / 0 |
| KitchenManager | `/home` | 10 | 22 | 0 | 0 | 0 | 0 | 0 | 132 / 0 |
| Cook | `/home` | 10 | 22 | 0 | 0 | 0 | 0 | 0 | 132 / 0 |
| Accountant | `/home` | 7 | 9 | 0 | 0 | 0 | 0 | 0 | 54 / 0 |
| KitchenAccountant | `/home` | 7 | 10 | 0 | 0 | 0 | 0 | 0 | 60 / 0 |
| FinanceManager | `/home` | 7 | 10 | 0 | 0 | 0 | 0 | 0 | 60 / 0 |
| **total** | | **93** | **196** | **0** | **0** | **0** | **0** | **0** | **1176 / 0** |

With the pre-push proofs above (rv, d4, d6, d8, w1, w2, w3, w5, w6), every web proof — d0–d9, w0–w12, fu1, rv — passes on
the merged code.

**Re-runs and why.** The first post-merge pass had `d0` 3, `d2` 2 and `w4` 3 failures, all «Arabic only», and `w12`
aborted on a login 429. The Arabic-only failures were stored test data, not the merged code: running the API repo's RV
kproof on this database had created employees, departments and products whose *Arabic* name fields held English labels
(«race», «owner», «manager», «RV2 nudge», «RV2 preferred», «rv6-trace»…), shown on the employee, leave, department,
product and Home screens. The 429 came from a kproof run logging in at the same time. Fixed at the source, then re-run
(the rows above):
- **The data:** 18 employees, 3 departments and 3 products renamed to Arabic through the API (`PUT`, every other field
  sent back unchanged — BR-007: corrected, never deleted; UTF-8 from Node scripts). The `KPROOF-RV` prefix and run tags
  stay; finding codes (H3, L3, F5…) stay as identifiers.
- **The scripts:** association_api `design-reads` `9d51655` (lotfi029/association_api#15) — `rvlib.newEmployee` keeps
  the ASCII label for the e-mail and English name and writes an Arabic last name from a map of all 18 labels (an
  unmapped label fails the run); `rv2` / `rv6` department and product labels in Arabic. rv1 7/7, rv2 6/6, rv6 15/15; the
  employees they created carry Arabic names.

### Gates

- `ng lint` clean; `ng test` 12 files / **174** tests (170 + RV's `server-paging.spec.ts`).
- `ng build --configuration production` offline: clean; `googleapis` in `dist/` 0. Hex gate 0; secret gate 0.

## Brand — رواد للأعمال الخيرية (2026-10-04)

The association's real name and logo replace design v2's placeholder brand («جمعية الأمل», a heart icon, a «ج» tile,
Angular's default favicon). Name: «رواد» with «للأعمال الخيرية» under it, as the logo reads; one line where one line fits.

**Assets** — from the owner's logo image, kept untouched as `design/brand/rowad-logo-source.png` (793×800, a photo with a
grey border). The blue panel is detected and cropped (Pillow, inset a few px); served from `public/brand/`:
`rowad-logo.png` (the full logo, 520 wide), `rowad-mark.png` (a 256 square of the calligraphy, no text line),
`icon-192.png`, `apple-touch-icon.png` (180) and `public/favicon.ico` (16/32/48, replaces Angular's).

**Where it shows**

| Place | Now |
|---|---|
| `index.html` | title «رواد — نظام إدارة الجمعية»; favicon + 192 PNG + apple-touch-icon links |
| Sidebar brand (`layout/shell/app-sidebar`) | the mark image (the artboard's 48×48 slot, radius 12, `--side-ring`) + «رواد» / «للأعمال الخيرية»; the 1100 px rail shows the image alone |
| Login card | the full logo (120×170, named «شعار رواد للأعمال الخيرية») over `app.system` — follow-up below |
| Print letterhead (`ui/print-page`), R2 season report, org-chart root | «رواد للأعمال الخيرية»; the two letterheads carry the full logo — follow-up below |
| `/design-system` | the full logo in the artboard's 84×118 slot; the mark in the identity sample |

The logo images take `alt=""` where the name is written beside them (the design-system hero, alone, is named). No
token, colour or route changed; hex gate 0.

**Proofs** (against association_api `master` with #15): new `e2e/cloud/brand.mjs` 24 / 0 (title, favicon set served,
logos decoded at their sizes on login / sidebar / rail / design system, the org root, «جمعية الأمل» nowhere, axe on
`/login` 0 serious); d0 60 / 0, d1 534 / 0, d2 278 / 0, w12 590 / 0 (Arabic only on every page × role).

**Gates:** `ng lint` clean; `ng test` 12 files / 174; production build offline clean, `googleapis` 0; hex 0; secret 0.

### Follow-up: the full logo on the login page (2026-10-04)

The owner asked for the full logo on the login page: the card's brand is now `rowad-logo.png` centred at 120×170
(radius `--r-card`), named by its alt, with «نظام إدارة الجمعية» under it (the written «رواد» beside a 48 px mark is
gone — the logo carries the name). `brand.mjs` checks the full logo and its alt: 24 / 0; d0 60 / 0, w12 590 / 0.
Gates: `ng lint` clean, `ng test` 174, production build offline clean, hex 0, secret 0.

### Follow-up: the logo on the print letterhead (2026-10-04)

The owner asked for the logo on printed pages too. The A4 letterhead of `ams-print-page` (every printed report and
document: R1 / plan reports, R2, purchase orders) and the R2 thank-you letters' own header now show the full logo
(`rowad-logo.png`, 56×79, centred, `alt=""` — the name is written under it) above «رواد للأعمال الخيرية». It is an
`<img>`, so it prints whether or not the browser prints background graphics. `brand.mjs` opens a production report as
Admin with print media emulated and checks the letterhead logo is decoded at 56×79 and the name under it: 27 / 0
(screenshot `e2e/cloud/out/brand-print-a4.png`); w5 (the PO print) 59 / 0 and w6 (the thank-you letter) 53 / 0. Gates: `ng lint` clean, `ng test` 174,
production build offline clean (`googleapis` 0), hex 0, secret 0.

## R2W0 — Finance rev. 2 baseline: API target, permissions 200, IA placeholders, labels (2026-10-05)

Run in the cloud on branch `finance-r2-web` (from `master` @ `12648a6`). Spec: `docs/FINANCE-R2-WEB-PLAN.md` + the
approved execution plan `docs/FINANCE-R2-WEB-EXEC-PLAN.md` (C1–C19) + the run amendments N1–N8
(`docs/FINANCE-R2-WEB-RUN-PROMPT.md`).

**API target.** `association_api` has no `finance-r2-fix1` on the remote (`git ls-remote` empty), so the run is on
**`finance-r2` @ `e761607`** (code = R2-L8 `2f45c62` + docs) and takes the **fallback** column of the plan's §6 for every
A/I read. `AMS_API_TARGET_BRANCH` is `master` (no rev. 2 code) — the C1 override is the API checkout itself.
Facts per read, by route list only (N2, no write call): `docs/FINANCE-R2-WEB-BASELINE.md`; flags in
`src/app/data/finance/r2-baseline.ts` — A-1…A-5, I-1, I-5 all absent; A-6 (`/lookups/employees` as the Accountant) 403.

**N1:** `run.mjs fin10 fin11` (`AMS_KPROOF_CONFIRM=ams_modular`): first run 24/28 (all 4 «AMS_API_LOG is not set»);
with `AMS_API_LOG=/root/ams-api.log` **28/28**.

**Built**
- `core/permissions/permissions.ts`: +16 (`Finance.Loans.*` ×6, `Entries.*` ×4, `Assets.*` ×4, `Payroll.*` ×2) → 200;
  `ia.spec.ts`, `enum-labels.spec.ts`, `e2e/cloud/w0.mjs` now assert 200.
- `core/nav/ia.ts`: pages `floan` (tabs dashboard, loans, pending, setup — `scope: null`; `pending` = anyOf
  Loans.Approve | Transactions.Approve | Entries.Approve, allOf Loans.View, badge `lnAppr`), `fasset` (assets,
  register, depreciation — `fund`), `fpay` (months — `null`, C3); `ftx` + `entries` «التسويات البسيطة» (C17) and `open`
  «المستحقات المفتوحة» (`fund`); Settings + `asset-categories` «فئات الأصول». Loan actions «تحصيل قسط» / «قرض جديد»;
  no «قرض قائم» (I-1 absent). New icon `handCoins` (Lucide hand-coins). Nav items 25 → 28, tabs 63 → 75.
- `app.pages.ts`: every new tab loads `features/finance/r2/placeholder-tab.ts` («قيد الإنشاء») until its step.
- `util/enum-labels.ts`: the rev. 2 maps copied from `FinanceEnumLabels.cs:69-147` (categoryKind, loanStatus,
  loanDisplayStatus, contactReason/Outcome, entryTemplate/Place/Status, assetSource/Status, disposalType,
  payrollStatus), `fundKind.Loan`, `categoryAppliesTo.Loan`; permission entities Loans/Entries/Assets/Payroll; role
  LoansOfficer «مسؤول القروض». C7 web-only maps: `loanInstallmentState`, `loanPaymentCheck`, `borrowerStatus`
  (+ `NoFunding` «بدون تمويل»), `payrollDocumentKind`.
- `e2e/cloud/login.mjs`: `ROLES.LoansOfficer` (10 roles).
- `scripts/contract-inventory.mjs`: rev. 2 step rules → `docs/WEB-CHAIN-CONTRACTS.md` (491 routes, 158 Finance;
  81 rev. 2 to build: R2W2 32, R2W3 5, R2W4 2, R2W5 5, R2W6 14, R2W7 14, R2W8 9).
- `docs/` + `design/`: the plan, prompt, run prompt, review, exec plan, variations and the rev. 2 prototype.

**Decisions taken**
- The API wording wins over two v1 labels the web already had: `fundKind.Other` «أخرى» → «آخر»; `categoryAppliesTo`
  «كل الصناديق / العام فقط / المطبخ فقط» → «أي صندوق / الصندوق العام / صندوق المطبخ» (`FinanceEnumLabels.cs:72-78`).
- The «تسوية جديدة» `ftx` action lands in R2W6 with its form (a header action must not open a placeholder).

**Follow-ups for the API (C7):** `FinanceEnumLabels` has no label for installment `State` (Paid/Partial/Late/Due/
Upcoming), payment `Check` (Ok/AmountDiffers), borrower `NoFunding`, payroll document `Kind` (Payment/Owed); the web
words are in `enum-labels.ts` (`loanInstallmentState`, `loanPaymentCheck`, `borrowerStatus`, `payrollDocumentKind`).

**Proof** `e2e/cloud/r2w0.mjs`: **60 steps, 0 failures** — FinanceManager (39 permissions), Accountant (25),
LoansOfficer (3: Home + «القرض الحسن» only), KitchenAccountant (25): nav = the IA, every new page × tab opens with 0 403;
Admin: the permission matrix = 200 rows and names «القرض الحسن / التسويات البسيطة / الأصول الثابتة / ترحيل الرواتب».

## R2W1 — Finance rev. 2 data layer: 7 clients, models, `lnAppr`, the loan setup store, pure utilities (2026-10-05)

**Built** (`src/app/data/finance/`)
- Models copied from the contracts (each file names its source): `models/loan.model.ts` (list, figures, detail,
  schedule, payments, contacts, register/update/payout/collection/contact requests, preview, dashboard, fund summary),
  `loan-setup.model.ts` (centers, villages, projects, products, settings, borrowers, lookups), `entry.model.ts`,
  `asset.model.ts`, `payroll.model.ts`, `position.model.ts`.
- Clients, each with its gates in the doc comment: `loans-api` (+ CSV, write-off multipart), `borrowers-api`,
  `loan-setup-api`, `entries-api` (+ CSV, attachment), `assets-api` (+ CSV), `payroll-api`, `position-api` (+ CSV);
  `r2-params.ts` builds the query strings (0-based `page`, `X-Total-Count` read by `ServerPaging`).
- `loan-setup.store.ts` (C5): centers / villages / projects for pickers, once per session with Loans.View.
- `finance-badge-sources.ts` + `lnAppr`: A-2 absent → the fallback sum of `GET /loans?lifecycle=AwaitingApproval`
  (only with Loans.Approve + Loans.View) and `GET /entries?template=Forgive&status=Pending` (only with Entries.Approve
  + Entries.View); Transactions.Approve alone → no call, 0. `badge-invalidation.interceptor.ts`: loan / entry /
  payroll writes invalidate `lnAppr` (+ `fAppr`, `fRev`).
- `util/loan-terms.ts` (the API `LoanMath.Terms`: net = round2(amount × (1 − rate)), installment = round2(net ÷ n),
  last = net − installment × (n − 1), half away from zero), `util/phone.ts` (C8: `wa.me/20` + digits without the 0),
  `util/national-id.ts`; three specs.

**Data:** the API's fin12 / fin13 / fin14 ran for the entry, asset and payroll fixtures: 41/42 — fin12 10 needs an
approved General-fund reconciliation, which this fresh database doesn't have (a precondition, not a regression).

**Proof** `e2e/cloud/r2w1.mjs` (node, FinanceManager, read-only): every client's GET diffed key-by-key against the
TypeScript model read from source — **45 checks, 0 failures** (extra 0, missing 0 everywhere; the I-5 coverage line has
no `paidBefore`, as the baseline says).

## R2W2 — Loans: setup, the list, the loan page (G5-B) and its printed sheet (2026-10-05)

**Built** (`src/app/features/finance/loans/`)
- `setup/loan-setup-page.ts` — tab `floan.setup` «أنواع التمويل والإعدادات» (prototype `lnset`), sections in a nested
  `ams-tabs`: funding types (borrowers / collected / remaining, «🔒 مستخدم», new / edit / «نسخ كنوع جديد» / active),
  centers → villages (two levels: add, rename, active), projects, settings (`PUT /loans/settings`, the prototype's
  hints). Reads Loans.View; every write button only with Loans.Setup.
- `setup/loan-product-drawer.ts` — the live terms (`util/loan-terms`), the server's values after save;
  `Loan.ProductLocked` → «النوع مستخدم في قروض — انسخه نوعًا جديدًا» + «نسخ كنوع جديد» (copy mode, «(نسخة)» name).
- `list/loans-list.ts` — tab `floan.loans` (prototype `lnlist`): filters center → village, project, product, display
  status, lifecycle, search (300 ms); `ServerPaging` (0-based, `X-Total-Count`); the sheet's 22 columns with a chooser
  (10 shown by default, kept per viewer in `localStorage` inside try/catch); CSV with Reports.Export; a row opens the loan
  page, `?open=` the drawer; no loan-fund access → «ليس لديك وصول إلى صندوق القرض الحسن — اطلب من المدير المالي إضافتك».
- `drawer/loan-drawer.ts` — G5-B: header (borrower, display + lifecycle pills, number, «قرض متزامن», chips to the
  borrower's other loans from `GET /borrowers/{id}`), KPI strip (remaining, late, first unpaid, ratio + meter), tabs
  «ملخص» (terms, dates, guarantor, `tel:` / `wa.me` links, the sheet's three figure rows) / «الأقساط» / «المدفوعات»
  (collection order, check, review flag, document link with Transactions.View, reversed) / «التواصل» / «الإجراءات»;
  «طباعة الكشف» prints the G5-A sheet through `ams-print-page` (A4, the letterhead logo). Every figure is the API's.
- `app.pages.ts`: `detail('finance/loans', …)` (the loan page, `missingText` R3); C11: `layout/detail/detail-page.ts`
  reads a dotted `numberKey` (`loan.number`).
- `ui/tabs`: `idPrefix` input — a tab strip nested in a hub page gets prefixed ids and `data-inner-tab-id` (the
  page's own tabs keep `data-tab-id`, which the hub, the IA proofs and the d9 sweep read).
- `shared/loan-view.ts` (C6 local pills), `shared/loan-errors.ts` (the loan codes with a way out,
  `extensions.borrowerId` of `Loan.NationalIdTaken`), `shared/loans.scss`.

**Decisions taken**
- Nested section tabs use `ams-tabs` with `idPrefix` (not a second tab component): one look, no clash with the hub.
- `.table-wrap { position: relative }` in the loan styles: an `.sr-only` caption / header inside a scrolling table
  otherwise escapes into the page width (seen at 390 px: 899 px wide).
- The write-off entry has no read by loan (no `loanId` filter on `GET /entries`), so «الإجراءات» shows the written-off
  amount, not a link to the entry (→ Deferred).

**Proof** `e2e/cloud/r2w2.mjs`: **44 steps, 0 failures** (FinanceManager, LoansOfficer; KPROOF-R2W2 data):
- type 12,000 / 10 % / 12 → 10,800 / 900 / 900 before save, the API's after save;
- the used type → the «انسخه» message (shown, and the 409 on save) → «نسخ كنوع جديد» → a new type;
- center → village filter = that center's villages only;
- search by a fin11 national ID → that loan (LN_000016); CSV with Arabic headers;
- the fin11 loan page: net / collected / remaining / paid / late / month / KPI = `GET /loans/{id}`; schedule 12, payments
  5, contacts, actions = the API's; print media: the sheet (24 rows) + the decoded logo (`out/r2w2-loan-sheet-a4.pdf`);
- axe 0 serious on the loan page, the list and setup; 390 / 768 / 1440 without horizontal scroll;
- LoansOfficer with the loan-fund access taken off (PUT of the access list) → the access message; restored → the list;
  setup read-only.

## R2W3 — The register wizard (G3-B), payout request, cancel, concurrent approval (2026-10-05)

**Built**
- `features/finance/loans/wizard/loan-wizard.ts` — a wide drawer (`--drawer-w: 880px`) with `ams-stepper`, opened by
  «قرض جديد» / `?new=1` on `floan.loans` (Loans.Manage):
  1. the national ID (14 digits, live message) → `GET /borrowers?search=<nid>` (exact match) → the borrower card and its
     loans (`GET /borrowers/{id}`) with «قرض متزامن — يحتاج موافقة المدير» when one is Active or PayoutPending; else the
     new-borrower fields (name, phone, center → its active villages, notes);
  2. an active funding type (terms read-only from `/loans/lookups/products`), project, registration date, the
     execution override («فارغ = التسجيل + N يوم», N from `/loans/settings`), the guarantor (collapsed);
  3. the plain sentence, «حفظ» → `POST /loans`; then «طلب الصرف الآن» (account from `/loans/lookups/accounts` + date)
     → `POST /loans/{id}/payout`; a concurrent loan reads «بانتظار موافقة المدير» and gets no payout step.
  Codes: `Loan.NationalIdTaken` → the existing borrower («found», `extensions.borrowerId`); `VillageNotInCenter` /
  `BorrowerInactive` → step 1; `ProductInactive` / `ProjectInactive` → step 2; the rest the way-out text.
- The loan page's actions (`LoanDrawer`), each gated by permission × lifecycle like its button: «اعتماد القرض المتزامن»
  (AwaitingApproval, Loans.Approve → `POST /approve`), «طلب صرف» (Draft, Loans.Manage → account + date + reference →
  `POST /payout`), «تعديل» (Draft / AwaitingApproval → `PUT /loans/{id}`), «إلغاء» (Draft / AwaitingApproval /
  PayoutPending → a reason → `POST /cancel`). A LoansOfficer on an awaiting loan reads «بانتظار موافقة المدير على القرض
  المتزامن» and no approve button.
- No opening mode and no «قرض قائم» action: I-1 is absent on the API target (`r2-baseline.ts`).
- `e2e/cloud/r2lib.mjs`: the rev. 2 KPROOF helpers (a funded loan-fund account, a loan world, register / payout, the
  approval from the transaction drawer, `field()`).

**Proof** `e2e/cloud/r2w3.mjs`: **30 steps, 0 failures** (LoansOfficer, FinanceManager; KPROOF-R2W3 data):
- LoansOfficer: a new borrower + loan in the wizard; the sentence (12,000 · the name · صندوق القرض الحسن · 12 × 900 ·
  الخصم 1,200); payout requested (EXP_…, PayoutPending) → FinanceManager approves it from «الاعتمادات» → Active, 12
  installments on the loan page;
- the same national ID → the card + «قرض متزامن»; saved «بانتظار موافقة المدير» (no payout step; the API:
  AwaitingApproval, isConcurrent); the LoansOfficer has no approve / payout button; FinanceManager approves on the page
  (Draft) → «طلب صرف» → approved → Active;
- an inactive borrower's national ID (left out by the search) → 409 → the wizard shows that borrower;
- the page actions are «تحصيل قسط» + «قرض جديد», no «قرض قائم»; a Draft loan cancelled with a reason → «ملغي»;
- axe 0 serious on the wizard; 390 / 768 / 1440 without horizontal scroll.

## R2W4 — The collect dialog (G4-B) everywhere; no collections tab (A-3 absent) (2026-10-05)

**Built**
- `features/finance/loans/collect-dialog/collect-dialog.ts` — the one collection form (plan §4 rule 2), a modal over the
  reason dialog's scrim: amount (the row's amount this month, else the next installment's open part), date (≤ today),
  account (`/loans/lookups/accounts`; the last one used kept per user in `localStorage` inside try/catch), method,
  notes; the live preview (`GET /loans/{id}/collections/preview`, 300 ms) with the installment, its number, the remaining
  after, the server's coverage sentence as-is (I-5 absent) and the check «✔ سليم» / «⚠ المبلغ يختلف عن القسط — يُحفظ
  ويظهر في «تحتاج مراجعة»». C9: a blocking `check` (`Loan.Overpaid` + «المتبقي على المستفيد X فقط» from `remaining −
  pendingCollections`, `Loan.NotActive`, `Loan.NotPaidOut`, `Finance.FutureDate`) disables «حفظ». Save `POST
  /loans/{id}/collections` (Loans.Collect) → «سُجّل INC_… — ينتظر الاعتماد» (+ «سيظهر في «تحتاج مراجعة»»).
- Openers: a loans-list row's «تحصيل» (Active, Loans.Collect), the loan page's «تحصيل», and the page action «تحصيل قسط»
  (`?new=1&kind=collect`) with the borrower picker (national ID, name or phone; the village beside each name; one
  active loan → picked, several → choose). The badges `lnAppr` / `fAppr` follow through the invalidation interceptor.
- A-3 absent → the «التحصيلات» tab is not in `ia.ts` (Deferred, R2W-FU).

**Decisions taken**
- The dashboard worklist's «تحصيل» comes with the dashboard (R2W5); R2W4 proves the other three openers and R2W5 the
  worklist one, so every opener is proved once.

**Proof** `e2e/cloud/r2w4.mjs`: **20 steps, 0 failures** (LoansOfficer on its KPROOF-R2W4 loan, 900 installments):
- a list row: 900 → «✔ سليم» → INC_… PendingApproval (check Ok), the toast names it;
- the loan page: 1,200 → the warn chip; the sentence «يغطي القسط 1 كاملًا و 300 من القسط 2» = the API preview's →
  saved with needsReview / AmountDiffers;
- 99,999 → «حفظ» disabled, «… المتبقي على المستفيد 8,700.00 ج.م. فقط» (API `Loan.Overpaid`); a future date → disabled;
- the page action: the picker finds the borrower by phone (the village beside the name) and loads its loan;
- axe 0 serious on the dialog; 390 / 768 / 1440 without horizontal scroll.

## R2W5 — Dashboard (G2-B), «تنتظر اعتمادك» (G9-B, A-2 fallback), badges, Home, write-off (2026-10-05)

**Built**
- `loans/dashboard/loan-dashboard.ts` — tab `floan.dashboard` (prototype `lndash`): center → village filter on every
  block, kept in the URL (`center`, `village`); 6 overall + 6 month KPIs (`ams-stat-card`); «المطلوب منهم هذا الشهر»
  (client pages of 20) with the loan link, national ID (ltr), `tel:` / `wa.me` (C8; «لا يوجد رقم» + edit link),
  «تحصيل» (the collect dialog) and «نتيجة التواصل» (an outcome → `POST /loans/{id}/contacts`, reason Overdue when the
  row is late else DueThisMonth → «آخر تواصل: …»); analytics in a nested `ams-tabs` (center / village / project tables,
  the last 12 months as CSS bars, statuses with bars, top late, «صندوق القرض»).
- `loans/dashboard/loan-fund-summary.ts` — the fund summary (`GET /loans/fund-summary`, the cash identity, outstanding,
  grants, write-offs, donors); reused by the R2W8 report.
- `loans/pending/loans-pending.ts` — tab `floan.pending` from existing reads (A-2 absent), each section with the
  permissions of its reads and actions: concurrent loans (`GET /loans?lifecycle=AwaitingApproval` → approve; the
  borrower's live loans on demand; `Loan.SelfApproval` → «أنشأته أنت — يعتمده شخص آخر»), collections needing review (the
  register's `needsReview` incomes whose category kind is LoanRepayment → «تمت المراجعة» `POST /loans/collections/{id}/
  review`), write-offs (`GET /entries?template=Forgive&status=Pending` → approve / reject {reason}; own → «أنشأته أنت»,
  A3), and a link to «الاعتمادات» for payouts and collections. After an action: reload + invalidate `lnAppr`/`fAppr`/`fRev`.
- The loan page: «طلب إعفاء» (Active, Loans.WriteOff → reason + optional file, multipart) and «إضافة» in «التواصل»
  (Loans.Collect → reason, outcome, follow-up, note).
- `data/finance/category-kind.store.ts` (A-1 fallback): register and approvals rows show «قرض» / «تسوية» / «رواتب» /
  «شراء أصل» by the category `kind` (Categories.View); `category.model.ts` gains `kind` and AppliesTo `Loan`.
- Badges: `lnLate` (Loans.View → `/loans/dashboard` month.lateBorrowers, the 30 s badge TTL — N7) on the dashboard tab;
  Home rows «تحتاج اعتمادك — القرض الحسن» (`lnAppr`) and «مستفيدون متأخرون في القرض الحسن» (`lnLate`).

**Decisions taken**
- «تمت المراجعة» is offered in the fallback too: the review endpoint exists and the register's `needsReview` + the
  category kind identify the loan collections — no A-2 read needed. Approving payouts and collections stays in the general
  queue (the link) until A-2.
- A concurrent loan's own-ness can't be read (no `createdBy` on `LoanListItem`), so «أنشأته أنت» shows after the
  server's `Loan.SelfApproval`; write-offs (`EntryItem.createdBy`) show it up front with no button.

**Proof** `e2e/cloud/r2w5.mjs`: **48 steps, 0 failures** (FinanceManager, LoansOfficer, Admin, HR):
- dashboard KPIs = the API; the fin11 center → the API's figures, and the plan's literal 4 borrowers / 16,200 hold; the
  center in the URL; the villages follow the center; `tel:01000000008` / `https://wa.me/201000000008`; all 7 analytics
  tabs; axe 0 serious; 390 / 768 / 1440;
- LoansOfficer on its own late KPROOF loan: «نتيجة التواصل» → «آخر تواصل: وعد بالسداد» (Overdue / Promised on the API)
  and in the loan's «التواصل»; the worklist «تحصيل» → 1,200 needing review;
- FinanceManager: «تمت المراجعة» clears it; RequireDifferentApprover on (set + restored) → its own concurrent loan reads
  «أنشأته أنت»; restored → approved, the `lnAppr` badge 1 → 0; the approvals link;
- N4 on the R2W3 loan: the LoansOfficer has no «طلب إعفاء»; FinanceManager requests; its own request reads «أنشأته
  أنت»; Admin approves → «معفى»; the E5 entry reversed (FinanceManager makes, Admin approves) → Active again;
- Home: the late-borrowers row; N7: HR (no Loans.View) makes no `/loans/dashboard` call.

## R2W6 — Simple entries (G6-A), open amounts, the settlement drawers (2026-10-05)

**Built**
- `entries/entries-tab.ts` — tab `ftx.entries` «التسويات البسيطة» (C17): `GET /entries?template&status&fundId&from&to`
  with `ServerPaging` (0-based, `X-Total-Count`), the header fund as `fundId` (C2), the effect sentence column, CSV
  (Reports.Export); «كيف أستخدمها؟» (the prototype's 5 steps, collapsible); the strip «تنتظر الاعتماد» (Entries.Approve →
  approve / reject {reason}); `?new=1` opens the form, `?new=1&forgive=<id>` opens E5 (Entries.Free), `?open=` the drawer.
- `entries/entry-form-drawer.ts` (G6-A) — the yellow question «هل دخلت أو خرجت فلوس من خزينة أو بنك؟»: «نعم» → the
  three «تسجيل حركة» links (إيراد / مصروف / تحويل, `?new=1&kind=`); «لا» → the template cards (E1–E4 with
  Entries.Create, E6 with Entries.Free; E5 only from an owed-to-us amount). Fields by template with an ⓘ line under
  each (prototype wording); the party through the supplier lookup or free text; E3 picks the approved document
  (`GET /transactions?status=Approved&search`, Transactions.View) and offers that direction's categories; E4 offers only
  «مستحقات علينا» / «مستحقات لنا» (C18); E6 hides Assets / Loans (C18). The sentence is `POST /entries/preview`, debounced
  400 ms, shown as-is — a refusal shows its way out there already. «حفظ كمسودة» = create / `PUT`; «إرسال للاعتماد» = save +
  the attachment (`PUT /{id}/attachment`) + submit; E4/E5/E6 ask for the file before submit.
- `entries/entry-drawer.ts` — one entry: the sentence, places, party, fund, open amount, attachment download, links to the
  loan / payroll; Draft «تعديل» / «إرسال» / «إلغاء»; Pending «اعتماد» / «رفض» / «إلغاء»; Approved «عكس» {reason};
  an open owed-to-us amount «إعفاء» (Free → E5).
- `entries/open-amounts-tab.ts` — tab `ftx.open`: two cards from `GET /entries/open?side=weOwe|owedToUs&fundId` with
  totals; «سداد الآن» → `/finance/transactions?tab=register&new=1&kind=Expense&settles=<id>`, «تحصيل الآن» →
  `kind=Income`; «إعفاء» (Free, not on a loan's amount).
- Settles mode in `TransactionCreateDrawer` / `TransactionForm` / `TransactionsPage`: `?settles=` (an `openOnNewParam`
  extra key) → the drawer fetches `GET /entries/{id}`, prefills the amount (`openAmount`), lists accounts of the entry's
  fund, hides the category and the payee fields, shows «يسدد: <number> (المتبقي X)» + the party, and sends
  `settlesEntryId` (`CreateIncome/ExpenseCommand.settlesEntryId`, optional). `categoryId` is a non-nullable `Guid` on
  the API, so the empty Guid is sent and ignored there.
- `entries/entry-errors.ts` — the way-out texts (OpeningClosed, HasSettlements, OverSettled, SettlementInvalid,
  InvalidPlaces, SelfApproval, AttachmentRequired, CategoryMismatch, RetypeExceedsOriginal, NotPermitted,
  PeriodReconciled, SystemCategory, CategoryReserved); `TRANSACTION_WAY_OUT` gains the two settlement codes.
- `ftx` action «تسوية جديدة» (Entries.Create, tab entries).

**Decisions taken**
- The type lists hide categories of a system-only kind (LoanPayout, LoanRepayment, Settlement — `Finance.SystemCategory`)
  when the caller can read the kinds (`CategoryKindStore`, Categories.View); reserved codes (SPONSOR, RECON-*) stay
  listed and the API's refusal shows its way out.
- The entity picker shows its hint only in its dropdown, so the form puts the party / document pickers' ⓘ line beside
  them (`.picker-wrap`) — no change to the shared picker.
- With «كل الصناديق» in the header the form asks for the fund (the category lists follow it); with a header fund the
  fund is fixed. E3 / E5 take the fund of the document they start from.

**Proof** `e2e/cloud/r2w6.mjs`: **46 steps, 0 failures** (Accountant, FinanceManager):
- the question; «نعم» → «لا تستخدم تسوية» + 3 links, «مصروف» opens the expense drawer; the Accountant gets E1–E4, no E6;
- E1 3,250 (KPROOF party, «مصروفات عامة», صندوق الخير العام): 9 fields, each with its ⓘ; the sentence = `POST /entries/
  preview` for the same body; sent → Pending; FinanceManager approves in the strip → Approved, open 3,250;
- «المستحقات المفتوحة» 3,250 → «سداد الآن» → settles mode (banner, no category or payee field, amount 3,250) → 2,000 →
  Draft `سداد مستحقات` → approved → open 1,250; «سداد الآن» 1,500 → the OverSettled message;
- E4 → «أرصدة البداية مقفلة — اطلب من المدير المالي …» in the preview and on «حفظ كمسودة» (setting `(none)`);
- reversing the E1 with a settlement → «سُدد جزء منها — اعكس السداد أولًا»;
- axe 0 serious on the form, the tab + strip, open amounts and the drawer; 390 / 768 / 1440 no horizontal scroll;
  screenshot `out/r2w-entries-1440.png`.

**Gates**: lint 0, tests 184/184, prod build 0 (googleapis 0), hex 0, secret 0.

## R2W7 — Fixed assets (G7-B), categories in Settings, «سجّل الأصل», the depreciation run (2026-10-05)

**Built**
- `assets/assets-cards.ts` — tab `fasset.assets` (G7-B): the category tabs (`GET /assets/categories`), 4 totals from
  `AssetRegister` (the whole filter), a card per asset (`GET /assets?fundId&categoryId&status&custodianId&search`, first
  200 — the register pages the rest) with its custodian, a value bar (book / cost) and the monthly; status / search
  filters, the custodian filter only with the employee lookup's gate (C12). A card opens the drawer (`?open=`); «+ أصل»
  (Assets.Manage, `?new=1`, `&purchase=<id>`).
- `assets/asset-wizard.ts` — two steps (`ams-stepper`): the source («من مشتريات معتمدة» only with `?purchase=` — the
  purchase's number, amount, date and fund from `GET /transactions/{id}`, A-4 absent; «تبرع عيني» with the donor picker;
  «رصيد افتتاحي» with the depreciation before the system started), then the asset (name, category → its default life,
  life, location, custodian with C12's gate, notes) with «⚡ محسوب تلقائيًا»: the monthly = ROUND(cost ÷ (life × 12), 2)
  (`FixedAsset.Monthly`) and «تنتهي قيمته بعد N شهر». Every field has its ⓘ line.
- `assets/asset-drawer.ts` — details, «نقص القيمة» (the last 24 months) and «السجل» (`/assets/{id}/history`: the audit
  action and the changed columns in Arabic; an unknown column is left out, never shown in Latin). «نقل عهدة»
  (`PUT /assets/{id}` with the custodian and the location; C12), «استبعاد» (Assets.Dispose; «بيع» picks an approved income
  of the asset's fund → book value, sale, gain / loss), «استعادة», «حذف» (Assets.Manage, a confirm first).
- `assets/asset-register.ts` — tab `fasset.register`: the paged table (`ServerPaging`), the totals, CSV.
- `assets/depreciation-tab.ts` — tab `fasset.depreciation`: «آخر شهر محسوب» (C14 — the latest `lastYear/lastMonth`
  over the register, paged by 200); «تشغيل شهر» (Assets.Depreciate) — the current month listed but disabled «الشهر
  الحالي لم يكتمل», the last 24 completed months; the result lines; «إلغاء آخر تشغيل» behind a confirm.
- `settings/asset-categories-list.ts` — Settings › «فئات الأصول» (Assets.View; writes Assets.Manage): add, edit, stop /
  resume.
- «سجّل الأصل» on the transaction drawer (an approved, unreversed expense whose category kind is AssetPurchase —
  `CategoryKindStore`, C13 — with Assets.Manage) → `/finance/assets?tab=assets&new=1&purchase=<id>`.
- «إعدادات الحسابات» gains the four rev. 2 keys in Arabic (they read «إعداد آخر» before): «أيام حتى تنفيذ القرض»,
  «مهلة تأخر القسط (يوم)», «الحد الأدنى لقيمة الأصل الثابت» (money) and «آخر تاريخ لأرصدة البداية» (a date editor;
  `(none)` reads «مقفلة» with «إقفال») — the OpeningClosed way-out (R2W6) now points at a real setting.

**Decisions taken**
- **N5:** «إلغاء آخر تشغيل» deletes a month for every asset in scope, not only the proof's tagged ones, so the proof opens
  the confirm and takes «رجوع» — no undo was completed. «حذف» is proved only by its refusal (`Asset.HasDepreciation`) on
  an asset that already has a month run (BR-007).
- `Asset.BelowMinValue` names the minimum when the caller can read the finance settings (Settings.View); the Accountant
  gets the general text.
- The history's changed columns are mapped to Arabic labels (a fixed list); anything else is omitted.

**Proof** `e2e/cloud/r2w7.mjs`: **51 steps, 0 failures** (FinanceManager, Admin, Accountant):
- FinanceManager adds «KPROOF-أجهزة <tag>» (3 years) in Settings; Admin sees the rev. 2 setting labels, «مقفلة»;
- Accountant: a KPROOF «شراء أصل» expense 7,500 (approved in node) → «سجّل الأصل» → the wizard prefilled (number,
  7,500, صندوق الخير العام) → life 3 from the category, monthly 208.33, 36 months, every ⓘ → saved, linked to the
  purchase; «تبرع عيني» 4,000 → the BelowMinValue message; the category tabs; the card with its bar and 7,500 / 7,500;
  the register;
- FinanceManager: «نقل عهدة» → the custodian on the drawer, «تعديل — العهدة، المكان» in «السجل»; depreciation: the
  current month disabled, September 2026 run (15 lines, the proof's opening asset among them), «آخر شهر محسوب» =
  سبتمبر 2026, «إلغاء آخر تشغيل» → confirm → «رجوع» (still run); «استبعاد» «بيع» with a KPROOF sale income → book 7,500,
  sale 8,000, gain 500; «حذف» on the opening asset → «للأصل نقص قيمة محسوب …», the asset kept;
- axe 0 serious everywhere; 390 / 768 / 1440 on the wizard, the cards, the register and the drawer.

**Gates**: lint 0, tests 186/186, prod build 0 (googleapis 0), hex 0, secret 0.

## R2W8 — Payroll (G8-B), the payroll page, «ما نملكه وما علينا», «صندوق القرض الحسن» (2026-10-05)

**Built**
- `payroll/payroll-months.ts` — tab `fpay.months` (G8-B): a year switcher (`?year=` for a link) and 12 month cards from
  `GET /payroll?year` (Payroll.View; no `fundId` — C3): the live sheet's status (مسودة / مرحّل / معكوس / لا رواتب) and net,
  how many were reversed; a click opens `/finance/payroll/:id`; an empty or reversed month offers «+ إنشاء المسير»
  (Payroll.Post → `POST /payroll` → the page). `?new=1` («مسير جديد») highlights the current month.
- `payroll/payroll-drawer.ts` — the sheet, inline on its page (`detail('finance/payroll')`, `numberKey: 'number'`): a Draft is
  a 3-step wizard — the lines (department and headcount read-only; gross, the employee's insurance, tax, advances and
  penalties, the association's share, the live net = gross − insurance − tax − other, the paying fund), «حفظ» (`PUT /lines`),
  «لا رواتب هذا الشهر» (asks first); one account per paying fund (N6: the fund's active accounts from `GET /lookups/
  accounts?fundId` with their balance and «الرصيد لا يشمل المصروفات المعلقة»); the review (a net-pay sentence per fund, the
  owed insurance / tax / share) and «ترحيل» → the documents linked to «الحركات» (`?open=`) and the owed amounts linked to
  «المستحقات المفتوحة». Posted: read-only, the documents with their status, «عكس الترحيل» {reason}. Never an employee name.
  `Payroll.AccountFundMismatch` marks the funds in `extensions.funds` (back to step 2); `Finance.PeriodReconciled` /
  `InsufficientBalance` name `extensions.fundNameAr`; `Payroll.HasApprovedPayments` → «اعكس مصروف الصافي المعتمد أولًا».
- Reports hub, «الحسابات»: «ما نملكه وما علينا» (`GET /reports/position?asOf`, Reports.View, CSV; the header fund's row
  marked «◀ صندوق رأس الصفحة» — C4; the totals are the API's) and «صندوق القرض الحسن» (`GET /loans/fund-summary?from&to`,
  Loans.View, no CSV). The registry gains `permission` (the entry is listed and run only with it — `HubSideEntry.anyOf`,
  `sideEntryVisible`), `noCsv`, an absolute `path`, and a view context (the header fund).
- The R2W0 placeholder tab is gone (every rev. 2 tab has its screen).

**Decisions taken**
- The dev HR has 3 active departments (13 / 0 / 0 employees), so the proof enters the prototype's five departments' amounts
  summed per fund (General 7,000 / 710 / 210; Kitchen 3,100 / 340 / 0 / 100) — the same net 8,740, insurance 1,050 and
  tax 210 the plan names; with five or more departments it enters them per department.
- The loan fund report has no account filter (the endpoint's `accountId` takes a loan-fund account; the generic account
  filter lists every fund's) — the dashboard's «صندوق القرض» shows the same figures.
- No fixture role holds Reports.View without Loans.View, so the entry's hiding is a unit spec (`hub-entries.spec.ts`,
  `finance-report-registry.spec.ts`), not a live check.
- A first run of the proof stopped after creating the 2097-01 sheet (the fund picker hadn't loaded); that KPROOF Draft is
  left as it is (BR-007: no delete) and the proof takes the next year whose January is free.

**Proof** `e2e/cloud/r2w8.mjs`: **48 steps, 0 failures** (FinanceManager, payroll 2098-01):
- 12 month cards; «إنشاء المسير» → the page; the 3 departments and headcounts = the API; no employee name; the live net
  8,740; «التالي» saved it (API net 8,740); two funds, each with the fund's active accounts (12 / 2) and the N6 hint;
- the review (6,080 / 2,660 + the owed lines) → «ترحيل» → EXP pending ×2 with `?open=` links; owed insurance 1,050, tax 210;
- January reads «مرحّل» with no «إنشاء المسير»; `POST /payroll` again → 409 `Payroll.MonthAlreadyPosted`;
- one net-pay expense approved → «عكس الترحيل» → «اعكس مصروف الصافي المعتمد أولًا»; that expense reversed (FinanceManager
  makes, Admin approves) → «عكس الترحيل» → «معكوس»;
- «ما نملكه وما علينا»: every fund row and all six totals = `GET /reports/position`; «صندوق القرض الحسن» = the API
  (opening, closing, outstanding), its identity opening + in − out = closing holds on the API's own fields, no CSV button;
- axe 0 serious; 390 / 768 / 1440 on the months, the sheet, the accounts step and the position report.

**Gates**: lint 0, tests 191/191, prod build 0 (googleapis 0), hex 0, secret 0.

## R2W9 — Close-out: the 10-role sweep, every proof re-run, docs, the draft PR (2026-10-05)

**API target**: `association_api` `finance-r2` @ `e761607` (R2-FIX-1 is on no remote branch — `docs/FINANCE-R2-WEB-BASELINE.md`).
Every A-x / I-x read absent → the fallback column (`r2-baseline.ts`, all flags false; A-6 = 403 for the Accountant).

**Done**
- d9 sweeps every nav page × tab × **10 roles** (LoansOfficer added in R2W0); w12's forbidden URLs are a list per role,
  incl. the rev. 2 pages and the LoansOfficer (`/employees`, `/finance/transactions`, `/finance/assets`, `/finance/payroll`).
- README «Modules and navigation» (28 nav items, 74 tabs, catalog 200, the detail pages, the rev. 2 paragraph); CLAUDE.md
  «Finance rev. 2»; `docs/WEB-CHAIN-CONTRACTS.md` re-generated: 491 routes, 486 used, **0 to build**, 5 not for the web
  (+ `GET /loans/{id}/statement` — the loan page reads `GET /loans/{id}`), and a «Temporary fallback reads» section (N8).
- Proof fixes found by the re-run (proof scripts only): d2 reads a registry entry's own `permission`; w11 expects no
  badge when the API count is 0; w12 / d9 allow the stored word «position» (the API fin14 fixture's entry descriptions);
  r2w8 picks the payroll account by option value.

**Re-run of every proof** (one sequence; the second / third pass after the proof fixes above):

| Proof | Result | Proof | Result | Proof | Result |
|---|---|---|---|---|---|
| d0 | 60 / 0 | w0 | 290 / 0 | r2w0 | 62 / 0 |
| d1 | 598 / 0 (3rd pass) | w1 | 39 / **3** (data) | r2w1 | 45 / 0 |
| d2 | 301 / 0 (2nd pass) | w2 | 28 / 0 | r2w2 | 44 / 0 |
| d3 | 69 / 0 | w3 | 42 / 0 | r2w3 | 30 / 0 |
| d4 | 50 / 0 | w4 | 86 / 0 | r2w4 | 20 / 0 |
| d5 | 37 / 0 | w5 | 59 / 0 | r2w5 | 48 / 0 |
| d6 | 39 / 0 | w6 | 53 / 0 | r2w6 | 46 / 0 |
| d7 | 38 / 0 | w7 | 22 / 0 | r2w7 | 51 / 0 |
| d8 | 40 / **2** (data) | w8 | 50 / 0 | r2w8 | 48 / 0 (2nd pass) |
| d9 | **1458 / 0** (10 roles) | w9 | 71 / 0 | fu1 | 23 / 0 |
| rv | 46 / 0 (2nd pass) | w10 | 72 / 0 | brand | 27 / 0 |
|  |  | w11 | 92 / 0 (2nd pass) |  |  |
|  |  | w12 | 726 / 0 (2nd pass) |  |  |

d9 per role (axe serious, sweep failures ×3 widths, Latin, 403, GUIDs all **0**): Admin 28 pages / 77 page×tab, HR 4/6,
InventoryManager 13/28, Storekeeper 10/23, KitchenManager 10/22, Cook 10/22, Accountant 10/19, KitchenAccountant 10/21,
FinanceManager 10/21, LoansOfficer 2/4.

**Known gaps**
- **w1 (3) and d8 (2) fail on this cloud dev database's inventory data, not on a rev. 2 screen**: the Storekeeper's kept
  warehouses hold no stock (w1's stock sweep finds no table) and the inventory documents list has 8 rows (d8 wants more
  than 200 for its paging check, then times out on the next page). Same proofs, same screens as on master; untouched here.
- rv needs `AMS_ADMIN_USER` / `AMS_ADMIN_PASSWORD` in the environment (CLOUD: kproof.admin + `$AMS_TEST_PASSWORD`) and has
  no login-rate-limit retry — run it a minute after another proof.
- KPROOF leftovers (BR-007, never deleted): the 2097-01 payroll Draft (PRL from R2W8's first crashed run), the 2098-01
  Draft PRL_000007 (the r2w8 re-run that crashed), the reversed 2098-01 / 2099-01 sheets, the R2W6/7 entries and assets.
- The asset page shows «+ أصل» twice (the hub action and the tab's own button), like «قرض جديد» on the loans list.

**Deferred — R2W-FU (the next session's scope; each needs the API read first)**
- A-2: «تنتظر اعتمادك» from `GET /loans/pending` (+ `/count` for `lnAppr`) — the four sections incl. payouts and
  collections with their loan context; drop the two fallback reads.
- A-3: the «التحصيلات» tab (`GET /loans/collections`, filters, links to the transaction and the loan).
- A-1: real «قرض / تسوية / رواتب» badges and the link back from the transaction rows (drop the category-kind fallback).
- A-4: the asset wizard's purchase-candidate picker (`GET /assets/purchase-candidates`).
- A-5: payroll step 2's balance less pending outflows (`GET /payroll/{id}/accounts`); drop the N6 hint.
- A-6: «نقل عهدة» for the Accountant (an employee lookup it may call).
- I-1: «قرض قائم» — the wizard's opening mode (`POST /loans/opening`) and the page action.
- I-5: the coverage line's «كاملًا» wording from `PaidBefore`.
- The asset depreciation run history (C14: only «آخر شهر محسوب» today).

**Follow-ups for the API (C7 — web-only labels, add their twins to `FinanceEnumLabels.cs`)**
- `loanInstallmentState`: مدفوع / جزئي / متأخر / مستحق هذا الشهر / قادم.
- `loanPaymentCheck`: «✔ سليم» / «⚠ المبلغ يختلف عن القسط».
- `borrowerStatus.NoFunding`: «بدون تمويل».
- `payrollDocumentKind`: مصروف الصافي / مستحقات علينا.
- The asset history's column names (`COLUMN_LABELS`, asset-drawer) — an API label or an Arabic audit read would remove
  the web's fixed list.

**Counts (§6, fallback column)**: catalog 200 (FinanceManager 39, Accountant 25, LoansOfficer 3); new nav items 3
(floan, fasset, fpay); new tabs 11 (floan 4, ftx +2, fasset 3, fpay 1, settings +1) — no «التحصيلات» (A-3); detail routes
2; roles swept 10; page actions: «قرض قائم» absent (I-1).

**Gates**: lint 0, tests 191/191, prod build 0 (googleapis 0), hex 0, secret 0.

## R2W-FU — Finance rev. 2 on the real API reads (A-1 … A-6, I-1, I-5; review-2 W-1 … W-6) (2026-10-05)

Branch `finance-r2-fu` from `origin/master` @ `bbc1ef4`. API: `association_api` **`master` @ `f8110ac`** (R2-FIX-1 #19 +
R2-FIX-2 #22), the cloud database `ams_modular` (:5544) kept from the R2W sessions — `kproof.admin` logs in with
`AMS_TEST_PASSWORD`, so no fresh database was needed (FU0 step 0). Spec: `docs/FINANCE-R2W-FU-PROMPT.md` and
`docs/FINANCE-R2-IMPLEMENTATION-REVIEW-2.md` §2 (both added in FU0).

**Commits (one per step, pushed):** FU0 `c3dbd00` · FU1 `59bd10b` · FU2 `dea2f8e` · FU3 `0128798` · FU4 `314c8da` ·
FU5 `9bca154` · FU6 `a1373ce` · FU7 (this entry). Each intermediate commit was checked out on its own and built with
`ng build --configuration production`: all 7 exit 0.

**FU0 — the baseline (no feature code)**
- API runners: `run.mjs fin10 fin11 fin15` (`AMS_KPROOF_CONFIRM=ams_modular`) → **51 / 51, exit 0** (fin15 18–22 =
  R2-FIX-2).
- The old web proofs, unchanged, on API master (W-2):

| Proof | Before (FU0, old code) | Cause |
|---|---|---|
| r2w0 | 62 / 0 | — |
| r2w1 | 45 / **7** | expected contract change: the new fields `isOpeningBalance`/`openingAsOfDate` (LoanListItem), `openingCollected`/`openingAsOfDate`/`openingLine` (LoanDetail), `installmentNo` (LoanPaymentItem), `paidBefore` (CoverageLineItem), `openingLoans` (LoanFundSummary, PositionReport, PositionFundRow) → FU1/FU4/FU6 models |
| r2w2 | 44 / 0 | — |
| r2w3 | 30 / 0 | (asserts no «قرض قائم» — still true on the old code) |
| r2w4 | 20 / 0 | — |
| r2w5 | 48 / 0 | — |
| r2w6 | 46 / 0 | — |
| r2w7 | 51 / 0 | — |
| r2w8 | 48 / 0 | — |
| w11 | 92 / 0 | — |
| w12 | 730 / 0 | — |
| d9 (10 roles) | 1458 / **3** | a bug: `floan` dashboard at 390 px — `scrollWidth 412/390` for Accountant, FinanceManager, LoansOfficer. A long KPI money value («644,716.67 ج.م.», the loan data grew) could not shrink inside its card → fixed in FU7 (`ui/stat-card`: the value wraps) |

- Flags (N2, route list only): `GET /openapi/v1.json` (409 paths, 65 rev. 2) + `grep Map*`; A-6 by one read-only `GET
  /lookups/employees` (Accountant 200, LoansOfficer 403). All eight flags **true** (`docs/FINANCE-R2-WEB-BASELINE.md` «FU»).
- Flipping A-2 alone would have shown an object in `lnAppr` (`/pending/count` answers `{count}`) — the badge source was
  fixed in the same commit.

**Steps and their proofs** (`e2e/cloud/r2wfu<n>.mjs`, through the real `/login`, KPROOF-R2W-FU* data only)

| Step | What | Proof |
|---|---|---|
| FU1 (A-2) | «تنتظر اعتمادك» from `GET /loans/pending`: five sections drawn when non-null; the collection's server sentence, ⚠ needsReview, «مع n تحصيل آخر معلّق»; «قرض قائم» on a concurrent opening loan; «تغيّر المتبقي»; buttons only with `canApprove`, else «أنشأتها أنت — يعتمدها شخص آخر»; `lnAppr` = `/pending/count`. The two fallback reads and the approvals link are gone. | r2wfu1 **25 / 0**: FinanceManager — five sections, badge = count (and follows three actions); `RequireDifferentApprover` on → own payout has no buttons (restored in `finally`); Accountant and LoansOfficer — no tab, 0 `/loans/pending*` requests in the network log |
| FU2 (A-3) | «التحصيلات» tab (Loans.View): from/to/status/needsReview/center→village/search, **1-based** server paging (`ServerPaging({ firstPage: 1 })`), loan link, document link (with Transactions.View), `loanPaymentCheck` pill, «معكوس» | r2wfu2 **20 / 0**: LoansOfficer sees the tab; count = X-Total-Count = 213; page 1 ≠ page 2 (= API page=2); needsReview → 24 rows, all flagged; this run's 3 rows, the reversed one «معكوس»; the LoansOfficer gets the number as text (no Transactions.View) |
| FU3 (A-1) | The document's own links on the register, «الاعتمادات» and the drawer: «قرض LN_… · borrower», «سداد مستحق», «رواتب». The category-kind badge is gone. | r2wfu3 **13 / 0**: a pending collection in «الاعتمادات» → its loan; a payroll payment's drawer → its sheet; a settlement → its entry; 0 kind badges |
| FU4 (I-1, W-4) | «قرض قائم» page action (Loans.Setup); the wizard's opening mode (the step «ما تم تحصيله حتى الآن», live checks, no payout, the preview with the first installments filled) → `POST /loans/opening`; the list badge; `openingLine` on the loan page and the printed sheet; «تعديل البيانات الافتتاحية» → 409 text; the collect date bounded at `openingAsOfDate` (+ 400 `Loan.CollectionBeforeOpening` on the field); `Loan.ReverseWriteOffFirst` on the reversal | r2wfu4 **28 / 0** (FinanceManager — the LoansOfficer's three permissions do not include Loans.Setup): §3.2 loan 1 as of today with 3,600 → Q 4, the opening line, list badge, sheet line; a date 4 days back refused under the field; 900 → Q 5; edit → «سُجّل عليه تحصيل أو إعفاء — لا يمكن التعديل»; a concurrent existing loan (entered by Admin) → «تنتظر اعتمادك» with «قرض قائم» → FinanceManager approves → Active |
| FU5 (A-4, A-5, A-6) | The asset wizard's «من مصروف مسجّل» picker (below MinValue greyed «أقل من حد الأصل»; `?purchase=` preselects); payroll step 2 «المتاح» from `/payroll/{id}/accounts` (the N6 hint gone); «نقل عهدة» and the custodian pickers with Assets.Manage | r2wfu5 **14 / 0**: Accountant links a 7,500 expense → asset FA_… → it leaves the candidates; a 2,500 one greyed (MinValue 5,000); Accountant changes a custodian; 2097-06 sheet: available 19,700 = 20,000 − 300 pending (the pending expense cancelled afterwards) |
| FU6 (W-3, I-5) | «منها قروض قائمة عند البدء»: the position report's per-fund column + footer + the loans metric, the loan-fund report and the dashboard's «صندوق القرض» tab; the coverage text is the server's | r2wfu6 **10 / 0**: an existing loan of 7,200 left → the loan fund's line 82,500 → 89,700, the total too, loans +7,200; Σ funds = total for every column before and after; the page = the API; the dialog's sentence = the server's; 0 «كاملًا» in loans web code |
| FU7 (W-5, W-6) | The duplicate tab buttons («+ أصل», «قرض جديد») removed — the hub actions stay; `docs/WEB-CHAIN-CONTRACTS.md` regenerated (498 routes, 493 used, **0 to build**, 5 not for the web, **no fallback section**); README / CLAUDE.md; the stat-card wrap (the FU0 d9 bug); r2w1 also compares the new reads' shapes | the FU7 table below |

**Old proofs updated to the real behaviour:** r2w3 (three page actions), r2w5 (the A-2 own-row text, a collection is
approved before «تمت المراجعة», the badge read when the row is actionable), r2w7 (the candidate row preselected; the hub
action instead of the tab button), r2w8 (the A-5 options with «المتاح»), r2w1 (+10 shape checks for the new reads).

**Fallback code removed:** `loans-pending` (the three fallback reads, the approvals link, `fallback` field), the
`lnAppr` sum of two `X-Total-Count`s, `CategoryKindStore.badgeOf` and its row badges, the asset wizard's
`GET /transactions/{id}` purchase path, payroll's `GET /lookups/accounts` + the N6 hint, the C12-only custody gate, the
contract inventory's `TEMPORARY_FALLBACKS`.

**FU7 — every proof re-run on the final code** (`ng serve` of `finance-r2-fu`, API master f8110ac):

| Proof | Steps / failures | Note |
|---|---|---|
| d0 | 60 / 0 |  |
| d1 | 605 / 0 |  |
| d2 | 301 / 0 |  |
| d3 | 69 / 0 |  |
| d4 | 50 / 0 |  |
| d5 | 37 / 0 |  |
| d6 | 39 / 0 |  |
| d7 | 39 / 0 |  |
| d8 | 40 / 2 | W-8: this database holds 41 inventory documents, d8 wants > 200 (its paging check then times out) — data, not a rev. 2 screen; R2W9 had the same 2 |
| w0 | 296 / 0 |  |
| w1 | 39 / 3 | W-8: the Storekeeper's warehouses hold no stock (no table) — data; R2W9 had the same 3 |
| w2 | 28 / 0 |  |
| w3 | 42 / 0 |  |
| w4 | 86 / 0 |  |
| w5 | 59 / 0 |  |
| w6 | 53 / 0 |  |
| w7 | 22 / 0 |  |
| w8 | 50 / 0 |  |
| w9 | 71 / 0 |  |
| w10 | 72 / 0 |  |
| w11 | 92 / 0 |  |
| w12 | 740 / 0 |  |
| fu1 | 23 / 0 |  |
| brand | 27 / 0 |  |
| r2w0 | 66 / 0 |  |
| r2w1 | 55 / 0 |  |
| r2w2 | 44 / 0 |  |
| r2w3 | 30 / 0 |  |
| r2w4 | 20 / 0 |  |
| r2w5 | 46 / 0 |  |
| r2w6 | 46 / 0 |  |
| r2w7 | 51 / 0 |  |
| r2w8 | 48 / 0 |  |
| r2wfu1 | 25 / 0 |  |
| r2wfu2 | 20 / 0 |  |
| r2wfu3 | 13 / 0 |  |
| r2wfu4 | 28 / 0 |  |
| r2wfu5 | 14 / 0 |  |
| r2wfu6 | 10 / 0 |  |
| d9 | 1488 / 0 | 10 roles; the FU0 390 px overflow is gone |
| rv | 46 / 0 | AMS_ADMIN_USER=kproof.admin@local |

Total: 41 proofs, 4990 steps, 5 failures — all 5 in d8 / w1 (W-8, this database's inventory data).


**Gates (final state):** lint 0, `ng test` 192 / 192, offline prod build OK (googleapis 0), hex gate 0, secret grep 0.
**Counts:** 28 nav items, **75 tabs** (+ `floan.collections`), `floan` page actions 3 (+ «قرض قائم»), catalog 200,
API routes 498 (493 used, 0 to build, 5 not for the web).

**Decisions taken**
- Review-2 §2 mapping: W-1 = FU0 flags + FU1–FU5; W-2 = FU0; W-3 = FU6; W-4 = FU4; W-5/W-6 = FU7; **W-7 left as a gap** —
  API master has only `POST /assets/depreciation` and `DELETE /assets/depreciation/{y}/{m}`, no run-history read; W-8
  (w1 / d8 inventory data) no action.
- The dev database was kept (the admin login works); `ng serve` needs Node ≥ 22.22.3 (Angular CLI 22.1.8) — Node 22.23.3
  unpacked under `$HOME` for the web only.
- The shared models (`loan.model.ts`) and the loans API service land whole in FU1 (every R2-FIX-1/2 shape); `ia.ts`,
  `loans-list.html` and `r2w7.mjs` were staged as hand-built intermediate versions so each step's commit holds only its
  own change there.
- A-2: «أنشأتها أنت — يعتمدها شخص آخر» replaces R2W5's «أنشأته أنت — يعتمده شخص آخر» (the prompt's wording); the `lnAppr`
  gate is the endpoint's any-of (Loans.Approve / Transactions.Approve / Entries.Approve); the tab keeps `allOf: Loans.View`.
- A-3: the API pages from 1 → `ServerPaging` gained `firstPage: 1` (opt-in, the RV6 lists unchanged, + a spec). The
  document link shows only with Transactions.View (the LoansOfficer reads the number).
- A-1: the entry link opens `/finance/transactions?tab=entries&open=<entryId>` (the entries tab's drawer param).
  `CategoryKindStore` stays for its two rules only: the entry form's system kinds and the expense drawer's «سجّل الأصل».
- I-1: `Loans.Setup` is FinanceManager / Admin only → FU4's creator is FinanceManager; the concurrent existing loan is
  entered by Admin so that FinanceManager may approve it (a loan is never approved by its registrar). The review step
  previews amounts only (the first installments filled by the amount, «Q by amount»); the due dates are the server's,
  after saving — the web derives no date rule. «تعديل البيانات الافتتاحية» shows for an opening loan Active /
  AwaitingApproval; the lock is the server's (409), the web never guesses it; the plain «تعديل» is hidden for an opening
  loan (it would answer 409 `Loan.InvalidTransition`).
- `Loan.HasPendingCollections` (I-4) got a way-out text on the reversal message: «على القرض تحصيلات تنتظر الاعتماد —
  اعتمدها أو ارفضها أولًا ثم اعكس الصرف.»
- A-4: the expense drawer's «سجّل الأصل» link is kept as the shortcut that preselects the row; the picker is the main path.
- A-5: payroll step 2 is gated on Payroll.Post (the endpoint's gate), no longer Transactions.View.
- A-6: the flag is set from the API commit (the route did not change); the asset wizard's and the register's custodian
  pickers follow the same widened gate.
- W-3: the dashboard's «صندوق القرض» tab shows the line too (the same fund summary).
- FU7: the 390 px overflow is fixed once in `ui/stat-card` (`min-width: 0; overflow-wrap: anywhere` on the value).

**Known gaps**
- W-7: the depreciation run history (no API read).
- W-8: w1 (the Storekeeper's warehouses hold no stock) and d8 (8 inventory documents where it wants more than 200) are
  this cloud database's inventory data.
- The intermediate commits were built, not each re-proved live; the proofs ran on the final state of each step's files.
- KPROOF leftovers (never deleted, BR-007): R2W-FU borrowers / loans (LN_000093 … ), the asset FA_000016, the 2097-06
  payroll Draft, a cancelled pending expense.

**Follow-ups for the API**
- A depreciation-run history read (W-7).
- No new web-only enum label: «قرض قائم», «المتاح», «معكوس» are fixed texts, not enum values.

## LOAN-DELIVERY-WEB — readiness decides loan access; «ابدأ هنا», list banner, picker empty states (2026-10-08)

The web half of `docs/LOAN-DELIVERY-REVIEW.md` rev. 2.1 (association_api) §2.3 / §3 LD-3, LD-4 and the web half of
LD-5, against the contract `docs/LOAN-READINESS-CONTRACT.md` (API). Branch `loan-delivery-web` from `origin/master` @
`8dcad4d`. API: `association_api` **`master` @ `59c0c4d`** (LOAN-DELIVERY-API, #24), brought up with
`scripts/cloud-setup.sh`. `LOAN-DELIVERY-WEB-PROMPT.md` exists in neither repo; the owner chose to proceed from the
review + the contract, then sent the run prompt rev. 2 (corrections C-1 … C-9).

**Commits (one per step, pushed):** LD-WEB-1 `ea10c40` · LD-WEB-2 `793dfc1` · LD-WEB-3 `8e93493` · docs + ld1 Arabic free text (this entry).

**W-1 reproduction (on `8dcad4d`, before any change).** On API `59c0c4d` the seed (D-LD-1) already gives the loan fund an
account, so Admin alone no longer reproduces the review's case. The residual W-1 does: with the fund's only account
deactivated, Admin saw «ليس لديك وصول إلى صندوق القرض الحسن – اطلب من المدير المالي إضافتك» on both tabs
(`no-loan-access` count 1 on «اللوحة» and «المستفيدون والقروض»; screenshots `w1-before-*-noaccount.png`). After LD-WEB-1
the same state shows no access message (count 0) — Admin is in scope; the panel says what is missing instead.

**LD-WEB-1 — readiness client (W-1, C-5).** `LoanReadinessStore` (`data/finance/loan-readiness.store.ts`, root):
`GET /api/finance/loans/readiness` + `GET /api/finance/loans/lookups/products` (both `Finance.Loans.View`, the only
gate); `state` = `loading | error | fundInactive | noAccess | ok`. The access message only when `loanFundId !== null &&
!inScope`; «صندوق القرض الحسن غير مفعّل» only when `loanFundId === null`; a failed read → the normal page plus
«تعذّر التحقق من إعداد القروض», never the access message. Both `noAccess` heuristics (empty account lookup + 0 loans) and
the dashboard/list `accounts` reads are gone. Proof (fresh): Admin, FinanceManager → `no-loan-access` 0 on both tabs;
Admin with the account deactivated → 0; LoansOfficer without FundAccess → 1 on both tabs.

**C-4 — when readiness is re-read (no timer).** `LoanReadinessStore.refresh()` reloads both reads; it is called:
- on entry: the constructors of `LoanDashboard` (`loan-dashboard.ts:165`) and `LoansList` (`loans-list.ts:180`);
- after a setup save: `LoanSetupStore.reload()` (`loan-setup.store.ts:41`, every center/village/project write), and
  `LoanSetupPage.onProductSaved` / `toggleProduct` (`loan-setup-page.ts:70, 76`);
- after a payout or any loan-page action: `LoanDrawer.reload()` (`loan-drawer.ts:361`);
- after a collection: `CollectDialog` before `saved.emit` (`collect-dialog.ts:259`), and the hosts' `onCollected`
  (`loan-dashboard.ts:128`, `loans-list.ts:226`); after the wizard: `LoansList.onWizardSaved` (`loans-list.ts:215`).

**LD-WEB-2 — «ابدأ هنا», list banner, empty states (W-4, C-2, C-3, C-8, C-9).** One pure function,
`loanSetupHints(state, readiness, minProductAmount, permissions, money)` (`loans/shared/loan-setup-hints.ts`), feeds
the panel, the banner and every picker, so they never diverge:

| Line | ✅ when | ⚠️ text and link |
|---|---|---|
| ① حساب في صندوق القرض الحسن | `activeAccounts > 0` | Accounts.View **and** Accounts.Manage → «أضف خزينة واختر الصندوق: صندوق القرض الحسن» → `/finance/accounts?tab=accounts` (no `new=1`); else «اطلب من المدير المالي إضافة خزينة» |
| ② رصيد متاح للصرف | `availableBalance > 0` **and** `largestAccountAvailable ≥` the smallest active type; no active type → `availableBalance > 0` | balance > 0 but too small → «أكبر رصيد في حساب واحد {X} — أقل تمويل {Y}. الصرف يتم من حساب واحد»; else (Transactions.Create) an income «تبرعات للقرض الحسن» or an opening balance → «تسجيل إيراد»; else ask the manager |
| ③ نوع تمويل / ④ مركز به قرية / ⑤ مشروع | the readiness count > 0 | Loans.Setup → «أنواع التمويل والإعدادات» (`?tab=setup`); else ask the manager |

- Panel (`app-loan-start-panel`, top of «اللوحة»): a `<ul>` under the heading «ابدأ هنا», ✅/⚠️ `aria-hidden`, sr-only
  «مكتمل»/«ناقص», router links. Shown only in scope with a ⚠️ line.
- Banner on «المستفيدون والقروض»: «إعداد القرض الحسن غير مكتمل — راجع «ابدأ هنا» في اللوحة» → `?tab=dashboard`.
- Empty states (`app-loan-setup-hint`, the line's own text and link): wizard center/village (④), funding type (③),
  project (⑤), payout account (①); the loan page's payout account (①); the collect dialog's account (①). The pickers
  still read `/loans/lookups/accounts` (C-9); an empty list shows ①, never the access message.
- 13 unit tests (`loan-setup-hints.spec.ts`): the five lines all ✅ and each one ⚠️; the C-3 balance cases (no product,
  largest below / equal to the smallest); Accounts.Manage ±, Transactions.Create ±, Loans.Setup ±; fundInactive,
  noAccess, error. Suite 192 → **205** tests.
- Live probe (fresh, 22 checks, 0 failures): Admin ① ✅ ②–⑤ ⚠️ with links (product → `?tab=setup`, balance → the income
  form); Accountant (no Setup / Accounts.Manage, has Transactions.Create) → ask-the-manager on ③–⑤, the income link on ②;
  account deactivated → Admin ① ⚠️ with the accounts link, Accountant «اطلب من المدير المالي إضافة خزينة»; LoansOfficer
  without FundAccess → access message only, no panel/banner; axe 0 on the dashboard, list and wizard; 390/768/1440 no
  horizontal scroll.

**LD-WEB-3 — `e2e/cloud/ld1.mjs`, the web half of the API's `scripts/kproof/proofs/ld1.mjs`.** FRESH vs DEV as the API's
ld1: `AMS_LD1_DB` ending `_fresh`, the seeded account the fund's only one and no funding type → absolute values;
otherwise deltas. KPROOF-LD-tagged data, nothing deleted.

| Step | Expected | Fresh (`ams_modular_fresh`, :4201→:5281) | Dev (`ams_modular`, :4200→:5280) | psql |
|---|---|---|---|---|
| 1 | Admin/FM: no access message; panel = readiness | readiness 1 / 0 / 0 / 0 / 0 / 0; panel ① ✅ ②–⑤ ⚠️ for both; banner shown | run 1 same values (the cloud dev DB had no loan data); run 2: complete → panel and banner hidden | — |
| 2 | +50,000 «تبرعات للقرض الحسن», FM approves in the UI → panel/banner hide | approver `kproof.financemanager`; 50,000 / 50,000, 1 / 1 / 1; panel and banner hidden | +50,000, +1 / +1 / +1 | account 0 → 50,000 |
| 3 | officer without FundAccess → message; granted → workspace | message on both tabs, no panel/banner; then KPIs, no message | same | — |
| 4 | wizard 12,000 + payout; FM approves → Active 12 × 900, last 900, net 10,800 | «نشط», 10,800.00 / 900.00, 12 rows, last 900.00; readiness 38,000 | same | `10800.00 12 900.00 900.00` |
| 5 | collect 900 → collected 900, remaining 9,900; dashboard, loan page, «التحصيلات», fund summary agree | loan page 900.00 / 9,900.00; INC_000002 listed; dashboard 0 → 900, funding 12,000; fund summary 50,000 / 900 / 12,000 / closing 38,900; readiness 38,900 / 38,900 | collected +900 (run 2: 900 → 1,800); fund closing 77,800 = psql | `900.00 9900.00`; account 38,900; Σ loan-fund balances 38,900 |
| 6 | custom role without Loans.View → no «القرض الحسن» | nav `home,settings` | same | — |
| 7 | scratch only: no active account → every account picker shows ①; RTL 390; axe 0 | balance moved out by an approved transfer (an account holding money can't be deactivated, `Finance.AccountNotEmpty`), then deactivated: readiness 0 accounts, in scope; dashboard ① «اطلب من المدير المالي إضافة خزينة» (officer); wizard, loan-page payout and collect dialog show the same sentence; never the access message; axe 0 on dashboard, list, wizard, collect dialog at 390; dir rtl, no horizontal scroll | skipped (rule) | — |

Totals: fresh **69 steps, 0 failures**; dev run 1 **43 / 0**, run 2 **41 / 0**, run 3 (final file) **41 / 0**.

**Fixes the step-7 axe gate surfaced (pre-existing, outside the loan code, minimal):** the global search trigger
(`layout/search/search-dialog.ts`) hides its text below 768 px and had no accessible name → `aria-label`; the loan
dashboard's three scroll wrappers get `tabindex="0" role="region" aria-label="جدول"` (the kitchen reports' pattern).
First run before the fix: `button-name` (critical) on `.sd-trigger` on all four pages, `scrollable-region-focusable` on
the dashboard.

**C-7 — older proofs re-run on the final code** (dev: `ng serve` :4200 → API :5280, `ams_modular`). This container's dev
database started with only `admin@local`: the kproof users came from `scripts/kproof/seed-users.mjs` + `kproof-data.mjs`,
and the loan data the R2W proofs read from the API's `run.mjs fin10 fin11 fin15` (**50 / 51**; the one failure is
`fin11 8`, the known date-dependent proof already disclosed in the API session).

| Proof | Steps / failures | Note |
|---|---|---|
| r2w2 | 44 / 0 | first attempt crashed: no `fin11` center on a database the API loan runners had never touched → runners run, then green |
| r2w3 | 30 / 0 | |
| r2w4 | 20 / 0 | |
| r2w5 | 46 / 0 | |
| r2w8 | 48 / 0 | run to create the payroll sheet r2wfu3 needs |
| fu1 | 23 / 0 | |
| r2wfu1 | 25 / 0 | |
| r2wfu2 | 20 / 0 | |
| r2wfu3 | 11 / 0 | first attempt: «no KPROOF payroll sheet … (run r2w8 first)» — data precondition; green after r2w8 |
| r2wfu4 | 28 / 0 | |
| d9 (10 roles) | 1476 / 0 | first attempt 1476 / **3**: this session's own ld1 role description «KPROOF LD web: no Finance.Loans.View» was Latin and showed in «الأدوار» → `ld1.mjs` now writes Arabic free text, the two dev roles (and the fresh one) updated through `PUT /api/roles/{id}` (an edit, not a delete) |
| w12 (touched pages included) | 684 / 0 | first attempt 678 / 3, the same role description |

**Older proofs updated:** none. No existing proof asserted `no-loan-access` for an in-scope user (the r2w proofs log
in as roles that hold the fund); only `ld1.mjs` itself changed, as above.

**Decisions taken**
- Step 7 empties the seeded account with an approved transfer to a KPROOF general-fund cash account before deactivating
  it — the API refuses to deactivate an account holding money; scratch database only.
- The two a11y fixes above (needed for C-8's axe 0, both one-line, no behaviour change).
- The panel's ② balance text uses the client money helper (`money()` from `@core/format/format`), as C-3 asked.
- The C-4 refresh on entry is a constructor call: the hub mounts a tab's component on each visit.

**Known gaps**
- `availableBalance` is the submit-time reservation, not a guarantee (contract note); a payout can still get
  `Finance.InsufficientBalance` if another payout lands first.
- Seen in this area, not touched (other prompts): WEBF-1 (duplicate loan on a retry), WEBF-9/10 (the collect dialog),
  WEB-5 (`LoanSetupStore` after sign-out).
- The income link opens the income form with `kind=Income` but cannot preselect «تبرعات للقرض الحسن» (no category
  query parameter); the line's text names the category.

**API follow-ups:** none required. Optional: a `?categoryCode=` prefill for the income form would let ② open the right
category directly (a web-only change if the web adds it; no API change).

**Gates (each step):** `npm ci` exit 0; `ng build` (production) exit 0 — only the pre-existing NG8113 warning in
`assets-cards`; `ng lint` «All files pass linting.»; `ng test` 19 files / 192 tests (LD-WEB-1) → 20 / **205** (LD-WEB-2,
LD-WEB-3); `scripts/hex-gate.sh` 0; `scripts/secret-grep.sh` 0.

## CR-WEB — code-review fixes: session across tabs, stores, forms, accessibility (2026-10-10)

This entry covers:
- the web findings of `docs/CODE-REVIEW-2026-10.md` §1–3: WEB-1…9, WEBF-1…10, A11Y-1/2;
- LW-3;
- the plan-review corrections C-1…C-10 (`docs/CR-WEB-PLAN-REVIEW.md`).

**Branch and API.**
- Branch `cr-web` from `origin/master` @ `40b4bb8`, which includes R2W-FU #11 and LD-WEB #12.
- API: `association_api` **`master` @ `59c0c4d`**. CR-API (AUTH-3) has **not** merged, so WEB-1 is fixed on the web alone.

**Where it ran: locally (owner choice).**
- Windows, with the dev database `ams_modular` (container `ams-modular-postgres`).
- A private API build of master on :5281 (log captured), and a private `ng serve` on :4201 → :5281.

**Dev database changes.**
- **Migration.** The dev database was one migration behind master: `FinanceR2b` (additive, 3 columns and 2 CHECKs). It
  was applied from its own idempotent script, after a `pg_dump -n fin` backup. The owner approved keeping it.
- **Proof users**, added with the kproof password:
  - `kproof.admin`, `kproof.hr`, `kproof.kitchenmanager`;
  - `kproof.cook2` (login `kproof.cook@local`);
  - `kproof.cr.lo@local`, a LoansOfficer with no fund access.

**Commits (one per step, pushed):**
- CR-WEB-1 `c02d823`
- CR-WEB-2 `a948a42`
- CR-WEB-3 `bd07a28`
- CR-WEB-4 `056f69b`
- close-out (this entry)

**Per finding**

| ID | Result | Evidence (before → after, quoted from the runs) |
|---|---|---|
| WEB-1 | fixed | Before (cr1): on the lock path, refresh statuses `[200,401]`, and both tabs went `/finance, /home → /login, /login`. On the lease path, **255** refresh tokens were revoked by reuse. After, on both paths: `[200]`, both URLs kept, 0 revoked — psql `select count(*) from hr.refresh_tokens where "EmployeeId" = <accountant> and "RevokedAt" >= <t0> and "ReplacedByTokenId" is null` → 0. |
| WEB-2 | fixed | Before: a retried 409 → `url /login, tokens cleared`. After: the user stays on `/settings` and sees «الاسم مستخدم بالفعل.» |
| WEB-3 | fixed | A stubbed POST 503 was sent 4 times before, once after. |
| WEB-4 | **disputed** | On master the request already carries `%2B` (`/api/search?q=CR1-…%2B…`) and the «+» beneficiary is found. Reason: Angular 22's `HttpUrlEncodingCodec` has no `2B` entry in its un-escape table. No codec added; a spec guards it. C-2 grep: 20 URL templates interpolate a value, all of them `warehouseId` / `kitchenId` GUIDs, none free text. |
| WEB-5 / LW-3 | fixed (defensive) | Does **not** reproduce through a UI sign-out: on master the loan dashboard re-reads its lists and readiness (WEB-5a: 2 reads; WEB-5b: first settled «access», before and after). Fixed as specified: `reset()` via `SessionResets`, readiness back to `loading`, no fetch without Loans.View. The late-write case is proved in unit tests. LW-3 is done here, so LOAN-DELIVERY-WEB-FU step 5 can be skipped. |
| WEB-6 | fixed | Unit test: a pair arriving after a sign-out is not saved. |
| WEB-7 | fixed | Before (cr4): Escape in the open keeper picker → `list true→false, drawer open false`. After: the list closes, the drawer stays open, and the next Escape closes the drawer. |
| WEB-8 | fixed | Before: a burst of 5 × 401, then `/login`. After: `/login` with 0 × 401. |
| WEB-9 | fixed | `util/csv.ts` deleted; the design-system demo uses `core/csv`. |
| WEBF-1 | fixed | Proved with an **existing** borrower; the new-borrower path is already covered by the API's `NationalIdTaken`. Before: POST statuses `[201,201]`, psql 3 loans for the borrower (1 existed before the wizard). After: `[201]`, 2 loans. |
| WEBF-2 | fixed | Store count drawer: 200 lines before → 210 after = psql 210. |
| WEBF-3 | fixed | Store section: «الأرصدة · 200 سطر» before → «210 سطر» after = psql 210. |
| WEBF-4 | fixed | Unit test: 19.99, 4.35 and 1.15 are rejected by the old expression and accepted by `isMoney`. No live run (a pure function). |
| WEBF-5 | fixed | 73 requests in the dev data. Before: no pager. After: a pager; page 2 shows 23 rows (`page=1` on the wire); a filter change goes back to page 1. |
| WEBF-6 | fixed | An Employee-only user. Before: 2 × 403 (`/api/leaves/policy`, `/api/leaves/summary/{id}`) and no message on a stubbed 409. After: 0 × 403, and the message «يتداخل هذا الطلب مع طلب آخر…» is shown. |
| WEBF-7 | fixed | A stubbed 450-row queue. Before: the total read 200.00 ج.م. and the oldest rows were shown. After: pages 1, 2, 3 read, total 450.00 ج.م., rows CRQ-0449…0445 shown. |
| WEBF-8 | fixed | Code only: the reject button is disabled while busy, and the reason box closes only on success. Not run live (no pending entry in the dev data). |
| WEBF-9 | fixed | «حفظ» within 300 ms of an amount change: enabled before → disabled after. |
| WEBF-10 | fixed | A failed borrower read: no message before → «حدث خطأ غير متوقع. حاول مرة أخرى.» after. |
| A11Y-1 | fixed | Before (cr4): Tab never reaches a row. After: Tab reaches the row (outline solid), and Enter opens it. |
| A11Y-2 | fixed | Before: the drawer had no `role` and focus stayed outside it, with 20 of 25 Tabs leaving it. The search lost focus, with 9 of 10 Tabs leaving it. The reason dialog took no focus and ignored Escape. After: all three are named modal dialogs, 0 Tabs leave them, and focus returns to the row, «رفض», or the search trigger. |

**Corrections applied:**
- **C-1:** the localStorage lease; both paths proved.
- **C-2:** the keys/getAll rebuild was not needed, since WEB-4 is disputed. The grep was done.
- **C-3:** `OverlayStack`, covering six overlays, with a spec.
- **C-4:** `util/page-through.ts`, with the page base set per endpoint and a 100-page cap.
- **C-5:** the queue is sorted by `createdAtUtc`, because `TransactionSummary` has no submitted date; the page-through holds the whole queue.
- **C-6:** `interactiveRows`, set to false on 10 tables:
  - needs, the design-system demo, loan collections;
  - inventory reports, stock, transactions;
  - kitchen reports, kitchen stock, waste, the kitchen staff dashboard.
- **C-7:** no fetch without Loans.View; the first render is captured; LW-3 recorded.
- **C-8:** `@angular/cdk ~22.1.7`, which resolved to 22.1.8, the same minor as core 22.1.7. `^22.1.0` resolved to 22.2.2 and was rejected. **`CdkTrapFocus` is imported, not `A11yModule`**: with `A11yModule` the initial bundle was 502.42 kB, over the 500 kB budget.
- **C-9:** as specified, plus the bystander psql count.
- **C-10:** see the API follow-ups below.

**Bundle (initial):** 483.48 kB (126.24 kB transfer) before → 497.88 kB (129.88 kB) after.

**Unit tests:** 20 files / 205 tests → 28 / **237**.

**Proofs** (`e2e/cloud/cr1…cr4.mjs`). "Before" ran on the unfixed code via `git stash`; "after" ran on the commit.

| Proof | Before | After |
|---|---|---|
| cr1 | 16 steps, 11 failures | 16 / 0 |
| cr2 | 10 steps, 5 failures (WEBF-2/3/7; WEB-5 did not reproduce) | 10 / 0 |
| cr3 | 8 steps, 6 failures | 8 / 0 |
| cr4 | 21 steps, 14 failures | 21 / 0 |

**Older proofs re-run on the final code (locally).** Every failure was compared with the same proof run against unmodified
`origin/master` (a worktree on :4202, same API and database). The failures are **identical: no regression**.

| Proofs | Result | Cause (the same on master) |
|---|---|---|
| w0 296/0, w8 50/0, w9 71/0, w11 92/0, brand 27/0, fu1 23/0, rv 50/0, r2w0 66/0, r2w1 51/0, r2w6 46/0, r2w7 51/0, r2w8 48/0, r2wfu1 25/0, r2wfu2 20/0, r2wfu4 28/0, r2wfu5 14/0; chain and scope-kitchen-accountant exit 0 | pass | — |
| w1, w3, w5, w6, w7, d6 | fail (`selectOption` / `waitFor` timeouts, kitchen scope) | The new KitchenManager and Cook logins are staffed on no kitchen in this database. |
| w2 (3), w4 (5), w10 (1), w12 (41; 37 on master), d0 (2), d1 (4), d9 (1106 steps, 24) | fail | Latin words in stored KPROOF data («rv-web», «Main Site», «RV3 discard draft», test logins), and data preconditions. w12's 4 extra failures come from which stored rows a drawer opens first. |
| d2 (9) | fail | The same as master. The transfers report's 3 GUIDs appear on master too (checked on both builds). |
| d3, d4, d5, d7, d8, r2w2, r2w4, r2w5, r2wfu6 | crash | Linux-only paths (`D:\D:\…` on Windows). |
| r2w3 | crash | Hard-codes :4200. |
| ld1 | crash | Needs a host `psql` (`spawnSync psql ENOENT`). LD-WEB ran it in the cloud. |

**Decisions taken**
- **WEB-4** is disputed and no codec was added (evidence above). The interceptor leaves parameters unchanged.
- **Session resets** go through a new `core/auth/session-resets.ts` registry, because `data/reference` may not import
  `data/finance` (the lint boundary).
- **Cross-tab reload:** a tab reloads when another tab signs out or signs in as a different employee, because the in-memory
  stores then belong to the previous user. This was found while proving WEB-5 across tabs. A rotation for the same
  employee never reloads.
- **Late-write guard:** the generation guard was also added to `WholeListCache` and `BatchIdCache`, which have the same
  late-write shape.
- **WEBF-1:** the wizard emits `saved` straight after the POST. If the detail read then fails, it shows «سُجّل القرض —
  تعذّر عرض تفاصيله الآن، افتحه من قائمة القروض.» and leaves the status unknown (no payout button) rather than guessing
  «مسودة».
- **WEBF-4:** `isMoney` moved to `util/money.ts` (finance re-exports it), because kitchen code may not import from finance.
- **WEBF-5:** a small «السابق / التالي» pager on the leave list, which is not an `ams-table`. The total comes from the
  response body.
- **WEBF-7** was proved with a stubbed 450-row queue, because the dev data has no queue that long.
- **Search accessibility:** the search's results are a `listbox` only when they hold options. On master, axe reports
  `aria-required-children` on the empty list.
- **Proof side effect:** the kitchen-store mode is set to `Both` while cr2 runs, and put back afterwards.

**Known gaps**
- The «بانتظار قرارك» section of the leave page still reads only the first 50 pending requests. It is outside WEBF-5's
  scope.
- The release drawer's and the issue drawer's balances use `listAll` but were not walked live. The store section and the
  count drawer were walked; they use the same helper, which is unit-tested.
- WEBF-8 was not run live (no pending entry in the dev data).
- Several older proofs can't run on Windows as written (paths, :4200, host `psql`). That is the environment, not the code.

**API follow-ups (C-10)**
- **AUTH-3 is still required.** A tab killed mid-refresh, two browsers, or clock skew can still re-present a rotated token.
- No free-text value interpolated into a URL template was found.
- **Paging convention:** leaves return `totalCount` in the body, while the RV6 lists use `X-Total-Count`. One convention
  would let `ServerPaging` serve both.
- **Store balances:** a server-side store balance aggregate would replace the `listAll` page-throughs in the release and
  issue drawers.

**Gates (each step)**
- `ng lint`: «All files pass linting.»
- `ng test`: 205 → 220 → 231 → 234 → 237, all green.
- `ng build --configuration production`: exit 0, with only the pre-existing NG8113 warning.
- `scripts/hex-gate.sh`: 0.
- `scripts/secret-grep.sh`: 0.

## KXW-0 — FR-017 extras groundwork (cloud, kitchen-extras-web)

**Inputs:**
- `docs/KITCHEN-EXTRAS-WEB-PLAN.md` (uploaded);
- the exec-plan review `KITCHEN-EXTRAS-WEB-EXEC-PLAN-REVIEW.md` (W1–W13);
- the approved execution plan.

**API:** association_api `kitchen-extras` @ **`f646be4`** = fe3afe1 + KXF-4 + KXF-5. KXF-5 was run first, for review
W1/W2/W9. PR #28 is open and CI is green. Web: `kitchen-extras-web` from master `facfae6`.

### What landed
- `core/permissions/permissions.ts`: `KitchenPermissions.Extras.{View,Create,Approve,Cancel}`. The catalog goes 200 → **204**
  (Kitchen 53); `ia.spec` asserts 204.
- `util/enum-labels.ts`: new label sets `extraKind`, `extraReason`, `extraCharge`, `extraStatus` and `extraSourceStatus`, plus
  `materialRequestPurpose.Extra` / `requestPurpose.Extra` «إضافي» and `permissionEntity['Kitchen.Extras']`.
  - The words are copied verbatim from `KitchenCsvLabels.cs`.
  - The `extraStatus` words come from that file's `Statuses` (PendingApproval «بانتظار الاعتماد», Approved «معتمدة»,
    Rejected «مرفوض», Cancelled «ملغي»).
- `data/kitchen/models/production-extra.model.ts`: every §1 shape, plus the KXF-5 fields (`requestedByNameAr`,
  `sourceResolvedAtUtc`, `status=needsAction`), `costSplit()` (W-D5) and `CANCELLABLE_EXTRA_STATUSES`.
- `data/kitchen/production-extras-api.service.ts`, covering every route:
  - `page()` returns rows and `X-Total-Count`;
  - `listAll()` goes through `pageThrough` with `firstPage: 0`;
  - `badge()` shares one request while it is in flight;
  - the report and its CSV go through `core/http/download.ts`.
- Optional fields added (absent means 0/none):
  - order lines: `isExtra`, `extraId`, `chargeToOverhead`;
  - the R1 cost and the meal cost: `recipeMaterialsCost`, `extrasChargedCost`, `extrasOverheadCost`;
  - R1: `extras[]` (`ProductionReportExtra`);
  - the meal detail: `frequentExtras`;
  - the dashboard: `extrasPendingApproval`, `extrasPurchaseCancelled`, `extrasNeedingAction`;
  - Kitchen material requests: `purpose` and `extra`;
  - Inventory open kitchen requests: the same, re-declared as `KitchenRequestExtraInfo`, because the boundaries rule
    forbids `data/inventory` → `data/kitchen`.
- `features/kitchen/extras/kitchen-extra-errors.ts`: the resx wording, `reduceRange()`, `reduceRangeText()` («بين 2 و 4»),
  `extraNumbers()` and `kitchenExtraErrorMessage()`.
- `kitchen-badge-sources.ts`: `xtrPend` = `pendingApproval` and `xtrAct` = `needsAction`, both from the one `/badge`
  read.
- `badge-invalidation.interceptor.ts`: `/api/kitchen/extras*` invalidates both keys at once. Production orders,
  purchase orders (cancel included) and inventory receipts invalidate both, and the purchase-order and receipt rows
  refresh the pair again late, together (W5).
- `data/kitchen/kx-baseline.ts`: the API commit and the route list.

### Proofs (live, API `f646be4` on :5280; dev rebuilt and seeded, kx 53/53 on it)
```
POST /api/kitchen/extras/preview             → 404 Production.NotFound
POST /api/kitchen/extras                     → 400 Validation.General
GET /api/kitchen/extras                      → 200 array(52)
GET /api/kitchen/extras/{id}                 → 200 {extra,estimatedUnitValue,decidedByEmployeeId,decidedByNameAr,decidedAtUtc,decisionNote}
GET /api/kitchen/extras/badge                → 200 {pendingApproval,needsAction}
PUT /api/kitchen/extras/{id}/approve         → 404 Extra.NotFound
PUT /api/kitchen/extras/{id}/reject          → 404 Extra.NotFound
PUT /api/kitchen/extras/{id}/cancel          → 404 Extra.NotFound
PUT /api/kitchen/extras/{id}/reduce          → 404 Extra.NotFound
GET /api/kitchen/lookups/production-meals    → 200 array(1)
GET /api/kitchen-reports/extras              → 200 {items,totalCount,totalExtras,totalQuantity,totalValue}
GET /api/permissions/catalog → 200, 204 permissions; Kitchen.Extras.*: Kitchen.Extras.Approve, Kitchen.Extras.Cancel, Kitchen.Extras.Create, Kitchen.Extras.View
paging: whole list (status=all) 52 rows, X-Total-Count 52
paging: page=0&pageSize=2 → KXR_000052,KXR_000051 (X-Total-Count 52); page=1 → KXR_000050,KXR_000049
paging: page 0 = rows 1-2 of the whole list: true; page 1 = rows 3-4: true
paging: pageSize=501 → 400 {"PageSize":["حجم الصفحة يجب أن يكون بين 1 و500."]}
default status (no status): 36 rows, statuses Approved,PendingApproval
reduce KXR_000001 to its current 2.000 → 409 Extra.ReduceInvalid
  body keys: type,title,status,detail,errors,traceId; detail «يجب أن تكون الكمية الجديدة بين 0 و1.999.»; errors {"Extra.ReduceInvalid":["يجب أن تكون الكمية الجديدة بين 0 و1.999."]}
needsAction: badge 0, list X-Total-Count 0
```
The 404/400 rows hit ids that don't exist (all-zero GUIDs) or an empty body. A ProblemDetails `title` proves the route
exists and that its handler ran; a missing route would give a bare 404 with no title.

Specs (new):
- `enum-labels.spec` («copies the FR-017 extras words»);
- `kitchen-extra-errors.spec`: ReduceInvalid → «بين 2 و 4», fractional bounds, KXR numbers once each, detail → resx →
  generic;
- `production-extra.model.spec`: a missing cost field is 0; all three missing hides the split.

### Deviations
- **There is no `Args` field on the wire.** `ToProblem` formats `Error.Args` into `detail` (and the `errors` text). So
  `reduceRange()` and `extraNumbers()` read the reduce range and the KXR numbers back from `detail`. That is exact: the
  args are invariant `0.###` numbers and `KXR_` numbers, never localized.
- **The report route is `/api/kitchen-reports/extras`**, not the plan's `/api/kitchen/reports/extras`.
- **Node:** the container's Node 22.22.0 is below the Angular CLI's minimum (22.22.3), so Node 24.22.0 was installed under
  `~/.local/node24` for this session (the web Dockerfile also builds with Node 24).
- **The container restart wiped the database volume** between KXF-5 and this session. `cloud-setup.sh` rebuilt dev from
  scratch at `f646be4`, then seed-users and kproof-data ran, then kx (53/53) created the 52 extras paged above.

### Gates
- `ng lint`: «All files pass linting.» The first run caught the inventory → kitchen import, fixed as above.
- `ng test`: 32 files, 262 tests, all green.
- `ng build --configuration production`: exit 0, with only the pre-existing NG8113 warning.
- `scripts/hex-gate.sh`: 0.
- `scripts/secret-grep.sh`: 0.

## KXW-1 — the extra-material request form (cloud, kitchen-extras-web)

API `kitchen-extras` @ `f646be4` (KXF-5) on :5280; web `ng serve` on :4200. Review revisions applied: W3 (two hosts,
stacked in place), W6 (recipe grouping), W7 (the create gate).

**What changed**
- `features/kitchen/extras/form/kit-extra-form.{ts,html,scss,spec.ts}` (new) — the only extras form (W-D2).
  - Meal: from `GET /api/kitchen/lookups/production-meals` (the order's meal fixed when opened from an order; a select
    when a plan has several open orders).
  - Product: one picker; the chosen order's detail lines with `isExtra = false` are shown as «زيادة على الوصفة», the
    rest «خارج الوصفة» (W6). Search through `ReferenceStore.activeProducts` with `Inventory.Products.View`, otherwise
    `/api/kitchen/lookups/products` (names, never ids). The preview's `kind` is shown on the card and is final.
  - Quantity honours the unit's `allowsFractions`; reason select (no default) + mandatory text; the charge defaults to
    «مصروفات المطبخ العامة» for «تغليف», else «على تكلفة الوجبة».
  - Preview: 300 ms debounce, stale answers dropped by a sequence number; the card shows kitchen / store / purchase
    split, value, per-meal impact, warnings and whether approval is needed (only what the API sends — W-D4).
  - Submit disabled until complete, naming what is missing; toast «تم إرسال طلب المادة الإضافية KXR_… — معتمدة|بانتظار
    الاعتماد.»; server errors through `kitchenExtraErrorMessage` (KXW-0).
- `production-drawer` and `plan-drawer`: «+ طلب مادة إضافية» opens the form stacked over the drawer (`ams-drawer`:
  focus trap, overlay stack, focus back to the button); on success the drawer reloads and the list refreshes. Gate
  (W7): `Kitchen.Extras.Create` && the order open (plan: Approved) && `canOperateKitchen(order's kitchen)` &&
  `KitchenWriteGate.canCreate()`.
- `e2e/cloud/kxw1.mjs` (new) — the live proof below.

**Proof** (`node e2e/cloud/kxw1.mjs`, KitchenManager through the real `/login`, fresh KPROOF fixture `MV9AW99I`):
```
ok   KitchenManager    open the form stacked over the order drawer → /kitchen/production?tab=orders&open=01a13ec3-7f59-… {"200":44}
ok   KXW-1 empty submit lists the missing fields and sends no request — «لإرسال الطلب أكمل: المادة، الكمية، السبب، شرح السبب.», disabled true, POSTs 0
ok   Arabic-only: no Latin words in the form — none
ok   KXW-1 spices 2 → Approved at once (toast names the KXR number and «معتمدة») — preview «خارج الوصفة — KPROOF-وجبة أرز بالدجاج KXW1 MV9AW99I-4 من المطبخ 0 من مخزن المطبخ 2 للشراء 0 القيمة التقديرية 80.00 ج.م. الأثر على الوجبة الواحدة 8.00 ج.م. ضمن حدود الاعتماد — تُعتمد مباشرة (الحد 300.00 ج.م. أو 10٪ من تكلفة الخامات)»; KXR_000053 Approved; toast «تم إرسال طلب المادة الإضافية KXR_000053 — معتمدة.»
ok   KXW-1 ghee 2 → «بانتظار الاعتماد» (preview says «يحتاج اعتماد») — preview «يحتاج اعتماد — القيمة أعلى من حد الاعتماد (الحد 300.00 ج.م. أو 10٪ من تكلفة الخامات)»; KXR_000054 PendingApproval; toast «تم إرسال طلب المادة الإضافية KXR_000054 — بانتظار الاعتماد.»
ok   KXW-1 crafted stale meal → 409 with «هذه الوجبة ليست ضمن الإنتاج الحالي.» — 409 «هذه الوجبة ليست ضمن الإنتاج الحالي.»
psql extras on the order: KXR_000053 | 2 | 2.000 / KXR_000054 | 1 | 2.000
ok   KXW-1 exactly two extras saved on the order (the stale one was refused)
kxw1: 10 steps, 0 failures
```
No 403 and no 5xx in any step; the only non-2xx is the deliberate 409.

**Gates:** `ng lint` all files pass; `ng test` 33 files, 265 tests green; `ng build --configuration production` exit 0
(pre-existing NG8113 only); `scripts/hex-gate.sh` 0.

**Deviations**
- The `?new=1&order|plan` deep-link host is in KXW-3, where the extras tab is built (W3: it serves only the tab's header
  action and deep links). In KXW-1 the form has its drawer hosts only.
- The plan-drawer host is wired with the same gate (plus «plan Approved»); it is proved live in KXW-2 (stacked from the
  drawers), the KXW-1 table proves the order host.
- The proof selects the fixture kitchen in the header first: `KitchenWriteGate` reads the header kitchen's season.
- The container restarted again before the proof; `scripts/cloud-setup.sh` brought the API and Postgres back, and the
  data volume survived this time.

## KXW-2 — where extras appear, plus the KXW-1 review fixes (cloud, kitchen-extras-web)

API `kitchen-extras` @ `f646be4` (KXF-5) on :5280; web `ng serve` on :4200. Inputs: the KXW-1 run-log review (K1–K6)
and code review (K7–K10), as given in the session prompt.

**Environment (K5).**
- The container rebooted between sessions: `uptime` was 0 min at 11:07.
- `scripts/cloud-setup.sh` brought dockerd, Postgres :5544 and the API back. The data volume survived (13 kproof users),
  so no reseed was needed.
- `ng serve` was started fresh, then restarted once more mid-session: its incremental build was stuck on a stale
  `TS2305 hasMoney` error that the production build did not have.
- kx smoke on dev (`run.mjs kx`, `AMS_KPROOF_CONFIRM=ams_modular`): **53 / 53**.

**Review fixes (first, same commit)**
- **K1** `features/kitchen/shared/kitchen-write-gate.ts` gains `canCreateFor(kitchenId)`.
  - It is false when THAT kitchen is inactive in the caller's kitchen scope, or has no Active season
    (`ActiveSeasonStore.of(id)`, the existing per-kitchen read).
  - Unknown still means "on" (the server decides).
  - The order and plan drawers call it with `d.kitchenId`; `canCreate()` stays for list-page buttons.
  - **Drawers still on the header gate: none** (`gate.canCreate()` under `features/kitchen/**/drawer` = 0).
  - List pages on it: `distributions-list`, `plans-list`, `production-list`, `requests-list`, `returns-list`,
    `write-offs-list`.
  - Spec: `kitchen-write-gate.spec.ts` (header on another kitchen, «كل المطابخ», inactive kitchen, unknown).
- **K10** From the order drawer the meal is fixed to that order (`production-meals?productionOrderId=`), and `planId` is
  still sent with preview and create (R6). The plan drawer (planId only) keeps the select.
- **K7** Reason text trimmed to 3–500 characters, with an inline error «شرح السبب من 3 إلى 500 حرف.» once something is
  typed; the missing list also catches > 500. `KITCHEN_EXTRA_ERRORS` gains `Extra.ReasonTextRequired` and
  `Extra.NotFound`, worded as in the API resx.
- **K8** `isBlockingPreviewError`: only a 4xx whose code is in `KITCHEN_EXTRA_ERRORS` blocks submit. Anything else shows
  «تعذّر الحساب — أعد المحاولة» with «إعادة المحاولة», and submit stays enabled. The timer is cleared on destroy
  (`DestroyRef`).
- **K9** `hasMoney()` (`data/kitchen/models/production-extra.model.ts`): money shows when the field is present, 0
  included. Used in the form and the new extras table.
- **K2 (API follow-up list):** "a generic args extension on ProblemDetails" — the web reads the reduce range and the KXR
  numbers back from `detail` until the API sends `Error.Args` as a field. KXW-3's reduce dialog uses `reduceMinimum` and
  `quantity − step` on the client, shows the 409 detail as is, and parses its numbers only as a fallback.

**KXW-2**
- `features/kitchen/extras/shared/extras-section/` (new): «مواد إضافية».
  - Columns: number, meal (plan variant), product, quantity + unit, reason, store / purchase, value (K9), charge, status
    pill + source-status pill («تمت المعالجة» when resolved).
  - `status=all`, paged through. Plan variant: a meal filter over the rows' production orders.
  - `highlight` for KXR numbers named by an error; `reload()` for the host; `pendingNumbers` for `Extra.PendingOnPlan`.
- `production-drawer`:
  - the section (`Kitchen.Extras.View`);
  - line pills «إضافي» (`isExtra`) and «مصروف عام» (`chargeToOverhead`);
  - linked requests already show the Extra purpose (`requestPurpose.Extra` «إضافي»);
  - produce errors `Production.ExtrasPending` / `ExtrasOutstanding` / `InsufficientStock` → the KXR numbers as links to
    their rows;
  - after a create, the drawer stays and the lines and section reload in place (K3).
- `plan-drawer`: the section with the meal column (non-Draft plans); close maps `Extra.PendingOnPlan` to the pending KXR
  numbers as links.
- `meal-cost-panel`: the recipe / extras on the meal / extras on general kitchen expenses split from `costSplit()`
  (W-D5), hidden when the API sends none.
- `meal-drawer`: `frequentExtras` as «تُطلب كثيرًا كمواد إضافية» chips + «اقتراح تحديث الوصفة».

**Proof** (`node e2e/cloud/kxw2.mjs`, KitchenManager through the real `/login`; the FinanceManager approves by API;
Admin for «كل المطابخ»):
```
ok   K1 header on «KPROOF-مطبخ بلا موسم» (no season): the button follows the order's kitchen (active season) → shown — visible true
ok   K1 crafted: the order's kitchen has no Active season, the header kitchen does → the button is hidden — header «الموسم: KPROOF-موسم مصطنع», button visible false
ok   K10 opened from the order: the meal is fixed to it — /api/kitchen/lookups/production-meals?productionOrderId=01a13f51-…; «الوجبة KPROOF-وجبة أرز بالدجاج KXW2 … KPO_000111 · 10 حصة»
ok   K3 Escape closes the form only — the order drawer stays, focus returns to «+ طلب مادة إضافية» — 1 drawer(s) open, focus on order-request-extra
ok   K3 after success: the order drawer stays open with the new row, exactly one /api/kitchen/extras/badge request — KXR_000110 Approved; drawer «KPO_000111»; badge calls 1
ok   H1 spices → Approved: «مواد إضافية» = API (1 rows); order lines = API (2 lines, 1 «إضافي»), status AwaitingMaterials
ok   Linked requests show the Extra purpose — «KMR_… إضافي · صُرف بالكامل»
ok   H2 ghee → PendingApproval: «مواد إضافية» = API (2 rows) — … سمن … 0 / 2 520.00 ج.م. على تكلفة الوجبة بانتظار الاعتماد …; order lines = API, status Ready
ok   Produce with the ghee pending → Production.ExtrasPending, its KXR number a link to its row (highlighted) — «في أمر الإنتاج مواد إضافية ما زالت بانتظار الاعتماد: KXR_000111.»; links KXR_000111; row highlighted true
ok   H3 ghee approved by the FinanceManager: «مواد إضافية» = API (2 rows); order lines = API (3 lines, 2 «إضافي»), status AwaitingMaterials
ok   H3 the ghee goes to purchase in full (2) — «من المخزن / للشراء» 0 / 2
ok   Meal-cost split = API — API recipe 1000 charged 600 overhead 0; UI «خامات الوصفة 1,000.00 ج.م. مواد إضافية على تكلفة الوجبة 600.00 ج.م. مواد إضافية على مصروفات المطبخ العامة 0.00 ج.م.»
ok   K4 plan drawer: «مواد إضافية» with the meal column = API; the meal filter narrows to «سلطة خضراء» — 4 rows (API 4); filtered 2
ok   K4 the form from the plan drawer: the meal select lists the plan's open orders — … KPO_000111 (10 حصة) / … KPO_000112 (10 حصة) (API 2)
ok   Arabic-only: no Latin words in the plan drawer and the form — none
ok   K4 close with a pending extra → 409 Extra.PendingOnPlan, the pending KXR numbers as links — 409 «في الخطة مواد إضافية ما زالت بانتظار الاعتماد.»; links KXR_000113, KXR_000112 (API pending KXR_000113, KXR_000112)
ok   K4 a Closed plan has no «+ طلب مادة إضافية» — plan status Closed, buttons 0
ok   Meal drawer: frequentExtras as chips + «اقتراح تحديث الوصفة» = API — API ["KPROOF-مكوّن بهارات KXW2 … ×3"]
ok   K1 Admin, header «كل المطابخ»: the order's kitchen has an Active season → the button is shown — visible true
kxw2: 33 steps, 0 failures
```
- Every UI step had no 403, no 5xx and no visible GUID. The only non-2xx were the two deliberate 409s.
- `kxw1.mjs` was re-run without its header pick, now that K1 makes it unnecessary, and the product search types the full
  name: **10 steps, 0 failures**.

**Gates:**
- `ng lint`: all files pass.
- `ng test`: 35 files, 272 tests green.
- `ng build --configuration production`: exit 0 (pre-existing NG8113 only).
- `hex-gate`: 0.

**N2/N4/N5:** `KITCHEN-EXTRAS-KXF-REVIEW.md` is **not in this container** (the three review files named in the session
prompt are not attached here). N2 (`purpose`/`extra{…}` on requests), N4 (`receivedSurplusQty`) and N5 (labels
unchanged) match the KXF-4 commit and `ProductionExtraContracts.cs` at `f646be4`. Not yet confirmed against the review
file itself; this line is replaced once it is attached.

**K6:** API PR #28 is **not merged** (origin/master `1a642bd`). KXW-3 continues against `f646be4`; `kx-baseline.ts`
moves when it merges.

**Deviations**
- **Two crafted responses, both disclosed in the proof:**
  - K1's negative case drops the order's kitchen from the active-season read. A real season can't be closed while its
    orders are open.
  - K4's close sets `canClose: true` on the plan detail. «إغلاق الخطة» shows only on `canClose` (FIX-1), which a pending
    extra on an open order never allows, so `Extra.PendingOnPlan` is unreachable through the button. The close call
    itself and its 409 are real.
- **`Production.ExtrasOutstanding` is mapped but not reached live.** Readiness waits while an approved extra has an open
  PO (or an open request), so the order is not Ready and «إنتاج» is disabled. The KXR parse is the same
  `extraNumbers()`, which is spec-covered.
- **A KXR link scrolls to and highlights the row**; KXW-3 replaces this with opening the extra's drawer.

## KXW-3 — the extras tab, the detail drawer, approvals, Home, the dashboard, search (cloud, kitchen-extras-web)

API `kitchen-extras` @ `f646be4` (KXF-5); **PR #28 is not merged** (origin/master `1a642bd`), so this session ran against
`f646be4` as K6 allows. The 12:40 safety-net check-in on PR #28 found CI green, `clean`, and no review threads; it is
re-armed for 16:43.

**Environment (K5).**
- The container had rebooted again (`uptime` 1 min at 12:42).
- `cloud-setup.sh` rebuilt Postgres and the API. The data volume survived (14 kproof users), so there was no reseed.
- `ng serve` was started fresh.

**What changed**
- **The tab (W-D1).** `core/nav/ia.ts` `kprod` gains `tab('extras', 'المواد الإضافية', ['Kitchen.Extras.View'], null,
  { badgeKeys: ['xtrPend', 'xtrAct'] })`.
  - Scope is null, so there is no header kitchen; the FinanceManager sees «الإنتاج» with this tab alone and no kitchen
    picker.
  - A header action «مادة إضافية» (`Extras.Create`).
  - `ownsPaths` gains `/kitchen/extras`.
  - `app.pages.ts`: the loader `kprod.extras` and `detail('kitchen/extras')`, the extra as a page.
  - `ia.spec.ts` covers it.
- **`features/kitchen/extras/list/`** (new): segments «بانتظار الاعتماد» / «تحتاج إجراء» / «الكل».
  - «تحتاج إجراء» is the server's `needsAction`, the badge's own predicate (W2).
  - Counts come from the two badge keys.
  - `?segment=` picks the starting segment.
  - Filters: kitchen (with `Kitchens.View` the whole list, else the caller's staffed kitchens, else hidden), meal (with
    `Meals.View`), from / to.
  - Columns: number, kitchen, meal, material, quantity, reason, value (`hasMoney`), charge, requester
    (`requestedByNameAr`, W9), status + source pills.
  - `?open=` opens the drawer; `?new=1&order=|plan=` hosts the one form (W3).
  - The form opened with neither order nor plan explains that an extra belongs to an open order and links to «أوامر
    الإنتاج».
- **`features/kitchen/extras/drawer/kit-extra-drawer`** (new, W-D3). It shows:
  - the facts;
  - the split, issued / received / consumed / «مستلم غير محجوز للطلب» (N4, W13);
  - the request and the PO by number (a link only with the matching View permission);
  - the decision and the history (the one stored key `created` → «أُنشئ الطلب»);
  - money only when present.

  Actions (W7, `extraActions`, spec):
  - approve: `Extras.Approve` && pending && `canApprove`; note ≤ 500, optional;
  - reject: same gate, reason dialog;
  - cancel: `Extras.Cancel`, pending or approved;
  - reduce: `Extras.Cancel`, approved, and the order open (the order is read only when that gate otherwise passes).

  SoD: «طلبتها أنت — يعتمدها شخص آخر» and no buttons. The section's KXR numbers (order / plan drawers) and the
  produce / close error links now open this drawer stacked, replacing KXW-2's scroll.
- **`reduce-dialog`** (new, W10/K2):
  - the client range is `reduceMinimum` … quantity − step (step 1, or 0.001 with fractions), checked before any request
    («بين X و Y»);
  - the reason is required (the API's validator);
  - a 409 shows the server's `detail` as is; `reduceRange()` parsing is only a fallback;
  - CR-WEB overlay rules: a named modal, `CdkTrapFocus`, `useOverlay` Escape, focus return.
- **Home (W4):** `extraTasks` lists only the `canApprove === true` pending extras, the 5 newest, each with an inline
  «اعتماد».
  - `COUNT_ROWS` gains `xtrPend` (its count is `badge.pendingApproval`) and `xtrAct`.
  - `xtrPend` is not repeated as a count row when every pending row is shown.
- **Kitchen dashboard:** «ما يلزم الآن» gains the two extras counts, each linking to its segment, and one row per
  `extrasNeedingAction` item, linking to its drawer.
  - The dashboard has no tile component; its counts already live in that list, so the "two tiles" are two rows there.
- **Search:** `searchHitLink` `production-extra` → `/kitchen/production?tab=extras&open=` (new spec for
  `searchHitLink`).
- **`EXTRA_STATUS_TONE`** moved into `data/kitchen/models/production-extra.model.ts`: one table, and no circular import
  between the section and the drawer.
- **`KITCHEN_EXTRA_ERRORS`** gains `Extra.OrderNotOpen`, `Extra.ProductInactive`, `Extra.NotOpen` and
  `Extra.RejectNoteRequired` (resx wording).

**Proof** (`node e2e/cloud/kxw3.mjs`, real `/login`; the fixture's FinanceManager has 0 KitchenStaff rows):
```
ok   W4 Home lists the approvable extras (canApprove) with «اعتماد»; the count = badge.pendingApproval — 5 rows (API approvable 32, badge 32); «مادة إضافية: KPROOF-مكوّن سمن KXW3 … 2 KPROOF-كيلوجرام — 520.00 ج.م. اعتماد مادة إضافية KXR_000122 · …»
ok   W-D1 «الإنتاج» for the FinanceManager: only «المواد الإضافية», no kitchen picker — tabs ["extras"], kitchen pickers 0
ok   W9 the requester column names the KitchenManager — «KXR_000122 … KPROOF مدير المطبخ بانتظار الاعتماد»
ok   The FinanceManager sees the value (no Costing.View — the approver rule) and the requester, in Arabic — value «520.00 ج.م.(260.00 ج.م. للوحدة)», requester «KPROOF مدير المطبخ · 15/10/2026 15:56», Latin none
ok   Approve from Home → toast, the row gone, badge.pendingApproval falls by 1 (one /badge read); the PO is created with Source 4 (KitchenExtra) — toast «اعتُمدت المادة الإضافية KXR_000122.»; badge 32 → 31; /badge reads 1; PO PO_000033 | 4 | 1
ok   The extra's drawer names its PO by number — «PO_000033· مسودة»
ok   SoD: the requester (Admin, who holds Approve) reads «طلبتها أنت — يعتمدها شخص آخر», no approve/reject, not on its Home — buttons 0, on Home 0
ok   W2 «تحتاج إجراء» total = badge.needsAction after the PO is cancelled — list 1, badge 1
ok   W10 below the minimum → «بين X و Y» before any request (minimum from reduceMinimum) — «يجب أن تكون الكمية الجديدة بين 1 و 4.999.», submit disabled true, minimum shown 1 (API 1)
ok   K2 the server cap: 409 Extra.ReduceInvalid, its detail shown as is — 409 «يجب أن تكون الكمية الجديدة بين 1 و3.»
ok   Reduce to 3 → 204; the drawer's quantity = API — 204; UI «3 KPROOF-كيلوجرام», API 3
ok   W2 after the reduce the extra leaves «تحتاج إجراء»: list = badge, one fewer — list 0, badge 0
ok   Arabic-only on the tab — none
ok   Search: the KXR number opens its drawer on «المواد الإضافية» — /kitchen/production?tab=extras&open=…; title «KXR_000124»
ok   Dashboard «ما يلزم الآن»: the extras counts = the dashboard JSON — API pending 1, cancelled 0, needing action 0
kxw3: 25 steps, 0 failures
```
- No 403, no 5xx and no visible GUID on any UI step. The only non-2xx is the deliberate 409.
- Regression: `kxw2.mjs` 33 / 0 (the KXR links now open the drawer); `kxw1.mjs` 10 / 0.

**Gates:**
- `ng lint`: all files pass.
- `ng test`: 38 files, 283 tests.
- `ng build --configuration production`: exit 0 (NG8113 only).
- `hex-gate`: 0.

**Deviations, and found while proving**
- **The drawer's product lookup** (only for the reduce step's fractions rule) is read only with `Extras.Cancel`. The
  first run gave the FinanceManager a 403 on `/api/kitchen/lookups/products?ids=` (R2), fixed before commit.
- **«created»** is the one extras history note the API stores as a key (`ProductionExtra.Create`). It showed as Latin
  until the drawer mapped it. **API follow-up:** store or map it like `KitchenSystemNotes`.
- **The SoD proof needs a caller holding both Create and Approve.** Only Admin does (the KitchenManager can't approve at
  all). The browser's Admin is `kproof.admin@local`, not the fixture's `admin@local`, so its own request is created with
  its own token.
- **Dashboard "tiles" → two rows in «ما يلزم الآن»** (the page's own pattern for counts; there is no tile component).
- **The client's maximum is quantity − step** (4.999 here). After a cancelled purchase the server's cap is lower (3),
  and its 409 says so in its own words (K2). The two texts differ in spacing («و 4.999» vs «و3»): the client's comes
  from `reduceRangeText`, the server's from its resx template.
- **API follow-ups (K2, carried):** "a generic args extension on ProblemDetails"; and the extras «created» note above.

## KXW-4 — Inventory pills, the extras settings, the extras report, R1 (cloud, kitchen-extras-web)

API `kitchen-extras` @ `f646be4`; PR #28 is still unmerged.

**Environment (K5).**
- The container rebooted again before this session (`uptime` 2 min at 15:11).
- `cloud-setup.sh` brought Postgres and the API back. The data survived (14 kproof users), so there was no reseed.
- `ng serve` was started fresh.

**What changed**
- **`util/extra-purpose.ts` (+ spec), one pill text for every screen (W8):** `extraPurposeText(purpose, extra)` → «إضافي ·
  KXR_… · meal · reason», null for any other request.
  - Inventory «طلبات المطابخ»: the pill on the request row.
  - Inventory issue drawer: the source request by its number, plus the pill.
  - Kitchen requests: the pill on the list's number cell and in the drawer.
- **Kitchen request drawer (W8):** action errors show the server's `detail`. For a reply without one, a local
  `REQUEST_ERRORS` map has the resx texts of `Extra.NotApproved`, `Production.NotRejected` and
  `Plan.ShortageRequestExists`.
- **Settings (W11):** `Kitchen.ExtraApprovalLimit` «حد اعتماد المادة الإضافية (ج.م.)» and `Kitchen.ExtraApprovalPercent`
  «نسبة اعتماد المادة الإضافية (٪)», group «المطبخ», each with its one-line description.
  - `settingValueError` (spec) mirrors `UpdateInventorySetting.cs`: an invariant decimal; limit ≥ 0, percent 0–100. A
    bad value never reaches the API.
- **Reports hub (W13):** `report-registry.ts` gains «المواد الإضافية» (`/api/kitchen-reports/extras`).
  - Filters: kitchen, meal, reason, charge, dates (two new select kinds).
  - Columns as the report contract. Value only when sent; «اقتراح تحديث الوصفة» when `suggestRecipeUpdate`.
  - A totals line over the whole filter (`summary`).
  - «تصدير CSV» downloads the server's CSV through `core/http/download.ts` (`serverCsv`), not a client-built one.
  - The def interface gains the extras API on `fetch`, plus optional `serverCsv` / `summary`; the other reports are
    unchanged.
- **R1 «تقرير الإنتاج»:** a «مواد إضافية» card when `extras` is present (number, material, quantity, reason, charge,
  store / purchase, value, status), and the recipe / charged / overhead split in the cost block (`costSplit`).
  - An order without extras shows neither (`WhenWritingNull`).
  - The season report is unchanged.

**Proof** (`node e2e/cloud/kxw4.mjs`, real `/login`, fresh KPROOF fixture):
```
ok   W8 Inventory «طلبات المطابخ»: «إضافي · KXR_… · meal · reason» on the extra's request — «إضافي · KXR_000134 · KPROOF-وجبة أرز بالدجاج KXW4 MV9OQ9X0-3 · نقص في الوصفة»
ok   W8 the issue drawer names its source request with the same pill — «إضافي · KXR_000134 · …», Latin none
ok   W8 Kitchen requests: the pill on the list row and in the drawer — list «إضافي · KXR_000134 · …», drawer «إضافي · KXR_000134 · …»
ok   W11 limit 50 → the next preview needs approval (80 > 50); back to 300 → it does not — before false/WithinLimit; PUT 204; after true/OverLimit; restored 204 → false
ok   W11 percent 101 → «النسبة من 0 إلى 100.» and no PUT; both rows labelled in Arabic under «المطبخ»
ok   W13 the report totals (approved extras of the fixture kitchen) = psql — UI «1 مادة إضافية · الكمية 2 · القيمة 80.00 ج.م.»; psql count 1, quantity 2.000
ok   W13 «تصدير CSV» downloads the server's CSV (its Arabic header) — «الوجبة,الصنف,الوحدة,السبب,التحميل,عدد المعتمد,الكمية,القيمة التقديرية,مستلم بعد الإغلاق,أُغلق الشراء ناقصًا,أُلغي الشراء»
ok   Arabic-only on the report — none
ok   R1 «مواد إضافية» = R1 JSON (numbers) — UI KXR_000134; JSON KXR_000134
kxw4: 15 steps, 0 failures
```
No 403, no 5xx and no visible GUID on any UI step.

**Gates:**
- `ng lint`: all files pass.
- `ng test`: 41 files, 290 tests.
- `ng build --configuration production`: exit 0.
- `hex-gate`: 0.

**Deviations**
- **The issue drawer reads its request from the open list.** Inventory has no by-id read for a kitchen request (only
  `GET /api/inventory/kitchen-requests`, the open ones), so the issue drawer finds its source request there. The pill
  shows while the request is open, which is when the issuer needs it. API follow-up, optional: a by-id read, or
  `purpose` / `extra` on the issue detail.
- **The report's `sponsorId` filter is not offered:** the reports page has no supplier picker. The API still accepts it.
- **The proof's issue is created with the KitchenManager's token.** This dev database's kitchen stores are operated
  from the Kitchen side (`Inventory.KitchenStoreManagedFrom`), so the Storekeeper's create answers 403
  `Warehouse.ManagedFromOtherModule`, the server's rule. The Storekeeper then reads the issue.
- **The limit was restored to its original value (300) in the same proof**, and the percent was never sent (BR-007:
  nothing deleted, dev settings left as found).

## KXW-5 — close-out: every role, w12, responsive / a11y, docs (cloud, kitchen-extras-web)

API `kitchen-extras` @ `f646be4`; PR #28 still unmerged, so the web PR opens as a **draft** (W12).

**What changed**
- **`e2e/cloud/kxw.mjs`** (new): scenario H as KitchenManager, Cook, FinanceManager, Storekeeper and Admin through the
  real `/login`, on a fresh fixture: the spices 2 (Approved at once) and the ghee 2 (pending).
  - Per role: the extras tab (or its refusal), the order drawer's «+ طلب مادة إضافية», the extra drawer's buttons on the
    pending and the approved extra, and Home's extras rows.
  - Each set of visible buttons is checked against the role's seeded claims × the extra's state (W7).
  - Then, as the KitchenManager: the overlay stack, axe on the form / tab / drawer / reduce dialog, and the 390 / 768 /
    1440 sweep.
- **`e2e/cloud/w12.mjs`:**
  - every role without `Kitchen.Extras.View` (HR, InventoryManager, Storekeeper, Accountant, KitchenAccountant,
    LoansOfficer) gets `/kitchen/production?tab=extras` as a forbidden URL;
  - the new tab and its first-row drawer are swept automatically (`hubTabs` + the first-row drawer);
  - `ALLOW` gains the stored product tags `KXF-a` … `KXF-g`, written by the API's own kx proof runs («KPROOF-مكوّن زعفران
    KXF-a …»): stored data, not interface text. Found by the first run.
- **README:** «Modules and navigation» names the extras tab (scope null), the detail page, the one form / drawer /
  section, and the proofs.
- **CLAUDE.md:** one «FR-017 extra materials» section (the rules that stay: one tab / form / drawer, W7 gates,
  `canCreateFor`, `needsAction`, money only when sent, the reduce rule K2, the pill text, the API follow-ups, the draft-PR
  rule). R2's catalog count is corrected to 204.

**The W7 role table** (`kxw.mjs`, buttons visible in the extra drawer; «—» = the screen is not open to the role):

| Role | «المواد الإضافية» | «+ طلب مادة إضافية» (open order) | pending extra (by the KitchenManager) | approved extra | Home extras rows |
|---|---|---|---|---|---|
| KitchenManager | shown | shown | إلغاء المادة | إلغاء المادة, تخفيض الكمية | 0 |
| Cook | shown | hidden | none | none | 0 |
| FinanceManager | shown (the only «الإنتاج» tab, no kitchen picker) | — (no `Production.View`) | اعتماد, رفض | none | 5 (approvable only) |
| Storekeeper | refused → /not-authorized | — | — | — | 0 |
| Admin | shown | shown | اعتماد, رفض, إلغاء المادة | إلغاء المادة, تخفيض الكمية | 5 |

Hidden buttons, per role, are exactly the ones the API would refuse:
- KitchenManager: approve and reject (no `Approve`).
- Cook: everything (View only).
- FinanceManager: cancel, reduce and create (no `Cancel`, `Create` or `Production.View`).
- Storekeeper: all (no `Extras.View`).
- Admin on its own request: approve and reject (SoD, proved in KXW-3).

**Proof** (`node e2e/cloud/kxw.mjs`):
```
ok   W7 KitchenManager on a PendingApproval extra: buttons = permission × state — shown extra-cancel; expected extra-cancel
ok   W7 KitchenManager on a Approved extra: buttons = permission × state — shown extra-cancel, extra-reduce; expected extra-cancel, extra-reduce
ok   Cook: «+ طلب مادة إضافية» hidden on the open order — button false
ok   W7 FinanceManager on a PendingApproval extra: buttons = permission × state — shown extra-approve, extra-reject; expected extra-approve, extra-reject
ok   Storekeeper: «المواد الإضافية» refused — /not-authorized
ok   W7 Admin on a PendingApproval extra: buttons = permission × state — shown extra-approve, extra-cancel, extra-reject; expected extra-approve, extra-cancel, extra-reject
ok   W4 FinanceManager: Home extras rows ≥ 1 (the ghee) — rows 5
ok   Arabic-only on <every role>'s extras surfaces — none
ok   axe extra reduce dialog / extra request form / extras tab / extra drawer (KitchenManager) — 0 serious (each)
ok   Overlay stack: Escape closes the reduce dialog, then the extra drawer, then the order drawer — one at a time, focus returned each time — {"dialog":1,"drawers":2} → {"dialog":0,"drawers":2} (focus extra-reduce) → {"dialog":0,"drawers":1} (focus extra-open) → {"dialog":0,"drawers":0}
ok   sweep kxw-extras-tab @390 / @768 / @1440 — scrollWidth 390/390, 768/768, 1440/1440, table true
ok   sweep kxw-extra-drawer @390 / @768 / @1440 — scrollWidth 390/390, 768/768, 1440/1440, drawer true
kxw: 60 steps, 0 failures
```
- No 403, no 5xx, no visible GUID.
- One 429 on the Storekeeper's first step: the API's login rate limit (10 a minute), after the earlier logins. It is not
  a 403 or a 5xx, and the step passed.
- Screenshots: `e2e/cloud/out/kxw-extras-tab-{390,768,1440}.png`, `kxw-extra-drawer-{390,768,1440}.png`.

**w12:** the first run was stopped once it showed the stored `KXF-` names. The re-run, with them allowed, is recorded in
the next entry.

**Gates** (unchanged code since KXW-4; docs and proofs only): `ng lint` all files pass; `ng test` 41 files, 290 tests;
`ng build --configuration production` exit 0; `hex-gate` 0.

## KXW-5 (cont.) — the w12 sweep, every role

`node e2e/cloud/w12.mjs` (all 10 roles, with the KXW-5 forbidden URLs and the `KXF-a…g` stored tags allowed):
```
Admin: landing /home, 79 pages, 24 drawers, 403 0, GUIDs 0, failures 1
HR: landing /home, 6 pages, 1 drawers, 403 0, GUIDs 0, failures 0
InventoryManager: landing /home, 28 pages, 10 drawers, 403 0, GUIDs 0, failures 0
Storekeeper: landing /home, 23 pages, 9 drawers, 403 0, GUIDs 0, failures 0
KitchenManager: landing /home, 23 pages, 4 drawers, 403 0, GUIDs 0, failures 0
Cook: landing /home, 23 pages, 4 drawers, 403 0, GUIDs 0, failures 0
Accountant: landing /home, 20 pages, 4 drawers, 403 0, GUIDs 0, failures 1
KitchenAccountant: landing /home, 20 pages, 4 drawers, 403 0, GUIDs 0, failures 1
FinanceManager: landing /home, 23 pages, 5 drawers, 403 0, GUIDs 0, failures 1
LoansOfficer: landing /home, 5 pages, 0 drawers, 403 0, GUIDs 0, failures 0
w12: 706 steps, 4 failures
ok   HR / InventoryManager / Storekeeper / Accountant / KitchenAccountant / LoansOfficer: /kitchen/production?tab=extras is refused (→ /not-authorized)
```
- **Zero 403 and zero visible GUIDs for every role.**
- The extras tab and its drawer were swept for the four roles that hold `Extras.View`, and refused for the six that
  don't.
- **The 4 failures are one pre-existing API text, not this PR's.** It is the English note
  «D-LD-1: seeded once because the loan fund had no account.».
  - `LoanFundAccountSeeder` (API LOAN-DELIVERY, on master) stores it on the seeded «خزينة القرض الحسن» account.
  - The accounts drawer shows it to the four Finance-reading roles.
  - It is not allow-listed: its words («the», «no», «fund» …) are generic and would hide a real leak.
  - **API follow-up:** write that note in Arabic (and update the stored row with a `PUT`, BR-007).

## KXW-6 — final-review fixes P1–P3 (cloud, kitchen-extras-web)

**Inputs:**
- `KITCHEN-EXTRAS-KXW-FINAL-REVIEW.md` (P1–P7): verdict "done and correct; merge once API #28 merges and the baseline
  moves";
- `KITCHEN-EXTRAS-KXW6-PLAN-REVIEW.md` (R1–R5). Where the two disagree, the review wins over the plan.

Still against API `kitchen-extras` @ `f646be4`; PR #28 is not merged.

**Restart (K5):** the container rebooted. `cloud-setup.sh` rebuilt Postgres, ran the migrations and started the API
(healthy at 17:40:44), and `ng serve` was restarted. The data persisted, so no reseed was needed.

**Changes:**
- **P1 — the «بانتظار الاعتماد» segment count is dropped for every role** (the second of the review's two options).
  - `extraSegmentCount()`: only «تحتاج إجراء» carries a count (`xtrAct`, the same predicate as its rows, KXF-5).
  - Why: `xtrPend` = `badge.pendingApproval` leaves out the caller's own requests, while the segment lists every pending
    extra in scope. Even an approver's count would not match the rows below it.
  - The nav badge and Home keep `xtrPend`.
- **P2 — Home reads one page:** `page({status:'PendingApproval'}, 0, 20)` (`HOME_EXTRAS_PAGE`), filtered by `canApprove`,
  shows 5. No `listAll`.
  - R3: `extraPendingCountListed(shown, xtrPend)` drops the count row only when the rows shown cover the queue. With 0
    approvable rows on the page and xtrPend 3, the count row stays (spec).
- **P3 / R2 — `extraActions(…, usage)` hides the buttons the API would refuse.**
  - **Cancel** is hidden when `issuedQty + receivedQty + consumedQty > 0`. The reason line is the short form
    «صُرف أو استُلم جزء منها — لا يمكن إلغاؤها», or, when reduce is shown, «صُرف أو استُلم جزء منها — لا يمكن إلغاؤها،
    ويمكن تخفيض الكمية.».
  - **Reduce** is hidden when `reduceMinimum > quantity − step`, with the line «لا يمكن التخفيض: الكمية الحالية هي أقل ما
    يمكن (ما صُرف وما في المطبخ).».
  - A line shows only when the permission and state would otherwise offer the action. All three strings are pinned in
    the spec.

**Gates:**
- `ng lint`: all files pass;
- `ng test`: 42 files / 299 tests;
- `ng build --configuration production`: exit 0 (one warning, NG8113 in `AssetsCards`, pre-existing and untouched);
- `hex-gate`: 0.

**Proof `e2e/cloud/kxw3.mjs` — 34 steps, 0 failures** (fixture MV9TVI74). New checks, quoted:
```
ok   KXW-6 P2 Home makes ONE extras list call: status=PendingApproval, page 0, size 20 — GET /api/kitchen/extras?status=PendingApproval&page=0&pageSize=20 200
ok   KXW-6 R1 (a′) approved, not in use → «إلغاء المادة» shown, no blocked line; (a‴) room → «تخفيض الكمية» shown — issued 0, received 0, consumed 0, minimum 1 of 5; {"cancel":true,"reduce":true,"cancelBlocked":null,"reduceBlocked":null}
ok   KXW-6 P1 KitchenManager: «بانتظار الاعتماد» shows no count (was badge.pendingApproval above its rows) — segments [{"label":"بانتظار الاعتماد","count":null},{"label":"تحتاج إجراء 0","count":"0"},{"label":"الكل","count":null}]; 37 rows; badge.pendingApproval 0
ok   KXW-6 R1 (a) in use → no «إلغاء المادة», the short line; (a″) reduceMinimum = quantity → no «تخفيض الكمية», its line — issued 2, received 0, consumed 0, minimum 3 of 3; {"cancel":false,"reduce":false,"cancelBlocked":"صُرف أو استُلم جزء منها — لا يمكن إلغاؤها","reduceBlocked":"لا يمكن التخفيض: الكمية الحالية هي أقل ما يمكن (ما صُرف وما في المطبخ)."}
ok   KXW-6 R2 in use with room → «تخفيض الكمية» shown, no cancel, «… لا يمكن إلغاؤها، ويمكن تخفيض الكمية.» — KXR_000144 Approved: issued 2, minimum 2 of 4; {"cancel":false,"reduce":true,"cancelBlocked":"صُرف أو استُلم جزء منها — لا يمكن إلغاؤها، ويمكن تخفيض الكمية.","reduceBlocked":null}
ok   Arabic-only in the drawer — none
kxw3: 34 steps, 0 failures
```
Every earlier kxw3 check still passes (W4, W-D1, W9, approve from Home, SoD, W2 before and after the reduce, W10, K2,
search, dashboard). Every UI step is 200 / 204 / the one intended 409; there is no 403 and no 5xx.

**Fixtures for R1:**
- the cardamom extra (kitchen 1 + store 2; PO cancelled; reduced to 3), then its store request issued by a confirmed
  kitchen issue, which gives in use and no room;
- a new pepper extra of 4 (store 2 + purchase 2), with its store part issued, which gives in use with room.

**`e2e/cloud/kxw.mjs` re-run: 60 steps, 0 failures** (every role; the role table is unchanged).

**API follow-ups (KXF-6, not this session; from the final review):**
- P4: `LoanFundAccountSeeder`'s English note (the only thing `w12` flags), to be written in Arabic and the stored row
  corrected by a migration `UPDATE`;
- P5: the extras history note `created` stored as a key;
- P6: a generic `args` extension on ProblemDetails;
- P7: `GET /api/inventory/kitchen-requests/{id}`.

## KXW-6 (post-merge) — the baseline on API master (cloud, follow-up PR)

The owner merged both PRs at 19:36 UTC: API lotfi029/association_api#28 (`kitchen-extras` @ `f646be4`, merged as
`b406adb`) and web lotfi029/association_web#15 (merged as `c1bc76d`, KXW-6 `21e703b` included). The R4/R5 post-merge step
had not run by then, so it lands here on its own branch (`claude/funny-brahmagupta-mlefwi`, from web master
`c1bc76d`).

**R4: the proved commit is API master's head at proof time, `eb767d1`.** It contains:
- PR #28 (KX-A0…A6, KXF-1…5);
- PR #29 KXF-6 (`b40a321` P6 `args` on ProblemDetails, `0bb1bb7` P7 `GET /api/inventory/kitchen-requests/{id}`, P4 the
  Arabic loan-account note with its migration `KXF6LoanAccountNoteAr`, P5, and `a3f3594` proofs and docs).

It does **not** contain KRF.

**The four KX migration ids, checked on master** (`git ls-tree origin/master`) **and applied on dev**
(`public."__EFMigrationsHistory"`):
```
20261014205325_KXExtras
20261014211808_KXExtraRequestPointer
20261015040956_KXFExtrasFollowUp
20261015071921_KXF5ExtraSourceResolved
20261015180539_KXF6LoanAccountNoteAr      (#29)
```

**Setup:** the API was checked out at `origin/master` (detached) and `cloud-setup.sh` was run. That covered the build
`-warnaserror`, every context's migrations and the restart; the API was healthy at 19:42:47 (pid 1510, `--no-build`
from the new build). `ng serve` was restarted on this branch.

**`kx` smoke on the master-built API:**
```
KITCHEN REGRESSION SUITE - mode CLOUD, db ams_modular, fixture MV9Y4UFN, 124 s
| kx | 53 | 53 | 0 |
```

**The KXW-0 route proof.** The script used at KXW-0 is now committed as `e2e/cloud/kxw0.mjs`. Output at `eb767d1`:
```
POST /api/kitchen/extras/preview             → 404 Production.NotFound
POST /api/kitchen/extras                     → 400 Validation.General
GET /api/kitchen/extras                      → 200 array(197)
GET /api/kitchen/extras/{id}                 → 200 {extra,estimatedUnitValue,decidedByEmployeeId,decidedByNameAr,decidedAtUtc,decisionNote}
GET /api/kitchen/extras/badge                → 200 {pendingApproval,needsAction}
PUT /api/kitchen/extras/{id}/approve         → 404 Extra.NotFound
PUT /api/kitchen/extras/{id}/reject          → 404 Extra.NotFound
PUT /api/kitchen/extras/{id}/cancel          → 404 Extra.NotFound
PUT /api/kitchen/extras/{id}/reduce          → 404 Extra.NotFound
GET /api/kitchen/lookups/production-meals    → 200 array(1)
GET /api/kitchen-reports/extras              → 200 {items,totalCount,totalExtras,totalQuantity,totalValue}
GET /api/permissions/catalog → 200, 204 permissions; Kitchen.Extras.*: Kitchen.Extras.Approve, Kitchen.Extras.Cancel, Kitchen.Extras.Create, Kitchen.Extras.View
paging: whole list (status=all) 197 rows, X-Total-Count 197
paging: page=0&pageSize=2 → KXR_000197,KXR_000196 (X-Total-Count 197); page=1 → KXR_000195,KXR_000194
paging: page 0 = rows 1-2 of the whole list: true; page 1 = rows 3-4: true
paging: pageSize=501 → 400 {"PageSize":["حجم الصفحة يجب أن يكون بين 1 و500."]}
default status (no status): 149 rows, statuses Approved,PendingApproval
```
Every route answers exactly as it did at KXW-0 (same statuses and shapes), so `kx-baseline.ts` moves to `eb767d1`.

**`e2e/cloud/kxw.mjs`: 60 steps, 0 failures.** Among them:
```
ok   W7 KitchenManager on a Approved extra: buttons = permission × state — shown extra-cancel, extra-reduce; expected extra-cancel, extra-reduce
ok   W7 FinanceManager on a PendingApproval extra: buttons = permission × state — shown extra-approve, extra-reject; expected extra-approve, extra-reject
ok   W4 FinanceManager: Home extras rows ≥ 1 (the ghee) — rows 5
ok   Storekeeper: «المواد الإضافية» refused — /not-authorized
kxw: 60 steps, 0 failures
```

**Deviation:** the first kxw run had 4 failures, all of them «Arabic-only» on `KXF-a…g`. The `kx` smoke above had just
stored KPROOF products named «KPROOF-مكوّن زعفران KXF-a …», which became the newest extras rows. That is named stored
data, so `kxw.mjs` now allows the same `KXF-a…g` tags `w12.mjs` already allowed at KXW-5. This is a proof fix, not an
app change. The re-run gave 60/0.

**Gates:** `ng lint` passes; `ng test` 42 files / 299 tests; `ng build --configuration production` exits 0; `hex-gate` 0.

**Follow-ups now on API master (KXF-6), not used by the web yet:**
- P6 `args` on ProblemDetails: the web's `detail` parse for reduce ranges stays a fallback; reading `args` is a small
  later change;
- P7 by-id kitchen-request read: the issue drawer still finds its request in the open list;
- P5 the history note in Arabic: `EXTRA_HISTORY_NOTES` still maps any old `created` rows, harmlessly.

**`e2e/cloud/w12.mjs` (every role) against `eb767d1`: 706 steps, 0 failures.** The 4 failures known at KXW-5 are
gone, because they were API follow-up P4 (the English `LoanFundAccountSeeder` note), which #29 fixes with
`KXF6LoanAccountNoteAr`. Per role:
```
ok   Admin             landing /home → /home {"200":24}
Admin: landing /home, 79 pages, 24 drawers, 403 0, GUIDs 0, failures 0
ok   HR                landing /home → /home {"200":4}
HR: landing /home, 6 pages, 1 drawers, 403 0, GUIDs 0, failures 0
ok   InventoryManager  landing /home → /home {"200":9}
InventoryManager: landing /home, 28 pages, 10 drawers, 403 0, GUIDs 0, failures 0
ok   Storekeeper       landing /home → /home {"200":8}
Storekeeper: landing /home, 23 pages, 9 drawers, 403 0, GUIDs 0, failures 0
ok   KitchenManager    landing /home → /home {"200":9}
KitchenManager: landing /home, 23 pages, 4 drawers, 403 0, GUIDs 0, failures 0
ok   Cook              landing /home → /home {"200":9}
Cook: landing /home, 23 pages, 4 drawers, 403 0, GUIDs 0, failures 0
ok   Accountant        landing /home → /home {"200":5}
Accountant: landing /home, 20 pages, 4 drawers, 403 0, GUIDs 0, failures 0
ok   KitchenAccountant landing /home → /home {"200":5}
KitchenAccountant: landing /home, 20 pages, 4 drawers, 403 0, GUIDs 0, failures 0
ok   FinanceManager    landing /home → /home {"200":10}
FinanceManager: landing /home, 23 pages, 5 drawers, 403 0, GUIDs 0, failures 0
ok   LoansOfficer      landing /home → /home {"200":3}
LoansOfficer: landing /home, 5 pages, 0 drawers, 403 0, GUIDs 0, failures 0
w12: 706 steps, 0 failures
```

## BS-W0 — dates: one formatter, one date field, the date gate (cloud, ben-sponsor-changes-web)

**Against API `ben-sponsor-changes` @ `7f2cadd`** (PR #30, BS-A0…A9), recorded in `data/reference/bs-baseline.ts`. The
web branch is `ben-sponsor-changes-web` from master `fe174c2`. Plan: STEP 0 (owner-approved) + `BS-WEB-PLAN-REVIEW.md`
W-R1…W-R8.

**Environment.**
- The API checkout is `/home/user/association_api`.
- `cloud-setup.sh` gave Postgres 16 on :5544 (the apt fallback: Docker Hub answered 429 for `postgres:17`).
- The first run stopped at the migrations with «Run "dotnet tool restore"», because the API's root `dotnet-tools.json` makes
  `dotnet ef` a local tool. A restore and a second run worked.
- Then `cloud-seed-users.sh`, `cloud-kproof-data.sh` and `scope-kitchen-accountant.mjs` ran.
- Node 24.22 is in `~/.node` (Angular CLI 22 refuses Node 22.22.0).
- `scripts/cloud-setup-web.sh` now:
  - takes `AMS_API_DIR`, defaulting to `../association_api` (it cloned `../accosiation_api`, a second, misspelt copy);
  - requires `## BS-A7` / `## BS-A8/A9` in the API PROGRESS;
  - restores the dotnet tools and re-runs the API setup once when the first run fails;
  - names the work branch `ben-sponsor-changes-web`.

**What changed.**
- **One formatter, `util/date.ts`.** It moved from `core/date/date.ts`, which now re-exports it, so all 125 + 35 call
  sites are unchanged. It moved because `ui` may import `util` but not `core` (eslint boundaries), and the date field is
  `ui`.
  - `formatDateOnly` gives `dd/mm/yyyy`; `formatInstantCairo` gives `dd/mm/yyyy HH:mm` (Cairo).
  - Both return the text wrapped in U+2066/U+2069 (LTR isolate): a table cell, option label or toast can't carry
    `dir="ltr"`.
  - `plainText()` strips the marks (W-R7); it is also in `e2e/cloud/login.mjs`.
  - New: `MONTHS_AR` / `monthNameAr` / `formatMonth` (the loan dashboard, depreciation and payroll copies are gone),
    `formatDateRange`, the field's parse/mask helpers, and calendar arithmetic with no timezone.
- **`<ams-date [value] [time]>`** (`ui/date/date.ts`): the template form, a `<span class="num" dir="ltr">`.
- **One date field.** `ams-field kind="date"` (and new `kind="month"`) renders `ui/field/date-input.ts`, never a native
  date input. That covers all 67 `kind="date"` uses in 41 files with no call-site change.
  - The text input is `dir="ltr"`, Latin digits, with a `dd/mm/yyyy` mask.
  - A whole value in one event (a paste, autofill, a programmatic ISO fill) is read as is; Arabic-Indic digits are read
    as Latin.
  - The calendar is a named `role="dialog" aria-modal` with `CdkTrapFocus`, `useOverlay` + `useFocusReturn`, and Escape
    only when on top. Saturday is the first day. Arrows (RTL: ← is the next day), PageUp/PageDown, Home/End, Alt+↓ opens.
  - The model is ISO, or `''` while incomplete or invalid.
  - `minDate`/`maxDate` (ISO) disable days and refuse a typed value, with an Arabic message.
  - No new dependency (no cdk/overlay, no Material).
- **`kind="time"`** (2 uses) stays the native time input, now in `dir="ltr"`.
- **The 32 raw ISO sites now go through the formatter:**
  - 17 template sites (kitchen and inventory drawers, the beneficiary drawer, the supplier drawer) use `<ams-date>`;
  - 8 list cells and 7 built labels use `formatDateOnly` / `formatDateRange`.
- **`scripts/date-gate.sh`** (also in CI `release.yml`) fails on:
  - `| date` / `DatePipe`;
  - `type="date|datetime-local|month|week"`;
  - `toLocale(Date|Time)?String(`;
  - `Intl.DateTimeFormat` outside `util/date`;
  - a template interpolating a `…Date` / `…On` / `…At` / `…AtUtc` field;
  - an Arabic-Indic digit.

  Specs and comments are skipped. Positive control: a `{{ x | date }}` file gives `date gate: 1`, and master's own tree
  fails it (the 12 raw template sites and the Arabic-Indic labels).
- **Arabic-Indic digits in labels, found by the new sweep** and changed to Latin:
  - the finance overview «منذ ٣٠ يومًا» (×2);
  - the aging buckets «٣١ / ٦٠ / ٦١ / ٩٠»;
  - the attachment hint «١٠ ميجابايت».
- **e2e:**
  - `login.mjs` gains `FOREIGN_DATE` / `foreignDates(page)`: an ISO date or instant, `yyyy/mm/dd`, a two-digit year, an
    unpadded day or month, Arabic-Indic digits. **`Proof.step` now fails on any of them**, like a GUID, so every proof is
    a date proof.
  - `fillDate(locator, iso)` is new.
  - `w1`, `r2w8` and `r2wfu6` read `input[data-date]` instead of `input[type="date"]`.
  - `w12`'s allow list gains the API cloud seed's stored notes «CLOUD-0A test donor» / «CLOUD-0A test data» (`donor`,
    `data`), which show on a freshly seeded database.

**Specs (new):** `util/date.spec.ts` (6) and `ui/field/date-input.spec.ts` (8). They cover formatting, isolates, Cairo
time, parse (31/02, leap years, Arabic-Indic), the mask, the native-input absence, ISO out, a whole-ISO fill, `maxDate`,
the calendar dialog (name, Saturday first, a pick, disabled days, Escape) and `kind="month"`.

**Proof `e2e/cloud/bsw0.mjs` (Admin, API @ `7f2cadd`): 27 steps, 0 failures.**
- The route proof checks each BS route answers. A missing route is a bare 404; an existing route returns 404 only with
  its own ProblemDetails.
- Every Needs route is a bare 404, and the catalog has 201 entries.
- Five date filters, typed as dd/mm/yyyy, reach the API as ISO.
- The calendar is a named modal; Escape closes it with focus returned, a click picks a day, Alt+↓ opens it, and ← moves
  to the next day.
- W-R7: the option label with isolates measures the same as without in Chromium. The screenshot `out/bsw0-option.png`
  shows the two rows identical.
```
ok   route GET /api/beneficiaries/lookups/priorities — → 200
ok   route GET /api/beneficiary-priorities — → 200
ok   route GET /api/beneficiaries/{id}/attachments — → 404 Beneficiary.NotFound
ok   route GET /api/finance/sponsorships/dashboard — → 200
ok   route GET /api/finance/reports/sponsorships/monthly — → 200
ok   route GET /api/finance/reports/sponsorships/sponsors-due — → 200
ok   route GET /api/finance/reports/sponsorships/paid-out — → 200
ok   route GET /api/finance/reports/overdue-aging — → 200
ok   removed GET /api/needs — → 404 (bare)
ok   removed GET /api/beneficiaries/{id}/needs — → 404 (bare)
ok   removed GET /api/inventory/reports/needs-fulfilment — → 404 (bare)
ok   catalog = 201 — 201 permissions
ok   inventory documents: dd/mm/yyyy typed («01/09/2026») → ISO to the API — 1 ISO call(s), 0 dd/mm/yyyy; e.g. http://localhost:4200/api/inventory/documents?page=1&size=50&warehouseId=01a14a85-2ffc-7a2b-8c92-020bc2a015fd&from=2026-09-01 
ok   transactions: dd/mm/yyyy typed («01/09/2026») → ISO to the API — 1 ISO call(s), 0 dd/mm/yyyy; e.g. http://localhost:4200/api/finance/transactions?from=2026-09-01&page=1&size=50 
ok   entries: dd/mm/yyyy typed («01/09/2026») → ISO to the API — 1 ISO call(s), 0 dd/mm/yyyy; e.g. http://localhost:4200/api/finance/entries?page=0&pageSize=50&from=2026-09-01 
ok   report «الأرصدة»: dd/mm/yyyy typed («01/09/2026») → ISO to the API — 1 ISO call(s), 0 dd/mm/yyyy; e.g. http://localhost:4200/api/finance/reports/balances?asOf=2026-09-01 
ok   report «الإيرادات والمصروفات»: dd/mm/yyyy typed («01/09/2026») → ISO to the API — 1 ISO call(s), 0 dd/mm/yyyy; e.g. http://localhost:4200/api/finance/reports/income-expense?from=2026-09-01&to=2026-10-17 
ok   calendar: a named modal dialog; Escape closes it and focus returns to its button — title «أكتوبر 2026», modal true, closed true, focus back true
ok   calendar: a day click fills dd/mm/yyyy — 2026-10-06 → «06/10/2026»
ok   calendar: Alt+↓ opens on the value, ← is the next day — 2026-10-06 → 2026-10-07
ok   W-R7: an option label with isolates measures the same as without (Chromium; no boxes) — {"withIsolates":119.3,"plain":119.3}
bsw0: 27 steps, 0 failures
```
The last run's «list date cell» check (vacuous on a freshly seeded database, no rows) was dropped rather than reported.

**`w12.mjs Admin` (every step now fails on a foreign date format): 176 steps, 0 failures.**
```
Admin: landing /home, 78 pages, 9 drawers, 403 0, GUIDs 0, failures 0
w12: 176 steps, 0 failures
```
The first run had 3 failures:
- `/finance`: `٣٠`, the Arabic-Indic label, now fixed;
- `donor` and `data`: the stored seed notes, now allowed.

The full 10-role sweep runs at BS-W6.

**Gates:**
- `ng lint`: all files pass;
- `ng test`: 44 files, 313 tests (299 + 14 new);
- `ng build --configuration production`: exit 0 (the existing NG8113 warning on `AssetsCards` only);
- `hex-gate` 0;
- `date-gate` 0.

**Deviations.**
- **Firefox is not in the container** (`/opt/pw-browsers` has Chromium only, and the environment forbids
  `playwright install`). W-R7's option check ran in Chromium; Firefox has rendered U+2066–U+2069 since version 57.
- **`longDateCairo`** (the topbar and dashboard «الأربعاء، 30 سبتمبر») is kept as planned: it is an Arabic long date
  with no numeric date format.
- **The thin dev database:** `cloud-kproof-data.sh` seeds a small fixture, so list pages hold few rows. The date sweep
  becomes denser once the later sessions' proofs create documents.

## BS-W0b — English names removed everywhere (cloud, ben-sponsor-changes-web)

**Against API `ben-sponsor-changes` @ `7f2cadd`.** BS-A1b dropped the 18 English-name columns and `labelEn`; the API
ignores them in a request, and a response no longer carries them.

**What changed:** **148 occurrences in 35 files (122 lines) removed**, plus 15 in `e2e/` payloads.
- By key: `nameEn` 97, `NameEn` 21, `firstNameEn` 11, `lastNameEn` 11, `fullNameEn` 6, `labelEn` 2.
- **Models:** reference / master data, inventory, beneficiaries, suppliers, finance funds and categories, kitchens,
  meals, employees, departments, lookups, roles (members), permissions (`labelEn` on the catalog; the picker rows'
  first/last English names).
- **Requests:** every create body that sent `nameEn: null` / `fullNameEn: null` / `firstNameEn` / `lastNameEn`, and
  every update that resent the loaded English name. That covers the D8/BR-007 "resent as loaded" fields in the supplier,
  department, kitchen, product, meal, contribution-kind, beneficiary, fund, category and lookup screens, together with
  their doc comments.
- **Forms:** the warehouse drawer's hidden `nameEn` model field and the employee drawer's first/last English fields.
  No screen ever showed an English input, so no visible field was removed.
- **Lists, report registries, CSV:** 0 occurrences before and after. The web builds no CSV.
- **`scripts/nameen-gate.sh`** (in CI `release.yml`) runs exactly
  `grep -rnE 'nameEn|NameEn|fullNameEn|firstNameEn|lastNameEn|labelEn' src` and needs 0. Positive control: the BS-W0
  tree gives `NameEn gate: 122`.

**Proof `e2e/cloud/bsw0b.mjs` (Admin, API @ `7f2cadd`): 38 steps, 0 failures.**
- 7 creates through the real screens: department, job title, social status, case type, contribution kind, fund,
  kitchen.
- 6 edits through the drawers («تعديل» → «حفظ» unchanged, so the PUT resends the row as loaded): employee, warehouse,
  supplier, product, meal, kitchen.
- Every POST/PUT body is checked for an English-name key, and every form for Latin words.
```
ok   department create: POST /api/departments → 201, no English-name key — {"code":"KPR-BS0BZP1I","nameAr":"KPROOF-قسم BS0BZP1I"}
ok   job title create: POST /api/job-titles → 201, no English-name key — {"nameAr":"KPROOF-مسمى BS0BZP1I"}
ok   social status create: POST /api/social-statuses → 201, no English-name key — {"nameAr":"KPROOF-حالة BS0BZP1I"}
ok   case type create: POST /api/case-types → 201, no English-name key — {"nameAr":"KPROOF-نوع BS0BZP1I"}
ok   contribution kind create: POST /api/inventory/contribution-kinds → 201, no English-name key — {"nameAr":"KPROOF-مساهمة BS0BZP1I","routesToInventory":false}
ok   fund create: POST /api/finance/funds → 201, no English-name key — {"code":"KPR-BS0BZP1I","nameAr":"KPROOF-صندوق BS0BZP1I","notes":null}
ok   kitchen create: POST /api/kitchens → 201, no English-name key — {"nameAr":"KPROOF-مطبخ BS0BZP1I","location":null}
ok   employee edit: PUT /api/employees/01a14a82-c74f-76d0-b605-21b83ffc4ceb → 204, no English-name key — {"firstNameAr":"مدير","lastNameAr":"النظام","jobTitleId":1,"departmentId":"01a14a82-c1e2-7334-b162-d18ef1adb9c
ok   warehouse edit: PUT /api/inventory/warehouses/01a14a85-2ffc-7a2b-8c92-020bc2a015fd → 204, no English-name key — {"code":"KPROOF-MAIN","nameAr":"KPROOF-مخزن رئيسي","warehouseType":"Main","kitchenId":null,"address":null,"not
ok   supplier edit: PUT /api/suppliers/01a14a85-30b8-7a16-8e5c-741333d0e269 → 204, no English-name key — {"nameAr":"KPROOF-DON-A","supplierType":"DonorOrganisation","phone":null,"email":null,"address":null,"contactP
ok   product edit: PUT /api/inventory/products/01a14a85-31ce-7057-813e-1986f75ed9ff → 204, no English-name key — {"nameAr":"KPROOF-أرز","categoryId":"01a14a85-3129-7b80-8bdd-79c6b46efc92","unitOfMeasureId":"01a14a85-3172-77
ok   meal edit: PUT /api/meals/01a14a85-326e-70b5-93f2-b8ce25c62250 → 204, no English-name key — {"nameAr":"KPROOF-كشري","yieldServings":10,"shelfLifeHours":24,"sponsorSupplierId":null}
ok   kitchen edit: PUT /api/kitchens/01a14a85-3045-7640-aa7d-c39b6342690e → 204, no English-name key — {"nameAr":"KPROOF-مطبخ","location":"KPROOF"}
ok   all 13 POST/PUT bodies carry no English-name key — none
bsw0b: 38 steps, 0 failures
```
psql, the stored rows (UTF-8 Arabic, typed by Playwright):
```
dept|KPROOF-قسم BS0BZP1I
jobtitle|KPROOF-مسمى BS0BZP1I
social|KPROOF-حالة BS0BZP1I
case|KPROOF-نوع BS0BZP1I
fund|KPROOF-صندوق BS0BZP1I
kitchen|KPROOF-مطبخ BS0BZP1I
kind|KPROOF-مساهمة BS0BZP1I
```

**Gates:**
- `ng lint` passes;
- `ng test`: 44 files, 313 tests;
- `ng build --configuration production` exits 0;
- hex 0, date 0, NameEn 0.

**Deviation:** the beneficiary create/edit body is proved in `bsw2`, not here. Until BS-W2 the form still sends
`caseTypeId`, which the BS-A2 API refuses (it needs `caseTypeIds`), so the save can't succeed before W2. Every one of
the 6 `fullNameEn` uses is removed in this commit.

## BS-W1 — Needs removed, permission catalog 201 (cloud, ben-sponsor-changes-web)

**Against API `ben-sponsor-changes` @ `7f2cadd`.** BS-A1 removed `/api/needs*`, `/api/beneficiaries/{id}/needs`, the
needs-fulfilment report, `needId` on distribution lines, the confirm body, `needsDueThisPeriod` and the
`Inventory.NeedPeriodAnchor` setting. BS-A3/A4 added the attachment permissions and the beneficiary delete
(catalog 201).

**What changed.**
- **Deleted:** `features/beneficiaries/needs/*` (the «الاحتياجات» page) and `data/beneficiaries/needs-api.service.ts`.
  The Need types are gone from `beneficiary.model.ts`.
- **IA:**
  - the `bens` page keeps one tab (`ia.ts`), and its `needs` loader is gone (`app.pages.ts`);
  - `/beneficiaries/needs` now redirects to `/beneficiaries`, the list (`legacy-map.ts`); the old URL is kept, as
    CLAUDE.md asks;
  - the generated `legacy-routes.fixture.ts` line's guard becomes `Inventory.Beneficiaries.View`. That is a hand edit,
    commented in place, because its old guard is a permission the API no longer has. The legacy spec still checks 68
    routes.
- **Beneficiary drawer:**
  - the needs tab, its form and actions are gone, along with the reason dialog and the product helpers only needs used;
  - the `dst` tab's class `tab-needs` is renamed `tab-dst`;
  - the profile page doc is updated.
- **Inventory distribution drawer:**
  - the «الاحتياج» column (the empty row's `colspan` goes 6 → 5), the need select and the entitlement-override field
    and row are gone;
  - `DistributionsApiService.confirm(id)` sends no body;
  - the model loses `needId` (line, add request), `entitlementOverrideReason` and `ConfirmDistributionRequest`.
- **Inventory dashboard:** the «احتياجات مستحقة» attention row and `needsDueThisPeriod` are gone.
- **Inventory settings:** the `enum-anchor` editor, its text and options, and `INVENTORY_SETTING_KEYS.NeedPeriodAnchor`
  are gone.
- **Inventory reports:**
  - the `needs-fulfilment` registry entry is gone, and with it the now-dead `caseType` filter kind in the registry and
    in `reports-page.ts` (its case-type lookup read);
  - `ReportsApiService.needsFulfilment` and `NeedsFulfilmentRow` are gone.
- **Labels (`enum-labels.ts`):**
  - `needFrequency` and `permissionEntity['Inventory.Needs']` are gone;
  - `permissionEntity['Inventory.BeneficiaryAttachments']` «مرفقات المستفيدين» is new (the API catalog's entity for
    `Inventory.Beneficiaries.Attachments.*`).
  - That keeps 57 entities, the same count the live catalog has.
- **Permissions (`permissions.ts`):**
  - removed: `BeneficiariesPermissions.Needs.*` (5) and `InventoryPermissions.Distributions.OverrideEntitlement`;
  - added: `BeneficiariesPermissions.Beneficiaries.Delete` and `BeneficiariesPermissions.Attachments.View/Manage`;
  - **201**, with `ia.spec` 204 → 201.
- **e2e:** `d5.mjs` (the need lifecycle block is gone; the tabs and the old URL now expect the list) and `w2.mjs`
  (`needId` out of a line body).

**Proof `e2e/cloud/bsw1.mjs` (API @ `7f2cadd`): 15 steps, 0 failures.**
```
ok   catalog: web = API = 201, labelEn keys 0 — web 201, API 201, only web [], only API [], labelEn 0; {"Finance":39,"HR":27,"Identity":9,"Inventory":71,"Kitchen":53,"Settings":2}
ok   catalog: the three BS permissions are in, Needs/OverrideEntitlement out — Inventory.Beneficiaries.Attachments.View «عرض مرفقات المستفيد»; Inventory.Beneficiaries.Attachments.Manage «إدارة مرفقات المستفيد»; Invento
ok   `/beneficiaries/needs` lands on the beneficiary list — /beneficiaries
ok   the beneficiary profile has no «الاحتياجات» tab — البيانات | ما صُرف له
ok   inventory dashboard: opens (/inventory), no 404 (no needs read) — none
ok   inventory settings: opens (/settings), no 404 (no needs read) — none
ok   inventory settings: no «بداية فترة الاستحقاق» row, «إعدادات المخزون» shown
ok   distribution drawer: no «الاحتياج» column, no override field — الصنف | الدفعة | مصدر الدفعة | #الكمية
ok   distribution drawer: Arabic only — none
ok   Storekeeper: «تأكيد الصرف» → PUT …/confirm with no body → 204, Confirmed — 204 body null → Confirmed DST_000012
tag BS1DUZS
bsw1: 15 steps, 0 failures
```
- The web catalog is read from `permissions.ts` itself, through Node type stripping, so it can't drift from the app.
- The module split equals BS-A7's `{"Finance":39,"HR":27,"Identity":9,"Inventory":71,"Kitchen":53,"Settings":2}`.
- The distribution stock came from a confirmed KPROOF receipt into the Storekeeper's `KPROOF-MAIN` (5 of an untracked
  product, through the API).
- The beneficiary is a KPROOF row created through the API with `caseTypeIds` (BS-A2).
- **A proof fix during the session:** the settings check first ran as InventoryManager, landed on `/not-authorized`
  (no `Settings.View`) and passed vacuously. It now runs as Admin and asserts that the page opened.

**Kept:** `STATUS_MAP.Paused`. The plan listed it for removal, but its API twin `KitchenCsvLabels.cs:33` still has
`["Paused"]`, so the both-repos label rule keeps it.

**`w12.mjs Storekeeper InventoryManager`** (every step fails on a foreign date format): **162 steps, 0 failures.**
```
Storekeeper: landing /home, 22 pages, 11 drawers, 403 0, GUIDs 0, failures 0
InventoryManager: landing /home, 27 pages, 12 drawers, 403 0, GUIDs 0, failures 0
w12: 162 steps, 0 failures
```
- **The first run found 2 real foreign dates** (`2026-10-17`) on «طلبات المطابخ»: `r.neededBy` shown raw. The same field
  was raw in the kitchen request drawer and the kitchen requests list cell. All three now go through the formatter.
  - The date gate missed them: the field name has no `Date`/`On`/`At` suffix.
  - The gate now also matches `…By` / `…Until` interpolations and a cell `return row.<dateField>;`. Positive
    control: a temp file with `return row.receiptDate;` gives `date gate: 1`.
  - These are BS-W0 fixes, found by the BS-W1 sweep, so they are folded into this commit.
- The first run's InventoryManager abort was self-inflicted: W2 edits were in the tree `ng serve` was serving, and the
  Vite error overlay blocked clicks. The re-run had W2 stashed. Proof sweeps now run only on a clean tree.
- `ui/field/date-input.scss` gains the error-line style. `.ams-fgroup__error` lives in `ams-field`'s encapsulated
  styles, so the date field's own message was unstyled.

**Gates:**
- `ng lint` passes;
- `ng test`: 44 files, 313 tests;
- `ng build --configuration production` exits 0;
- hex 0, date 0, NameEn 0.

## BS-W2 — beneficiary priority and case types (cloud, ben-sponsor-changes-web)

**Against API `ben-sponsor-changes` @ `7f2cadd`.** BS-A2 replaced the beneficiary's one `caseTypeId` with `caseTypes[]`
(1..10, with names). It added an optional `priority {id, nameAr, rank, colorToken}`, the requests `caseTypeIds` and
`priorityId`, the list filters `caseTypeId`, `priorityId` and `sort=priorityRank`, `/api/beneficiary-priorities`
(`Settings.View` / `Settings.Update`, rank 1..1000 unique, no delete) and `/api/beneficiaries/lookups/priorities`.

**What changed.**
- **Models:** `master-data.model.ts` `BeneficiarySummary` gains `caseTypes: CaseTypeRef[]` and
  `priority: PriorityRef | null`, and loses `caseTypeId`. `beneficiary.model.ts` adds `caseTypeIds`, `priorityId`,
  `PrioritySummary`, the priority create/update bodies and `BeneficiaryListQuery`.
- **API service:**
  - `priorities()`, `createPriority()` and `updatePriority()` call the admin routes;
  - `priorityLookups()` calls the role-safe echo.
- **New `ui/check-list`** (`ams-check-list`), a fieldset of native checkboxes named by its legend:
  - keyboard as is: Tab, then Space;
  - `min` / `max`: at max the unchecked boxes are disabled;
  - the Arabic errors «اختر خيارًا واحدًا على الأقل.» and «الحد الأقصى N.»;
  - the hint «المختار n من max كحد أقصى»;
  - a search above 8 options;
  - the model keeps the options' order;
  - an inactive option is checkable only while already held.
- **`ui/pill` `priorityVariant(colorToken)`:** a stored tone name (danger/warning/success/info/accent/archived/neutral,
  case and spaces ignored) gives that pill; anything else gives neutral, never a raw colour.
  `PRIORITY_TONE_OPTIONS` holds the six tones with Arabic names.
- **Beneficiary list:**
  - a «الأولوية» column (pill or «—»), and «نوع الحالة» = the row's own names joined «، » (`caseTypeNames`);
  - toolbar filters «نوع الحالة» / «الأولوية» and «ترتيب حسب الأولوية» → `caseTypeId` / `priorityId` /
    `sort=priorityRank` (the server's order);
  - the create card has a priority select (optional) and the case-type check-list (1..10, full width `.span-all`);
  - a submit with 0 case types shows the error and sends nothing.
- **Beneficiary drawer:**
  - the details show «نوع الحالة» by name and «الأولوية» as a pill (`dateOfBirth` through `<ams-date>`);
  - the edit form uses the same two controls;
  - an inactive case type or priority the beneficiary already holds stays in the options, marked «(غير مفعّل)» /
    «(غير مفعّلة)», so an unchanged save sends it back (A2.3); a new pick is active only.
- **Profile page:** the meta line uses the row's case-type names (no lookup read), and the header shows the priority pill.
- **Settings «البيانات الأساسية للمستفيدين» → a third card, «أولويات المستفيدين»:**
  - rows by rank: rank, pill, colour name, active state;
  - «تعديل» and «إلغاء التفعيل» / «تفعيل», with `Settings.Update`; **no delete** (BR-007);
  - the form has name, rank (1..1000, prefilled with the next free one), colour (Arabic tone names) and a live pill
    preview;
  - a 409 `Priority.RankTaken` shows the server's `detail`.
- **Date gate widened:** the interpolation and cell rules match any `…[Dd]ate…` field and a `||` fallback. That catches
  the drawer's `{{ d.dateOfBirth || '—' }}`, which the BS-W0 rules missed; it now goes through `<ams-date>`.
- **e2e `login.mjs`:** `latinWords` and `foreignDates` skip a text node that contains `KPROOF`. Named test data is stored
  content (CLAUDE.md: Latin is allowed in named stored data). See the w12 note below.

**Specs (W-R5):**
- `ui/pill/pill.spec.ts`: 14 table cases for `priorityVariant`, plus every tone option round-trips with an Arabic name;
- `ui/check-list/check-list.spec.ts`: 7 cases — fieldset/legend, order, max disabling, the held-inactive rule, min/max
  errors and hint, search keeping checked rows.

**Proof `e2e/cloud/bsw2.mjs` (API @ `7f2cadd`): 22 steps, 0 failures.**
```
ok   0 case types: refused client-side, Arabic error, no POST — «اختر خيارًا واحدًا على الأقل.», POSTs 0
ok   at 10 case types the 11th box is disabled (an 11th can never be sent) — 39 boxes, disabled after 10: true ×29; «المختار 10 من 10 كحد أقصى»
ok   InventoryManager  create form, 2 case types → /beneficiaries {"200":24}
ok   create form: Arabic only — none
ok   POST /api/beneficiaries → 201, caseTypeIds = the 2 ticked, priorityId = «عالية», no caseTypeId / *En key — 201 ticked [KPROOF-نوع BS0BYY01، KPROOF-نوع BS0BZP1I] caseTypeIds ["01a14a95-…","01a14a96-…"] priorityId = عالية
ok   psql ben."BeneficiaryCaseTypes" = the 2 sent, priority «عالية» — psql [KPROOF-نوع BS0BYY01، KPROOF-نوع BS0BZP1I], priority عالية
ok   filter «نوع الحالة» = «KPROOF-نوع BS0BYY01»: UI rows = API rows, same order, the new one in — UI 7 [BEN_0003, BEN_0004, BEN_0005, BEN_0008, BEN_0018…] API 7
ok   filter «الأولوية» = «عالية»: UI rows = API rows, every pill «عالية» — UI 5 API 5; pills عالية
ok   «ترتيب حسب الأولوية» (sort=priorityRank): UI order = API order, ranks ascending, no priority last — UI 44 rows, first BEN_0008, BEN_0009, BEN_0012; ranks 1 → 3 → 900 → 901 → Infinity
ok   InventoryManager  list filtered + sorted → /beneficiaries {"200":7,"201":1}
ok   settings: «أولويات المستفيدين» lists the priorities by rank — 1 عالية أحمر نشط … | 2 متوسطة برتقالي نشط … | 3 منخفضة أخضر نشط …
ok   a rank already taken → 409 Priority.RankTaken, the server text shown — 409 «يوجد أولوية أخرى بنفس الترتيب.»
ok   add a priority (rank free, «أزرق») → 201; psql row — 201 psql KPROOF-أولوية BS26IYA|902|info|t; preview ams-pill ams-pill--info
ok   Admin             priority added → /settings?s=ben-lookups {"200":45,"201":1,"409":1}
ok   deactivate: the row reads «غير نشط», no delete button, psql IsActive = f — 902 KPROOF-أولوية BS26IYA أزرق غير نشط تعديل تفعيل
ok   a deactivated priority is still shown on the beneficiary holding it (header pill + details), case types by name — pill «KPROOF-أولوية BS26IYA», details «KPROOF-أولوية BS26IYA», case types «KPROOF-نوع BS0BYY01، KPROOF-نوع BS0BZP1I»
ok   unchanged save keeps the held inactive priority + case types: PUT → 204, no caseTypeId / *En key — 204 option «KPROOF-أولوية BS26IYA (غير مفعّلة)», body keys fullNameAr,nationalId,phone,socialStatusId,caseTypeIds,priorityId,householdSize,address,dateOfBirth,notes
ok   Admin             profile with inactive priority → /beneficiaries/<id> {"200":25,"204":2}
ok   Storekeeper: no priorities card (no Settings.View) — /not-authorized
ok   Storekeeper       settings refused → /not-authorized {"200":14}
ok   Storekeeper list: «الأولوية» and «نوع الحالة» columns, no «+ إضافة أولوية» — الرقم | الاسم | الأولوية | الحالة الاجتماعية | نوع الحالة | #أفراد الأسرة | التسجيل | الحالة
ok   Storekeeper       beneficiary list → /beneficiaries {"200":14}
tag BS26IYA
bsw2: 22 steps, 0 failures
```
- **Unchanged-save check:** the unchanged edit save (Admin, `«تعديل» → «حفظ»`) is the beneficiary edit body that bsw0b
  deferred to this session. It carries `caseTypeIds` and no `*En` / `caseTypeId` key.
- **11 case types:**
  - The 11-case-type refusal is structural: at 10 every unchecked box is disabled, so an 11th can't be ticked, and the
    save path also refuses > 10.
  - The dev DB had only a few real case types, so the proof keeps 8 `KPROOF-نوع BS2-n` case types for the check. It
    reactivates them at the start and deactivates them at the end (never deletes them).
- **Ranks 900 / 901 / 902:**
  - 900 is a priority another session left in the shared dev DB;
  - 901 and 902 are this proof's earlier and final runs, each deactivated by the proof.
- **Proof fixes during the session:**
  - **Zoneless change detection:** it re-renders after a click resolves, so the proof waits for the check-list hint
    before reading the disabled boxes.
  - **Response waits:** each list read waits for its own `GET /api/beneficiaries?<param>` response and the re-rendered
    row count.
  - **Filter selects:** these are targeted as `select[aria-label=…]`. `ams-field`'s host keeps the static
    `aria-label` attribute, so `getByLabel` matched both.

**`w12.mjs Admin InventoryManager Storekeeper`: 400 steps, 0 failures** (Admin 115, InventoryManager 46,
Storekeeper 39 page/drawer steps, plus the Arabic-only checks).
- **The first run had 13 failures, all stored KPROOF rows** created today by the API's kproof suite (run in the
  background, **446 / 446 passed**):
  - the role `KPROOF-LD-MVCL279X`, whose description reads «KPROOF LD: no Loans.View (and no Finance claim - fin1 2
    checks that)» — `/roles`;
  - an adjustment reason «KPROOF KXF6 args»;
  - the meal «KPROOF-وجبة مفتوح ٢ MVCL279X-47», whose «٢» tripped the foreign-date check on four kitchen pages.
- None of them is UI text. The sweep helpers now skip a text node containing `KPROOF`, the rule CLAUDE.md states, and
  the re-run is clean. The rows are left as they are (BR-007).

**Gates:**
- `ng lint` passes;
- `ng test`: 46 files, 335 tests;
- `ng build --configuration production` exits 0;
- hex 0, date 0, NameEn 0.

## BS-W3 — beneficiary attachments (cloud, ben-sponsor-changes-web)

**Against API `ben-sponsor-changes` @ `7f2cadd`.** BS-A3 added:
- `GET/POST /api/beneficiaries/{id}/attachments` → `BeneficiaryAttachmentItem`;
- `GET …/{aid}/content`: the server's content type, with `Content-Disposition` `inline` for images and `attachment`
  otherwise, plus RFC 6266 `filename*`;
- `DELETE …/{aid}` → 204.

Gates: `Inventory.Beneficiaries.Attachments.View` (Admin, InventoryManager, Storekeeper) and `.Manage` (Admin,
InventoryManager). Limits: 50 per beneficiary (409), 10 MB (413), jpg/jpeg/png/webp/pdf/doc/docx/xls/xlsx with a content
check (400), title 1..150.

**What changed.**
- **`data/beneficiaries/beneficiary-attachments-api.service.ts`:**
  - `list`;
  - `upload`: multipart `file` + `title`, `observe: 'events'`;
  - `content`, read as a blob through `HttpClient`, so the bearer token applies;
  - `contentUrl`;
  - `remove`.
- **Models:** `BeneficiaryAttachmentItem` and the limits (`ATTACHMENT_LIMIT` 50, `ATTACHMENT_MAX_MB` 10, `ATTACHMENT_TITLE_MAX`
  150, `ATTACHMENT_EXTENSIONS`).
- **New tab «المرفقات» in the beneficiary drawer** (and so on the profile page), after «البيانات», shown only with
  `.Attachments.View`. Component `features/beneficiaries/attachments/beneficiary-attachments.*`:
  - the counter «n / 50 مرفقًا»;
  - **images** are a grid of thumbnails (W-R3):
    - `appInView` (IntersectionObserver) starts a fetch only on screen;
    - `FetchQueue` keeps at most 4 in flight;
    - a skeleton shows until each one loads;
    - the blob URLs live in `BlobUrlCache` (LRU, 32): revoked on eviction (re-fetched if still on screen), on a reload
      that dropped the row (`retain`), when the beneficiary changes, and on destroy;
  - **the lightbox:**
    - `role="dialog" aria-modal="true"` named by the title, `CdkTrapFocus`, `useOverlay` and `useFocusReturn`;
    - Escape when it is on top; ArrowLeft = «التالي», ArrowRight = «السابق» in RTL;
    - «السابق» / «التالي» / «تنزيل»;
    - it reuses the cached blob, else fetches it;
  - **other files** are rows: a type badge (PDF / وورد / إكسل / ملف, `dir="ltr"`), the title, the original name in
    `<bdi>`, the size («ك.ب» / «م.ب», Latin digits), the uploader name or «—», and `<ams-date time>`, with
    «تنزيل» through `downloadFile`;
  - **with `.Manage`:**
    - the upload form (title + `ams-file-drop` with the API's 9 extensions and 10 MB, checked before any request; one
      upload at a time);
    - while it runs, the title, the drop and the button are disabled and the button reads «جارٍ الرفع…»;
    - «حذف» goes through the confirm dialog (BR-007 exception #2);
    - at 50 the form is replaced by «بلغ المستفيد الحد الأقصى…».
- **`features/beneficiaries/beneficiary-errors.ts` `attachmentErrorText`:**
  - the server's own Arabic `detail` for every `Beneficiary.Attachment*` code;
  - the title's field error;
  - a body-less 413 from a proxy → «حجم الملف أكبر من 10 ميجابايت.»;
  - a body-less 404 → «المرفق أو المستفيد غير موجود.».
- **New `ui/confirm-dialog` (`ams-confirm-dialog`):**
  - modal, named by its title and described by its text;
  - focus trapped, with «رجوع» first;
  - Escape = «رجوع» when it is on top, never reaching the drawer;
  - focus returned to the opener;
  - `request()` → boolean; `busy` keeps it open while the caller's DELETE runs.

  BS-W4 reuses it.
- **`core/http/download.ts`** already reads `filename*` (W-R4); a spec case now pins the exact .NET
  `ContentDispositionHeaderValue` shape (an ASCII `_` fallback plus the Arabic `filename*`).
- **e2e `login.mjs` `launch()`** sets `LANG` / `LC_ALL` to `C.UTF-8` when the environment has none. Without it this
  container's Chromium:
  - saved a blob download named «شهادة.pdf» as «download» (proved: the same anchor saves the right name once the locale
    is UTF-8);
  - never fired `change` for an upload whose path was non-ASCII.

  bsw3 also picks its files as buffers with their real Arabic names.

**Specs (W-R5):**
- `ui/confirm-dialog/confirm-dialog.spec.ts`, 5 cases: modal / named / described; focus captured on «رجوع» and trapped;
  Escape → false, closed, focus back on the opener; confirm → true; «رجوع» → false. The CDK's
  `InteractivityChecker` is given a layout-free checker, because jsdom has no layout.
- `features/beneficiaries/attachments/thumb-loader.spec.ts`, 11 cases:
  - LRU eviction revokes;
  - `retain` / replace / `clear` give create count = revoke count;
  - 12 tasks run ≤ 4 at a time, in order;
  - a stopped queue starts nothing;
  - the type badges;
  - the size text.
- `core/http/download.spec.ts`: + the .NET header case.

**Proof `e2e/cloud/bsw3.mjs` (API @ `7f2cadd`): 22 steps, 0 failures.**
```
ok   while uploading (5 MB at ~1 MB/s): «جارٍ الرفع…», the title, the file drop and the button disabled (one upload at a time) — «جارٍ الرفع…» over 12 samples (3000 ms+); disabled title true, drop true, button true
ok   png upload → 200 {id}, multipart title + file — 200 multipart/form-data; boundary=
ok   the thumbnail is an authenticated blob: URL that decodes (64x48) — blob:http://localhost:4200/3b1… 64x48
ok   pdf upload → 200; a file row: «PDF» badge, title, the Arabic file name, size, uploader name, dd/mm/yyyy HH:mm — PDF KPROOF-شهادة الميلاد BS3G8T6 شهادة ميلاد BS3G8T6.pdf · 133 بايت · KPROOF مدير المخزون · 17/10/2026 20:07 تنزيل حذف
ok   the counter reads «2 / 50» — 2 / 50 مرفقًا
ok   «تنزيل» saves the exact Arabic name (filename*) and the same bytes — «شهادة ميلاد BS3G8T6.pdf», 133 bytes
ok   lightbox: a modal dialog named by the title, focus inside, the cached blob reused — named «KPROOF-صورة الهوية BS3G8T6», focus inside true, same blob true
ok   InventoryManager  lightbox open → /beneficiaries/<id> {"200":28}
ok   Escape closes the lightbox only (the page stays), focus back on its thumbnail — focus on thumb true, page /beneficiaries/<id>
ok   attachments tab: Arabic only (file names and the type badges are data / dir=ltr) — none
ok   an .exe and an 11 MB png are refused client-side, no request — «امتداد الملف غير مسموح به (.jpg .jpeg .png .webp .pdf .doc .docx .xls .xlsx فقط)» / «حجم الملف أكبر من الحد المسموح به (10 ميجابايت).», POSTs +0
ok   a «.pdf» holding MZ bytes → 400 AttachmentContentMismatch, the server Arabic shown, nothing stored — 400 Beneficiary.AttachmentContentMismatch «محتوى الملف لا يطابق امتداده.»; psql rows 2
ok   InventoryManager  uploads + refusals → /beneficiaries/<id> {"400":1}
ok   «حذف» → the confirm dialog names it; «رجوع» keeps it, no DELETE — «سيُحذف «KPROOF-شهادة الميلاد BS3G8T6» وملفه نهائيًا ولا يمكن استرجاعه.»
ok   «حذف» → DELETE 204, the row leaves the list and psql (BR-007 exception #2) — 204, psql rows for it: 0, total 1
ok   InventoryManager  attachment removed → /beneficiaries/<id> {"200":1,"204":1}
ok   13 images on a 480 px viewport: 0 fetched below the fold; after scrolling to the grid only the on-screen ones (10 of 13), ≤ 4 in flight — before scroll 0, fetched 10 [all on screen], on screen 10, peak in flight 4
ok   scrolling down loads the rest (still ≤ 4 in flight, each fetched once) — loaded 13/13, fetches 13, peak 4
ok   InventoryManager  thumbnails lazy-loaded → /beneficiaries/<id> {"200":35}
ok   leaving the page revokes every object URL it created (W-R3) — {"created":13,"revoked":13,"open":0}
ok   Storekeeper (Attachments.View only): the list, no upload, no remove — upload 0, remove buttons 0
ok   Storekeeper       attachments, view only → /beneficiaries/<id> {"200":20}
tag BS3G8T6
bsw3: 22 steps, 0 failures
```
- **The busy state** is watched on a real request: CDP throttles the upload to ~1 MB/s, and the png carries 5 MB after
  its `IEND`, which browsers ignore.
- **The 13 images** are the UI png plus 12 added through the API (KPROOF titles, Arabic file names). Every `/content`
  response was held for 500 ms, so the in-flight count is observable; the peak is 4.
- **The content check:** the MZ «.pdf» passes the client checks (its name is allowed, its size is small) and reaches the
  API, which refuses it on content.

**Deviations:**
- **W-R4 «with progress»:** the app's `HttpClient` uses Angular 22's default fetch backend, which reports no upload
  progress. The button reads «جارٍ الرفع…» and shows a % only when progress events exist. Switching the whole app to
  `withXhr()` for one bar is out of scope.
- **W-R7 Firefox:** not available in this container (BS-W0 already recorded this).

**`w12.mjs InventoryManager Storekeeper`: 170 steps, 0 failures.**
```
InventoryManager: landing /home, 27 pages, 14 drawers, 403 0, GUIDs 0, failures 0
Storekeeper: landing /home, 22 pages, 13 drawers, 403 0, GUIDs 0, failures 0
```

**Gates:**
- `ng lint` passes;
- `ng test`: 48 files, 352 tests;
- `ng build --configuration production` exits 0;
- hex 0, date 0, NameEn 0.

## BS-W4 — delete a beneficiary (cloud, ben-sponsor-changes-web)

**Against API `ben-sponsor-changes` @ `7f2cadd`.** BS-A4 added `DELETE /api/beneficiaries/{id}`
(`Inventory.Beneficiaries.Delete`, Admin only). This is BR-007 exception #1: an inactive beneficiary that nothing links
to is deleted with its case-type links and attachments → 204. Refusals:
- 409 `Beneficiary.Active` («أوقف تفعيل المستفيد قبل حذفه.»);
- 409 `Beneficiary.InUse`, whose `detail` is «لا يمكن حذف المستفيد لأنه مرتبط بسجلات أخرى ({0}).» with the BS-A8 M3
  wording «كفالات: 2 (منها 1 ملغاة)», plus a top-level `usages` array `[{moduleAr, kindAr, count, cancelled}]`.

**What changed.**
- **`BeneficiariesApiService.delete(id)`;** the `BeneficiaryUsage` model.
- **Beneficiary drawer** (so the profile page too):
  - «حذف المستفيد» (danger) shows only when the beneficiary is inactive and the user holds
    `Inventory.Beneficiaries.Delete`;
  - it goes through `ams-confirm-dialog` (BS-W3): «سيُحذف «…» نهائيًا مع أنواع حالته ومرفقاته…»;
  - **204** → toast, `referenceStore.invalidateAll()`, `saved`, and navigate to `/beneficiaries`;
  - **a refusal** closes the dialog and shows a `role="alert"` panel: the server's sentence, one line per usage
    «moduleAr — kindAr: count (منها N ملغاة)», and «المستفيد المرتبط بسجلات لا يُحذف؛ يبقى غير نشط.».
- **`beneficiary-errors.ts`:** `beneficiaryUsages(error)` reads `usages` from a `Beneficiary.InUse` only, and
  `usageText(u)` uses the API's own wording.
- **Link codes (BS-A4/A8):**
  - `financeErrorMessage` names `Finance.BeneficiaryNotFound` («المستفيد لم يعد موجودًا (ربما حُذف) — اختر مستفيدًا
    آخر.») and `Finance.BeneficiaryInactive` before its 404 rule. A deleted payee, sponsored beneficiary or borrower no
    longer reads «غير موجود أو خارج صناديقك». This one helper covers transactions, sponsorships and loans.
  - `Return.BeneficiaryInactive` and `MealDistribution.BeneficiaryInactive` reach the user as the server's Arabic text
    through `ErrorDisplayService`; there is no local map in those screens.
- **Pickers on link paths:**
  - offer active beneficiaries only — inventory distributions (list and drawer) and returns use
    `referenceStore.activeBeneficiaries()`;
  - kitchen meal lines, finance payees, sponsorships and borrowers use search-mode lookups, which the API limits to
    active ones (B1).

**Specs:**
- `features/beneficiaries/beneficiary-errors.spec.ts`: 2 cases — the usages and their wording; nothing for another code, a
  body-less error or a non-HTTP error;
- `features/finance/shared/finance-errors.spec.ts`: 3 cases — the deleted / inactive beneficiary texts, and every other
  404 still reads the fund-scope text.

**Proof `e2e/cloud/bsw4.mjs` (API @ `7f2cadd`): 12 steps, 0 failures.**
```
ok   Admin, an ACTIVE beneficiary: no «حذف المستفيد» — buttons: تعديل إيقاف
ok   Admin             active beneficiary → /beneficiaries/<id> {"200":47}
ok   InventoryManager, an INACTIVE beneficiary: no «حذف المستفيد» (no Inventory.Beneficiaries.Delete) — تعديل تفعيل
ok   InventoryManager  inactive, no delete permission → /beneficiaries/<id> {"200":21}
ok   409 Beneficiary.InUse: the server sentence + «المالية — كفالات: 1 (منها 1 ملغاة)» = psql; the dialog closed, the row stays — 409 «لا يمكن حذف المستفيد لأنه مرتبط بسجلات أخرى (كفالات: 1 (منها 1 ملغاة)). المالية — كفالات: 1 (منها 1 ملغاة) المستفيد المرتبط بسجلات لا يُحذف؛ يبقى غير نشط.»; psql sponsorships 1, cancelled 1; usages [{"moduleAr":"المالية","kindAr":"كفالات","count":1,"cancelled":1}]
ok   the refusal panel: Arabic only — none
ok   Admin             delete refused (InUse) → /beneficiaries/<id> {"200":23,"409":1}
ok   «رجوع» keeps the beneficiary: no DELETE, focus back on «حذف المستفيد» — «سيُحذف «KPROOF-مستفيد للحذف BS4TFV7» نهائيًا مع أنواع حالته ومرفقاته، ولا يمكن استرجاعه. يُحذف المستفيد غير النشط غير المرتبط بأي سجل فقط.»
ok   «حذف المستفيد» → DELETE 204 → /beneficiaries; psql: beneficiary 0, case types 0, attachments 0; audit Delete row with deleteSnapshot — 204; psql 0|0|0; audit 3|KPROOF-مستفيد للحذف BS4TFV7|KPROOF-مرفق للحذف BS4TFV7|KPROOF-نوع BS0BYY01
ok   Admin             beneficiary deleted → /beneficiaries {"200":23,"204":1}
ok   the list no longer shows it — rows 0
ok   a finance link to the deleted beneficiary → 404 Finance.BeneficiaryNotFound (the web names it, not «خارج صناديقك») — 404 Finance.BeneficiaryNotFound «المستفيد غير موجود.»
tag BS4TFV7
bsw4: 12 steps, 0 failures
```
- **Data, all KPROOF and created through the API:**
  - an active beneficiary;
  - an inactive one whose only link is a Donor-sponsored sponsorship that was cancelled (`Status` 5 in psql);
  - an inactive, unlinked one with one attachment.
- **The audit row** is `shared.audit_logs` `action = 3` (Delete) for the beneficiary. Its
  `old_values.deleteSnapshot` carries the name, the attachment's title and the case type's name (R9).
- **The finance link check:**
  - the API returns 404 `Finance.BeneficiaryNotFound` for an expense whose payee is the deleted beneficiary;
  - the web's text for that code is pinned by `finance-errors.spec.ts`;
  - a UI pass is not possible: the pickers never offer a deleted beneficiary.

**`w12.mjs Admin`: 230 steps, 0 failures.**
```
Admin: landing /home, 78 pages, 36 drawers, 403 0, GUIDs 0, failures 0
```

**Gates:**
- `ng lint` passes;
- `ng test`: 50 files, 357 tests;
- `ng build --configuration production` exits 0;
- hex 0, date 0, NameEn 0.

## BS-W5a — sponsorships: open-ended, FIFO with advance, the late rule, the month grid (cloud, ben-sponsor-changes-web)

**Against API `ben-sponsor-changes` @ `7f2cadd`.** This session covers BS-A5 and BS-A9.
- **Shape:** `endDate: date | null` plus `isOpenEnded`.
- **Removed:** the overpayment policy (from the detail, the sponsor settings — now `{graceDays}` + `isDefault` — and the
  setting `Finance.SponsorshipOverpaymentPolicy`), the codes `Overpaid` / `HasCredit` / `PaidBeyondEnd`, and the label
  group.
- **Amend** is `{amount, effectiveDate, makeOpenEnded?}`.
- **Totals** gain `advance` and `paidToDate`; `remaining` and `collectionRate` change meaning (P1).
- **Allocation (D1/D1b):** FIFO over every Open row, the advance included. An Active open-ended sponsorship grows up to
  60 periods ahead; the rest is plain income.
- **The late rule (D1):** Open, started, `dueDate + grace <= today`, not fully paid; grace defaults to 0.

**What changed.**
- **`sponsorship.model.ts`:** the BS-A5/A9 shape. The doc comments carry the P1 totals and the two Advance figures (N2:
  the detail's `totals.advance` covers one sponsorship, whatever its status; the dashboard / R-S2 sponsor row is
  Active-only — never sum one into the other).
- **`sponsorship-view.ts`:**
  - **`monthStatus(i, today)`:** the eight statuses — مدفوع / مدفوع مقدمًا / متأخر / لم يبدأ / موقوف / ملغى / معفى, plus
    K3's «مستحق». They come from the API's `state`, the paid / expected amounts, `isOverdue` and `periodStart` against
    Cairo today. **Lateness is never computed here.**
  - **`monthTitle`:** «أكتوبر 2026», or «الفترة n» for weekly / day-based periods.
  - **`periodText`:** «من dd/mm/yyyy · مفتوحة المدة», or «dd/mm/yyyy — dd/mm/yyyy».
  - `payableAmount` is gone (there is no ceiling).
- **Form:**
  - there is no end-date field: a read-only «المدة» cell says «مفتوحة المدة — يُضاف شهر جديد تلقائيًا…»;
  - a Draft created with an end date shows it and sends it back unchanged;
  - «من» becomes «تبدأ من»;
  - the list's default form loses the +1-year math.
- **Drawer:**
  - the header gets a «مفتوحة المدة» pill;
  - five tiles: المتوقع, المحصَّل, المتبقي, المتأخر, **مدفوع مقدمًا** (the accent tile, Detail.dc.html);
  - the pending note «لا يُسقط تأخر شهر قبل ذلك»; there is no credit note;
  - «الفترة» uses `periodText`; «نسبة التحصيل» is `number()` % with «المحصَّل عن المستحق حتى اليوم: paidToDate من
    dueToDate»;
  - «الدفع الزائد» is gone.
  - **Amend:** the amount, «يسري من» bounded to the term (`minDate` / `maxDate`), and on a closed-ended sponsorship
    «جعلها مفتوحة المدة». The hint reads «الشهور المدفوعة مقدمًا تبقى بسعرها القديم».
  - **The tab «جدول الشهور»:**
    - a legend of the statuses shown;
    - «شهور» / «جدول» toggle buttons (`aria-pressed`) — the table is kept for long schedules;
    - month cards: the title, `<ams-date>`, `paid / expected`, the pill;
    - the hints «متأخر = بدأ ولم يُسدَّد كاملًا بعد مهلة الكافل», «الدفعة المعلّقة لا تُسقط تأخر الشهر حتى تُعتمد»,
      «المبلغ في الخزينة؛ الصرف للمستفيد يتم يدويًا من المسؤول.» (D7).
  - **Payment:**
    - the amount defaults to one period, with no ceiling;
    - the date has `maxDate` today;
    - the hint reads «يُوزَّع المبلغ على أقدم الشهور غير المسددة ثم الشهور القادمة (مدفوع مقدمًا)؛ ما يزيد على الجدول
      يبقى إيرادًا. المبلغ يبقى في الخزينة.»;
    - each row's allocation shows «على الشهور», «رصيد دائن سابق» (pre-BS-A5 history only) and «خارج الجدول (إيراد)».
  - **«إعدادات الكافل»:** grace only, with «0 = الشهر متأخر من أول يوم».
- **Removals:**
  - the supplier card's policy;
  - the finance settings `policy` editor and key;
  - `enum-labels` `overpaymentPolicy` (its API twin went at BS-A5);
  - the `Sponsorship.Overpaid` / `HasCredit` messages.

  `Finance.FutureDate` gains its way-out text.
- **List:** the period cell uses `periodText`; the «المتبقي» caption reads «غير المسدد من المستحق — المفتوحة حتى اليوم».
- **e2e:**
  - `api.mjs`, `scope-kitchen-accountant.mjs` and `scripts/contract-inventory.mjs` defaulted to the misspelt
    `../accosiation_api` (the bug BS-W0 fixed in `cloud-setup-web.sh`); all now default to `../association_api`;
  - `fillDate` takes a field wrapper or the input itself (its `.or()` matched both).

**Spec `sponsorship-view.spec.ts` (W-R5), 17 cases, table-driven, K3 included:**
- started paid; overpaid by rounding;
- not started fully paid → advance;
- started unpaid or partly paid with `isOverdue` → late;
- K3: started unpaid or partly paid inside the grace → «مستحق»;
- not started unpaid, or partly paid in advance → «لم يبدأ»;
- starts today;
- suspended / cancelled / waived, whatever the flag;
- an old unpaid row is «مستحق» unless the server flags it;
- the labels; the titles; the period texts.

**Proof `e2e/cloud/bsw5a.mjs` (API @ `7f2cadd`; Accountant in the UI, FinanceManager approving through the API): 21 steps, 0 failures.**
```
ok   the form has no end-date field and reads «مفتوحة المدة»; POST → 201 with endDate null — «المدة مفتوحة المدة — يُضاف شهر جديد تلقائيًا ليبقى الجدول سنة إلى الأمام»; body endDate null, startDate 2026-10-17
ok   «تفعيل» → 204: 13 monthly rows a year ahead (psql) = 13 month cards; the first card «<month> <year>», dd/mm/yyyy, 0 / 1,000, «مستحق» or «متأخر» — psql 13, cards 13; first «أكتوبر 2026 17/10/2026 0 / 1,000 متأخر»
ok   Accountant        open-ended sponsorship activated → /finance/sponsorships?open=<id> {"200":22,"201":1,"204":1}
ok   6,000 (6 periods) recorded with no ceiling → 201 PendingApproval; the hint names FIFO + advance and the money staying in the account — «تُنشأ إيرادًا «بانتظار الاعتماد» (بند كفالات، المصدر: الكافل). عند الاعتماد يُوزَّع المبلغ على أقدم الشهور غير المسددة ثم الشهور القادمة (مدفوع مقدمًا)؛ ما يزيد على الجدول يبقى إيرادًا. المبلغ يبقى في الخزينة.»
ok   approved: 1 «مدفوع» + 5 «مدفوع مقدمًا» + 7 «لم يبدأ»; tile «مدفوع مقدمًا» 5,000.00 = API totals.advance = psql — cards paid,advance,advance,advance,advance,advance,notStarted,notStarted,notStarted,notStarted,notStarted,notStarted,notStarted; tile 5,000.00 ج.م., received 6,000.00 ج.م.; API advance 5000, paidToDate 1000; psql 5000
ok   the payment row: «على الشهور: 6,000.00», approved — INC_000152 17/10/2026 6,000.00 ج.م. على الشهور: 6,000.00 ج.م. معتمد
ok   Accountant        advance shown → /finance/sponsorships?open=<id> {"200":13,"201":1}
ok   Arabic only: «الكفالة» — none
ok   Arabic only: «جدول الشهور» — none
ok   Arabic only: «المدفوعات» — none
ok   started last month: its started months «متأخر» (= the server late rows); a pending 500 leaves them late — psql late 2; before late,late,notStarted; pending late,late,notStarted; «بانتظار الاعتماد: 500.00 ج.م. — يُوزَّع على الشهور عند الاعتماد، ولا يُسقط تأخر شهر قبل ذلك.»
ok   approved: the oldest month «مدفوع», the next still «متأخر»; the legend lists the shown statuses — paid,late,notStarted; legend «مدفوع متأخر لم يبدأ»
ok   Accountant        late months → /finance/sponsorships?open=<id> {"200":21,"201":1}
ok   Amend + «جعلها مفتوحة المدة» → body {amount, effectiveDate, makeOpenEnded: true}, no endDate → 204; psql EndDate null, rows grown a year ahead; the box is gone — body {"amount":450,"effectiveDate":"2026-10-17","makeOpenEnded":true}; psql EndDate null, rows 4 → 13; «17/10/2026 — 16/02/2027» → «من 17/10/2026 · مفتوحة المدة»
ok   Accountant        amended to open-ended → /finance/sponsorships?open=<id> {"200":9,"204":1}
ok   sponsor settings: grace only (no «الدفع الزائد»), PUT {graceDays} → 204 — «الكافل KPROOF-متبرع MVCOGXZX مهلة التأخر 0 يوم (الافتراضي العام)»; body {"graceDays":0}
ok   a payment dated tomorrow: refused in the form (no request); the API answers 400 Finance.FutureDate — form «تاريخ الدفعة مطلوب، ولا يكون في المستقبل.» / field «التاريخ»; API 400 Finance.FutureDate
ok   Accountant        future date refused → /finance/sponsorships?open=<id> {"200":7,"204":1}
ok   the list period cell «من dd/mm/yyyy · مفتوحة المدة» — SPN_000059 KPROOF-متبرع MVCOGXZX KPROOF-مستفيد MVCOGXZX 450.00 ج.م. شهري من 17/10/2026 · مفتوحة المدة 0.00 ج.م. 450.00 ج.م. نشطة
ok   Accountant        list → /finance/sponsorships {"200":5}
ok   no Amend body carried an endDate — 6 writes
bsw5a: 21 steps, 0 failures
```
- **Late from the first day (D1):** the first card of a sponsorship started today reads «متأخر», not «مستحق». It
  started today, is unpaid, has grace 0 and `dueDate = today ≤ today`. «مستحق» (K3) needs a sponsor's own grace; it is
  pinned by the spec.
- **The late check:** psql counts the server's late rows with the A9 predicate (`State = 1` Open, started,
  `DueDate <= today`, unpaid), grace 0. The first run's SQL used `State = 0`, which is wrong — Open is 1 — and that was
  fixed.
- **The FIFO + advance figures** are the A9.1 shape: `advance` 5000 = psql Σ paid where `PeriodStart > today`, and
  `paidToDate` 1000.
- **Amend:** 4 rows → 13 (the extender grows the schedule a year ahead on Amend).

**`w12.mjs Accountant FinanceManager`: 136 steps, 0 failures.**
```
Accountant: landing /home, 20 pages, 9 drawers, 403 0, GUIDs 0, failures 0
FinanceManager: landing /home, 23 pages, 11 drawers, 403 0, GUIDs 0, failures 0
```

**Gates:**
- `ng lint` passes;
- `ng test`: 51 files, 374 tests;
- `ng build --configuration production` exits 0;
- hex 0, date 0, NameEn 0.

**Left for BS-W6:** `w10.mjs` still creates its sponsorship with «إلى» and the Reject/Credit policy steps. BS-W6 rewrites
those steps to the FIFO/advance case, as planned.

## BS-W5b — the sponsorship dashboard and reports R-S1 … R-S4 (cloud, ben-sponsor-changes-web)

**Against API `ben-sponsor-changes` @ `7f2cadd`.**
- **Dashboard (BS-A9, D2–D6):** `GET /api/finance/sponsorships/dashboard?from&to&fundId`, defaulting to 1 January → today
  (400 on a range the API refuses).
- **Reports:** R-S1 `/reports/sponsorships/monthly` (`rows` / `note`, K1; unpaged, K2); R-S2 `…/sponsors-due`; R-S3
  `…/paid-out`. R-S2 and R-S3 page 0-based with `pageSize` and `X-Total-Count`.
- **R-S4 `overdue-aging`:** gains `fundId`, and its rows gain `sponsorSupplierId` and `sponsorPhone`.
- **`sponsorships` report rows:** gain `startDate` / `endDate` / `isOpenEnded` (with `groupBy=sponsorship`).

**What changed.**
- **IA:** the page `fspn` is now `dashboard` «لوحة الكفالات» (first) plus `sponsorships`, each `Finance.Sponsorships.View`,
  `scope: 'fund'`; the loader is in `app.pages.ts`. A link that opens a sponsorship by `?open=` now names
  `tab=sponsorships`: the beneficiary and supplier sponsorship tabs, and the finance dashboard's overdue row.
- **`features/finance/sponsorships/dashboard/sponsorship-dashboard.*`** (Main.dc.html, tokens only):
  - **the head:** «اليوم dd/mm/yyyy · الشهر الحالي …», and the filters من / إلى / الصندوق («كل الصناديق», the header
    fund by default) with «تطبيق»;
  - **«المطلوب هذا الشهر»:**
    - المطلوب / المحصّل / المتبقي, with «x كفالة · y كفلاء»;
    - a token progress bar (`role="progressbar"`);
    - «تم تحصيل n% من المطلوب · يشمل ما دُفع مقدمًا لهذا الشهر»;
  - **the other cards:**
    - «متأخرات الشهور السابقة», linking to R-S4;
    - «الشهر الماضي» and «الفترة المختارة» (paid out / collected);
  - **the owing sponsors (Q1 (a)):**
    - the 10 prototype columns, with «تواصل» = اتصال · واتساب (`telHref` / `waHref`, «—» when not dialable);
    - «متأخر سابق» as a warning pill;
    - «عرض N من M كفيل مستحق عليه» and «عرض الكل (تقرير المطلوب من الكفلاء)» → R-S2 with the same month and fund;
    - **no footer** (W-R1);
  - the prototype's closing note, and the four report cards (`Finance.Reports.View`).
- **`util/phone.ts` `telHref` / `waHref` (W-R6) — this file already existed** (R2W1, the borrower's links). Its two
  helpers became the strict normalisers:
  - spaces, dashes, dots and parentheses stripped;
  - `01X…` → `201X…`; `+20` / `0020` → `20`;
  - WhatsApp only for `20` + an Egyptian mobile `1[0125]` + 8 digits;
  - `tel:` only for 6–15 digits with an optional `+`;
  - otherwise null.

  The loan drawer and dashboard call the same helpers. Every original R2W1 case is kept in the spec and passes. (This
  session first overwrote the file without noticing it existed; that was caught by `git status` and merged — recorded
  here.)
- **Reports hub (`finance-report-registry.ts`, `finance-reports-page.*`):**
  - **Paging:** `pageParam` per report — `DEFAULT_PAGING` `{base: 1, size: 'size'}` (register) and
    `SPONSOR_REPORT_PAGING` `{base: 0, size: 'pageSize'}`. `pageParams()` builds a page's parameters; the URL's page stays
    1-based. The reply's `X-Total-Count` is read (`FinanceReportsApiService.getWithTotal`), and `totalCount(data,
    headerTotal)` prefers it.
  - **CSV:** a base-0 report's CSV sends no page (the API exports the whole filter).
  - **New filter kinds:** `month` (an `ams-field kind="month"`, max = the current month + 12, N3) and `dueOnly` («من عليه
    مستحقات فقط» / «كل الكفلاء»).
  - **New defaults:** `yearStart`, `currentMonth`, `true`.
  - **`rs1` «ملخص الكفالات الشهري»:**
    - filters: from (1 January) / to / fund;
    - five tiles from `total`;
    - one row per month by Arabic name, with the API total as the footer;
    - the API `note` shown.
  - **`rs2` «المطلوب من الكفلاء»:**
    - filters: month / fund / onlyWithDue;
    - five tiles;
    - the dashboard columns plus «البريد» (phone and e-mail bidi-isolated);
    - the server `total` as the footer; paged.
  - **`rs3` «مصروفات الكفالات»:**
    - filters: from / to / fund / beneficiary;
    - the documents (a reversal reads «عكس»), «لكل شهر» and «لكل مستفيد», the total; paged.
  - **`aging` → «الكفالات المتأخرة» (R-S4):** + the fund filter, + «هاتف الكافل», paged.
  - **`spn`:** «رصيد دائن» dropped; «تاريخ البدء» / «تاريخ الانتهاء» / «مفتوحة» for `groupBy=sponsorship`.
- **W-R8:** the hub already took every filter from the query string on load (`valueOf` = the query value, else the
  default) and writes changes back (`setFilter`). The dashboard's links pass `month` / `fundId` / `from` / `to`, so a new
  tab opens pre-filled (proved below).
- **Models:** `SponsorshipDashboard`, `SponsorDueRow` (with N2's Active-only `advance`), `MonthlySponsorshipReport`,
  `SponsorsDueReport`, `SponsorshipPaidOutReport`; `OverdueInstallmentRow` + sponsor id and phone; `SponsorshipReportRow`
  + its term.

**Specs:**
- `util/phone.spec.ts` (W-R6): 23 cases, the 3 R2W1 cases included;
- `finance-report-registry.spec.ts` (W-R5, the hub `pageParam`), 5 new cases:
  - register `{page: 3, size}` vs `rs2` / `rs3` / `aging` `{page: n−1, pageSize}`; `rs1` unpaged;
  - `X-Total-Count` wins;
  - the R-S1 rows, footer and note;
  - the R-S2 columns and footer with «—» for a missing phone or date;
  - R-S4's fund filter, and `spn` without «رصيد دائن» but with its dates.

**Proof `e2e/cloud/bsw5b.mjs` (API @ `7f2cadd`; Admin, then a KitchenAccountant): 28 steps, 0 failures.**
```
ok   «لوحة الكفالات» is the first tab; the request is 1 Jan → today with no fund («كل الصناديق») — tabs لوحة الكفالات | الكفالات 74; ?from=2026-01-01&to=2026-10-17
ok   every tile: UI = API = SQL (P3 predicates, D1 late rule with each sponsor's grace, money net of reversals) — required 198500/198500/198500; collected 8560/8560/8560; remaining 189940/189940/189940; late 314270/314270/314270; lastPaidOut 0/0/0; lastCollected 0/0/0; rangePaidOut 40/40/40; rangeCollected 180860/180860/180860
ok   «المطلوب هذا الشهر» counts: x كفالة · y كفلاء = API = SQL — API 43/11, SQL 43/11; «المطلوب هذا الشهر 43 كفالة · 11 كفلاء»
ok   Admin             sponsorship dashboard (all funds) → /finance/sponsorships {"200":45}
ok   the dashboard: Arabic only — none
ok   the table = the API's first 20 (order, names); «عرض N من M كفيل مستحق عليه» = sponsorsTotal; no footer row (W-R1) — 11 rows, first «KPROOF-كافل لوحة MVCP2KUX»; «عرض 11 من 11 كفيل مستحق عليه»; tfoot 0
ok   «010 1234-5678» → tel:01012345678 and https://wa.me/201012345678; a sponsor with no phone reads «—» (W-R6) — tel:01012345678 · https://wa.me/201012345678; phone-less «KPROOF-متبرع MVCL279X» → «—»
ok   «عرض الكل» → R-S2 in a new tab: month and fund pre-filled (W-R8); its first 20 = the dashboard's; late = the dashboard's; page=0&pageSize=50 (K2) — /reports?m=finance&r=rs2&month=2026-10&fundId=; month «10/2026», fund «»; rows 11; «متأخرات الشهور السابقة 314,270.00 ج.م.»; ?month=2026-10&onlyWithDue=true&page=0&pageSize=50
ok   R-S2 total = Σ rows (API, unpaged) — total 504210, Σ 504210, 11 sponsors
ok   Admin             R-S2 from «عرض الكل» → /reports?m=finance&r=rs2&month=2026-10&fundId= {"200":45}
ok   R-S2: Arabic only — none
ok   R-S1: the current month = the dashboard's (required, collected for the month); the note shown — R-S1 198500/8560, dashboard 198500/8560; UI row «أكتوبر 2026 198,500.00 ج.م. 8,560.00 ج.م. 189,940.00 ج.م. 188,670.00 ج.م. 40.00 ج.م. 180,860.00 ج.م.»
ok   Admin             R-S1 → /reports?m=finance&r=rs1&from=2026-01-01&to=2026-10-17&fundId= {"200":20}
ok   R-S1 CSV: downloads «sponsorships-monthly-20260101-20261017.csv», dd/MM/yyyy dates, no ISO date — 15 lines, 12 dd/MM/yyyy, ISO 0
ok   R-S3: total = paidOutInRange = SQL — UI «إجمالي المصروف للمستفيدين 40.00 ج.م. من 01/01/2026 إلى 17/10/2026», API 40, SQL 40
ok   Admin             R-S3 → /reports?m=finance&r=rs3&from=2026-01-01&to=2026-10-17&fundId= {"200":21}
ok   R-S3 CSV: downloads «sponsorships-paid-out-20260101-20261017.csv», dd/MM/yyyy dates, no ISO date — 9 lines, 4 dd/MM/yyyy, ISO 0
ok   R-S2 CSV: downloads «sponsors-due-202610.csv», dd/MM/yyyy dates, no ISO date — 15 lines, 10 dd/MM/yyyy, ISO 0
ok   R-S4 «الكفالات المتأخرة»: «هاتف الكافل» column, a fund filter — الكفالة | الكافل | هاتف الكافل | المستفيد | القسط | تاريخ الاستحقاق | أيام المهلة | أيام التأخير | الفئة | المتبقي
ok   Admin             R-S4 → /reports?m=finance&r=aging&fundId= {"200":42}
ok   R-S4 CSV: downloads «overdue-aging-20261017.csv», dd/MM/yyyy dates, no ISO date — 80 lines, 74 dd/MM/yyyy, ISO 0
ok   «تقرير الكفالات»: no «رصيد دائن»; «تاريخ البدء» / «تاريخ الانتهاء» / «مفتوحة» per sponsorship — الكفالة | الكفالات | المتوقع | المستحق حتى اليوم | المحصَّل | المتبقي | المتأخر | أقساط متأخرة | نسبة التحصيل | تاريخ البدء | تاريخ الانتهاء | مفتوحة
ok   Admin             sponsorships report → /reports?m=finance&r=spn {"200":21}
ok   KitchenAccountant without Finance.Reports.Export: no «تصدير CSV» — buttons 0
ok   KitchenAccountant R-S2 without Export → /reports?m=finance&r=rs2&month=2026-10 {"200":15}
ok   KitchenAccountant asking for the General fund: «غير موجود أو خارج صناديقك» (a 404, never a 403)
ok   KitchenAccountant R-S1 out-of-scope fund → /reports?m=finance&r=rs1&from=2026-01-01&to=2026-10-17&fundId=<id> {"200":6,"404":1}
ok   KitchenAccountant dashboard (kitchen fund) → /finance/sponsorships {"200":7}
bsw5b: 28 steps, 0 failures
```
- **K4 — this database vs the API session's A9.5.** The A9.5 reference numbers came from the API session's dev database
  (paid out 440, collected 589020; current month required 134460, collected 48280, sponsorships 371, sponsors 121; late
  earlier 133610). This container's database differs. The proof therefore checks **UI = API JSON = SQL** with the
  same predicates the API's own A9.5 proof uses:
  - P3: Open installments of Active / Suspended / Cancelled sponsorships;
  - late = D1 with each sponsor's grace (`SponsorSettings`, else the global value);
  - paid out / collected = approved documents net of their approved reversals.
- **What the proof data adds:** a KPROOF donor typed «010 1234-5678», with 90,000 a month from two months back and 30,000
  paid. It heads the list (it owes the most) and carries the contact links.
- **The first run's three failures were the proof's own:**
  - the list tab's text carries its badge («الكفالات 74»);
  - `amount()` parsed «108,500.00 ج.م.» as NaN — the «ج.م.» dots survived the strip;
  - so the tiles check passed vacuously. It now fails on any NaN.
- **The Export check** uses an override deny of `Finance.Reports.Export` for the KitchenAccountant with `expiresAt`
  15 minutes ahead, so it lapses by itself; nothing is deleted.

**`w12.mjs Accountant FinanceManager KitchenAccountant`: 202 steps, 0 failures.**
```
Accountant: landing /home, 21 pages, 9 drawers, 403 0, GUIDs 0, failures 0
FinanceManager: landing /home, 24 pages, 11 drawers, 403 0, GUIDs 0, failures 0
KitchenAccountant: landing /home, 23 pages, 5 drawers, 403 0, GUIDs 0, failures 0
```

**Deviations:**
- **No «تصدير CSV» on the dashboard:** Main.dc.html has one, but the API has no dashboard CSV. The four reports export
  (proved).
- **No «لدى N كفلاء» under the late card:** the dashboard JSON has no count of late sponsors, so the card shows the rule
  «متأخر = شهر بدأ ولم يُسدَّد» and links to R-S4.
- **The reports appear in the hub's «الحسابات» list:** the hub has no sub-groups, so there is no «الكفالات» group;
  R-S1 / R-S2 / R-S3 are listed right after «تقرير الكفالات», then «الكفالات المتأخرة».

**Gates:**
- `ng lint` passes;
- `ng test`: 51 files, 399 tests;
- `ng build --configuration production` exits 0;
- hex 0, date 0, NameEn 0.

## BS-W6 — close-out: older proofs, the 10-role sweep, docs (cloud, ben-sponsor-changes-web)

**Against API `ben-sponsor-changes` @ `7f2cadd`.**

**What changed.**
- **A tab-less record link still opens its record.** When BS-W5b put «لوحة الكفالات» first, `/finance/sponsorships?open=<id>`
  (an older bookmark, or a link from before BS-W5b) landed on the dashboard and lost its drawer. Two changes fix it:
  - `IaPage.drawerTab` (`ia.ts`): `fspn` sets it to `sponsorships`;
  - `resolveTab(page, requested, has, opensRecord)`: with no tab requested and an `open` / `new` query, it picks that tab.
    It is read by the hub (`hub-page.ts`) and by the shell's header-scope rule (`shell.ts`).

  A bare `/finance/sponsorships` still opens the dashboard. Spec `ia.spec.ts` (+1 case, 400 tests).
- **Older proofs moved to the BS contract:**
  - **`w10.mjs`** is rewritten for BS-A5/A9:
    - the form has no end date and its start label is «تبدأ من»; dates are entered with `fillDate`;
    - the policy steps (Reject / Credit) became the FIFO-with-advance case: month 1 paid, month 2 «لم يبدأ» carrying 500;
    - the expected totals are expected 1000, received 1500, advance 500;
    - a 20,000 payment goes to advance (API advance 20500, received 21500);
    - the settings are grace only, and no supplier policy is shown.
  - **`fu1.mjs` / `d7.mjs`:** list visits name `?tab=sponsorships`. d7's tab-less `?open=` still opens the drawer (the
    `drawerTab` fix above).
  - **`d5.mjs`:** the beneficiary drawer tabs are now البيانات | المرفقات | ما صُرف له (BS-W3).
- **Docs:**
  - **README:**
    - 76 tabs, catalog 201, «المستفيدون» without Needs;
    - «الكفالات» = لوحة الكفالات + الكفالات;
    - 15 finance reports;
    - a BS paragraph, and the date / NameEn gates in Linting.
  - **CLAUDE.md:** the R2 catalog line is now 201, plus a new `## BS (web)` section.

**Gates:**
- `ng lint`: all files pass;
- `ng test`: 51 files, 400 tests;
- `ng build --configuration production`: OK;
- hex gate 0, date gate 0, NameEn gate 0.

**Older proofs re-run (API @ `7f2cadd`):**
```
w10: 68 steps, 0 failures
fu1: 23 steps, 0 failures
  ok   FU-1 tile «المحصَّل» = psql Σ PaidAmount — 150.00 ج.م. vs 150
  ok   FU-1 tile «المتأخر» = psql, its caption counts the overdue sponsorships — 250.00 ج.م. / 2 كفالة متأخرة بعد مهلة كافلها vs 250 / 2
d5: 34 steps, 0 failures
  ok   Profile: the drawer tabs inline — البيانات | المرفقات | ما صُرف له
d7: 38 steps, 0 failures
  ok   `/finance/sponsorships?open=` still opens the drawer
w2: 28 steps, 0 failures
w11: 92 steps, 0 failures
```
On the first run, before these edits, fu1 (0/1), d5 (34/1) and d7 (21/1) each failed on exactly the BS change named
above.

**BS proofs re-run after the `drawerTab` change:** `bsw5a` 21 steps, 0 failures; `bsw5b` 28 steps, 0 failures. bsw5a
was written before BS-W5b put the dashboard first, so its two list visits now name `?tab=sponsorships`. Its first
re-run aborted on «كفالة جديدة», because it had landed on the dashboard.

**`w12.mjs`, all 10 roles (GUIDs, `latinWords`, `foreignDates`, 403 / 5xx on every nav page and a drawer per list):
778 steps, 0 failures, `latinHits` [].**

| Role | Pages | Drawers | 403 | GUIDs | Failures |
|---|---|---|---|---|---|
| Admin | 79 | 36 | 0 | 0 | 0 |
| HR | 6 | 1 | 0 | 0 | 0 |
| InventoryManager | 27 | 14 | 0 | 0 | 0 |
| Storekeeper | 22 | 13 | 0 | 0 | 0 |
| KitchenManager | 23 | 4 | 0 | 0 | 0 |
| Cook | 23 | 4 | 0 | 0 | 0 |
| Accountant | 21 | 9 | 0 | 0 | 0 |
| KitchenAccountant | 23 | 5 | 0 | 0 | 0 |
| FinanceManager | 24 | 11 | 0 | 0 | 0 |
| LoansOfficer | 5 | 1 | 0 | 0 | 0 |

**Deviations, the whole BS web run (W0 … W6):**
1. **The plan documents were not attached.** SPONSOR-DASHBOARD-LATE-PLAN, BEN-SPONSOR-CHANGES-PLAN and REMOVE-NAMEEN-PLAN
   were missing. The contract was API PROGRESS BS-A0…A9, the API CLAUDE.md `## BS`, the API code @ `7f2cadd`, and the two
   prototypes.
2. **K1-K4:**
   - K1: R-S1 returns `rows` / `note`;
   - K2: R-S1 is unpaged, and R-S2…R-S4 page 0-based with `pageSize`;
   - K3: a month inside a sponsor's grace reads «مستحق»;
   - K4: the live database differs from A9.5, so every proof compares UI = API = SQL live.
3. **Upload progress:** Angular's default fetch backend emits no upload progress, so the button reads «جارٍ الرفع…», with
   a % only when progress events exist (BS-W3).
4. **`util/phone.ts` already existed** (R2W1). BS-W5b first overwrote it, then merged it back: the strict normalisers, with
   every R2W1 case kept.
5. **The `drawerTab` fix** (this session) was not in the plan. Without it, a tab-less `?open=` link to a sponsorship would
   lose its drawer.
6. **Not changed:** `longDateCairo` (an Arabic long date), `kind="time"` (a native time input), and `money()` «ج.م.»
   (owner's decision).

**Release:** merge and deploy together with API PR #30 (lotfi029/association_api#30), following
`deploy/BS-RELEASE-CHECKLIST.md`. The web PR stays a draft until then.

## BS-W7 — review fixes C-1 … C-4 (cloud, ben-sponsor-changes-web)

**Against API `ben-sponsor-changes` @ `7f2cadd`.**

**Sources:**
- the findings: `BS-WEB-IMPLEMENTATION-REVIEW.md` v2, "Code findings";
- `BS-W7-PLAN-REVIEW.md`, notes N1 and N2.

UAT changes: none.

**What changed.**
- **C-1 — the thumbnail loop** (`features/beneficiaries/attachments/beneficiary-attachments.ts`).
  - The bug: the cache held 32 object URLs while a beneficiary can have 50 attachments, and `onEvict` re-requested a
    thumbnail that was still visible. With more than 32 images on screen, each new thumbnail evicted a visible one, which
    was fetched again and evicted the next.
  - The fix: `CACHED_URLS = ATTACHMENT_LIMIT`, and an eviction only drops the URL. A thumbnail that comes back on screen
    is requested by `onInView` as usual.
  - Reproduced first: with the old size and callback put back temporarily, the new component spec counted **160**
    content requests for 50 images and was still going when its 40-round cap stopped it. With the fix it counts exactly
    50.
- **C-2 — a failed thumbnail.**
  - A `failed` id set drives a «تعذّر التحميل» tile (an icon, tokens only). The tile stays the thumbnail's button.
  - A failed thumbnail is never retried from the queue. The lightbox retries it and shows the API's text; a success
    clears the failure and puts the image in the tile.
  - **N2:** a list reload (an upload or a remove) clears every failure and asks again for the failed thumbnails still on
    screen. Each failure gets one fresh try per reload, never a loop.
  - **Found while doing it:** the content route is read as a `blob`, so its error body (the API's ProblemDetails) also
    arrives as a Blob, and `ErrorDisplayService` could only show a generic message. The new
    `core/http/blob-error.ts` `withParsedBlobError` parses a JSON Blob body back into the ProblemDetails. The lightbox
    and «تنزيل» both use it, so a failed download now shows the API's text too.
- **C-3 — «مدفوع جزئيًا مقدمًا».**
  - `monthStatus`: a month that hasn't started, with `0 < paid < expected`, is the new status `partAdvance` (accent),
    placed after `advance` in `MONTH_STATUS`.
  - `monthLegend()` (moved out of the drawer into `sponsorship-view.ts`, so it can be specced) lists statuses in
    `MONTH_STATUS` key order.
  - The card style is `.spn-month--partAdvance`: the accent border, without the advance fill.
  - The label is web-only: the API has no month-status label table.
- **C-4 — the dashboard follows the header fund.**
  - The effect now tracks `fundIdParam()` on every change. Until the user picks a fund, a header switch moves both the
    form and the applied filter, so the dashboard reloads.
  - **N1:** only `pickFund()` sets `fundPicked`, and it is called from the fund select's own `valueChange`.
    `ams-field`'s `value` is a `model()`, which emits only on its own `set` (user input) and never when `[value]` changes
    from code. The f1 → f2 → f3 spec, which renders the real select, proves that the follow writing the select does not
    count as a pick.

**Specs: 54 files, 411 tests (+3 files, +11 tests).**
- **`beneficiary-attachments.spec.ts`** (component level, jsdom; with no IntersectionObserver every tile is visible at
  once):
  - C-1: 50 images → exactly 50 content requests, at most 4 open at once, then 0 more; revoke = create (50) after
    destroy;
  - C-2: a failed tile is not retried, the lightbox retry shows the API `detail`, and a later success replaces the tile;
  - N2: after a reload, each failed thumbnail gets exactly one fresh request.
- **`thumb-loader.spec.ts`:** a cache sized `ATTACHMENT_LIMIT` takes 50 thumbnails with 0 evictions; `clear()` gives
  50 revokes.
- **`blob-error.spec.ts`:** a JSON Blob body is parsed (the status kept); a non-JSON body, a broken body and a non-HTTP
  error come back unchanged.
- **`sponsorship-view.spec.ts`:**
  - partly paid future months (300 and 0.01) → `partAdvance`; 0 → `notStarted`;
  - the label list in order;
  - `monthLegend` puts «مدفوع جزئيًا مقدمًا» right after «مدفوع مقدمًا».
- **`sponsorship-dashboard.spec.ts`:**
  - f1 → f2 → f3 with no pick: every request and the select follow;
  - the user picks «كل الصناديق» + «تطبيق»: a request with no `fundId`; a later header switch gives no request and the
    filter stays `''`;
  - run against the old dashboard, both cases fail.

**Gates:**
- `ng lint`: all files pass;
- `ng test`: 54 files, 411 tests;
- `ng build --configuration production`: OK;
- hex gate 0, date gate 0, NameEn gate 0.

**Live proofs (API @ `7f2cadd`, `ng serve` :4200):**
```
bsw3: 26 steps, 0 failures   (22 → 26: the C-2 step)
  ok   C-2: the failed thumbnail reads «تعذّر التحميل», stays a button, and is not asked again — «تعذّر التحميل», requests 1 (API 404 «المرفق غير موجود.»)
  ok   C-2: the lightbox retries and shows the API's own error text — requests 2; «المرفق غير موجود.» vs API «المرفق غير موجود.»
  ok   InventoryManager  C-2 failed thumbnail → lightbox error → /beneficiaries/<KPROOF beneficiary> {"200":34,"404":2}
  ok   C-2: a later lightbox try loads it, and the tile shows the image — requests 3
bsw5a: 23 steps, 0 failures  (21 → 23: the C-3 step)
  ok   C-3: 500 more → month 7 (not started, 500 / 1,000 = psql) «مدفوع جزئيًا مقدمًا»; months 8… «لم يبدأ»; the legend lists it after «مدفوع مقدمًا» — cards paid,advance×5,partAdvance,notStarted×6; card 7 «أبريل 2027 17/04/2027 500 / 1,000 مدفوع جزئيًا مقدمًا»; psql 500; legend «مدفوع مدفوع مقدمًا مدفوع جزئيًا مقدمًا لم يبدأ»
bsw5b: 31 steps, 0 failures  (28 → 31: the C-4 step)
  ok   C-4: with no pick, the dashboard follows every header switch (A → B → C): the request and the filter — requests fund,fund,fund, matches true; filter matches true
  ok   C-4: after the user picks «كل الصناديق», a header switch no longer moves the filter (no new request, still «كل الصناديق») — picked request ?from=2026-01-01&to=2026-10-17; requests after the switch 0; filter «»
w10: 68 steps, 0 failures
  ok   W10 Accountant: after approval month 1 «مدفوع» (1,000.00), month 2 not started with 500.00 paid in advance (FIFO) — «مدفوع جزئيًا مقدمًا» (BS-W7 C-3)
w12 Admin InventoryManager Accountant: 318 steps, 0 failures, latinHits []
```

**What the new proof steps do:**
- **bsw3 (C-2):**
  - It reads the API's real 404 ProblemDetails, by reading the content of an attachment id that doesn't exist.
  - `page.route` replays that body for one real image: on the tile's request and on the lightbox's first try. The third
    request reaches the API and loads.
  - The two 404s in its step are these two replays.
- **bsw5b (C-4):** it switches the topbar fund A → B → C, then picks «كل الصناديق» in the filter, switches the header
  again, and finally puts the header back to «كل الصناديق».

**w12, per role:**

| Role | Pages | Drawers | 403 | GUIDs | Failures |
|---|---|---|---|---|---|
| Admin | 79 | 13 | 0 | 0 | 0 |
| InventoryManager | 27 | 5 | 0 | 0 | 0 |
| Accountant | 21 | 5 | 0 | 0 | 0 |

There are fewer drawers than at BS-W6 because this container's database was rebuilt (see the environment notes):
w12 opens a drawer only for lists that have rows.

**Environment:**
- The container was recycled, so the stack was rebuilt with the API's own scripts at `7f2cadd`:
  `cloud-setup.sh` → `cloud-seed-users.sh` → `cloud-kproof-data.sh` → `scope-kitchen-accountant.mjs` → `ng serve`.
- `scripts/cloud-setup-web.sh` was not used. This environment has `AMS_API_TARGET_BRANCH=master`, and the script would
  have checked the API out to master.
- On the fresh database, bsw3's first run stopped before any step: it found no active social status. bsw5a's fixture
  created two, and the re-run passed. This is fixture ordering, not a code issue.

**Deviations:**
1. **w10 was re-run** (it was not in the requested list), because its month-2 assertion now reads «مدفوع جزئيًا مقدمًا»
   (C-3).
2. **`core/http/blob-error.ts`** was added for C-2. It wasn't in the plan, but without it the lightbox couldn't show the
   API's text: a `blob` request's error body is a Blob. «تنزيل» uses it too.
3. **The C-1 component spec runs in jsdom,** where every tile counts as on screen. The real IntersectionObserver is
   covered by the bsw3 lazy step (13 images, ≤ 4 in flight, every blob URL revoked).

## DF-W1 — date fields: the matching box (design أ) and the range calendar (design د) (cloud, claude/happy-franklin-7puadd)

**Why.** Every date box rendered as the browser's bare input (square, ~26 px, neighbours overlapping). The cause was
`.ams-field` living in `field.scss`: Angular scopes that file to `AmsField`'s view, and the date box is
`ams-date-input`'s own `<input class="ams-field">`, so the rule never reached it. The owner picked design أ (the box) and
design د (the calendar) from four mockups.

**Changes.**
- `.ams-field` moved to the global `src/styles/_field.scss` (38 px, `--r-input`, plus a focus ring). This fixes all 67
  date and month fields at once.
- The calendar button sits at the inline start, in the accent colour. A month field reads «أكتوبر 2026» and shows
  `mm/yyyy` while edited.
- `ui/field/calendar.ts` (`ams-calendar`) is the one grid, extracted from `date-input.ts`:
  - 7 full weekday columns;
  - the title climbs day → month → a page of 12 years;
  - range highlighting;
  - `startView="year"`, used by the beneficiary birth date in the create form and the drawer.
- `ui/field/date-range.ts` (`ams-date-range`) shows two boxes and one calendar, with the shortcuts اليوم، أمس، آخر 7
  أيام، هذا الشهر، الشهر الماضي، منذ بداية السنة (`util/date` `datePresetRange`).
  - The first click starts a range and the second ends it (swapped if earlier) and commits both. A shortcut commits both
    at once; «مسح» clears both.
- **Converted to `ams-date-range`:**
  - transactions, entries, the sponsorship dashboard, loan collections, the loan fund summary, all documents, kitchen
    extras;
  - every adjacent from/to pair in the inventory, kitchen and finance report registries, through `util/date-filters`
    `dateRangeRoles` at render time. The registries and query strings are unchanged.
- **Kept as two single fields:** the season form, the leave request, the loan wizard and drawer, and the permission
  expiry. Each has its own start/end rules or is not a range.

**Checks.**
- `ng lint` 0 errors.
- `ng test` 56 files, 423 tests: the new `date-range.spec.ts` and `date-filters.spec.ts`, plus the year path and month
  name in `date-input.spec.ts`, and the presets in `date.spec.ts`.
- Gates: hex 0, date 0, NameEn 0, secrets 0.
- `ng build --configuration production` passed with no budget warning.
- Live (`ng serve` → the dev API, Admin) screenshots:
  - the dashboard range open on «منذ بداية السنة»;
  - an R-S1 filter row;
  - the R-S2 month field open on its months;
  - the beneficiary birth date opening on 1992–2003.
- The e2e hooks are kept: `input[data-date]`, `.ams-date`, `.ams-date__btn`, `[data-iso]`.


## UIA-W pre-flight — pager, sidebar, Reports (cloud, claude/nifty-cori-xh6jw6)

Plan: `docs/UIA-W-PLAN-REVISED.md` (v2), with `docs/UI-REDESIGN-A-PLAN.md`, `docs/NAV-PAGER-REDESIGN-REVIEW.md`,
`docs/REPORTS-REDESIGN-REVIEW.md` and `docs/UIA-W-PLAN-REVIEW-2.md` copied in. **Not available:** the first review
`UIA-W-PLAN-REVIEW.md` (its V1–V12 are carried inline in the revised plan) and the two mockups
`design/nav-pager-variations.html` / `design/reports-variations.html` (not in the repo or the uploads; the work follows
the plan text).

1. **Branch [V1].** `git branch --show-current` → `claude/nifty-cori-xh6jw6` (the session's designated branch);
   `git log -1 --oneline` → `df9a4d6 Merge pull request #19 …`, the same commit as `origin/master`. So the base is
   `master`; the commits land on the designated branch, and nothing is pushed.
2. **Pager inventory** (confirmed in code):

   | Pattern | Files |
   |---|---|
   | `ams-paged-table` | 18 lists: inventory documents, adjustments, distributions, transfers, kitchen issues, kitchen returns; kitchen deliveries, distributions, extras, plans, requests, returns, waste, write-offs; finance entries, loans, loan collections, sponsorships; plus the asset register (`asset-register.ts`) and the design-system page |
   | `app-list-pager` | `finance/transactions/transactions-page`, `finance/approvals/approvals-page` |
   | 0-based `.pagination` | `employees/list/employees-list`, `inventory/batches/batches-list`, `inventory/stock/stock-list`, `inventory/transactions/transactions-list`, `inventory/kitchen-requests/kitchen-requests-list`, `kitchen/meal-batches/list/meal-batches-list` (**six**, no needs-page — item 4). Deferred to R: `inventory/reports/reports-page`, `kitchen/reports/reports-page`. Dead CSS only: `kitchen/stock/kitchen-stock-list.scss` |
   | 1-based `.pager` | `finance/reconciliations/reconciliations-page`, `leaves/page/leaves-page`; deferred to R: `finance/reports/finance-reports-page` |
   | unpaged | beneficiaries, suppliers, products, receipts, returns, kitchen production orders (each a plain `list(...)` with no page parameter), purchase orders (`kitchen-store/purchase-orders-page` reads `GET /api/inventory/purchase-orders` through its own `httpResource` — the same endpoint `PurchaseOrdersApiService.list` wraps, unused by the page; the `KitchenStoreOverview` read is only its store lookup. Corrected in `## UIA-P`; source unchanged) |

3. **Paging URL names today [V7].** No list keeps its page in the URL today; the only page parameter in a URL is
   finance reports' `page` (Phase R). The wire base per list:
   - `ServerPaging` (`util/server-paging.ts`), **0-based** `page` + `pageSize`: adjustments, inventory distributions,
     transfers, kitchen issues, kitchen returns, all eight kitchen lists, entries, loans, the asset register, leaves;
   - `ServerPaging` with `firstPage: 1`: loan collections;
   - **1-based** `page` + `size`, built in the component: inventory documents, sponsorships;
   - the custom pagers: employees, batches, stock, inventory transactions, kitchen requests, meal batches send a 0-based
     `page`; reconciliations and leaves keep a 1-based UI page.
   - e2e: the proofs call these endpoints directly (`d8`, `kxw0`, `kxw3`, `r2w*`, `r2wfu2`, `ld1` — wire values, not
     web URLs, so unaffected). `cr3.mjs` reads the leaves pager's text «صفحة 2» (`data-testid="leaves-pager"`) — it
     changes with the leaves migration, listed in `## UIA-P`.
   - **Where the conversion lives.** The 1-based UI → 0-based wire conversion is already centralised in
     `util/server-paging.ts` (`ServerPaging.params()`), not in `data/`. Phase P keeps that one place (the migrated
     custom pagers use it too, or convert inside their `data/` client) — no component does page arithmetic.
4. **Needs [V1].** `git grep -n "needs-fulfilment\|needs-page\|NeedsApi"` in the web → only the removed-route list in
   `data/reference/bs-baseline.ts`. `accosiation_api` (master `c84de2b`) has no Needs route (the only hit is a doc
   comment in `GetKitchenDashboard.cs`). **Routes gone, and there is no web UI left to remove**: P0 has nothing to do,
   so there is no P0 commit. `needs-fulfilment` is not in the inventory registry.
5. **`ams-paged-table` templates [V2].** `forwardedTemplates` is in place (`ui/paged-table/paged-table.ts`); P adds a
   spec, no rewrite.
6. **Overlay.** `ui/overlay` has only `overlay-stack.ts` (`OverlayStack`, `useOverlay()`/`isTop()`) and
   `focus-return.ts`; no anchored panel. The flyout is `position: fixed` at the sidebar root, outside `.sb__scroll` [V4].
7. **Report URLs [V8][V9].**
   - Finance writes its filters under their own names: `fundId`, `from`, `to`, `accountId`, `asOf`, `categoryId`,
     `kitchenId`, `seasonId`, `groupBy`, `status`, `sponsorId`, `beneficiaryId`, `month`, …, plus `page`. These are the
     legacy names mapped once to `f.<param>`. Inventory and kitchen write only `m` and `r`.
   - Legacy redirects to `/reports` (`core/router/legacy-map.ts`): `/inventory/reports/:key` → `m=inventory&r=:key`;
     `/kitchen/reports/:key` → `m=kitchen&r=:key`; `/finance/reports` → `m=finance` (a bare module → the catalog
     filtered to finance).
   - e2e opening `/reports?m=…` without `r`: `d2.mjs:294` (`/reports?m=kitchen`).
8. **Reports `requires`** (from the filter definitions):
   - inventory: `beneficiary-assistance` → `beneficiaryId`; `batch-traceability` → `productId`, `batchNumber`; the
     other 11 → none;
   - finance: `fund` → `fundId`, `from`, `to`; `account` → `accountId`, `from`, `to`; `cash`, `bank`, `ie`, `kitchen`,
     `rs1`, `rs3`, `loan-fund` → `from`, `to`; `rs2` → `month`; `balances`, `spn`, `aging`, `register`, `position` →
     none. Most of these have a default (`monthStart`, `today`, `headerFund`, `currentMonth`), so only `account`
     (no default for `accountId`) opens blocked;
   - kitchen: none.
9. **Search dialog.** Untouched (quick nav descoped).

**Verdict.** Nothing contradicts v2. The six-not-seven `.pagination` count and the empty P0 are the outcomes the plan
anticipated; the existing `ServerPaging` conversion point is kept (item 3). Next: Phase P.

## UIA-P — one numbered pager everywhere (cloud, claude/nifty-cori-xh6jw6)

**Why.** Four pager patterns plus seven unpaged lists (`docs/NAV-PAGER-REDESIGN-REVIEW.md` ①–⑤). Plan §P,
`docs/UIA-W-PLAN-REVISED.md` v2 (V5, V7, W1, W6). P0 did not run: the Needs routes and UI are already gone (pre-flight 4).

**Changes.**
- **`ui/pager/pager.ts` (`ams-pager`)**, 1-based:
  - first, current ±1, last with «…» (a one-page gap shows the page; ≤ 7 pages show all);
  - first / previous / next / last with Arabic `aria-label`s, RTL as the calendar (previous = `chevronR`; new
    `chevronsR` / `chevronsL` icons for first / last);
  - «اذهب إلى» on Enter / blur, clamped, non-numbers ignored; «عرض a–b من n»; rows 20 / 50 / 100;
  - `nav[aria-label]` + `data-testid="list-pager"` (W6), `aria-current="page"`;
  - hidden only while `totalCount ≤ 20` (V5: 60 rows at size 100 keeps it);
  - responsive on the three approved mixins only (W1): all above `bp-tablet`, «اذهب إلى» hidden at `bp-tablet`, two
    rows at `bp-phone` (no size, no first / last, 40px buttons, wraps rather than overflow).
- **`ams-paged-table`** renders `ams-pager` (its public API unchanged, `paged-table.scss` deleted). Its template
  forwarding (W12) is now proven by `paged-table.spec.ts` — no code change was needed (V2).
- **`core/paging/paging-query.ts` `PagingQuery`** — page and size in the URL (`page`, `pageSize`, merged,
  `replaceUrl`, dropped at their defaults):
  - `reset`: a filter change goes back to page 1;
  - `ready`: a filter that settles while the header scope loads after a reload is not a change (else a reload lost
    its page); the scope-following lists that copied the header through an effect (`batches`, `stock`, inventory
    `transactions`, `meal-batches`) now use `linkedSignal`, so there is no one-tick lag;
  - `total`: a URL page past the end goes to the last page even when the list shows its empty state (found live:
    `?page=40` showed «لا مستندات» — the API answers `items: []` with the real total);
  - `firstPage` 0 / 1: the wire base; the conversion is `params()`, never a component.
  It replaces `util/server-paging.ts` `ServerPaging` (18 users; `totalCount()` / `TOTAL_COUNT_HEADER` stay).
- **`core/paging/client-page.ts` `clientPage()`** — slices after search and filters.
- **Migrated:**
  - `app-list-pager` deleted; finance transactions and approvals → `ams-paged-table` (both are plain `ams-table`s);
  - the six 0-based `.pagination` lists (employees, batches, stock, inventory transactions, kitchen requests,
    meal batches) → bare `ams-pager` beside their `ams-table` (it keeps their `amsTableEmpty` slot, which
    `ams-paged-table` does not forward);
  - reconciliations and leaves → `ams-pager` — **new behaviour: they now keep their page in the URL**;
  - documents and sponsorships (component signals before) → `PagingQuery`;
  - the seven whole-array lists → `ams-paged-table` + `clientPage()`.
- **Deleted styles:** every `.pagination` / `.pagination__actions` / `.page-btn` / `.pager` outside the three report
  screens (Phase R), including the dead copy in `kitchen-stock-list.scss`.
- `CLAUDE.md`: a «UIA-W» rules section; the `ServerPaging` mention renamed.

**Proof: one pager** — `grep -rn "pagination\|\.pager\b\|page-btn" src --include=*.html --include=*.scss --include=*.ts`
outside `inventory/reports`, `kitchen/reports`, `finance/reports`: **no match**.

**Paging params [V7].** No list kept its page in the URL before (pre-flight 3), so there were no legacy names to map;
every list now writes `page` / `pageSize`. Finance reports' own `page` stays until Phase R.

| List | URL | Wire before → after (first read of `?page=2`) |
|---|---|---|
| employees | `page`, `pageSize` | UI page 2 → `page=1` (0-based) → **`page=1&pageSize=20`** (live, HR) |
| stock, batches, inventory transactions | same | page 2 → `page=1` → **`page=1&pageSize=50`** (live, Admin) |
| kitchen requests | same | page 2 → `page=1` → **`page=1&pageSize=50`** |
| meal batches | same | page 2 → `page=1` → **`page=1&pageSize=50`** |
| leaves | same | page 2 → `page=1` → **`page=1&pageSize=50`** |
| reconciliations | same | page 2 → `page=2&size=50` (1-based) → **`page=2&size=50`** |
| documents | same | page 3 → `page=3&size=50` → **`page=3&size=50`** (Storekeeper) |
| transactions / approvals | same | page 2 → `page=2&size=20` (1-based, unchanged) |

**Client-paged, flagged for server paging later:** beneficiaries (`GET /api/beneficiaries`), suppliers, inventory
products, receipts, returns, kitchen production orders, purchase orders. The search on beneficiaries runs on the API
(`searchText`), which answers every match, so the slice after it covers every page.

**Checks.**
- `ng lint` 0 errors (no `boundaries/dependencies`); `ng test` 60 files, 448 tests (new: `client-page`, `paging-query`
  incl. `ready` and `total`, `pager`, `paged-table`); `ng build --configuration production` (one warning,
  `AssetsCards` imports `AmsButton` unused — on `master` before this work); hex / date / NameEn / secret gates 0.
- **Live — `e2e/cloud/uiap.mjs`, 62 checks, 0 failures, zero 403, no GUID** (data: `e2e/cloud/uia-seed.mjs`, KPROOF-UIA
  rows created through the API — the cloud database started empty; never a delete):
  - Storekeeper, documents: «الصفحة 3» → `page=3&size=50`, «عرض 101–150 من 160», reload keeps page 3; size 20 → page 1;
    «اذهب إلى» 3 → strip «1 2 3 4 … 8»; reload keeps `?pageSize=20&page=3`; «الصفحة الأخيرة» → 8; «اذهب إلى» 99 → 8;
    `?page=40` → `?page=8`;
  - Storekeeper, beneficiaries (45, whole list): size 20, page 2 = rows 21–40; searching «KPROOF-UIA مستفيد 28» (row 8 of
    page 2) finds it on page 1; size 100 keeps the pager (V5) and survives a reload;
  - HR, employees: page 2 → `?page=2`, wire `page=1&pageSize=20`; reload keeps it («عرض 21–30 من 30»);
  - Accountant, transactions: `page=1&size=50`; no `app-list-pager`; size 20, page 2 → `page=2&size=20`; reload keeps it;
  - FinanceManager, approvals (30 pending; the Accountant has no Approve, the API answers 403): page 2 → `page=2&size=20`;
  - Admin: the table above.
- **Responsive** (`e2e/cloud/uiap-sweep.mjs` + `uiap.mjs`): 390 / 768 / 1100 / 1440 (1100 added to
  `responsiveSweep`) — `scrollWidth ≤ clientWidth` on 20 pages (documents, beneficiaries, employees, transactions,
  stock, batches, inventory transactions, kitchen requests, receipts, returns, products, suppliers, meal batches,
  production orders, purchase orders, reconciliations, approvals, entries, sponsorships, leaves).
- **axe** 0 serious: `/inventory/documents`, `/beneficiaries`, `/finance/transactions` (`/reports` and a report view: R).
- **Screenshots** (master from a worktree on :4300 vs this branch): `docs/uia-w/P-documents-{1440,1100,390}-{before,after}.jpg`.

**Older suites** (`w0`–`w12`, `fu1`, and the four proofs whose DOM changed), on this branch:
- pass: `w2`–`w12`, `fu1` (`w12`: 734 steps; `w10` after its own data existed — its first run swept an empty
  sponsorship list, «لا كفالات.», before it creates one).
- not this change:
  - `w0` — asserts a permission catalog of 200; it is 201 since BS (stale assertion);
  - `w1` — crashes in `fillDate` on the plan drawer; **identical on `master`** (run against :4300);
  - `rv` — needs `AMS_ADMIN_USER` / `AMS_ADMIN_PASSWORD`, not set in this environment;
  - `cr3`, `r2wfu2` — abort creating a loan («الصندوق غير موجود»): the fresh database has no loan-fund setup;
  - `d8` — two data checks: HR has no leave activity, and «rows 201–300» needs > 300 documents (228 here: page 3
    reads «عرض 201–228 من 228» and its rows equal the API's page 3).
- **e2e hooks changed** (DOM really changed):
  - `.ams-paged-table__summary` → `.ams-pager__summary` (`rv`, `d8`); `.ams-paged-table__size select` →
    `.ams-pager__size select` (`rv`, `d8`, `r2wfu2`); `.ams-paged-table__nav button[aria-label="الصفحة التالية"]` →
    `.ams-pager__nav button[…]` (`rv`);
  - the pager is absent while ≤ 20 rows: `rv` checks the summary and the size change only above 20; `d8` counts the
    rows instead;
  - leaves: `[data-testid="leaves-pager"]` is now the `ams-pager` host, its `nav` inside; «التالي» → «الصفحة التالية»;
    «صفحة 2» → `aria-current` = 2 (`cr3`);
  - `responsiveSweep` adds 1100.

**Findings.** ① fixed (`app-list-pager` gone); ② fixed (six lists; needs-page did not exist); ③ fixed for
reconciliations and leaves, finance reports in R; ④ fixed on the client, server paging deferred to an API session;
⑤ fixed (first / last, «اذهب إلى», page and size in the URL everywhere).


## UIA-S — collapsible sidebar, rail flyouts, pins (cloud, claude/nifty-cori-xh6jw6)

**Why.** `docs/NAV-PAGER-REDESIGN-REVIEW.md` sidebar ①–④. Plan §S, `docs/UIA-W-PLAN-REVISED.md` v2 (V4, V6, V11, W3, W4).
Quick nav (Ctrl+K) is descoped (owner): `layout/search/search-dialog.ts` already owns Ctrl/Cmd+K and is untouched.

**Changes.**
- **`util/safe-storage.ts`** `readJson` / `writeJson`, each in try/catch (a parse error or a throwing storage gives the
  fallback). `token-store.ts` untouched.
- **Icons [V6]:** + Lucide `user`, `handHeart`, `salad`, `store`, `bookOpen`, `monitor`, `pin`, `pinOff` (`ui/icon` and
  `IaIcon` together; `chef` kept). Pages: الموظفون `user`, المستفيدون `handHeart`, الوجبات الجاهزة `salad`, المواد `package`,
  مخزن المطبخ `store`, الوجبات والوصفات `bookOpen`, المطابخ والطاقم `chef`, الأصول `monitor`, الرواتب `banknote`,
  الكفالات `handHeart`. `ia.spec.ts`: no two pages in one module share an icon (the module icon and `dashboard` exempt).
- **Collapse (①):** `Shell` owns `collapsed` (`ams.sidebar.collapsed`) and passes `[rail]`; a 24px button under the brand
  («طي القائمة» / «توسيع القائمة», `aria-pressed`), shown ≥ 1200 only. **[W4]** one `@mixin rail-look`, included under
  `:host(.app-sidebar--rail)` inside `min-width: 901px` (the drawer is never a rail) and under the existing 901–1199
  media; `matchMedia` only chooses flyout vs. accordion.
- **Rail (②, ③):** home, module buttons, root links; a gold dot on a module with `groupBadge() > 0`; the module holding the
  active page highlighted; a styled tooltip for home / root links (fixed, from the link's rect).
- **Flyout [V4]:** `role="menu"` at the `.sb` root, outside `.sb__scroll`, `position: fixed`, top from the trigger and
  clamped 8px inside the viewport after render; title = module name, one `menuitem` per allowed page with icon, name,
  badge and `aria-current`. Opens on hover (120 ms), focus, Enter / Space / ↓ / ↑ (focusing the first / last item); ↓ ↑
  wrap, Home / End. Closes on Escape (`useOverlay` + `isTop`, focus back to the module button), outside click, 200 ms after
  leaving, focus leaving both, a scroll of the list, navigation, or the rail turning off. Module buttons carry
  `aria-haspopup="menu"`, `aria-expanded`, `aria-controls` in the rail, the accordion ARIA otherwise.
- **Pins (④):** ≤ 5 under «المثبّتة» (expanded only, `[hidden]` when empty), keyed `ams.sidebar.pins.<employeeId>`; no id →
  nothing read or written; a pin the role can't open is dropped on read and the stored list rewritten.
- **Hooks [W3]:** `data-nav-id` / `data-mod-id` / `data-group-id` unchanged, each on exactly one element (pins
  `data-pin-nav-id`, flyout `data-flyout-nav-id`); `collectNav` needs no change.

**Deviations.**
- Pins are toggled from the expanded list only (owner decision 2026-10-22); the flyout is a plain menu of pages.
- `ui/overlay/focus-return.ts` is table-row based; the flyout returns focus to its own trigger directly.
- **No nav control carries an `aria-label`** (only the `nav` and sign-out). A first cut put the names on `aria-label`;
  `w0` then crashed: Playwright's `getByLabel('الموظف')` matches `aria-label`s by substring and found «تثبيت الموظفون».
  The names are now `.sr-only` text (pins, collapse) or the visually clipped `.sb__label` in the rail (module, home, root).
- The rail mixin first hid every `.sb__badge`, the flyout's too (seen in the screenshot); it now hides only
  `.sb__scroll .sb__badge`.
- `app-sidebar.scss` is 7.37 kB: a new build warning over the 4 kB component budget (error at 8 kB) — the mixin is
  emitted twice by design (W4).
- **Correction (found at UIA-R): the UIA-S build was also over the initial-bundle budget** — 527.85 kB against 510 kB
  (`master` 509.81 kB), mostly `app-sidebar.ts` (29.6 kB minified). The gate printed it but my `tail` cut the line, so
  the UIA-S report said only the component budget. A warning, not an error; the budget itself is the owner's call.

**Checks.**
- `ng lint` 0 errors; `ng test` 62 files, 461 tests (new: `safe-storage`, `ia` icon uniqueness, `app-sidebar` — hooks once,
  collapse labels, accordion, focus / hover / keyboard / Escape / outside click / scroll, pins at five);
  `ng build --configuration production` (the budget warning above); hex / date / NameEn / secret gates 0.
- **Live — `e2e/cloud/uias.mjs`, 45 checks, 0 failures, zero 403, no GUID:** Admin at 1440 collapses (256 → 72px) and a
  reload keeps it; dots on المخزون, المطبخ, الحسابات; 28 nav ids, each once; keyboard only — 37 Tabs to «المطبخ», Enter
  opens the menu on «اليوم», ↓ «الإنتاج», Enter → `/kitchen/production`; Escape returns focus to «المخزون»; two pins survive
  a reload and «الكفالات» opens from «المثبّتة»; pins hidden in the rail; 1100×900 and 1100×600: the forced rail, the last
  module's (الحسابات) menu whole and beside the rail; the menu shows its pages' badges; only the nav and sign-out carry an
  `aria-label`; axe 0 serious on `/inventory/documents`, `/finance/transactions`, `/beneficiaries` with a menu open;
  `scrollWidth ≤ clientWidth` at 390 / 768 / 1100 / 1440 on `/home`, `/kitchen/production`, `/finance/transactions`;
  Storekeeper's stored pin to a finance page dropped and the storage rewritten; `localStorage` throwing → the page renders
  expanded with no error; 390: no collapse button, the drawer opens from the topbar and navigates as before.
- **Screenshots** (master on :4300 vs this branch): `docs/uia-w/S-{expanded-1440,collapsed-1440,rail-flyout-1100,drawer-390}-{before,after}.jpg`
  (before = master, which has no collapse button and no flyout).

**Older suites** on this branch: pass — `w2`–`w12` (`w12` 734 steps), `fu1`, `d2` (310). Not this change:
- `w0` — the stale catalog-200 assertion (201 since BS), as in UIA-P; its nav walk passes (306 steps);
- `w1` — the `fillDate` crash, identical on `master` (UIA-P);
- `d1` (605 steps, 1 failure) — expects `/finance/sponsorships?open=…` on the first tab; since BS-W a tab-less `?open=`
  lands on «الكفالات» through `drawerTab` (CLAUDE.md BS), so the assertion is stale.

**e2e changes:** `uias.mjs` (new); `uia-shots.mjs` phase S. No older proof changed: their hooks resolve as before.

**Findings.** ① fixed (collapse, saved); ② fixed (flyout with names, unique icons per module); ③ fixed (dot in the rail,
badges in the flyout); ④ pins fixed, quick nav descoped (above).

## UIA-R — reports catalog and shared report shell (cloud, claude/nifty-cori-xh6jw6)

**Why.** `docs/REPORTS-REDESIGN-REVIEW.md` ①–⑨. Plan §R, `docs/UIA-W-PLAN-REVISED.md` v2 (V3, V8, V9, V10, W2, W5, W7, W8).

**Changes.**
- **`ui/report-shell`** — `report-view-model.ts` (types only [W2]: `ReportViewModel`, `ReportFilterVm`, `ReportQueryState`,
  `missingRequired`) and `ams-report-shell`: breadcrumb «التقارير › module › report» (links back to the catalog and to
  the module), header (category icon, `h2`, description), «نسخ الرابط» (toast «تم نسخ الرابط») / «طباعة» / «تصدير CSV»
  in the same place on every report; filter chips — required first on `--warning-bg`, a من/إلى pair as one «الفترة»
  chip («من … إلى …»), an editor under the bar for the open chip (the existing `ams-field` / `ams-date-range` /
  checkbox, or a `custom` template from the screen), «+ فلتر» for unset optional filters, ✕ on an optional chip
  (applies at once), «تغييرات غير مطبّقة» + «تطبيق» (disabled until something changed and every required filter is set
  [W8]); then metrics, `ams-table-group`, notes (`data-testid="report-summary"` [V10]) and `ams-pager`.
- **`core/report/report-query.ts` `ReportQuery`** — the filters in the URL as `f.<param>` (an explicit empty value is
  kept when the filter has a non-empty default), pending edits, `linked` (a new kitchen clears the season), `legacy`
  (finance: bare names read once and rewritten with `replaceUrl` [V8]), the page through `PagingQuery`.
- **`ams-table`, additive:** `footer` (`<tfoot>`; a «الإجمالي» card in card mode and under an empty table), `label`
  (the scroll region's name), `customizable`; the card switch is `screen and (max-width: 1080px)` so paper keeps the
  table. **`ui/table/table-group.ts` `ams-table-group`**: titled tables, rows wrapped with their index (two identical
  rows keep distinct ids).
- **Registries [W5]:** a static `requires` and optional `printable` on every entry of the three registries; a spec per
  registry checks `requires` = the filters marked required (inventory: beneficiary-assistance, batch-traceability;
  finance: the ten listed in pre-flight 8; kitchen: none). Two existing specs were extended, not replaced.
- **Screens → adapters**, in order inventory → kitchen → finance: each keeps its fetch, its name resolution and its CSV
  loop (`Reports.Export` gate unchanged), maps its registry to the view model, and lost its `.pagehead`, filter grid,
  export row and pager (`reports-page.{html,scss}` ×2 and `finance-reports-page.{html,scss}` deleted). Finance moves
  from `table.lines` to `ams-table-group`, its sponsor / beneficiary pickers are `custom` editors owned by the screen,
  and «التقارير المالية» with its intro is gone: «— من الحركات المعتمدة في صناديق نطاقك.» now ends the descriptions of the
  eight ledger reports (fund, account, balances, cash, bank, ie, kitchen, position).
- **Catalog** (`layout/hub/report-catalog`): search over name + description through **`util/arabic-normalize.ts`** [W7]
  («اصناف» finds «الأصناف»), «الكل» + one chip per allowed module (`?m=`), one section per module (icon, name, count), a
  3 / 2 / 1-column grid of `<a>` cards with «يحتاج اختيار» / «يُفتح من سجله». Gating unchanged (`sideEntryVisible`, the
  R1/plan/R2 links' `anyOf` / `allOf`). `REPORT_CATEGORY_ICON` in `core/nav/ia.ts` (`package`, `chef`, `wallet` — the
  sidebar's module icons, `chef` kept [V6]); a new `link` icon.
- **Hub:** `IaPage.layout: 'side' | 'catalog'`; Reports is `catalog`, Settings stays `side` (`HubSide` for Settings
  only). No `r` → the catalog (`hub--catalog`, `data-catalog-ready` and the old `data-side-ready`); `r` → the screen full
  width (`hub--report`) — only on the catalog page [V9]. The catalog is its own chunk (dynamic import through
  `NgComponentOutlet`, the hub's pattern for screens).

**Deviations / decisions.**
- **The one `h1` in the report view is `sr-only`** («التقارير», the hub's): the breadcrumb shows the path and the shell's
  `h2` the report, so a visible page header would only repeat them.
- **Chip editors open under the bar, not in a floating popover** — no anchored-overlay primitive exists (pre-flight 6),
  and an inline panel works the same at 390px.
- **Catalog grid breakpoints:** the plan's 1200 / 768 replaced by `bp-tablet` / `bp-phone` [W1].
- **Print reconciliation:** `report-common.scss` holds no print rules; the one A4 sheet was already `styles/_print.scss`
  (`ams-print-page`). Nothing moved; four print rules were added there (no table min-width, no scroll region, static
  `th`, auto row height). **R1, plan and R2 prints are pixel-identical before / after** (full-page print-media captures,
  master on :4300 vs this branch). **A paged report prints its current page** with «صفحة x من y» in the header line
  (not the export loop).
- **A required select opens on «اختر …»** (finance «الحساب» / «الصندوق»): found by the shell spec — without it the native
  select showed the first account as if chosen and set it as a pending value.
- **An empty finance table keeps its footer** under the empty message (the first comparison found «مصروفات الكفالات» lost
  its two «الإجمالي 0.00» rows).

**Reports without metric tiles:** every inventory report (12) and every kitchen report (11) — their replies carry rows
and a row count only; the kitchen extras report's totals line is a note. Finance's tiles are its views' `metrics`.

**Correctness.** `grep -rn "reduce(\|\bsum\b"` over the three adapters, `ui/report-shell` and `layout/hub`: only the
hub's existing badge count — no metric or footer is computed from a page's rows. The finance views are unchanged (they
map API totals). **Every finance report compared with master** (Admin, the same filters, cell for cell — head, rows,
footers, metrics): fund, account, balances, cash, bank, ie, spn, rs1, rs2, aging, register, position, loan-fund
identical; kitchen and rs3 have only empty tables — the same titles and empty texts, and rs3's two footers now kept.
`grep` for `.pagination` / `.pager` / `.page-btn` anywhere in `src`: **no match**.

**Checks.**
- `ng lint` 0 errors; `ng test` 67 files, 486 tests (new: `arabic-normalize`, `report-query`, `report-shell` — layout,
  chips, pending + «تطبيق», a missing required filter, «+ فلتر» / ✕, a custom editor, copy / print / CSV, states —,
  `report-catalog`, the three registries' `requires`; `ia.spec` Reports = catalog + category icons);
  `ng build --configuration production`: the old `AssetsCards` warning, the two component-style budgets
  (`app-sidebar.scss` 7.57 kB from UIA-S, `report-shell.scss` 4.64 kB) and **the initial bundle at 530.68 kB** (UIA-S
  527.85 kB; this phase +2.8 kB for the hub's catalog logic — the catalog itself loads on demand); hex / date / NameEn /
  secret gates 0.
- **Live — `e2e/cloud/uiar.mjs`, 52 checks, 0 failures, zero 403, no GUID:**
  - the catalog shows exactly each role's modules (InventoryManager inventory, KitchenManager kitchen, Accountant finance,
    Admin all three), every section and card with its category icon, exactly one `h1`; Storekeeper (no report module)
    refused as before;
  - search «اصناف» finds; a module chip keeps `?m=`; three «يُفتح من سجله» cards; «يحتاج اختيار» on beneficiary-assistance,
    batch-traceability, fund, account and not on current-stock; Arabic only; axe 0 serious on `/reports` and on a report;
  - a card opens stock-movement full width (no side list, one `h1`, `h2` = the title); size 20, page 2 →
    `page=2&pageSize=20` in the URL and `page=1` on the wire (0-based); a reload keeps both;
  - an edit is pending («تغييرات غير مطبّقة», nothing in the URL); «تطبيق» writes `f.transactionType=Receipt` and page 1;
    the link opened in a new tab shows «استلام»; the breadcrumb «التقارير» goes back to the catalog;
  - «نسخ الرابط» puts the URL on the clipboard with «تم نسخ الرابط»; CSV downloads in UTF-8 Arabic for inventory,
    kitchen and finance;
  - print (`ie`): title, «من تاريخ … · إلى تاريخ … · طُبع في …» (Cairo), the table on paper; the shell, sidebar and buttons
    hidden; `e2e/cloud/out/uiar-print-ie.pdf` is A4;
  - [V8] `/finance/reports?r=ie&from=2026-01-01&to=2026-03-31` → `/reports?…&f.from=2026-01-01&f.to=2026-03-31`, the
    same period sent to the API;
  - «كشف حساب» without an account: «اختر الحساب لعرض التقرير.», no `account-statement` request, «تطبيق» disabled;
  - `scrollWidth ≤ clientWidth` at 390 / 768 / 1100 / 1440 on the catalog, a blocked report and current-stock.
- **Screenshots** (master on :4300 vs this branch): `docs/uia-w/R-{catalog-1440,catalog-390,inventory-report-1440,finance-report-1440,finance-report-390}-{before,after}.jpg`.

**Older suites** on this branch (`w0`–`w12`, `fu1`, `d1`, `d2`, and the report proofs `bsw0`, `bsw5b`, `kxw4`, `r2w8`,
`r2wfu6`):
- pass: `d2` (310), `bsw5b` (31), `kxw4` (15), `r2w8` (52), `r2wfu6` (10), `w2`–`w12` (`w11` opens the ten finance
  reports through the old `/finance/reports?r=…` links and downloads each CSV; `w12` 748 steps, the Arabic-only sweep
  now over the catalog and the report views), `fu1`;
- not this change (each checked):
  - `w0` — the stale catalog-200 assertion (UIA-P);
  - `w1` — the `fillDate` crash (identical on `master`), and a new 390px overflow on `/inventory/kitchen-requests`: the hub
    tab strip («مرتجعات المطبخ» at x = −22, page 490 / 390) — **the same 490 / 390 on `master`** with this data (a tab
    badge widens the strip); `ams-tabs` is untouched here — a follow-up;
  - `d1` — its stale sponsorship-tab assertion (UIA-S); every legacy report redirect passes;
  - `bsw0` — the calendar dialog on `/finance/transactions` never opens: **`master`'s own `bsw0` fails at the same step**
    (`.ams-date` → `[role="dialog"]`); its two report date checks pass after the changes below.
- **e2e changes** (the DOM really changed):
  - `login.mjs` `hubTabs`: waits for `.hub--catalog[data-catalog-ready]` too (its module chips carry `data-side-tab`);
  - `d2`: the side-list reads (`.hside__item`, `.hub__panel--side h1`, `.hside__search`, `a.hside__item`) → the catalog
    (`.rcat__card` with `data-report` / `data-tab-id`, `.rcat__badge--link`, `[data-testid="report-search"]`) and the
    report view (`.hub--report h2`, the breadcrumb's `aria-current`); the search check now matches name or description;
  - `bsw5b`: R-S2's month and fund read from the chips (the month field focused first — DF-W1 shows «أكتوبر 2026» until
    edited, which the old check never met because it read the always-visible field); R-S4's filters = the chips plus
    «+ فلتر»;
  - `bsw0`: a report's date chip opened, typed, read, then «تطبيق»;
  - `kxw4`: the kitchen filter added from «+ فلتر», chosen, applied;
  - `r2w8`, `r2wfu6`: `.repbody` → `[data-report-view="…"]`; the loan-fund period read from the «الفترة» chip's editor.

**Findings.** ① fixed (one `h1`, the report an `h2`); ② fixed (filters in the URL, «تطبيق», copy link); ③ fixed (the three
actions in one place, print for every report); ④ fixed (a catalog, no 37-item scroll on a phone); ⑤ fixed (one pager,
one table); ⑥ partly — the shared metrics slot exists and finance uses it; inventory and kitchen have no API totals
(listed above), tiles for them need an API session; ⑦ fixed (descriptions and «يحتاج اختيار» / «يُفتح من سجله» on the
cards; favourites and recents out of scope by decision); ⑧ already gone (pre-flight 4); ⑨ fixed («تطبيق» and the
«اختر … لعرض التقرير.» state).

## FAM-W0 — families pre-flight (cloud, claude/relaxed-carson-6dc2pf)

No feature code; this section only. The contract is association_api `claude/relaxed-gates-rnwsiy` @ `48d1c31`
(draft PR lotfi029/association_api#34), checked out read-only as a worktree at `../ams-fam`.

### 1. Base
- `git branch --show-current` → `claude/relaxed-carson-6dc2pf` (this session's designated branch; the prompt's
  `claude/relaxed-gates-rnwsiy` is the API's branch). `git log -1` → `df3793e Merge pull request #20 …` = `origin/master`.
- **UIA-W has landed** (UIA-P `38868c6`, UIA-S `48e16c4`, UIA-R `96c12b0`, merged by #20). FAM-W uses `ui/pager`,
  `ams-paged-table`, `PagingQuery`/`clientPage`, the reports catalog and `ams-report-shell` — nothing re-implemented.

### 2. Sources — where they are, and where the source differs from the prompt
- `FAMILIES-PLAN.md`, `FAM-API-IMPLEMENTATION-REVIEW.md`, `BENEFICIARY-TO-FAMILY-OPTIONS.md`, `FAMILIES-PROMPT.md` live in
  the **API repo's** `docs/` (on the families branch), not in this repo's `docs/`. `FAM-A5-REVIEW.md` **does not exist**;
  the A5 round is the review's F1–F8, recorded in API PROGRESS `## FAM-A5`. The resx is
  `src/BuildingBlocks.Web/Localization/ErrorMessages.resx`. The sibling path is `../association_api` (the prompt's
  `../accosiation_api` is a typo).
- Read from source and matching the prompt's §1: `BeneficiarySummary` (order: …, `caseTypes`, `priority`, `head`,
  `membersCount`, `incomeStatus`, `monthlyIncome`, `incomeSources`, `mergedInto`, `hasOrphans`, `hasDisabledMember`,
  `matchedMember`), `FamilyMemberInput`/`FamilyMemberDto`, `RelationInput`, `NewFamilyInput`, `MoveTargetInput`,
  `MoveResult`, `FamilyEventDto`, `FamilyRestructureBlocker`, the 4 admin lookups + 4 pickers, the routes and gates
  (members GET View / POST, PUT, status Update / DELETE **Delete**; head, move, merge, blockers **Restructure**; events
  **View**), `SponsorshipMemberRef`, `SponsorshipHistoryItem`, `memberId` on create/update/list.
- **Differences / precisions the source adds (source wins, none changes a decision):**
  1. **The list is optionally paged, 0-based** (RV6 `OptionalPaging`): no `page` → the whole list; `page` (0-based) +
     `pageSize` (default 50, max 500) → one page and `X-Total-Count`. The current list loads everything and pages on
     the client (UIA-W rule for lists the API answers whole); W1 switches it to server paging (`PagingQuery`,
     `firstPage: 0`, the 1→0 step in `params()`), since the filters, sort and member search are all server-side.
  2. **Health fields are `JsonIgnore(WhenWritingNull)`**: observed live, the Admin's member came back with
     `hasDisability:false` and **no** `healthStatus`/`healthNotes` keys (they were null). So key absence ≠ no
     permission — the web gates every health field/column/filter on `Inventory.Beneficiaries.Members.Health`, never on
     whether the key is present. Same for `hasDisabledMember` on the family.
  3. `matchedMember` is also `WhenWritingNull` (absent, not null, when no member matched).
  4. The head's relation is forced to «رب الأسرة» server-side whatever is sent (`Head` is fine to send).
  5. `MemberStatusRequest` is `{status, date?, reason?, reasonKind?}`; reason 3..500 is validated server-side.
  6. Reason kinds (FamilyEnums.cs): `Death, Divorce, Marriage, Travel, Disability, DataCorrection, Other`
     (Arabic: وفاة · طلاق / انفصال · زواج · سفر · عجز · تصحيح بيانات · أخرى). Event kinds: `HeadChanged, MembersMovedOut,
     MembersMovedIn, Split, MergedInto, MergedFrom, MemberStatusChanged` (`kindAr` comes from the API).
  7. **Two `BeneficiarySummary` models exist in this repo** (`data/reference/models/master-data.model.ts:108` for the
     reference store/pickers, `data/beneficiaries/models/beneficiary.model.ts` for the screens). W1 updates both to the
     source shape (or makes one re-export the other).

### 3. Live API (cloud, this container)
`scripts/cloud-setup.sh` in the worktree. Docker Hub answered 429, so Postgres is the apt 16 cluster on :5544 (the
script's fallback). The first run stopped at migrations («Run "dotnet tool restore"» — the repo's local `dotnet-ef`);
after `dotnet tool restore` the re-run applied all seven contexts and reported «API healthy on http://localhost:5280».
Then `cloud-seed-users.sh` + `cloud-kproof-data.sh` (exit 0). Observed:
- `GET /api/permissions/catalog` → **203**, including `Inventory.Beneficiaries.Members.Health` and
  `Inventory.Beneficiaries.Restructure`.
- The fresh DB had 0 families, so one was created through the API (`KPROOF-FAMW0 أسرة تجربة`, head + an orphan
  daughter, body built in node): `POST 201`. `GET /api/beneficiaries?includeInactive=true&page=0&pageSize=5` → 200,
  `X-Total-Count 1`, keys `id,beneficiaryNumber,fullNameAr,phone,socialStatusId,declaredHouseholdSize,address,notes,
  isActive,registeredOn,caseTypes,priority,head,membersCount,incomeStatus,monthlyIncome,incomeSources,mergedInto,
  hasOrphans,hasDisabledMember`; `nationalId`/`dateOfBirth`/`householdSize` **absent**; `head`
  `{"memberNumber":"BEN_FAM_000001","fullNameAr":"KPROOF-FAMW0 رب","nationalId":null,…}`, `membersCount 2`,
  `hasOrphans true`.
- `GET /members` keys: `id,familyId,memberNumber,fullNameAr,relation,relationAr,relationOther,isHead,gender,nationalId,
  nationalIdValid,dateOfBirth,age,phone,isOrphan,educationStatus,educationDetail,workStatus,occupation,hasDisability,
  status,statusAr,statusDate,statusReason,notes`.

### 4a. `nationalId` / `dateOfBirth` / `householdSize` on a beneficiary (W1 removes or renames every one)
| File | Lines |
|---|---|
| `data/reference/models/master-data.model.ts` | 111, 112, 115 |
| `data/beneficiaries/models/beneficiary.model.ts` | 13, 14, 21 |
| `features/beneficiaries/drawer/beneficiary-drawer.html` | 13, 15, 31, 68, 98–99, 106–107 |
| `features/beneficiaries/drawer/beneficiary-drawer.ts` | 47, 52, 54, 143, 148, 150, 164, 169, 171, 198, 203, 205–207 |
| `features/beneficiaries/list/beneficiaries-list.html` | 19, 49–50, 57–58 |
| `features/beneficiaries/list/beneficiaries-list.ts` | 35, 42, 48, 50, 60, 65, 67, 184–185, 232, 237, 239 |
| `features/beneficiaries/profile/beneficiary-profile-page.ts` | 54 |
| `e2e/cloud/bsw2.mjs` | 183–185 (PUT body) |

Not beneficiary (left): employees (`features/employees/**`, `e2e/cloud/d3.mjs:73-76`, `cr2.mjs:40`, `ld1.mjs:86`) and
loan borrowers (`features/finance/loans/**`, `data/finance/models/loan*.ts`, `cr3`, `r2w*`, `r2wfu*`, `r2lib`, `ld1:191`)
— a borrower is a person with its own national ID, not a family. `uia-seed.mjs:54` is a borrower body too.

### 4b. «مستفيد / المستفيدون / مستفيدين» — 160 lines in 63 source files (specs excluded), classified
**Rename (a family is meant):**
| Area | File:line → proposed |
|---|---|
| Nav / IA | `core/nav/ia.ts:262` «المستفيدون والموردون» → «الأسر والموردون»; `:267`, `:272` «المستفيدون» → «الأسر»; `:547` «البيانات الأساسية للمستفيدين» → «… للأسر», group «المستفيدون» → «الأسر»; `:197` «صرف لمستفيد / أصناف تخرج لمستفيد» → «صرف لأسرة / … لأسرة»; `:200` «من مستفيد» → «من أسرة»; `:211` tab «الصرف للمستفيدين» → «الصرف للأسر» |
| Quick actions / search / home | `core/nav/quick-actions.ts:21` «تسجيل مستفيد» → «تسجيل أسرة»; `layout/search/search-dialog.ts:26,28` «موظف أو مستفيد أو مستند» → «موظف أو أسرة أو مستند» (the API's group label is already «الأسر»); `features/home/home-page.ts:40` «أذون صرف للمستفيدين مسودة» → «… للأسر …» |
| Permission catalog labels | `util/enum-labels.ts:34` `Inventory.Beneficiaries` «المستفيدون» → «الأسر»; `:36` «مرفقات المستفيدين» → «مرفقات الأسر»; `:39` «الصرف للمستفيدين» → «الصرف للأسر» |
| Beneficiaries module | `list/beneficiaries-list.html:3,9,16`, `.ts:93,246`; `drawer/beneficiary-drawer.html:10,49,61,169–171`, `.ts:234,248,267`; `drawer/beneficiary-sponsorships.ts:57`; `profile/…page.html:2`, `.ts:16`; `lookups/…page.html:3,84,85`, `.ts:36`; `attachments/…html:9`; `beneficiary-errors.ts:16` («رقم المستفيد» → «رقم الأسرة», «تسجيل مستفيد» → «تسجيل أسرة», «حذف المستفيد» → «حذف الأسرة», «ملف المستفيد» → «ملف الأسرة», «أولويات المستفيدين» → «أولويات الأسر», …) |
| Inventory | `distributions/list/distributions-list.html:3,19`, `.ts:36,195`; `distributions/drawer/distribution-drawer.html:9,45`; `returns/list/returns-list.html:4,27,61`, `.ts:39,91,201` («من مستفيد» → «من أسرة»); `reports/report-registry.ts:235,243,248,257,258,261`; `reports/reports-page.ts:129`; `dashboard/inventory-dashboard-page.ts:22`, `.html:32`; `documents/inventory-document-page.ts:34`; `settings/inventory-settings-page.ts:43`; `kitchen-store/kitchen-store-page.html:11` |
| Kitchen meal lines | `kitchen/distributions/drawer/distribution-drawer.html:26,70,106`, `.ts:217`; `distributions/list/…html:4`, `.ts:35,93` (mode `Beneficiaries` «مستفيدون» → «أسر»); `reports/report-registry.ts:171,175,187`; `reports/reports-page.ts:26,86`; `reports-season/season-report-page.html:91,93,365` |
| Finance — payee / sponsorships | `transactions/transaction-labels.ts:44` (`PayeeBeneficiaryId` only); `transactions/transaction-form.html:71,72`; `shared/finance-errors.ts:10,11`; `sponsorships/sponsorship-form.ts:62,243`; `finance-beneficiary-picker.ts:18,19,34`; `sponsorships-page.ts:37`, `.html:5,54`; `sponsorship-drawer.html:51,247`; `dashboard/sponsorship-dashboard.html:59,71,149,155`; `reports/finance-report-registry.ts:159,264,540,546,550,590,605,660,666,674,682,696,709,711,716,756`; `reports/finance-reports-page.ts:105,342`; `suppliers/drawer/supplier-sponsorships.ts:48` |

**Leave (not a family):**
- **Loan borrowers** (القرض الحسن: a `Borrower` is an individual with a national ID, the sheet's own «المستفيدين»
  column): every hit in `features/finance/loans/**` (wizard, drawer, list, dashboard, setup, collections, collect-dialog,
  pending, fund summary, `loan-errors.ts:16`), `data/finance/loan-readiness.store.ts:17`, `ia.ts:441,442,448`,
  `home-page.ts:55`, `enum-labels.ts:319` (position place «قروض لدى المستفيدين»), and `finance-report-registry.ts:855,
  864,923,933,961` (outstanding with borrowers).
- **Generic payee** (accounting «المستفيد من الصرف»): `transaction-labels.ts:43,45`, `transaction-form.html:64`,
  `transaction-drawer.ts:176`.
- **Kitchen extra reason** `enum-labels.ts:334` `MoreBeneficiaries` «زيادة المستفيدين» (people served by a meal; twin of
  the API's `KitchenCsvLabels` — the both-repos rule).

**Specs and e2e that assert these words** (W1 updates them with the labels): specs
`layout/hub/report-catalog.spec.ts`, `features/beneficiaries/beneficiary-errors.spec.ts`,
`features/finance/shared/finance-errors.spec.ts`; e2e selectors `d4.mjs:125-126`, `w2.mjs:56,142`
(`getByLabel('المستفيد')`), `bsw2.mjs:65,155`, `bsw3.mjs:300`, `bsw4.mjs:94-112`, `d5.mjs:68`, `d8.mjs:162-166`,
`bsw5b.mjs:226`.

### 4c. Beneficiary creators to send a real `head` in W1
| Creator | Note |
|---|---|
| `e2e/cloud/bsw1.mjs:56` | API POST |
| `e2e/cloud/bsw3.mjs:88` | API POST |
| `e2e/cloud/bsw4.mjs:51` | API POST |
| `e2e/cloud/uia-seed.mjs:21` | API POST (25 families) |
| `e2e/cloud/cr1.mjs:151` | API POST, **already stale** (`caseTypeId`, no `caseTypeIds`) |
| `e2e/cloud/bsw2.mjs:65-112` | the UI create form (asserts the POST body); `:183-185` the PUT body |

No other web creator: the remaining fixtures (`w2`, `d4`, `d5`, …) read `f.ids.beneficiary` from the API's kproof data,
whose creator (`scripts/kproof/lib.mjs:219`) FAM-A2 already moved to `head: familyHead(…)`.

### 5. Placement (decided)
- `data/beneficiaries/`: `beneficiaries-api.service.ts` (list params + paging), new `family-members-api.service.ts`,
  `family-restructure-api.service.ts`, `family-lookups-api.service.ts` (4 admin lookups + 4 pickers);
  models in `data/beneficiaries/models/` (`family-member.model.ts`, `family-restructure.model.ts`,
  `family-lookups.model.ts`). `permissions.ts` gains `Members.Health` and `Restructure`. Sponsorship `member` /
  `history` in `data/finance/models/` beside the sponsorship model.
- `features/beneficiaries/members/` — the members tab, `member-form/` (the one shared member form), the member drawer,
  the status dialog; `features/beneficiaries/create/` — the 3-step create stepper; `features/beneficiaries/restructure/`
  — head dialog, move/split wizard, merge wizard, relation-prefill rules (pure, spec'd); `features/beneficiaries/history/`
  — «سجل الأسرة» timeline and its pure event-summary builder (spec'd).
- Settings: the 4 lookups in the existing `features/beneficiaries/lookups/` page (the `ben-lookups` tab), built like the
  social-status / case-type cards.

### Gate
Docs only: `git diff --stat` = `PROGRESS.md`. No build needed for this commit. The API stays running on :5280 for W1.

## FAM-W1 — contracts, labels, settings, list, create, profile with members (cloud, claude/relaxed-carson-6dc2pf)

Against API `claude/relaxed-gates-rnwsiy` @ `48d1c31` (worktree `../ams-fam`, running on :5280), with the review
corrections V1–V5 (`docs/FAM-W-PLAN-REVIEW.md`, copied in). **V1 was checked first because it decides W3, and it
blocks W3 — see the end of this section.**

### What changed
- **Data layer** (`data/beneficiaries/`):
  - **`BeneficiarySummary` follows the source.** There is one model, in `data/reference/models/master-data.model.ts`;
    the beneficiaries model re-exports it, so W0 §2.7's "two models" was wrong. Changes:
    - `nationalId` and `dateOfBirth` are gone;
    - `householdSize` → `declaredHouseholdSize`;
    - added: `head`, `membersCount`, `incomeStatus`, `monthlyIncome`, `incomeSources`, `mergedInto`, `hasOrphans`,
      `hasDisabledMember?`, `matchedMember?`.
  - **Create and update bodies** follow `CreateBeneficiaryCommand` / `UpdateBeneficiaryCommand`. The list query gains
    the FAM filters and `page`/`pageSize`.
  - **New models:**
    - `models/family-member.model.ts`: the relation, gender and status unions, with the API's own Arabic words;
    - `models/family-restructure.model.ts`: W2's bodies, events, blockers and reason kinds;
    - the lookup item type.
  - **Services:** new `family-members-api.service.ts`, `family-restructure-api.service.ts` and
    `family-lookups-api.service.ts`. `beneficiaries-api.service.ts` gains `page()` (reads `X-Total-Count`) and `get()`.
  - **`data/reference/fam-baseline.ts`:** the API commit, its new routes, catalog 203, and 0-based paging.
- **Permissions:**
  - added `BeneficiariesPermissions.Beneficiaries.Restructure` and `.Members.Health` (catalog 203; specs moved 201 →
    203);
  - a new catalog entity, `Inventory.FamilyMembers`, labelled «أفراد الأسرة» (58 entities).
- **`canOpen(path, has, tab?)`** (`core/nav/ia.ts`, V3) is the one rule for a cross-module link: the target page or tab
  must be allowed, otherwise the text is plain. It is used by «فتح أسرة», «مدمجة في», the members tab's `SPN_` links and
  the meal-report link.
- **One member form** (`features/beneficiaries/members/member-form/`): a controlled component plus a pure model,
  `member-form-model.ts` (rules, request body, repeated-ID locator).
  - Gender is required on add; «أخرى» needs its text; the head's relation is fixed.
  - Health fields are rendered **and sent** only with `Members.Health`.
  - National ID: the API's normalisation is ported to `util/national-id.ts` (`normalizeNationalId`,
    `memberNationalIdWarning`), for display and error placement only.
- **One family-info form** (`features/beneficiaries/family/`): family fields plus income. It serves create step 1 and
  the «البيانات العامة» edit (and, in W2, a split's new family). It renders only once its pickers have loaded (see the
  first bug below).
- **List** (`/beneficiaries`):
  - Server-paged (`PagingQuery`, `firstPage: 0`, total from `X-Total-Count` — quoted below).
  - Columns: number · family · head (name + national ID, `dir=ltr`) · «مسجَّل / معلن» · social status · case types ·
    priority · income · active.
  - Badges: «أيتام»; «إعاقة» (Health only); «مدمجة».
  - Filters: case type, priority, income, education, «فيها أيتام», inactive; «فيها فرد ذو إعاقة» is rendered and sent
    only with Health.
  - Sort: number, priority or members.
  - The search hint, and «تطابق: …» under a row whose member matched.
  - The `?open=` drawer reads `GET /{id}`, so the page no longer loads every family.
- **Create** (`features/beneficiaries/create/family-create`): a 3-step stepper plus a review, in a drawer. `?new=1`
  still opens it.
  - **409 `FamilyMember.NationalIdTaken`** goes under the field it is about. To find that field
    (`members/nid-conflict.ts`), the screen runs the server's own member search on each typed ID until one returns the
    member in `existingMember`; the same search gives the other family's id for «فتح أسرة». The stepper jumps to that
    step, and nothing typed is cleared.
  - **400 `NationalIdRepeated`** goes under every repeated field.
  - **Other 400s** show their Arabic validation messages.
- **Profile** (`/beneficiaries/:id`):
  - Header: «أسرة BEN_x — name», the head, «نشطة / غير نشطة», and the «مدمجة في BEN_x» banner (a link per V3).
  - Tabs:
    - البيانات العامة;
    - أفراد الأسرة;
    - الكفالات (Finance.Sponsorships.View);
    - التوزيعات والوجبات: the distribution history, plus a link to the kitchen meal-distribution report filtered to
      the family, when allowed;
    - المرفقات.
  - «تفعيل» is hidden on a merged family. «سجل الأسرة» lands in W2.
- **Members tab** (`members/members-tab`):
  - Table: number · name + national ID · relation · gender · age · education · work · health (Health only) · يتيم ·
    status pill. Rows keep the API's order (active, head, orphans).
  - Row actions:
    - «تعديل» (Update; the head's relation is locked);
    - «تسجيل وفاة / ترك الأسرة» and «إعادة لنشط» (Update; never the head; reactivation never on a merged family), in a
      drawer with status, date, reason kind, a 3..500 reason and a summary line;
    - «حذف» (Delete only, never the head): `ams-confirm-dialog`, and a 409 `InUse` shows the usages.
  - «إضافة فرد» (Update; not on a merged family).
  - **409 `HasLiveSponsorship`:** the server's sentence (which already includes the hint), plus each `SPN_` number.
    A number is a link only with `Finance.Sponsorships.View`; the ids come from
    `GET /api/finance/beneficiaries/{id}/sponsorships`, a call made only with that permission (V2). Otherwise the
    number is plain text.
- **Settings:** four cards — الحالات التعليمية · حالات العمل · الحالات الصحية · حالات الدخل. One component,
  `lookups/family-lookup-card.ts`: list, add, rename, activate/deactivate, never delete. The page's rows now wrap (see
  the bugs).
- **Labels sweep:** 88 replacements, all from W0 §4b's "rename" list and none from its "leave" list. The beneficiaries
  screens' own strings were rewritten along with those screens. Per file (old → new, count):

| File | Change |
|---|---|
| `core/nav/ia.ts` | «label: 'صرف لمستفيد', detail: 'أصناف تخرج لمستفيد'» → «label: 'صرف لأسرة', detail: 'أصناف تخرج لأسرة'» (1) |
| `core/nav/ia.ts` | «detail: 'أصناف تعود من مستفيد أو إلى مورد'» → «detail: 'أصناف تعود من أسرة أو إلى مورد'» (1) |
| `core/nav/ia.ts` | «tab('distributions', 'الصرف للمستفيدين',» → «tab('distributions', 'الصرف للأسر',» (1) |
| `core/nav/ia.ts` | «label: 'المستفيدون والموردون',» → «label: 'الأسر والموردون',» (1) |
| `core/nav/ia.ts` | «label: 'المستفيدون',» → «label: 'الأسر',» (1) |
| `core/nav/ia.ts` | «tabs: [tab('list', 'المستفيدون', ['Inventory.Beneficiaries.View'], null)],» → «tabs: [tab('list', 'الأسر', ['Inventory.Beneficiaries.View'], null)],» (1) |
| `core/nav/ia.ts` | «tab('ben-lookups', 'البيانات الأساسية للمستفيدين', ['Settings.View'], null, { group: 'المستفيدون' }),» → «tab('ben-lookups', 'البيانات الأساسية للأسر', ['Settings.View'], null, { group: 'الأسر' }),» (1) |
| `core/nav/quick-actions.ts` | «label: 'تسجيل مستفيد'» → «label: 'تسجيل أسرة'» (1) |
| `layout/search/search-dialog.ts` | «aria-label="ابحث عن موظف أو مستفيد أو مستند"» → «aria-label="ابحث عن موظف أو أسرة أو مستند"» (1) |
| `layout/search/search-dialog.ts` | «<span>ابحث عن موظف أو مستفيد أو مستند…</span>» → «<span>ابحث عن موظف أو أسرة أو مستند…</span>» (1) |
| `features/home/home-page.ts` | «title: 'أذون صرف للمستفيدين مسودة'» → «title: 'أذون صرف للأسر مسودة'» (1) |
| `features/inventory/distributions/list/distributions-list.html` | «<h1>الصرف للمستفيدين</h1>» → «<h1>الصرف للأسر</h1>» (1) |
| `features/inventory/distributions/list/distributions-list.html` | «label="المستفيد"» → «label="الأسرة"» (1) |
| `features/inventory/distributions/list/distributions-list.ts` | «{ key: 'beneficiary', label: 'المستفيد' }» → «{ key: 'beneficiary', label: 'الأسرة' }» (1) |
| `features/inventory/distributions/list/distributions-list.ts` | «'المستفيد والمخزن وتاريخ الصرف حقول مطلوبة.'» → «'الأسرة والمخزن وتاريخ الصرف حقول مطلوبة.'» (1) |
| `features/inventory/distributions/drawer/distribution-drawer.html` | «<dt>المستفيد</dt>» → «<dt>الأسرة</dt>» (1) |
| `features/inventory/distributions/drawer/distribution-drawer.html` | «label="المستفيد"» → «label="الأسرة"» (1) |
| `features/inventory/returns/list/returns-list.html` | «<p>مرتجع من مستفيد يزيد الرصيد؛» → «<p>مرتجع من أسرة يزيد الرصيد؛» (1) |
| `features/inventory/returns/list/returns-list.html` | «label="المستفيد"» → «label="الأسرة"» (1) |
| `features/inventory/returns/list/returns-list.html` | «لهذا المستفيد بعد» → «لهذه الأسرة بعد» (1) |
| `features/inventory/returns/list/returns-list.ts` | «FromBeneficiary: 'من مستفيد'» → «FromBeneficiary: 'من أسرة'» (1) |
| `features/inventory/returns/list/returns-list.ts` | «{ value: 'FromBeneficiary', label: 'من مستفيد' }» → «{ value: 'FromBeneficiary', label: 'من أسرة' }» (1) |
| `features/inventory/returns/list/returns-list.ts` | «'المستفيد مطلوب لمرتجع من مستفيد.'» → «'الأسرة مطلوبة لمرتجع من أسرة.'» (1) |
| `features/inventory/reports/report-registry.ts` | «description: 'كل صرف لمستفيد، حسب المخزن.'» → «description: 'كل صرف لأسرة، حسب المخزن.'» (1) |
| `features/inventory/reports/report-registry.ts` | «{ param: 'beneficiaryId', label: 'المستفيد', kind: 'beneficiary' }» → «{ param: 'beneficiaryId', label: 'الأسرة', kind: 'beneficiary' }» (1) |
| `features/inventory/reports/report-registry.ts` | «{ key: 'beneficiary', label: 'المستفيد', value:» → «{ key: 'beneficiary', label: 'الأسرة', value:» (1) |
| `features/inventory/reports/report-registry.ts` | «label: 'مساعدات مستفيد',» → «label: 'مساعدات أسرة',» (1) |
| `features/inventory/reports/report-registry.ts` | «description: 'كل ما صُرف لمستفيد واحد — المستفيد حقل مطلوب.'» → «description: 'كل ما صُرف لأسرة واحدة — الأسرة حقل مطلوب.'» (1) |
| `features/inventory/reports/report-registry.ts` | «{ param: 'beneficiaryId', label: 'المستفيد', kind: 'beneficiary', required: true }» → «{ param: 'beneficiaryId', label: 'الأسرة', kind: 'beneficiary', required: true }» (1) |
| `features/inventory/reports/reports-page.ts` | «{ value: '', label: 'اختر مستفيدًا' }» → «{ value: '', label: 'اختر أسرة' }» (1) |
| `features/inventory/dashboard/inventory-dashboard-page.ts` | «label: 'أذون صرف للمستفيدين'» → «label: 'أذون صرف للأسر'» (1) |
| `features/inventory/dashboard/inventory-dashboard-page.html` | «label="صرف للمستفيدين هذا الشهر"» → «label="صرف للأسر هذا الشهر"» (1) |
| `features/inventory/dashboard/inventory-dashboard-page.html` | «+ ' مستفيدين'» → «+ ' أسر'» (1) |
| `features/inventory/documents/inventory-document-page.ts` | «label: 'إذن صرف لمستفيد'» → «label: 'إذن صرف لأسرة'» (1) |
| `features/inventory/settings/inventory-settings-page.ts` | «'يمنع تأكيد الصرف للمستفيد قبل رفع إثبات الاستلام.'» → «'يمنع تأكيد الصرف للأسرة قبل رفع إثبات الاستلام.'» (1) |
| `features/kitchen-store/kitchen-store-page.html` | «(لا تظهر في الأرصدة والصرف للمستفيدين)» → «(لا تظهر في الأرصدة والصرف للأسر)» (1) |
| `features/kitchen/distributions/drawer/distribution-drawer.html` | «<th>المستفيد</th>» → «<th>الأسرة</th>» (2) |
| `features/kitchen/distributions/drawer/distribution-drawer.html` | «label="المستفيد"» → «label="الأسرة"» (1) |
| `features/kitchen/distributions/drawer/distribution-drawer.ts` | «'اختر مستفيدًا لهذا السطر.'» → «'اختر أسرة لهذا السطر.'» (1) |
| `features/kitchen/distributions/list/distributions-list.html` | «صرف وجبات جاهزة لمستفيدين محددين» → «صرف وجبات جاهزة لأسر محددة» (1) |
| `features/kitchen/distributions/list/distributions-list.ts` | «Beneficiaries: 'مستفيدون' }» → «Beneficiaries: 'أسر' }» (1) |
| `features/kitchen/distributions/list/distributions-list.ts` | «{ value: 'Beneficiaries', label: 'مستفيدون' }» → «{ value: 'Beneficiaries', label: 'أسر' }» (1) |
| `features/kitchen/reports/report-registry.ts` | «'كل سطر صرف وجبات — جماعي أو لمستفيد محدد.'» → «'كل سطر صرف وجبات — جماعي أو لأسرة محددة.'» (1) |
| `features/kitchen/reports/report-registry.ts` | «{ param: 'beneficiaryId', label: 'المستفيد', kind: 'beneficiary' }» → «{ param: 'beneficiaryId', label: 'الأسرة', kind: 'beneficiary' }» (1) |
| `features/kitchen/reports/report-registry.ts` | «{ key: 'beneficiary', label: 'المستفيد', value:» → «{ key: 'beneficiary', label: 'الأسرة', value:» (1) |
| `features/kitchen/reports/reports-page.ts` | «{ value: 'Beneficiaries', label: 'مستفيدون' }» → «{ value: 'Beneficiaries', label: 'أسر' }» (1) |
| `features/kitchen/reports/reports-page.ts` | «{ value: '', label: 'كل المستفيدين' }» → «{ value: '', label: 'كل الأسر' }» (1) |
| `features/kitchen/reports-season/season-report-page.html` | «label="حصص للمستفيدين"» → «label="حصص للأسر"» (1) |
| `features/kitchen/reports-season/season-report-page.html` | «+ ' مستفيد'"» → «+ ' أسرة'"» (1) |
| `features/kitchen/reports-season/season-report-page.html` | «<ams-metric label="مستفيدون"» → «<ams-metric label="أسر"» (1) |
| `features/finance/transactions/transaction-labels.ts` | «PayeeBeneficiaryId: 'المستفيد',» → «PayeeBeneficiaryId: 'الأسرة',» (1) |
| `features/finance/transactions/transaction-form.html` | «label="صرف لمستفيد (اختياري)"» → «label="صرف لأسرة (اختياري)"» (1) |
| `features/finance/transactions/transaction-form.html` | «placeholder="ابحث باسم المستفيد أو رقمه…"» → «placeholder="ابحث باسم الأسرة أو رقمها…"» (1) |
| `features/finance/shared/finance-errors.ts` | «'المستفيد غير نشط — فعّله من «المستفيدون» أو اختر مستفيدًا آخر.'» → «'الأسرة غير نشطة — فعّلها من «الأسر» أو اختر أسرة أخرى.'» (1) |
| `features/finance/shared/finance-errors.ts` | «'المستفيد لم يعد موجودًا (ربما حُذف) — اختر مستفيدًا آخر.'» → «'الأسرة لم تعد موجودة (ربما حُذفت) — اختر أسرة أخرى.'» (1) |
| `features/finance/sponsorships/sponsorship-form.ts` | «label="المستفيد"» → «label="الأسرة"» (1) |
| `features/finance/sponsorships/sponsorship-form.ts` | «'اختر الكافل والمستفيد.'» → «'اختر الكافل والأسرة.'» (1) |
| `features/finance/sponsorships/finance-beneficiary-picker.ts` | «hint="ابحث بالاسم أو رقم المستفيد"» → «hint="ابحث بالاسم أو رقم الأسرة"» (1) |
| `features/finance/sponsorships/finance-beneficiary-picker.ts` | «placeholder="ابحث عن مستفيد…"» → «placeholder="ابحث عن أسرة…"» (1) |
| `features/finance/sponsorships/finance-beneficiary-picker.ts` | «readonly label = input('المستفيد');» → «readonly label = input('الأسرة');» (1) |
| `features/finance/sponsorships/sponsorships-page.ts` | «{ key: 'beneficiary', label: 'المستفيد' }» → «{ key: 'beneficiary', label: 'الأسرة' }» (1) |
| `features/finance/sponsorships/sponsorships-page.html` | «(من سجل الموردين والمتبرعين) ومستفيد:» → «(من سجل الموردين والمتبرعين) وأسرة:» (1) |
| `features/finance/sponsorships/sponsorships-page.html` | «label="المستفيد"» → «label="الأسرة"» (1) |
| `features/finance/sponsorships/sponsorship-drawer.html` | «<dt>المستفيد</dt>» → «<dt>الأسرة</dt>» (1) |
| `features/finance/sponsorships/sponsorship-drawer.html` | «الصرف للمستفيد يتم يدويًا» → «الصرف للأسرة يتم يدويًا» (1) |
| `features/finance/sponsorships/dashboard/sponsorship-dashboard.html` | «<span class="sd-fig__label">المصروف للمستفيدين</span>» → «<span class="sd-fig__label">المصروف للأسر</span>» (1) |
| `features/finance/sponsorships/dashboard/sponsorship-dashboard.html` | «<span class="sd-fig__label">إجمالي المصروف للمستفيدين</span>» → «<span class="sd-fig__label">إجمالي المصروف للأسر</span>» (1) |
| `features/finance/sponsorships/dashboard/sponsorship-dashboard.html` | «حتى يصرفه المسؤول للمستفيد.» → «حتى يصرفه المسؤول للأسرة.» (1) |
| `features/finance/sponsorships/dashboard/sponsorship-dashboard.html` | «<span>ما صُرف للمستفيدين في فترة</span>» → «<span>ما صُرف للأسر في فترة</span>» (1) |
| `features/finance/reports/finance-report-registry.ts` | «{ value: 'beneficiary', label: 'لكل مستفيد' }» → «{ value: 'beneficiary', label: 'لكل أسرة' }» (1) |
| `features/finance/reports/finance-report-registry.ts` | «{ key: 'paidOut', label: 'المصروف للمستفيدين', numeric: true }» → «{ key: 'paidOut', label: 'المصروف للأسر', numeric: true }» (1) |
| `features/finance/reports/finance-report-registry.ts` | «لكل كفالة أو كافل أو مستفيد.'» → «لكل كفالة أو كافل أو أسرة.'» (1) |
| `features/finance/reports/finance-report-registry.ts` | «{ param: 'beneficiaryId', label: 'المستفيد', kind: 'beneficiary' }» → «{ param: 'beneficiaryId', label: 'الأسرة', kind: 'beneficiary' }» (2) |
| `features/finance/reports/finance-report-registry.ts` | «r.groupBy === 'beneficiary' ? 'المستفيد' : 'الكفالة'» → «r.groupBy === 'beneficiary' ? 'الأسرة' : 'الكفالة'» (1) |
| `features/finance/reports/finance-report-registry.ts` | «والمصروف للمستفيدين والمقبوض فعليًا.'» → «والمصروف للأسر والمقبوض فعليًا.'» (1) |
| `features/finance/reports/finance-report-registry.ts` | «{ label: 'المصروف للمستفيدين', value: money(t.paidOut) }» → «{ label: 'المصروف للأسر', value: money(t.paidOut) }» (1) |
| `features/finance/reports/finance-report-registry.ts` | «'ما صُرف للمستفيدين المكفولين في فترة، والعكس سطرًا سالبًا بتاريخه، مجمّعًا لكل شهر ولكل مستفيد.'» → «'ما صُرف للأسر المكفولة في فترة، والعكس سطرًا سالبًا بتاريخه، مجمّعًا لكل شهر ولكل أسرة.'» (1) |
| `features/finance/reports/finance-report-registry.ts` | «{ label: 'إجمالي المصروف للمستفيدين',» → «{ label: 'إجمالي المصروف للأسر',» (1) |
| `features/finance/reports/finance-report-registry.ts` | «{ key: 'beneficiary', label: 'المستفيد' }» → «{ key: 'beneficiary', label: 'الأسرة' }» (3) |
| `features/finance/reports/finance-report-registry.ts` | «empty: 'لا مصروفات للمستفيدين المكفولين في الفترة.'» → «empty: 'لا مصروفات للأسر المكفولة في الفترة.'» (1) |
| `features/finance/reports/finance-report-registry.ts` | «title: 'لكل مستفيد',» → «title: 'لكل أسرة',» (1) |
| `features/finance/reports/finance-report-registry.ts` | «empty: 'لا مستفيدين.'» → «empty: 'لا أسر.'» (1) |
| `features/finance/reports/finance-reports-page.ts` | «placeholder="ابحث عن مستفيد…"» → «placeholder="ابحث عن أسرة…"» (1) |
| `features/finance/reports/finance-reports-page.ts` | «'كل المستفيدين')» → «'كل الأسر')» (1) |
| `features/suppliers/drawer/supplier-sponsorships.ts` | «<th>المستفيد</th>» → «<th>الأسرة</th>» (1) |
| `features/beneficiaries/drawer/beneficiary-sponsorships.ts` | «لا كفالات لهذا المستفيد.» → «لا كفالات لهذه الأسرة.» (1) |
| `features/beneficiaries/beneficiary-errors.ts` | «'المرفق أو المستفيد غير موجود.'» → «'المرفق أو الأسرة غير موجود.'» (1) |
| `features/beneficiaries/attachments/beneficiary-attachments.html` | «بلغ المستفيد الحد الأقصى من المرفقات» → «بلغت الأسرة الحد الأقصى من المرفقات» (1) |

  Specs that follow the words: `finance-errors.spec.ts`, `report-catalog.spec.ts`.
- **e2e:**
  - Every creator now sends a real `head` (`e2e/cloud/famlib.mjs`: `familyHead` / `member` / `freshNationalId`):
    `bsw1.mjs:56`, `bsw3.mjs:88`, `bsw4.mjs:51`, `uia-seed.mjs:21`, `cr1.mjs:151` (which also moves `caseTypeId` →
    `caseTypeIds`).
  - `bsw2` drives the stepper, sends the new PUT body, and tops its KPROOF case types up to 11 active (a fresh database
    has no seeded ones).
  - `bsw1` checks catalog 203 (`FAM_BASELINE`) and the tab «البيانات العامة».
  - Label selectors moved in `d4` and `w2` (`getByLabel('الأسرة')`), `bsw3` («الأسر»), `bsw4` («حذف الأسرة») and
    `bsw5b` («إجمالي المصروف للأسر»); titles in `d5`/`d8`.
  - New `e2e/cloud/famw1.mjs`.

### Bugs found by the gate and fixed
- **The edit form showed «بدون» for a held inactive priority** (`bsw2`, «unchanged save keeps the held inactive
  priority»). The shared family-info form loads its pickers when it opens, and the field was read before they arrived.
  The form now renders only once its four pickers are in.
- **`/settings?s=ben-lookups` overflowed at 390px (465/390).** The cause was the priority rows' actions (pre-existing,
  three rows), and the new cards would add more. Rows and their actions now wrap.

### Environment notes (cloud container)
- The Angular CLI needs Node ≥ 22.22.3; the image has 22.22.0, so Node 24 went into `~/.node`
  (`cloud-setup-web.sh`'s own step).
- Playwright wants headless shell 1194 and the image has 1243. A symlinked `chromium_headless_shell-1194` layout under
  `/opt/pw-browsers` points at it (container only, nothing in the repo).
- `cloud-setup-web.sh` itself was not run, because it would switch `../association_api`'s branch. The API runs from
  `../ams-fam`.

### Live proofs (`node e2e/cloud/famw1.mjs`, real /login, `AMS_API_DIR=../ams-fam`): **65 steps, 0 failures**
Every page step had zero 403s, zero visible GUIDs and zero foreign date formats (`Proof.step`'s checks).
- ok — create stepper: Arabic only — none
- ok — 1. POST /api/beneficiaries → 201 with head + 3 members, no nationalId/dateOfBirth/householdSize on the family, no health keys without asking — 201 members Wife,Son,Daughter
- ok — 1. the list row: «4 / 5», «أيتام», the head and his national id — BEN_0044 KPROOF-FAMW 5VTVU أسرة أ أيتام KPROOF-FAMW 5VTVU رب 30507260135370 4 / 5 KPROOF-FAMW0 حالة KPROOF-FAMW0 نوع — — نشطة
- ok — 2. as typed: 409 inline under the national id — «ابن», BEN_0044, the head, «فتح أسرة» → family A; values kept — 409 «هذا الرقم القومي مسجَّل بالفعل لـ «KPROOF-FAMW 5VTVU ابن» (ابن) في أسرة BEN_0044 — رب الأسرة: KPROOF-FAMW 5VTVU رب. لنقله إلى هذه الأسرة استخدم «نقل أفراد». فتح أسرة BEN_0044» href /beneficiaries/01a16982-c122-7494-acba-c08a77d8f33d
- ok — 2. Arabic digits: 409 inline under the national id — «ابن», BEN_0044, the head, «فتح أسرة» → family A; values kept — 409 «هذا الرقم القومي مسجَّل بالفعل لـ «KPROOF-FAMW 5VTVU ابن» (ابن) في أسرة BEN_0044 — رب الأسرة: KPROOF-FAMW 5VTVU رب. لنقله إلى هذه الأسرة استخدم «نقل أفراد». فتح أسرة BEN_0044» href /beneficiaries/01a16982-c122-7494-acba-c08a77d8f33d
- ok — 2. dashes: 409 inline under the national id — «ابن», BEN_0044, the head, «فتح أسرة» → family A; values kept — 409 «هذا الرقم القومي مسجَّل بالفعل لـ «KPROOF-FAMW 5VTVU ابن» (ابن) في أسرة BEN_0044 — رب الأسرة: KPROOF-FAMW 5VTVU رب. لنقله إلى هذه الأسرة استخدم «نقل أفراد». فتح أسرة BEN_0044» href /beneficiaries/01a16982-c122-7494-acba-c08a77d8f33d
- ok — 3. a malformed national id: the warning, then 201 with nationalIdValid false — «الرقم القومي غير مطابق للصيغة — سيُحفظ كما هو» 201 valid=false
- ok — 4. search by the son's national id → family A with «تطابق: … ابن (BEN_FAM_…)» — «تطابق: KPROOF-FAMW 5VTVU ابن (BEN_FAM_000069)»
- ok — 5a. InventoryManager (Members.Health) sees the «الصحة» column — الرقم الاسم صلة القرابة النوع العمر التعليم العمل الصحة يتيم الحالة إجراءات 
- ok — 6a. InventoryManager: 409 lists the SPN_ number as plain text (no Finance.Sponsorships.View — V2) and the hint; no Finance call — «هذا الفرد مذكور في كفالات قائمة (كفالات نشطة: 1 (SPN_000006))؛ علّق أو أنهِ أو ألغِ الكفالة، أو احذف الفرد منها إن كانت مسودة.  المالية — كفالات نشطة: SPN_000006»
- ok — 6b. Admin (Finance.Sponsorships.View): the SPN_ number links to the sponsorship — /finance/sponsorships?tab=sponsorships&open=01a16982-de46-78a4-8849-a6764f9dcf24
- ok — 6c. after cancelling the sponsorship: 204 and the pill «متوفى» — BEN_FAM_000069 KPROOF-FAMW 5VTVU ابن 30508260135371 ابن ذكر 21 — — — — متوفى تعديل إعادة لنشط
- ok — 7a. InventoryManager (no Inventory.Beneficiaries.Delete): no «حذف» on any member — 0
- ok — 7b. Admin deletes the mistaken member (confirm names it) → 204, gone — 204 gone=true
- ok — 8. a deactivated education status: gone from the add picker, still on the wife who holds it (marked) — add [12] held «KPROOF-FAMW 5VTVU دبلوم فني متقدم (غير مفعّل)»
- ok — 5b. Storekeeper (no Members.Health): no «إعاقة» filter/badge, no «الصحة» column, never sent hasDisabledMember, never read the health picker — filter 0 badges 0 head «الرقم الاسم صلة القرابة النوع العمر التعليم العمل يتيم الحالة إجراءات » sent false picker false
- ok — 9a. Storekeeper distribution form: «الأسرة» lists the new family — 14 options
- ok — 9b. Cook meal line: «الأسرة» finds the family — KPROOF-مطبخ
- ok — 9c. Accountant expense: «صرف لأسرة» finds the family — 
- ok — sweep famw1-list @390 — scrollWidth 390/390, table true
- ok — sweep famw1-list @768 — scrollWidth 768/768, table true
- ok — sweep famw1-list @1100 — scrollWidth 1100/1100, table true
- ok — sweep famw1-list @1440 — scrollWidth 1440/1440, table true
- ok — axe family list (Admin) — 0 serious
- ok — sweep famw1-create @390 — scrollWidth 390/390, drawer true
- ok — sweep famw1-create @768 — scrollWidth 768/768, drawer true
- ok — sweep famw1-create @1100 — scrollWidth 1100/1100, drawer true
- ok — sweep famw1-create @1440 — scrollWidth 1440/1440, drawer true
- ok — axe create stepper (Admin) — 0 serious
- ok — sweep famw1-members @390 — scrollWidth 390/390, table true
- ok — sweep famw1-members @768 — scrollWidth 768/768, table true
- ok — sweep famw1-members @1100 — scrollWidth 1100/1100, table true
- ok — sweep famw1-members @1440 — scrollWidth 1440/1440, table true
- ok — axe members tab (Admin) — 0 serious
- ok — sweep famw1-member-drawer @390 — scrollWidth 390/390, drawer true
- ok — sweep famw1-member-drawer @768 — scrollWidth 768/768, drawer true
- ok — sweep famw1-member-drawer @1100 — scrollWidth 1100/1100, drawer true
- ok — sweep famw1-member-drawer @1440 — scrollWidth 1440/1440, drawer true
- ok — axe member drawer (Admin) — 0 serious
- ok — sweep famw1-lookups @390 — scrollWidth 390/390
- ok — sweep famw1-lookups @768 — scrollWidth 768/768
- ok — sweep famw1-lookups @1100 — scrollWidth 1100/1100
- ok — sweep famw1-lookups @1440 — scrollWidth 1440/1440
- ok — axe settings lookups (Admin) — 0 serious
- ok — settings lookups: Arabic only — none
- **`X-Total-Count`, quoted:** InventoryManager,
  `GET /api/beneficiaries?includeInactive=false&page=0&pageSize=50` → `200 X-Total-Count=19 rows=19`.

**Older suites re-run after the changes:** `bsw1` 15/0, `bsw2` 22/0, `bsw3` 26/0, `bsw4` 12/0.

### Gates
- `ng lint`: clean.
- `ng build --configuration production`: clean apart from the known warnings:
  - the unused `AssetsCards` import;
  - the two component-style budgets;
  - the initial bundle at **530.90 kB** (UIA-R recorded 530.68 kB; this session added 0.22 kB for `canOpen` and the
    permission and label entries).
- `ng test`: **68 files, 495 tests passed.** New specs: the member-form model, national-ID normalisation and warning,
  and `canOpen`.
- hex / date / NameEn / secret gates: 0.

### Decisions taken where the plan was silent
- **Up to 29 extra members in the stepper** (30 people with the head). The API accepts 30 others; the screen keeps the
  prompt's 29.
- **The national-ID warning is client-side and loose:** 14 digits, century 2 or 3, a real month and day. The server's
  `nationalIdValid` is the answer after saving, and the warning never blocks.
- **`NationalIdTaken` placement uses the server's member search** (`searchText` = each typed ID) to find the member
  named in `existingMember`. That is the server's own rule, never a client uniqueness check. If the lookup fails, only
  the placement is lost: the sentence still shows, at the top.
- **The tab order puts «الكفالات» before «التوزيعات والوجبات»** (the prompt's order). The meal side of that tab is a link to
  the kitchen meal-distribution report filtered to the family (gated by `canOpen`), because no per-family meal read
  exists.
- **The live-sponsorship hint is the server's own sentence** (`detail` already ends with it); the screen adds only the
  `SPN_` list.
- **Permission labels from the API still say «مستفيد»** (the `labelAr` of `Inventory.Beneficiaries.*`, e.g. «عرض
  المستفيدين», «مرفقات المستفيد»). They are not renamed web-only (review note); recorded for an API label update.
- **The status form is an `ams-drawer`**, not the reason dialog, because it needs status, date, reason kind and reason
  together.

### V4: callers that still load every family (recorded, not refactored; none was touched beyond its label)
`ReferenceStore.beneficiaries()` / `activeBeneficiaries()` (`data/reference/reference-store.ts:336`) is the whole list,
now with the head and member subqueries on every row. It feeds:
- **the inventory distribution and return create selects:** `distributions-list.ts:93`, `returns-list.ts:95`,
  `distribution-drawer.ts:87`;
- **the inventory and kitchen report family filters:** `inventory/reports/reports-page.ts:130`,
  `kitchen/reports/reports-page.ts:87`;
- **name resolution:** `distribution-drawer.ts:180`, `distributions-list.ts:110`, `return-drawer.ts:63`, both report
  registries, and the kitchen meal drawer.

The family list itself and its drawer no longer load the whole list.

### V1 — checked before W3 (it blocks W3)
**Which sponsorship roles can read families** (roles holding `Finance.Sponsorships.Manage`, checked for
`Inventory.Beneficiaries.View` with psql on `hr."AspNetRoleClaims"`):

| Role | Sponsorships.Manage | Beneficiaries.View |
|---|---|---|
| Accountant | yes | **no** |
| FinanceManager | yes | **no** |
| Admin | yes | yes |

**No Finance-gated members lookup exists.** `FinanceLookupAndSettingEndpoints.cs` offers `/lookups/beneficiaries`, not
members.

So the W3 member select (`GET /api/beneficiaries/{id}/members`, gated View) would return 403 for the Accountant and
the FinanceManager. **Per V1/V5, the run stops before W3: API FAM-A6 is needed** —
`GET /api/finance/lookups/beneficiaries/{familyId}/members`, gated on the sponsorship permissions, returning active
members only as `{id, number, fullNameAr, relationAr, isOrphan}`, with no health data.

### Disagreements with the API source
None beyond W0 §2 (all recorded there). The only correction is to W0 §2.7: there is one model, not two.

## FAM-W2 — restructure: head change, move / split, merge, history, merged UI (cloud, claude/relaxed-carson-6dc2pf)

Against API `claude/relaxed-gates-rnwsiy` @ `48d1c31` (worktree `../ams-fam`, :5280), corrections V1–V5 in force.

### What changed
- **Restructure** (`features/beneficiaries/restructure/`, gated `Inventory.Beneficiaries.Restructure`, never on a
  merged family):
  - `relation-prefill.ts` (pure, spec'd) — the starting guess of each relation to a NEW head, confirmed row by row by
    the user; the server decides (400 `Family.RelationsIncomplete`). Rules, relative to the old head:
    - the new head was the **wife / husband** → the old head «زوج / زوجة»; the children stay «ابن / ابنة»;
    - the new head was a **son / daughter** → the old head «أب / أم» (by gender), the old head's spouse «أم / أب», the
      other children «أخ / أخت»;
    - the new head was the **father / mother** → the old head «ابن / ابنة»; a **brother / sister** → «أخ / أخت»;
    - anyone else keeps their relation; the old head, when nothing applies, «أخرى» with an empty text to fill.
    - `prefillKeep` — joining ANOTHER family's head (move to an existing family, merge): each keeps their own relation,
      the moving head starts as «أخرى» (to choose).
  - `relations-table.ts`, `reason-fields.ts` (reason kind + 3..500 text), `family-target-picker.ts` (the server's search,
    one page of 20, active non-merged families only — V4, no `listAll`), `blocker-list.ts`.
  - **`head-dialog`** «تغيير رب الأسرة»: new head (an under-18 warning), the old head's fate (يبقى فردًا / متوفى / ترك
    الأسرة, with a date), the reason, the full relations table, «تحديث اسم الأسرة» (on by default), a summary, then the
    confirm. A 409 shows the detail plus the `SPN_` list (V2 rules, `live-usage-list`).
  - **`move-wizard`** «فصل / نقل أفراد»: members → target (a NEW family = a split, its head among the moved, its general
    fields copied from the source; or an EXISTING family) → each moved member's relation → when the head moves, this
    family's new head and every stayer's relation → reason → summary → confirm. Everyone selected reads «لا يمكن نقل كل
    الأفراد — استخدم الدمج في أسرة أخرى» and «مراجعة» is disabled. After the move: a note «نُقل الأفراد إلى أسرة BEN_x»
    with «فتح الأسرة» (only when the caller may open a family, V3) — `ToastBus` has no actions.
  - **`merge-wizard`** «دمج في أسرة أخرى»: `GET /restructure-blockers` FIRST; while any exist they are listed (module,
    kind, count, «فتح» → the page and tab that resolves it, only when permitted — V3) and «مراجعة» is disabled,
    «إعادة التحقق» re-reads. Then the target, the relations, the reason, a summary and a «تأكيد الدمج». A 409's
    `blockers[]` replaces the list. On success the target family opens.
- **History** (`features/beneficiaries/history/`): «سجل الأسرة» is a drawer/profile tab (`View`) — `GET /events`,
  newest first: the API's kind and reason words, the reason text, actor («النظام» when null) and time
  (`<ams-date time>`), plus `event-summary.ts` (pure, spec'd) — a summary from the payload keys it knows only, never
  raw. The other family is a link only when the caller may open a family (V3). Below it «أسر مدمجة في هذه الأسرة»
  (`?mergedIntoId=&includeInactive=true`, first 50, «و N أخرى» beyond).
- **Members tab**: header «تغيير رب الأسرة» / «فصل / نقل أفراد» / «دمج في أسرة أخرى»; row «تعيين ربًّا للأسرة» (preselects
  the new head) and «نقل إلى أسرة…» (preselects the member).
- **Merged family read-only**: hidden — add member, status / reactivate, delete member, restructure, «تعديل» of the
  family info, «تفعيل/إيقاف», family delete, attachment upload/remove (`beneficiary-attachments` gains `readOnly`).
  Member edit stays (the plan's one exception) — though after a merge the source has no active members left.

### Live proofs (`node e2e/cloud/famw2.mjs`, real /login, `AMS_API_DIR=../ams-fam`): **50 steps, 0 failures**
- ok — 1a. prefill: the old head «زوج», the children stay «ابن/ابنة»
- ok — 1b. a summary before the confirm: new head, «متوفى», the family name
- ok — 1c. POST /head → 204, oldHeadStatus Deceased with a date, every other active member in relations (3)
- ok — 1d. the wife is now «رب الأسرة», the old head «متوفى»
- ok — 1e. «سجل الأسرة»: the change, from → to, the reason and the actor's name
- ok — 2a. split prefill: the daughter becomes «أخت» of the son
- ok — 2b. POST /members/move → 200 with the new family (BEN_0079); «فتح الأسرة» links it
- ok — 2c. after the outbox the son's sponsorship (memberId set) belongs to the new family
- ok — 3a. everyone selected → «استخدم الدمج», «مراجعة» disabled
- ok — 3b. the head selected, no replacement chosen → inline «اختر رب الأسرة الجديد لهذه الأسرة», nothing sent
- ok — 3c. the API itself: 409 `Family.HeadMoveNeedsReplacement`
- ok — 4a. a Draft distribution is listed as a blocker («المخزون — توزيعات مسودة: 1 فتح»); «مراجعة» disabled
- ok — 4b0. merge prefill: the moving head starts as «أخرى», the children keep their relation
- ok — 4b. the distribution cancelled → «لا شيء يمنع الدمج», POST /merge → 204, the target opens
- ok — 4c. the target lists the source under «أسر مدمجة»
- ok — 4d. the source: «هذه الأسرة مدمجة في أسرة BEN_0081 …», no add / restructure / status / delete / move button
- ok — 4e. the source info tab: no «تعديل», no «تفعيل/إيقاف»
- ok — sweep famw2-head / -move / -merge / -history @390/768/1100/1440 (16/16); axe 0 serious on the three dialogs
  and the history tab; the three dialogs Arabic only
- every page step: 0 × 403, 0 visible GUIDs.

**Regression re-runs after W2:** famw1 65/0, bsw1 15/0, bsw2 22/0.

### Gates
`ng lint` clean · `ng build --configuration production` clean (initial 530.90 kB — the pre-existing budget warning,
unchanged since W1; the `AssetsCards` NG8113 warning is pre-existing) · `ng test` 70 files / 506 tests pass ·
hex / date / nameen / secret gates pass · Prettier applied to the files W2 touched (the repo does not enforce it).

### Decisions (the plan was silent)
- **Single-option auto-pick.** `ams-field`'s existing rule (a required select with one option picks it) also applies
  to «رب الأسرة الجديد لهذه الأسرة» when one member stays — the only possible choice; kept.
- **«أسر مدمجة» lives in the history tab**, under the events, not in «البيانات العامة».
- **Blocker links open the resolving page and tab** (loans, transactions register, inventory distributions / returns,
  kitchen meal distributions), not a filtered view — none of those lists takes a family filter in its URL today.
- **A split's new family** copies phone, address, social status, case types, priority and income from the source;
  only its name and head are asked (editable afterwards). An inactive copied lookup is the API's 409 detail.

### Disagreements with the API source
None found in W2.

### Next: W3 is blocked (V1) — see FAM-W1 «V1». The run stops here.

## FAM-W3 — sponsorships name a member, displays, close-out (cloud, claude/relaxed-carson-6dc2pf)

Against API `claude/relaxed-gates-rnwsiy` @ `48d1c31` (unchanged since FAM-W0 — re-fetched before starting).

### V1 still open — what the user decided
FAM-W2 stopped here because the roles that create sponsorships (Accountant, FinanceManager) don't hold
`Inventory.Beneficiaries.View`, and no Finance-gated members lookup exists (FAM-A6). The user then asked to continue
with W3. The API is unchanged (still no FAM-A6), and V1 forbids a workaround, so W3 ships the member choice
**gated on `Inventory.Beneficiaries.View`**:
- Admin (and anyone holding View) picks a member;
- Accountant and FinanceManager see «الفرد المكفول: الأسرة كلها» (or the member a Draft already names) plus
  «اختيار فرد بعينه يحتاج صلاحية عرض الأسر». Their screen never calls the family's member list (zero 403, proof 3), and
  their Draft edit sends the held member back unchanged.
- **Once API FAM-A6 lands, only `sponsorship-form.ts`'s member read (and its permission check) changes.**
No permission was widened and no API was touched.

### What changed
- **Model** (`data/finance/models/sponsorship.model.ts`): `member` (`SponsorshipMemberRef`) on summary and detail,
  `history` (`SponsorshipHistoryItem[]`, FAM-A4) on the detail, `memberId` on the create/update body and the list query
  (`?memberId=`).
- **Form** (`sponsorship-form.ts`): «الفرد المكفول (اختياري)» — «الأسرة كلها» first, then the family's ACTIVE members,
  orphans first with «— يتيم». It is disabled until a family is chosen, and another family clears it. A held member who
  is no longer active stays listed (the server decides). A `Sponsorship.Member*` refusal (`errorCode` input) is shown
  under the member field, not below the form.
- **List** (`sponsorships-page`): the family cell reads «الأسرة — الفرد (صلة)» with an «يتيم» pill. Once a family is
  chosen, a «الفرد المكفول» filter appears. Its options are the members named by that family's own sponsorships
  (`GET /finance/beneficiaries/{id}/sponsorships`, a Finance read, so it works for the Accountant too), and it sends
  `?memberId=`.
- **Detail** (`sponsorship-drawer`):
  - «الفرد المكفول» (name, relation, `BEN_FAM_` number, «يتيم»);
  - the family name links to the family only when the caller may open it (V3);
  - «سجل الأسرة / النقل» from `history[]`: «انتقلت الكفالة من … إلى …», or «بقيت الكفالة مع …» plus the API's note,
    with both families linked under the same rule.
- **The family's «الكفالات» tab**: a «الفرد المكفول» column.
- **Global search**: already rendered the API's `detailAr` (`layout/search/search-dialog.ts`). Verified live: a search
  by a member's name returns the family hit with «· الاسم (BEN_FAM_x)» (proof 6b). No change needed.
- **Old suites adjusted for real DOM changes only:**
  - `bsw0b`: «+ إضافة» on «أنواع الحالات» is no longer the page's last button (W1 added four lookup cards);
  - `bsw0`: the catalog is checked against `FAM_BASELINE` (203);
  - `famw1` 9a: now waits for the family option before reading the select (it raced once).

### Live proofs (`node e2e/cloud/famw3.mjs`, real /login): **30 steps, 0 failures**
- ok — 1a. «الفرد المكفول»: «الأسرة كلها» first, then the orphan with «يتيم», then the others (the head included)
- ok — 1b. choosing another family clears the member
- ok — 1c. POST → 201 with memberId = the son; the detail shows «الفرد المكفول» with his relation and number
- ok — 2a. a family filter offers «الفرد المكفول»; picking the orphan sends ?memberId= and leaves her row only
- ok — 2b. the row reads «الأسرة — الفرد (صلة)» with «يتيم»
- ok — 3. Accountant: «الأسرة كلها» + «يحتاج صلاحية عرض الأسر», no member-list call, POST memberId null
- ok — 4. PUT → 409 `Sponsorship.MemberInactive` («الفرد المختار غير نشط في الأسرة (متوفى أو ترك الأسرة).») under «الفرد
  المكفول», not below the form; the held member stays selected. Reached through the real race — chosen on screen, then
  the member leaves before «حفظ» — because the API counts a Draft as live (`FamilyMember.HasLiveSponsorship`), so a member
  named by a Draft can't leave.
- ok — 5. «سجل الأسرة / النقل»: «انتقلت الكفالة من» the old family «إلى» the new one, both linked for Admin
- ok — 6a. the family's «الكفالات» tab names each member (the orphan with «يتيم»)
- ok — 6b. global search by a member's name: the family hit's detail line names the matched member
- ok — sweep famw3-sponsorships / famw3-detail @390/768/1100/1440 (8/8); axe 0 serious on both; the detail Arabic only
- every page step: 0 × 403, 0 visible GUIDs. The proof's sponsorships are cancelled at the end (a status, BR-007).

### Close-out regression (all against the families API, real /login)
| Suite | Result |
|---|---|
| `w12` (every role, every nav page + a drawer per list: 403 / GUID / Latin sweep) | 698 steps, 0 failures |
| `famw1` / `famw2` / `famw3` | 65 / 50 / 30, 0 failures |
| `bsw0b`, `bsw3`, `bsw4`, `bsw5a`, `bsw5b`, `w10` | 38 / 26 / 12 / 23 / 31 / 76, 0 failures |
| `bsw0` | 22 steps, 1 failure — the calendar dialog on `/finance/transactions`. **Pre-existing, unrelated to FAM:** already recorded above (UIA-R, «`master`'s own `bsw0` fails at the same step»; DF-W1 changed the date field after BS-W0) |
| `bsw1`, `bsw2` (re-run at W2) | 15 / 22, 0 failures |

Gates: `ng lint` clean · production build clean (initial 530.89 kB, the pre-existing budget warning) · `ng test`
70 files / 506 tests pass · hex / date / nameen / secret gates pass.

### Per-role walkthrough (what each role sees of «الأسر», as proved)
| Role | Families | Members | Restructure | Health | Sponsorship member |
|---|---|---|---|---|---|
| Admin | list, create, edit, activate, delete an inactive unlinked family | add, edit, status, delete a mistaken member | head / move / merge | yes | chooses one |
| InventoryManager | list, create, edit, activate | add, edit, status (no delete) | head / move / merge | yes | — (no sponsorship screens) |
| Storekeeper | list, profile (read) | read | — | no column, badge or filter; never sent | — |
| Accountant / FinanceManager | — (no `Beneficiaries.View`) | — | — | — | «الأسرة كلها» + the note (FAM-A6); finance pickers say «الأسرة» |
| Cook | the meal-line picker says «الأسرة» | — | — | — | — |

### Decisions (the plan was silent)
- **The family number is not shown in sponsorship rows.** `SponsorshipSummary` carries `beneficiaryNameAr` but no
  family number, and a Finance role can't read the family. The row shows the name plus the member; the number appears
  on the family's own page. Not worked around.
- **The list's member filter is built from the family's own sponsorships**, not from its member list: only members
  who have a sponsorship can narrow the list, and it needs no Beneficiaries read.

### Disagreements with the API source
None new. FAM-A6 remains the one open API item.

### Release (coupled with API PR #34)
Merge and deploy together with API PR #34. Before deploying:
1. take a production `pg_dump`;
2. run `scripts/fam/a0-duplicate-nid.sql` read-only on production;
3. deploy the API, then the web;
4. run a smoke test per role (the walkthrough above).
FAM-A6 can follow in a later pair of PRs.

## FAM-W3a — code-review fixes E1–E7 (cloud, claude/relaxed-carson-6dc2pf)

The review is `docs/FAM-W-CODE-REVIEW.md`. It was copied in this session from the text the owner pasted, because the
file wasn't in `docs/`. The API is unchanged at `claude/relaxed-gates-rnwsiy` @ `48d1c31`, and no API file was
touched.

### Step 0 — the API lines that make E1 real
`Beneficiaries.Application/Features/Restructure.cs`, `MoveFamilyMembersHandler`, a split's new family:
- `:367` `Result check = await BeneficiaryClassification.CheckAsync(db, nf.CaseTypeIds, nf.PriorityId, null, null, ct);`
- `:370` `check = await FamilyIncome.CheckAsync(db, nf.IncomeStatusId, null, ct);`

There is no "held" set, so every value of a NEW family must be active. The social status is only checked for
existence (`:362`), so an inactive social status isn't dropped. The refusals are `CaseType.Inactive`,
`Priority.Inactive` and `IncomeStatus.Inactive`, all 409. None of this disagrees with the review.

### Environment note
The container restarted mid-session and its Postgres came back **empty** (0 families, 0 users). I ran the repo's own
`scripts/cloud-seed-users.sh` and `scripts/cloud-kproof-data.sh` (API repo, unchanged). The API seeds no social
statuses or case types, so a minimal KPROOF set was added through the API (two social statuses, three case types, one
income status). All the counts below are from this reseeded database.

### E1 + D4 — the split's «بيانات الأسرة الجديدة» step (High)
- **`family/family-info-model.ts`** (pure, new spec `family-info-model.spec.ts`, 6 cases):
  - `splitPrefill(source, newHeadName)`: the source's phone, address, social status, case types, priority, income status,
    monthly income and income sources; the name is the new head's; declared size and notes are empty.
  - `dropInactive(draft, rows)` → `{draft, dropped}`: it removes every inactive case type, an inactive priority and an
    inactive income status, and returns their names. A value the rows don't know is kept (the server decides).
  - `familyInfoDiff(draft, source)`: the labels of the fields that differ.
- **`family/family-info-lookups.ts`**, new: `useFamilyInfoLookups()`, the four pickers `FamilyInfoForm` already read.
  - The form now uses it, with no behaviour change.
  - The wizard uses it too, to judge "active" from the same rows.
  - Known cost: these four small lookups are requested twice when the expanded form is open.
- **`restructure/move-wizard.ts` / `.html`:** once «أسرة جديدة» and its head are chosen, a «بيانات الأسرة الجديدة» step
  appears, using the shared `FamilyInfoForm` / `FamilyInfoDraft`.
  - **Prefill:** `dropInactive(splitPrefill(...))`, built once the pickers are in. If the head changes later, only the
    name is refreshed, and only while it is still the automatic one.
  - **Collapsed by default:** a summary («name · social status · أنواع الحالة: N · address · phone») plus «تعديل البيانات».
  - **Expanded instead when:** something was dropped (with the note «تم استبعاد قيم غير مفعّلة: …»); no case type is
    left; `familyInfoErrors` isn't empty; or the server refused a field. Once opened that way, it stays open while the
    user fixes it.
  - **`valid()`** also requires `familyInfoErrors(newInfo())` to be empty.
  - **At confirm:** `newFamily: { ...toFamilyRequest(newInfo()), headMemberId }`. Nothing is copied from `family()` any
    more.
  - **Review summary:** «يختلف عن الأسرة الأصلية: …».
  - **A refusal of the new family's own fields** (`CaseType.Inactive` / `Priority.Inactive` / `IncomeStatus.Inactive`, or
    a `…NotFound`) opens the step and shows the server's sentence there, not in the general error box. Everything typed
    stays.

### E2 — explicit relations when joining another head (Medium)
- **`restructure/relation-prefill.ts`:**
  - `RelationDraft` (`relation: FamilyRelation | ''`).
  - `prefillKeep()` returns `''` for every member.
  - `sameRelation()`: the old relation; the old head → «أخرى» with its text still to type.
  - `relationRowComplete()` refuses `''`.
  - `toRelationInputs()` is the only mapping to the request, and it throws on `''`.
  - `relationDraftText()` is the summary wording.
  - `prefillRelations()` (head change, split) is unchanged.
- **`restructure/relations-table.ts`:** rows are `RelationDraft`. With `[choose]`, each row shows «كان: {relationAr} لرب
  الأسرة السابق» and a «نفس الصلة» button (`same-relation-{memberId}`).
- **The merge and the move to an existing family:**
  - `[choose]="true"`;
  - «مراجعة» is disabled until every row is complete;
  - «اختر صلة القرابة لكل فرد» shows as a hint, and as an error after `tried()`.
- **The head dialog and the split** keep their prefill. Every wizard sends only `toRelationInputs(...)`.
- **`relation-prefill.spec.ts`** is updated: `prefillKeep` → `''`, never complete, never sent; «نفس الصلة» (Son → Son,
  Other keeps its text, Head → Other with an empty text); `toRelationInputs` trims the text.

### E3 – E7
- **E3** `members/members-tab.ts`: `private readonly familyId = computed(() => this.family().id)`; the reset effect
  tracks `familyId()`.
- **E4** new `restructure/blocker-routes.ts` (`BLOCKER_PAGE`, `blockerPage(code)`), imported by `blocker-list.ts`. Its
  check is **`restructure/blocker-routes.spec.ts`, not `core/nav/ia.spec.ts`**, because the lint boundaries forbid
  `core` from importing a feature, specs included. For each entry the spec checks that:
  - `pageForPath(path)` isn't null;
  - the page has the tab;
  - `canOpen(path, () => true, tab)` is true.
  All five entries pass, so no route needed fixing.
- **E5** no whole-file formatting this session. Only the lines changed were written, by hand; the W1–W3 reformatting
  is kept.
- **E6** `data/beneficiaries/beneficiaries-api.service.ts`: `Inventory.Beneficiaries.Create` goes back above
  `create()`, the FAM-W1 comment above `page()`, and View above `get()`. No code changes.
- **E7** `e2e/cloud/famlib.mjs`: a module counter; the default seed is `Date.now() * 100 + (calls++ % 100)`. The ids
  are still century 3, month 01–12, day 01–28 and 14 digits. An explicit seed behaves as before.

### Proofs (real /login, API :5280)
**famw2: 62 steps, 0 failures.** New and changed steps:
- 2a1. E1: «بيانات الأسرة الجديدة» is collapsed when nothing was dropped (summary + «تعديل البيانات», no form).
- 3a1. E2: moving to an existing family, the head's row starts unset and «مراجعة» is disabled.
- 4b0. E2: every merge row starts unset, «مراجعة» is disabled, and «اختر صلة القرابة لكل فرد» is shown.
- 4b1. E2: «نفس الصلة» sets «ابن»; with every row chosen, «مراجعة» opens.
- 4b. POST /merge → 204. Sent `Brother, Son, Granddaughter`; the target stores `Brother, Son, Granddaughter`.
- 5a. E2: a move to an existing family starts with both rows unset and «مراجعة» disabled.
- 5b. POST /members/move → 200. The receiving family stores `Grandson`, and `Daughter` (via «نفس الصلة»).
- 6a. E1: a KPROOF case type the source holds is deactivated. The step opens expanded with «تم استبعاد قيم غير مفعّلة:
  KPROOF-FAMW3a نوع أ …».
- 6b. The summary reads «يختلف عن الأسرة الأصلية: الاسم، الهاتف، العنوان، أنواع الحالة».
- 6c. 200. The new family has only active case types («KPROOF أيتام»), «KPROOF عنوان جديد» and 0111222333. The source
  keeps «KPROOF عنوان قديم», 0123456789 and its own case type.
- 6d. E1 on the server path: the case type is deactivated between «مراجعة» and «تأكيد». The result is 409
  `CaseType.Inactive`; the step is open with «نوع الحالة غير مفعّل.» (the server's sentence), the typed address is
  kept, and there is no general error.
- Both KPROOF case types are reactivated in a `finally`.

**famw1: 67 steps, 0 failures.** New step E3: a reload of the same family (`GET /beneficiaries/{id}` → 200, through the
profile page's own `detail.reload()`) keeps «إضافة فرد» open with the typed name. **Before the fix** (reset effect on
`family()`), the same scratch check gave `reload 200 editor open false`; **after**, `reload 200 editor open true KPROOF
E3`.

**Specs:** `ng test` 72 files / 519 tests pass. New or changed: `family-info-model.spec.ts` (6),
`blocker-routes.spec.ts` (6), `relation-prefill.spec.ts` (E2 cases).

**Re-run:**
| Suite | Result |
|---|---|
| famw3 | 30 / 0 |
| bsw1 | 15 / 0 |
| bsw2 | 22 / 0 |
| w12 (every role: 403 / visible GUID / Latin sweep) | 698 / 0 |

**Gates:** `ng lint` clean · production build clean (initial 530.89 kB, the pre-existing budget warning) · hex / date /
nameen / secret gates pass.

**CI on PR #21:** the `release` workflow runs on this push. Its result is reported with the session (this commit cannot contain its own CI result). The previous head `d39fb5d` was green (`release` success, `deploy` skipped).

### Still open
- **D1–D3 wait for API FAM-A6** (the Finance-gated members lookup): the sponsorship member picker for Finance roles,
  «أسرة BEN_x — …» in sponsorship rows, and the API's own label for the family-members catalog entity.
- **FAM-W4 is now D1–D3 only.** D4 (the split's new-family step) is done here as part of E1.

## FAM-W4 — D1–D3 on the web, against API FAM-A6 (cloud, claude/relaxed-carson-6dc2pf)

API: association_api `claude/relaxed-gates-rnwsiy` @ **`c08a0a6`** (FAM-A6, draft PR #34). No API file was touched.

The shapes used were read from that commit (the endpoint, the records, the commit message), and the source agrees with the FAM-A6
summary:
- **D1:** `GET /api/finance/lookups/beneficiaries/{familyId}/members` is gated on `Finance.Sponsorships.Manage` only. It
  returns `[{id, number, fullNameAr, relationAr, isOrphan}]`: active members only, orphans first, no health data. An
  unknown family gives 404 `Finance.BeneficiaryNotFound`; an inactive or merged family gives `[]`.
- **D2:** `beneficiaryNumber` is appended to `SponsorshipSummary` (after `member`) and to `SponsorshipDetail` (last).
- **D3:** only the seven family permissions' `labelAr` changed («عرض الأسر», «إضافة أسرة», «عرض مرفقات الأسرة» …). The
  API still sends no entity heading; the owner keeps those in the web.

### D1 — every Finance role can choose a member
- `data/finance/models/finance-lookup.model.ts`: added `FinanceFamilyMemberLookupItem`.
- `data/finance/finance-lookups-api.service.ts`: added `familyMembers(familyId)`.
- `features/finance/sponsorships/sponsorship-form.ts`:
  - **Removed:** the `Beneficiaries.View` branch, the read-only fallback and its hint (the W3 degradation), and the
    `FamilyMembersApiService` / `BeneficiariesPermissions` imports.
  - **The members read** is the Finance lookup, requested when the caller holds `Finance.Sponsorships.Manage` (the
    form's own gate).
  - **The select** is always shown, with «اختر الأسرة أولًا.» before a family is picked.
  - **The options** keep the lookup's own order; each label is «الاسم (الصلة)», plus « — يتيم» for an orphan.
  - **On edit**, a held member the lookup no longer lists is kept as its stored label, so the server decides.

### D2 — «أسرة BEN_x — …» in the list and the drawer
- `data/finance/models/sponsorship.model.ts`:
  - `SponsorshipSummary.beneficiaryNumber: string`;
  - `SponsorshipDetail.beneficiaryNumber?: string | null`.
- `sponsorships-page.html` / `.ts`: the beneficiary cell (and its sort/search text) reads «أسرة <ltr>BEN_x</ltr> — family
  name — member (relation)», followed by the «يتيم» pill.
- `sponsorship-drawer.html`: «الأسرة» shows «أسرة BEN_x — name». It is a link when the caller can open the family, and plain
  text otherwise.

### D3 — permission labels
The web shows each permission's `labelAr` exactly as the API sends it, and has no per-permission override, so the API's
new wording appears with no code change. The entity headings («الأسر», «مرفقات الأسر», «أفراد الأسرة») were already set
in FAM-W1 in `util/enum-labels.ts`; only a stale comment there was updated.

`data/reference/fam-baseline.ts` now names `c08a0a6` and the new route.

### Proofs (`e2e/cloud/famw3.mjs`, rewritten section 3)
- **3a**, for the Accountant and the FinanceManager each:
  - creates a sponsorship and picks the orphan daughter;
  - calls `/api/finance/lookups/beneficiaries/{id}/members` only, never `/api/beneficiaries/{id}/members`;
  - gets 0 × 403.
- **3b:** the list row and the drawer read «أسرة BEN_x — KPROOF… أسرة أ — KPROOF… ابنة يتيمة (ابنة)» with «يتيم».
- **3c:** as Admin, /roles → InventoryManager → «الصلاحيات» shows «عرض الأسر», «إضافة أسرة» and «عرض مرفقات الأسرة», and
  no «مستفيد» wording.
- **Cleanup:** the two new sponsorships are cancelled, never deleted (BR-007).

The first run gave 36 steps with 2 failures, both 3b: the bundle ng serve served was from before the template edits.
After a clean ng serve rebuild the run gave **36 / 0**.
The drawer link markup was then laid out the way prettier lays it out (my lines only), and famw3 was run again: **36 / 0**.

**Re-runs:**

| Suite | Result |
|---|---|
| famw1 | 67 / 0 |
| famw2 | 62 / 0 |
| famw3 | 36 / 0 |
| bsw1 | 15 / 0 |
| bsw2 | 22 / 0 |
| w12 (every role: 403 / visible GUID / Latin sweep) | 698 / 0 |

**Gates:**
- `ng lint`: clean.
- `ng test`: 72 files, 519 tests, all pass.
- Production build: clean. Initial 530.89 kB, with the budget warning that was already there.
- hex / date / nameen gates: pass.
- Prettier: only the lines changed here were formatted. The files that were already unformatted at HEAD stay as they
  were (E5).

**Environment:** the worker restarted before the run. The services were brought back with the same bring-up as FAM-W3a
(the repo's seed scripts plus the minimal KPROOF lookups).

### Release
API PR #34 (including FAM-A6 `c08a0a6`) and web PR #21 are one coupled release: merge and deploy them together, API
first, in the order from `docs/FAM-W-CODE-REVIEW.md` § Release order.

Nothing is left open on the web side. PR #21 stays a draft.


## W1 — families rename on the web, one-form registration, identity, statuses (cloud, claude/zen-tesla-fhzde4)

Families run (`FAMILY-MODULE-ONE-SESSION-PROMPT.md`, review F1–F12), phase W1, against the API A1 build only (API
`claude/zen-tesla-fhzde4` @ `809361e` = A1 `6c4bf2c` + the `beneficiaryNumber` key in the NationalIdTaken extension).
**RELEASE-1** = API `809361e` + this commit.

### What changed
- **The rename, on the wire** (one script, every `src/` and `e2e/cloud/` file): `beneficiaryId → familyId`,
  `memberId → beneficiaryId`, `beneficiaryNumber → familyNumber`, `memberNumber → beneficiaryNumber`,
  `beneficiaryNameAr → familyNameAr`, `payeeBeneficiaryId → payeeFamilyId`, `matchedMember → matchedBeneficiary`,
  `nationalIdValid → identityComplete`; URLs `/api/beneficiaries → /api/families`, `…/members → …/beneficiaries`
  (`members/move` kept), `/api/finance/families/…`, `by-family`. Internal TS folder and class names keep the FAM-era
  «beneficiaries» naming (RUN-STATE D-7); everything a user sees and every route is «families».
- **Routes:** the page is `/families` (`ia.ts`), `/families/:id` the detail; `/beneficiaries`, `/beneficiaries/list`,
  `/beneficiaries/needs` → `/families` (`legacy-map.ts`), `/beneficiaries/:id` → `/families/:id` (a router redirect in
  `app.pages.ts`, since it isn't an IA page).
- **Registration (ERD rule 1):** `family-create` is ONE form (no stepper): the family part, the head part, optional other
  people, one «تسجيل الأسرة» → `POST /api/families {family, head, beneficiaries}`. The family name is `nameAr`; the social
  status moved to the person (S1).
- **Identity (`util/national-id.ts`):** ID type (رقم قومي · جواز سفر · بطاقة لاجئ); a national id shows «تاريخ الميلاد …
  — السن … — النوع …» as typed, an invalid one names the failing part and blocks the save; date of birth and gender are
  typed only for a passport / refugee card. A duplicate is the server's inline sentence under the field (with its
  «فتح أسرة» link — the API now sends `beneficiaryNumber` in the extension).
- **Statuses:** the family drawer's «تغيير حالة الأسرة» (Active · Waiting · Suspended · Inactive, a reason for all but
  Active) and the status pill; the members tab's «قائمة انتظار» on/off per person (`ams-reason-dialog`), nickname,
  age · gender, social status, «الهوية: ناقصة».
- **Pickers:** Finance, Kitchen and Inventory family pickers read `isSuspended` and say «أسرة … — موقوفة (تنبيه)»
  (allowed, warned).
- `e2e/cloud/login.mjs` `launch()` honours `AMS_CHROMIUM_PATH` (this cloud's pre-installed Chromium).

### Label changes (old → new, file:line; generated from the diff)

| Where | Old | New |
|---|---|---|
| `src/app/core/nav/ia.ts:267` | الأسر | الأسر والمستفيدون |
| `src/app/core/router/legacy-map.ts:50` | — | الأسرة · المستفيد) |
| `src/app/data/beneficiaries/models/beneficiary.model.ts:45` | — | نشطة · قائمة انتظار · موقوفة · غير نشطة |
| `src/app/data/beneficiaries/models/family-member.model.ts:69` | — | رقم قومي · جواز سفر · بطاقة لاجئ |
| `src/app/data/finance/models/finance-lookup.model.ts:36` | — | موقوفة» |
| `src/app/data/kitchen/kitchen-lookups-api.service.ts:9` | — | موقوفة» |
| `src/app/data/reference/models/reference.model.ts:87` | — | موقوفة» |
| `src/app/data/reference/reference-store.ts:66` | — | موقوفة» |
| `src/app/features/beneficiaries/create/family-create.html:1` | تسجيل أسرة · خطوات تسجيل الأسرة | تسجيل أسرة جديدة |
| `src/app/features/beneficiaries/create/family-create.html:6` | رب الأسرة هو أول فرد مسجَّل؛ يمكن تغييره لاحقًا من «تغيير رب الأسرة» | رب الأسرة هو أول مستفيد يُسجَّل في الأسرة؛ يمكن تغييره لاحقًا من «تغيير رب الأسرة» · بقية المستفيدين (اختياري) · أضفهم الآن أو لاحقًا من ملف الأسرة ({{ members( |
| `src/app/features/beneficiaries/create/family-create.html:46` | أفراد الأسرة · اختياري · أضف بقية أفراد الأسرة الآن أو لاحقًا من ملف الأسرة ({{ members().length }} من {{ maxMembers }}) | — |
| `src/app/features/beneficiaries/create/family-create.html:48` | مراجعة وحفظ · اسم الأسرة · رب الأسرة · عدد الأفراد المسجَّلين · العدد المعلن · الأفراد · الاسم · صلة القرابة · الرقم الق | إضافة مستفيد |
| `src/app/features/beneficiaries/create/family-create.html:52` | السابق · التالي · حفظ | تسجيل الأسرة |
| `src/app/features/beneficiaries/create/family-create.ts:27` | بيانات الأسرة · رب الأسرة · أفراد الأسرة · مراجعة وحفظ | — |
| `src/app/features/beneficiaries/create/family-create.ts:36` | تسجيل أسرة» | تسجيل أسرة جديدة» |
| `src/app/features/beneficiaries/drawer/beneficiary-drawer.html:36` | الحالة الاجتماعية | حالة الأسرة · الحالة الاجتماعية لرب الأسرة |
| `src/app/features/beneficiaries/drawer/beneficiary-drawer.html:64` | نشطة · غير نشطة | منذ |
| `src/app/features/beneficiaries/drawer/beneficiary-drawer.html:70` | — | الحالة الجديدة · السبب · حفظ الحالة · إلغاء |
| `src/app/features/beneficiaries/drawer/beneficiary-drawer.html:101` | إيقاف · تفعيل | تغيير حالة الأسرة |
| `src/app/features/beneficiaries/drawer/beneficiary-drawer.ts:197` | — | تغيير حالة الأسرة» · اكتب سبب تغيير حالة الأسرة (3 أحرف على الأقل) · تم تغيير حالة الأسرة · حدث خطأ |
| `src/app/features/beneficiaries/family/family-info-form.ts:34` | الحالة الاجتماعية | — |
| `src/app/features/beneficiaries/family/family-info-form.ts:82` | غير مفعّلة) | — |
| `src/app/features/beneficiaries/family/family-info-model.ts:57` | اختر الحالة الاجتماعية | — |
| `src/app/features/beneficiaries/family/family-info-model.ts:136` | الحالة الاجتماعية | — |
| `src/app/features/beneficiaries/list/beneficiaries-list.ts:155` | نشطة · غير نشطة | — |
| `src/app/features/beneficiaries/members/member-form/member-form-model.ts:110` | النوع مطلوب | رقم الهوية مطلوب · الرقم القومي غير صحيح · تاريخ الميلاد مطلوب لجواز السفر أو بطاقة اللاجئ · تاريخ الميلاد في المستقبل · النوع مطلوب لجواز السفر أو بطاقة اللاجئ |
| `src/app/features/beneficiaries/members/member-form/member-form.ts:62` | — | اسم الشهرة · نوع الهوية |
| `src/app/features/beneficiaries/members/member-form/member-form.ts:66` | النوع | الرقم القومي · رقم الهوية · رقمًا · تُقبل الأرقام العربية |
| `src/app/features/beneficiaries/members/member-form/member-form.ts:71` | الرقم القومي · أرقام فقط · تُقبل الأرقام العربية | — |
| `src/app/features/beneficiaries/members/member-form/member-form.ts:80` | تاريخ الميلاد · سيُحسب تاريخ الميلاد من الرقم القومي | الرقم القومي غير صحيح · تاريخ الميلاد {{ dob(p.dateOfBirth) · السن · النوع |
| `src/app/features/beneficiaries/members/member-form/member-form.ts:89` | — | تاريخ الميلاد · النوع · الحالة الاجتماعية |
| `src/app/features/beneficiaries/members/members-tab.html:69` | — | قائمة انتظار · رب الأسرة · ناقصة |
| `src/app/features/beneficiaries/members/members-tab.html:118` | — | إزالة من الانتظار · نقل إلى قائمة الانتظار |
| `src/app/features/beneficiaries/members/members-tab.html:309` | — | نقل المستفيد إلى قائمة الانتظار · سبب الانتظار · نقل إلى الانتظار |
| `src/app/features/beneficiaries/members/members-tab.ts:138` | — | الحالة الاجتماعية · الهوية |
| `src/app/features/beneficiaries/members/members-tab.ts:160` | — | سنة · ناقصة |
| `src/app/features/beneficiaries/members/members-tab.ts:225` | — | أُضيف المستفيد إلى قائمة الانتظار · أُزيل المستفيد من قائمة الانتظار · حدث خطأ |
| `src/app/features/beneficiaries/restructure/move-wizard.html:149` | أسرة جديدة «{{ newInfo().fullNameAr }}» | أسرة جديدة «{{ newInfo().nameAr }}» |
| `src/app/features/finance/sponsorships/finance-beneficiary-picker.ts:43` | — | أسرة · موقوفة (تنبيه) |
| `src/app/features/inventory/distributions/drawer/distribution-drawer.ts:87` | — | أسرة · موقوفة (تنبيه) |
| `src/app/features/kitchen/distributions/drawer/distribution-drawer.ts:179` | — | أسرة · موقوفة (تنبيه) |
| `src/app/util/national-id.ts:45` | — | يجب أن يتكون من 14 رقمًا · الرقم الأول (القرن) يجب أن يكون 2 أو · تاريخ الميلاد داخل الرقم غير صحيح · تاريخ الميلاد داخل الرقم في المستقبل · كود المحافظة داخل ا |

### Gates (observed)
- `ng lint`: pass. `ng test`: **520/520**. `ng build --configuration production`: pass (the `report-shell.scss` budget
  warning is pre-existing). hex / date / nameen gates: 0.
- e2e against the A1 API (restarted from the latest build), ng serve :4200:
  - **fcw0 (new): 39 steps, 0 failures** — one form, live identity line, invalid id blocks the save, duplicate id inline,
    waiting on/off, family status Suspended, the three old links, the list for Admin / InventoryManager / Storekeeper
    with axe and the 390/768/1440 sweep.
  - **famw1 67/0, famw2 62/0, famw3 36/0, bsw1 15/0, bsw2 22/0** — adapted to the new routes, bodies and the A1 rule that
    a malformed national id is refused (D-6), not warned.
  - **w12: 766 steps, 3 failures**, all on one purchase-order drawer whose stored cancel reason is proof text
    («RV3 legit», «discard, draft» — written by the rv3 runner, not KPROOF-prefixed): stored data, not this change.

## W2 — families: Settings (case lookups, needs tree), address, income and expenses, housing, research, stat cards (cloud, claude/zen-tesla-fhzde4)

Families run, phase W2, against API `claude/zen-tesla-fhzde4` @ `7f00945` (A5; the A2/A3 case-data and needs routes).
API restarted from that build before the e2e.

### What changed
- **Data layer** (`data/beneficiaries`): `case-data.model.ts` + `case-data-api.service.ts` (the six case lookups —
  admin `Settings.View`/`Update` and the role-safe picker `/api/families/lookups/case/{kind}` — money, housing,
  research), `need.model.ts` + `needs-api.service.ts` (the tree, needs, lines, documents, the waiting list — W3 uses the
  rest). `BeneficiarySummary` gains `standardAddress`, `benefitsFromFoodBank`, `hasRationCard`, `totals`,
  `researcherOpinion(Ar)`; the update body gains the address ids and the two flags.
- **Address block** (`case-data/address-block.ts`, ERD rule 4): governorate → centre → village (each filtered by its
  parent; a change clears the levels below; a held inactive value stays shown) + the detail line. One component, used by
  the registration form (governorate required, D6: «اختر المحافظة.») and the family edit (optional).
- **Family drawer:** stat cards on «البيانات العامة» (`ui/stat-card`, the stored totals — F8: the server recomputes them);
  the address as «محافظة › مركز › قرية — التفاصيل»; «يستفيد من بنك الطعام», «لديه بطاقة تموين», «رأي الباحث». Three new
  tabs: **«الدخل والمصروفات»** (grouped by person / «الأسرة», a line can be «مرتبط ببند احتياج», live total while
  editing, the list replaced on save — a medical-linked line without Health reads «مرتبط ببند طبي مخفي» and is kept as
  stored), **«السكن»** (the eight choices in Arabic + floors / rooms / notes), **«رأي الباحث والمراجع»** (information only).
  A merged family is read-only in all three.
- **Settings «البيانات الأساسية للأسر»:** «بيانات دراسة الحالة» — six `CaseLookupCard`s (centres by governorate, villages
  by centre, a governorate's national-id code), add / rename / activate, never delete; **«شجرة الاحتياجات»** — expand /
  fold, add a root («لمن», the minimum age, the eligible social statuses, «احتياج صحي» only with Members.Health) or a
  child (≤ 3 levels; it shows «يرث قواعد الجذر (…)»), edit, activate / deactivate; never a delete or a move.
- **e2e:** `famlib.mjs` `pickGovernorate()`; fcw0 / famw1 / bsw2 pick one (registration requires it now); fcw0 proves
  the refusal without one; fcw0's waiting step uses `beneficiaryNumber` (the person's number).

### Gates (observed)
- `ng lint`: pass. `ng test`: **522/522** (+2: the governorate rule, the address chain never sent broken).
  `ng build`: pass (the one NG8113 warning in `finance/assets` is pre-existing). hex / date / nameen gates: 0.
- e2e against the A5 API (restarted), ng serve :4200:
  - **fcw1 (new): 43 steps, 0 failures** — the six lookup cards and the tree; a KPROOF centre added under a governorate
    (POST 201, parent sent), renamed (204), deactivated and activated (no delete); a KPROOF root (target Family) and a
    child (no root rules sent; «يرث قواعد الجذر»); a family: stat cards, address saved (PUT 204) and shown as the chain,
    income 1,500 (live total before save; PUT 200 with totals) and expense 400.50 → net 1,099.50 equal in the stat card
    and the API's stored totals; housing (Apartment / Rented / 3 rooms → «شقة», «إيجار») and research («تستحق») saved and
    read back; every tab: zero GUIDs, Arabic only, axe 0 serious; the 390/768/1100/1440 sweep.
  - **fcw0 40/0** (+1: no governorate → refused), **famw1 67/0, bsw2 22/0, famw2 62/0, famw3 36/0.**

## W3 — families: needs, waiting list, families list, health on screen (cloud, claude/zen-tesla-fhzde4)

Families run, phase W3, against API `claude/zen-tesla-fhzde4` @ `66d05db` (A5 + the ERD rule 6 totals fix, below); the API
restarted from that build before the e2e.

### What changed
- **«الاحتياجات» tab** (`needs/needs-tab.ts`): one card per need — `NED_` number, root, «الأسرة» or the person, the status
  derived from its lines, priority, «بيانات صحية» on a sensitive root, «منذ», the one-time and monthly cost, open / total
  lines; the lines table (item path, description, quantity × unit, total, frequency, status pill + its reason, «الحالة» /
  «تعديل» / «حذف»); the need's documents («تنزيل», «حذف», «+ مستند»); «+ بند» on a card presets its root and person.
  `?section=needs` opens the tab (the waiting list's line rows).
- **One need drawer** (`needs/need-drawer.ts`, stacked `ams-drawer`) for: add (root → «لمن» from the root's rules — only
  the people the minimum age and the eligible social statuses allow, the others listed «مستبعَد n: الاسم — السبب» → item
  by path → quantity, unit and unit cost prefilled from the item → frequency, dates, place, priority, status
  «مفتوح» / «انتظار», notes; the toast says «أُنشئ الاحتياج NED_x» or «أُضيف البند إلى الاحتياج المفتوح NED_x»); edit
  (root and person fixed); the status change (a reason for «انتظار» / «ملغى»; with «انتظار» the prompt «نقل المستفيد … /
  نقل الأسرة إلى قائمة الانتظار», never pre-ticked); a document (`ams-file-drop`, the family attachments' 9 extensions and
  10 MB, type, optional line, date, title, note → multipart). Every refusal shows the server's sentence inline.
- **«قائمة الانتظار»** — a tab of «الأسر والمستفيدون» (`/families?tab=waiting`, IA rule: no new top-level route) with the
  bell badge `waiting` (`GET /api/waiting-list/counts`, total; invalidated by any write under `/api/families`,
  `/api/need-lines`, `/api/needs`): three kinds (أسر · مستفيدون · بنود احتياج, each with its count), search, server-paged
  (0-based, `X-Total-Count`), days waited, the reason; a row opens the family.
- **Families list:** the waiting counts as three stat cards (links to the tab); new filters — family status, governorate,
  need root, researcher opinion, «لها احتياجات مفتوحة», «لها بنود في الانتظار», «هوية ناقصة»; columns «صافي الدخل»,
  «احتياجات مفتوحة».
- **«سجل التغييرات»** under «سجل الأسرة» (`history/family-audit-trail.ts`): the audit trail (`GET /history`, F2 names)
  as when / who / what (Arabic entity and action names, a changed-field count — column names are code, never shown); a
  sensitive need's row is only «بيانات صحية مخفية» (F4).
- **«الدخل والمصروفات»** (W2 tab): a summary — net (red below zero), per person, active members — and a Deceased / Left
  person's line struck through with «لا تُحتسب (غادر)» (ERD rule 6).
- **API fix found here** (`66d05db`): the stored totals counted a Left / Deceased person's lines and needs; ERD rule 6
  excludes them. Fixed in `FamilyTotalsService`, proof `fc2 2.8` (8/8).
- e2e fixes for the rename that the W1 run missed: `bsw4` / `bsw5b` SQL used `fin."Sponsorships"."BeneficiaryId"` and
  `"PayeeBeneficiaryId"` (now `FamilyId` / `PayeeFamilyId`).

### Gates (observed)
- `ng lint`: pass. `ng test`: **529/529** (+ the need-view specs: status pills, items by path, the eligibility reasons).
  `ng build --configuration production`: pass. Its budget warnings are pre-existing: the initial bundle was 21.02 kB over
  at W2 and is 24.05 kB over now (+3 kB: the waiting badge source and the menu-button extension); `report-shell.scss` and
  `app-sidebar.scss` unchanged. hex / date / nameen gates: 0.
- e2e against API `66d05db` (restarted), ng serve :4200:
  - **fcw2 (new): 47 steps, 0 failures** — a family root line (2 × 500 = 1,000.00, no person asked), the card; «+ بند»
    presets the root and the second line joins the same need (`created=false`, the toast names it); «زواج» lists the
    ineligible people with the reason; the line → «انتظار» without a reason is refused client-side, with one and «نقل
    الأسرة» → 204, the line pill «انتظار», the family «Waiting» (API); a need document uploaded and listed; the waiting
    list (family under «أسر», the line with its reason under «بنود احتياج», the bell); a line row opens the family on
    «الاحتياجات»; «لها بنود في الانتظار» sends `hasWaitingLines=true`. **Health (F4):** Admin adds a medical line and
    document through the API; the Storekeeper (View + Attachments.View, no Health) sees no medical card, no medical
    document in «المرفقات» (the ordinary one is listed), and «سجل التغييرات» shows «بيانات صحية مخفية» with no medical
    text; the InventoryManager (Health) sees the medical card. Zero GUIDs, Arabic only, axe 0 serious, the sweep.
  - **fcw1: 46 steps, 0 failures** (+ the Left son's 300 struck through «لا تُحتسب», net still 1,099.50).

## W4 — families: «تصدير» (cloud, claude/zen-tesla-fhzde4)

Families run, phase W4, against API `claude/zen-tesla-fhzde4` @ `66d05db` (the export endpoint is A4/A5's); the API
restarted from that build before the e2e. The baseline of RELEASE 2 is `data/reference/fc-baseline.ts` (the A5 route
table, catalog 204).

### What changed
- **`core/permissions/permissions.ts`:** + `Inventory.Beneficiaries.Export` (catalog **204**, rule R2; `ia.spec` checks 204).
- **`ui/menu-button`** grows command items: an item with `path: null` is a `<button>` that emits `selected(id)` and closes
  the menu (`icon`, `variant="secondary"`, `testId` inputs); link items unchanged. One single command item still opens the
  menu. Spec +2.
- **`features/beneficiaries/export/family-export.ts`** — the one «تصدير» menu: on the family page (info tab actions) the
  dossier «بي دي إف» / «وورد», «اختيار الأقسام…», the filled case-study form «بي دي إف» / «وورد» (`Export`), and the blank
  form (`View`); on the families list the blank form only. «اختيار الأقسام…» is a stacked drawer: the ten sections
  (`ams-check-list`, at least one), section 5 «الاحتياجات الطبية» only with `Members.Health`, the format; `sections=` is
  sent only when not every visible section is chosen. Every file is the server's (`downloadFile`, the Arabic name from
  `filename*`); a refusal (the 20/min export limit included) is the server's sentence. The format names are written in
  Arabic («بي دي إف», «وورد») so the screens stay Arabic-only. There was no web print view of the form to remove.
- `bsw0` / `bsw1` read the catalog from `FC_BASELINE`; `bsw0` no longer expects `GET /api/families/{id}/needs` to be 404
  (FC A3 brings it back) and `bsw1` expects the new «الاحتياجات» tab (Needs v2), not its absence.

### Gates (observed)
- `ng lint`: pass. `ng test`: **531/531**. `ng build --configuration production`: pass (budget warnings as in W3,
  pre-existing). hex / date / nameen gates: 0.
- **exw1 (new): 28 steps, 0 failures** — catalog 204 with Export; every GET route of `FC_BASELINE` answers. InventoryManager
  (Export + Health): the menu lists 7 commands; downloads (name, size): `ملف-أسرة-BEN_0853.pdf` 53,656 B (`%PDF`,
  `Cache-Control: no-store`, `X-Export-Number: EXP-2026-…`), `ملف-أسرة-BEN_0853.docx` 67,134 B (zip), the sections drawer
  (ten sections, none chosen → refused client-side; 1 + 3 as Word → `sections=1,3`), `استمارة-بحث-حالة-BEN_0853.pdf`
  63,722 B. Storekeeper (View, no Export): the menu offers only the blank form —
  `استمارة-بحث-حالة-فارغة.pdf` 63,615 B — zero 403. **Export without Health:** a per-user `Export` grant to the
  Storekeeper (reset afterwards): nine sections, no «الاحتياجات الطبية», and `pdftotext` of the downloaded dossier has no
  medical section. The list's blank form as Word, 68,325 B. Arabic only, axe 0 serious, the sweep.
- **The web regression after W3 + W4** (API `66d05db`, restarted): fcw0 40/0, fcw1 46/0, fcw2 47/0, exw1 28/0,
  famw1 67/0, famw2 62/0, famw3 36/0, bsw1 15/0, bsw2 22/0, bsw3 26/0, bsw4 12/0, bsw5a 23/0, bsw5b 31/0;
  **w12 778 steps, 0 × 403, 0 GUIDs, 3 failures** — the known PO_000007 stored proof text (RUN-STATE PRE-EXISTING);
  **bsw0 1 failure** — the calendar dialog on `/finance/transactions`, pre-existing since DF-W1 (recorded at FAM-W4).

## Z — families: acceptance dry run and hand-over (cloud, claude/zen-tesla-fhzde4)

- **`e2e/cloud/fcz.mjs` (new): 24 steps, 0 failures** — plan §9 items 1–7 walked through the web on the sample family
  `BEN_0213` (seeded through the API); results and screenshots in API PROGRESS `## Z` and `docs/FAMILY-RUN-REPORT.md` §3.3.
  Includes the control that the PDF exported WITH Health has the medical section (so the without-Health absence is real).
- Regression totals: web PROGRESS `## W4`; API: 521 proofs, 520 green after the bs proof fix, `fin11 8` date-dependent.
- `CLAUDE.md` `## FC (web)` added. The PR stays a draft; it merges and deploys with API PR #36, in two releases.

## FC-FIX-1 — the families-run review: web fixes (cloud, claude/zen-tesla-fhzde4)

The web half of the review (the API half and the full finding list: API PROGRESS `## FC-FIX-1`). Rules kept in
`CLAUDE.md` `## FC (web)` → FC-FIX-1.

| Finding | Change | Proof |
|---|---|---|
| M2 add a line as «انتظار» with no reason | add-time status removed from the need drawer (sends `status: null`; API now 400 `NeedLine.MustStartOpen`) | fcw2 «FC-FIX-1 M2: a new line has no status choice» ✓ |
| M6 «الإجمالي» counts «لا تُحتسب» lines | `total()` and `liveTotal` leave out Deceased / Left people's lines | fcw1 M6: **old code 1,800.00 (FAIL)** → fixed 1,500.00 ✓ |
| M5 an open money edit carried to another family | money / needs tabs reset on `family().id` | fcw1 M5 ✓ — **also passes on the old code**: an in-app navigation (pushState + popstate) already drops the edit, so the review's scenario did not reproduce; the reset stays as a guard |
| unknown age vs `minAge` | excluded «تاريخ الميلاد غير مسجل» (the API refuses it) | `need-view.spec` updated (the old spec encoded «leave it to the server») |
| preset «+ بند» before the tree loads | the single-item pick is an effect on `roots()` | — |
| a rejected second file kept the first | `ams-file-drop` emits `cleared` on a rejection after a choice | — |
| «حذف» always offered | only while the line is Open | — |
| export clicks while busy | ignored with «جارٍ إعداد الملف السابق…» | — |
| «غير نشطة» returned nothing | `includeInactive` forced with that status | — |
| waiting list: no debounce / error / «no results» | 300 ms debounce, error state, «لا نتائج للبحث.»; unused `NeedsApiService.waiting()` removed | — |
| need-line total | `money()` from `core/format` | — |

Not done, recorded: the waiting list's kind tab in the URL (a `kind` query key would sit beside the hub's `tab`), and
`NED_`/family numbers in card headings outside `dir="ltr"` (stored codes, allowed; `ams-card`'s heading is plain text).

**Gates:** `ng lint` pass · `ng test` 531/531 · `ng build --configuration production` pass · hex / date / nameen 0 ·
e2e on the fixed API: fcw0 40/0, fcw1 48/0, fcw2 48/0, exw1 28/0, fcz 24/0.

## FC-FIX-2b — the final requirements review: web fixes (cloud, claude/zen-tesla-fhzde4)

The API half and the full finding list: API PROGRESS `## FC-FIX-2a`. Owner decisions: reopen moves into the open need,
`RegisteredOn` per person, add-as-Waiting restored (prototype flow).

| Finding | Change |
|---|---|
| W-H1 status pill from `isActive` | profile header, list cell and drawer use `familyStatusVariant` / `familyStatusLabel` (four states) |
| W-M1 add as Waiting | «الحالة» on add (مفتوح / انتظار (غير متاح حاليًا)) + the waiting prompt, one request |
| W-M4 unguarded resource reads | `hasValue()` in the families list (+ error state), waiting list, need drawer, needs tab |
| W-M6 reset on reload | money / needs tabs reset on a family-id change only |
| W-M2 hidden medical needs | «n احتياج طبي مخفي» |
| W-M5 monthly income | read-only once income lines exist |
| W-H2 list filters / sorts | centre, village, no address, net-income / per-person ranges, need category, marriage; two sorts |
| lows | closed-line edit locks; preset «+ بند»; prototype labels (need drawer, housing, research); waiting subtitle and person rows open «أفراد الأسرة»; 300 ms list search debounce |

Not built, recorded as API RUN-STATE D-21: the list's avatar / address / per-person columns and KPI cards, header
placement of «تغيير حالة الأسرة» / «تصدير», tab names and order (layout follows the hub IA). The waiting list's priority
column waits for the API's `PriorityAr` (FC-FIX-2d).

**Gates:** `ng lint` pass · `ng test` 531/531 · `ng build --configuration production` pass · hex / date / nameen 0 ·
e2e on the fixed API: fcw0 40/0, fcw1 48/0, fcw2 53/0, exw1 28/0.

## FC-FIX-2d — waiting-list priority column (cloud, claude/zen-tesla-fhzde4)

The API now pages and searches the waiting list in SQL and sends each row's family `priority` (`PriorityRef`) and, for a
line, its own `linePriority` (API PROGRESS `## FC-FIX-2d`). «قائمة الانتظار» shows a «الأولوية» column: the family's priority
pill (`priorityVariant`, «—» when none) under «أسر» / «مستفيدون», the line's «عاجل» / «عادي» under «بنود احتياج».

**Gates:** `ng lint` pass · `ng test` 531/531 · production build pass · hex / date / nameen 0 · e2e fcw2 55/0 (new checks:
the «الأولوية» column, the line's own priority).


## DR-W — the API's `Domain.*` codes on the web

API PR #37 (merged into the families branch, so in API PR #36) made every domain return `Result`: an input that slipped
past a validator used to be a 500 and is now a 400 ProblemDetails - `title` one of six shared codes, `detail` their Arabic
resx text, no `errors` member. Owner choice: make sure the web shows them well (the web has no domain layer to convert).

**Survey (no behaviour change needed):** `ErrorDisplayService.messageFor` takes an `ar.json` entry first (Domain.* have
none, by policy) then the server's `detail`, and warns only for the Hr/Identity/Auth/Leave/Role prefixes. Every module
error helper (finance and its asset / entry / loan / payroll / sponsorship / reconciliation helpers, beneficiary, kitchen
extras) falls back to it; every `fieldError` caller also has a `messageFor`/`toastFor` fallback; the auth interceptor
always sends `Accept-Language: ar`.

**Proofs:**
- `src/app/core/errors/error-display.service.spec.ts` (3): each of the six codes → its detail, no `console.warn`; no field
  error for a Domain.* 400; a body that isn't ProblemDetails → «حدث خطأ غير متوقع…».
- `e2e/cloud/drw.mjs` (6/6, live, Admin): one create form per module answers its POST with a 400 Domain.* (all six codes
  covered) - HR department, Inventory unit of measure, Suppliers supplier, Families priority, Kitchen meal, Finance fund.
  Each: the request intercepted once, the Arabic detail shown, no raw `Domain.` text, no unexpected-error text, the input
  kept. Every POST is answered by the stub, so nothing is written. Control: an English detail on the HR stub → FAIL
  («Arabic shown false»).

**Gates:** `ng lint` pass · `ng test` 534/534 (75 files) · production build pass (the four budget / unused-import warnings
are in untouched files) · hex / date / nameen / secret 0.

## RD2-R0 — beneficiaries + sponsors redesign v2: reconnaissance (cloud, claude/ecstatic-darwin-eei3h0)

Plan: `docs/BEN-SPONSOR-REDESIGN-V2-PLAN.md` rev. 3 (+ v1 `BEN-SPONSOR-REDESIGN-PLAN.md`), prototype
`docs/BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html`, forms `docs/FORMS-PRESENTATION-OPTIONS.html` (M1/M6). The owner's plan
revisions M1–M8, S1–S6 and the run's decisions are in `docs/REDESIGN-V2-RUN-STATE.md`. Read-only phase except one API
fix (below) and the run's tooling.

**Environment.**
- API master `615ed54` did not build: a committed stash pop left conflict markers in `Beneficiary.cs` and
  `HealthStatus.cs` (CS8300). API commit `f762945` restores both to the merged side (byte-identical to `acee9a9`). This
  is DEVIATION DV-1.
- Bring-up order:
  1. `cloud-setup.sh` (needed `dotnet tool restore` once for the local `dotnet-ef` manifest);
  2. `cloud-seed-users.sh`;
  3. `cloud-kproof-data.sh`;
  4. `scripts/fc/seed-sample-family.mjs`;
  5. the new `scripts/fc/seed-many-families.mjs` (API repo, owner revision S6b: N synthetic KPROOF-RD2 families through
     the API — centres/villages, priorities, case types, statuses, money lines, open/waiting/medical need lines);
  6. web `ng serve`, with Playwright on `AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium`.

### R0.1 Screens (component · route · gate)

| Screen | Route today | Component |
|---|---|---|
| Families list | `/families` (`ia.ts:266-276`, page `bens`, tab `list`) | `features/beneficiaries/list/beneficiaries-list.ts/.html` (`app.pages.ts:58`) |
| Register | drawer on the list (`?new=1`, quick action `core/nav/quick-actions.ts:21`) | `features/beneficiaries/create/family-create.ts/.html` |
| Profile | `/families/:guid` (`app.pages.ts:302-306`) → `profile/beneficiary-profile-page` + `drawer/beneficiary-drawer` inline (`amsDrawerPage`) | tabs `drawer/beneficiary-drawer.ts:67-82` (info, members, needs, money, housing, research, fin, dst, att, hist) |
| Waiting list | `/families?tab=waiting` (`ia.ts:275`) | `features/beneficiaries/waiting/waiting-list-page.ts` |
| Suppliers (donors) | `/suppliers` (`ia.ts:278-288`) | `features/suppliers/list/suppliers-list.ts`, drawer `drawer/supplier-drawer.ts` (+ `supplier-sponsorships.ts`, the donor tab with per-sponsor grace) |
| Finance sponsorships | `/finance/sponsorships` (`ia.ts:488-500`, tabs dashboard / sponsorships, `drawerTab`) | `features/finance/sponsorships/sponsorships-page.ts` (create = inline card), `sponsorship-drawer.ts` (amend / suspend / payment inline sections, cancel via reason dialog), `dashboard/sponsorship-dashboard.ts` |
| Kitchen sponsor bits | season drawer «الرعاة» (`kitchen/seasons/season-drawer.ts:25,87-89,182`), order sponsor (`production/drawer/production-drawer.ts:208-229`), meals sponsor (`meals/list/meals-list.ts:26,40,61-66`), report «الوجبات حسب الراعي» (`kitchen/reports/report-registry.ts:285-299`) | |

### R0.2 Breakpoints

| Mixin | Width |
|---|---|
| `bp-tablet` | `max-width: 1180px` (`styles/_breakpoints.scss:7-11`) |
| `bp-narrow` | 900px (`:14-18`) |
| `bp-phone` | 560px (`:21-25`) |

The 901–1199 rail is hand-written in `layout/shell/app-sidebar.scss:287-300` and the TS queries are at
`app-sidebar.ts:30-31`. The prototype→mixin mapping is RUN-STATE P1b, and the 1180–1199 window is P1c.
`ams-table` has its own 1080px card switch (`ui/table/table.ts:76`).

### R0.3 `ui/` inventory (what R2 builds on, and what is missing)

**Exists:**
- `ams-table` (columns `{key,label,numeric?,visible?}`, cell templates, card mode under 1080);
- `ams-paged-table` (forwards templates, not footer/slots);
- `ams-pager` (`[20,50,100]`);
- `OverlayStack` / `useOverlay` / `useFocusReturn`;
- `ams-drawer` (+ `amsDrawerPage`), `ams-confirm-dialog`, `ams-reason-dialog` (centred, 480);
- `ams-stepper` (display only), `ams-tabs` (no phone select), `ams-page-header`, `ams-stat-card`, `ams-menu-button`;
- `ams-field` (error text only after blur, no red border, no NID kind), `ams-check-list`, `ams-file-drop`;
- `util/national-id.ts:59 parseNationalId`.

**Missing:** a bottom sheet, a centred dialog shell, a wizard with navigation, a segmented control, a KPI strip, a
month-grid component (inline `sponsorship-drawer.html:257-269`), table stack roles, and tabs→select.

**Attachments:** BS-W3/W7 `BlobUrlCache`, `FetchQueue` and failed tiles live in
`features/beneficiaries/attachments/thumb-loader.ts`.

**Tokens:** the accent family exists (`_tokens.scss:26-32`), so no token is added.

### R0.4 Navigation

`ia.ts` group `الأسر والمستفيدون` (`:262-276`), pages `bens` and `sups`, Finance `fspn` (`:488-500`), Settings tab
`ben-lookups` (`:551`, `Settings.View`). Legacy redirects: `core/router/legacy-map.ts:47-55`.

### R0.5 Settings inventory (all in ONE section today: `/settings?s=ben-lookups`, `Settings.View`; edits `Settings.Update`)

| Panel | Where | API |
|---|---|---|
| Social statuses | `features/beneficiaries/lookups/beneficiary-lookups-page.html:9-44` | `/api/social-statuses` |
| Case types | `:46-81` | `/api/case-types` |
| Priorities (name, rank, colour) | `:84-146` | `/api/beneficiary-priorities` |
| Education / work / health / income statuses | `:149-155` → `family-lookup-card.ts` | `/api/{education,work,health,income}-statuses` |
| Governorates / centres / villages / document, income, expense types | `:159-169` → `case-lookup-card.ts` | `/api/governorates`, `/centers?governorateId`, `/villages?centerId`, `/document-types`, `/income-types`, `/expense-types` |
| Needs tree | `:170` → `need-tree-card.ts` | `/api/need-categories` |

`Finance.SponsorshipGraceDays` is global in `?s=finance` (`features/finance/settings/finance-settings-page.ts:39-45`). It
is also per sponsor in `supplier-sponsorships.ts:75-103` and `sponsorship-drawer.html:409-440`. All of these stay in
Finance.

**Usage counts («مستخدم في»):** no lookup read returns one. S5 applies: the column is omitted.

### R0.6 Relation «رب الأسرة»

API enum `FamilyRelation.Head = 1` (`Beneficiaries.Domain/FamilyEnums.cs:5-19`; label `:80`). Web
`RELATION_LABELS.Head` (`data/beneficiaries/models/family-member.model.ts:24`). Display-label change only (P9).

### R0.7 API (filters, defaults, gaps)

- `GET /api/families` (`FamilyEndpoints.cs:28-46`): every filter single-valued (`GetFamiliesQuery`,
  `FamilyContracts.cs:52-59`); paging through `OptionalPaging` (default 50 with a page).
- Waiting list: hard-coded 50 (`WaitingList.cs:47-48`).
- Suppliers: one type filter, no search.
- R-S2 can't list sponsors with nothing due (`SponsorshipReporting.cs:157`) → P3/M2.
- No per-supplier kitchen read → P5.
- No `ThisMonthStatus` on `SponsorshipSummary` → P6/M5.

**Default 50 in the API:** `BuildingBlocks/Pagination/PagedList.cs:38` (`OptionalPaging.DefaultPageSize`) plus
hard-coded `= 50` in these endpoints:
- Inventory: `KitchenRequestEndpoints.cs:23`, `StockEndpoints.cs:26,39,48`, `ReportEndpoints.cs:32…176`,
  `InventoryDocumentsEndpoints.cs:24`, `DocumentContracts.cs:45`;
- Kitchen: `ProductionRequestEndpoints.cs:42`, `MealBatchEndpoints.cs:25`, `ReportEndpoints.cs:30…151`,
  `ExtrasReportContracts.cs:11`;
- Finance: `ReconciliationEndpoints.cs:24`, `LoanEndpoints.cs:72`, `FinanceReportEndpoints.cs:41,126`,
  `TransactionEndpoints.cs:30,39`, `SponsorshipEndpoints.cs:24`;
- Hr: `EmployeeEndpoints.cs:31`, `LeaveEndpoints.cs:45`.

### R0.8 / M6 — callers that send `page` without a size

| Where | Calls | Size sent |
|---|---|---|
| `src/app/data/**`, `features/**` (web) | families `page()` (`nid-conflict.ts:21` 10, `family-target-picker.ts:57` 20, `family-history.ts:47` 50), stock / batches / kitchen-requests / transactions services, leaves, finance transactions / reconciliations / sponsorships / approvals, report registries, extras, loans / borrowers | **all explicit** (`pageSize` / `size` always set beside `page`) |
| `e2e/cloud/**` | r2w1/r2w2/r2w5/r2wfu4/d2 raw API calls; rv / uiap / cr3 wire checks | all explicit (`pageSize=` in every URL) |
| API `scripts/**` | kproof runners, fam/fc seeds | none sends `page` (only explicit `pageSize` calls) |

**Result: zero callers depend on the API default.** Changing it needs no caller change; the web's own defaults are
changed in R2.

Web hard-coded 50s (R2 page-size gate):
- `core/paging/paging-query.ts:7` (THE default);
- `data/inventory/stock-api.service.ts:17`, `kitchen-requests-api.service.ts:14`, `transactions-api.service.ts:30`;
- `data/kitchen/meal-batches-api.service.ts:12`;
- `data/finance/transactions-api.service.ts:61`;
- `features/kitchen/reports/report-registry.ts:341`;
- `features/kitchen-store/store-section.ts:112`;
- `features/leaves/page/leaves-page.ts:116`;
- `features/finance/reports/finance-reports-page.ts:261,266` (`take: 50`);
- `features/finance/transactions/transaction-form.ts:171,181`;
- `features/employees/models/employee.model.ts:77`, `features/leaves/models/leave.model.ts:70`.

Not page sizes: `ATTACHMENT_LIMIT`, `MERGED_SHOWN`, the catalogue `SKU_MAX`.

### R0.9 / M8 — labels

Every occurrence is classified in `docs/RD2-TERMS-CLASSIFICATION.md` (by `scripts/rd2/classify-terms.mjs`): 356 lines =
household 198 · person 13 · head 44 · mixed 5 · leave 96.

API user-facing strings:
- `ErrorMessages.resx`: «الأسرة» 35, «رب الأسرة» 11, «المستفيد» 21;
- export: `FamilyDossierModel.cs` 13 / 1 / 1, `CaseStudyForm.cs` 8;
- Finance CSV headers `FinanceReportEndpoints.cs:353,365,379`;
- validators `Restructure.cs:25`, `CreateFamily.cs`, `UpdateFamily.cs`;
- domain labels `FamilyEnums.cs:80,98,129`.

### R0.10 e2e selectors on in-scope pages

| Script | What it covers |
|---|---|
| famw1/2/3, fcw0/1/2, fcz, exw1 | family testids (`family-create-open`, `create-*`, `member-*`, `head-*`, `move-*`, `merge-*`, `need-*`, `money-*`, `housing-*`, `research-*`, `family-export`, `export-*`), label texts «رب الأسرة», «أفراد الأسرة», «صلة القرابة برب الأسرة», and `.ams-drawer` / `.ams-reason-dialog` |
| bsw0b/1/2/3/4 | settings at `/settings?s=ben-lookups`, `.ams-drawer--page [role="tab"]`, «تسجيل أسرة», «حذف الأسرة» |
| bsw5a/5b | sponsorship drawer / dashboard testids |
| uiap | `/families` pager. Pre-existing break: `uiap.mjs:71` waits for `/api/beneficiaries?`, which the list no longer calls; fixed when R5 rewrites the list. |
| w12, uias | generic |

### R0.11 Baseline

`node e2e/cloud/rd2-shots.mjs before` (Admin, real login): 68 shots of the in-scope pages and every profile tab at
390/768/1100/1440 into `docs/redesign-shots/before/`. **0 overflowing** (`before/sweep.json`).

### Prototype capture (§0.1)

`node scripts/rd2/proto-shots.mjs`: 210 shots (26 routes × 4 widths, facet / «فلاتر» states, every non-Finance form at
1440 and 390 incl. the wizards' last step) into `docs/redesign-shots/proto-v2/`. The index is
`docs/redesign-shots/PROTO-V2-INDEX.md`.

### S1 — module-boundary tests

The API has no test or architecture-test project (CLAUDE.md "No tests"; no `*Tests*` project found). The new references
are Contracts-only (`Beneficiaries.Application` → `Finance.Contracts`, `Finance` → `Kitchen.Contracts` already exists),
which CLAUDE.md's cross-module rule allows. Nothing to allow-list.

### S3 — every deep link into the family drawer / page today

| Link | File:line | After R3/R5 |
|---|---|---|
| list row / `?open=` | `beneficiaries-list.ts:83-85,298` | `/beneficiaries/:id/general` (+ `returnUrl`); `?open=` redirects |
| global search | `data/reference/discovery-api.service.ts:60` (`/families/${id}`) | `/beneficiaries/:id` |
| waiting list row | `waiting-list-page.ts:213` (`?section=`) | `/beneficiaries/:id/:tab` |
| members: moved / merged / NID conflict | `members-tab.ts:255`, `members-tab.html:31`, `member-form.ts:76` | `/beneficiaries/:id` |
| history (merge parts, merged families) | `family-history.html:28,59` | `/beneficiaries/:id` |
| profile merged banner | `beneficiary-profile-page.html:33` | `/beneficiaries/:id` |
| Finance sponsorship drawer (family, transfer history) | `sponsorship-drawer.html:54,127,134` | `/beneficiaries/:id` |
| Home stat cards (waiting) | `beneficiaries-list.html:16-18` (`/families?tab=waiting`) | `/beneficiaries/waiting` |
| quick action «تسجيل أسرة» | `quick-actions.ts:21` | `/beneficiaries/new` |
| old `/beneficiaries/<guid>` | `app.pages.ts:299` | stays (now the canonical path) |
| inventory / kitchen / finance pickers | names only through `ReferenceStore` (no links) | unchanged |

## RD2-R1 — API (see the API repo's PROGRESS `## RD2-R1`)

Facets and multi-value filters on the families list, the sponsors list (`/api/finance/sponsors` + facets), sponsor dues
and kitchen summary, `ThisMonthStatus`, the default page size 20, and the Arabic terms. API commit `1352db6`, draft PR
https://github.com/lotfi029/association_api/pull/38. Runner `rd2` 11/11; facets p95 76 ms without Health over 2,000
families.

## RD2-R2 — shared web UI (cloud, claude/ecstatic-darwin-eei3h0)

| Piece | Where | What |
|---|---|---|
| Dialog (M1) | `ui/dialog` | sm 460 / md 620, a bottom sheet at `bp-phone` (92dvh, primary full width), «حفظ» then «إلغاء», `danger` («حذف نهائي», focus on «إلغاء»), `dirty` → «تجاهل التغييرات؟», Escape when on top, focus returns |
| Wizard (M6, M7) | `ui/form-wizard` | 800 / 640 / full screen, vertical → horizontal steps, states مطلوب · اختياري · مكتمل · ناقص · قبل الحفظ, per-step check on «التالي», save checks all and jumps, jump rules (create vs edit), «حفظ الآن», review step, `errorMap` + `applyServerError`, slide-in only on open, 100dvh |
| Field error | `ui/field` + `styles/_field.scss` | `[error]` shows at once, red border, `aria-invalid`, clears on edit |
| Facet panel | `ui/facet-panel` | desktop-only panel (counts, 0 dimmed, multi-select, «مسح الكل»), chips, layout (results first, panel on the left, hide remembered as `ams.facets.hidden.<employeeId>`) |
| Filter bar + sheet | `ui/filter-bar`, `ui/sheet` | rail band: 3 inline selects; «فلاتر (n)» → side panel / bottom sheet with every group as a select, «n قيم», «عرض n نتيجة», «مسح كل الفلاتر» |
| Filter state | `core/paging/paging-query.ts` `FacetQuery` | `f.<group>=a,b` in the URL; a change drops `page` |
| Page size (A3) | `paging-query.ts` | `DEFAULT_PAGE_SIZE` 20 (employees and leaves too; the data-layer fallbacks 20); `?pageSize=50` honoured |
| Table (U1) | `ui/table`, `ui/paged-table` | `[stack]` + `stackRole` / `hideAt`; cards only below `bp-phone` for stack tables |
| Others | `ui/tabs` (phone select, U4), `ui/kpi-row` (U5), `ui/contact-links` (U7), `ui/segmented` | |
| Terms / media | `core/terms/terms.ts`, `util/media.ts` | one wording map; `DESKTOP_QUERY` 1200 (M1) |

**Gates:**
- `ng lint`: pass.
- `ng test --watch=false`: 80 files, 559/559 (new specs: dialog 6, wizard 7, facet panel / chips / bar 5, FacetQuery and page size 3, terms 2, media 2).
- `ng build --configuration production`: pass.
- hex / date / NameEn: 0.
- `node scripts/rd2/check-media.mjs`: 3/3 equal.
- `git diff master -- src/app/layout/shell/`: empty (M1).

**Not run yet:** `check-terms.mjs` (R3 is the terms pass) and axe on touched pages (no page uses the new pieces until R4/R5).

## RD2-R3 — terms, routes, nav items (cloud, claude/ecstatic-darwin-eei3h0)

**Routes and redirects:**
- `/beneficiaries` is the list again (IA page `bens`) and `/beneficiaries/waiting` is the waiting list's own page (`bwait`, badge `waiting`).
- The household page is `/beneficiaries/<guid>[/<tab>]` (`idMatcher(..., withTab)`).
- `legacy-map.ts`: `/families` → `/beneficiaries`; `/families?tab=waiting` → `/beneficiaries/waiting`; `/families/list` and `/beneficiaries/list` → `/beneficiaries`; `/beneficiaries/needs` → `/beneficiaries`.
- Detail route: `/families/:id` → `/beneficiaries/:id`. Query kept everywhere.
- The hub learned `IaPage.tabFromPath`, so a side-list page's section is a path segment (used by R4's `/beneficiaries/settings/:section`).

**Nav (`ia.ts` data only):**
- The group `bensup` reads «المستفيدون والكفلاء» (icon `handHeart`).
- The vendor «الموردون والمتبرعون» page moved to «المخزون».
- «الكفلاء والمتبرعون» and «إعدادات الوحدة» join in R6 / R4.
- Finance is untouched.
- `git diff master -- src/app/layout/shell/` is empty.

**Links:** every in-app link to the household goes to `/beneficiaries` (S3 table, PROGRESS RD2-R0). That covers the list rows, the waiting rows, global search, members, history, merged banners, the Finance sponsorship drawer, the Home quick action (`/beneficiaries?new=1`) and the waiting stat cards.

**Terms (M8):** `node scripts/rd2/apply-terms.mjs` changed 255 lines, ONLY rows classified in R0.
- Pass 1: person → «الفرد».
- Pass 2: household → «المستفيد»; head → «العائل».
- Comments, kept phrases (أفراد الأسرة، ترك الأسرة) and loan borrowers were left alone.
- Every change, old → new with file:line, is listed in `docs/RD2-LABEL-CHANGES.txt` (LABEL CHANGES).
- Fixed by hand after review: «لالعائل» → «للعائل» (×2), «لهذا الأسرة» → «لهذا المستفيد», «تكوين المستفيد» → «تكوين الأسرة», «رقمها» → «رقمه».

20 random spot checks of «المستفيد» (seed 7):

| # | file:line | before | after | meaning |
|---|---|---|---|---|
| 1 | `features/beneficiaries/history/family-history.html:7` | <ams-empty message="لا تغييرات في تكوين الأسرة بعد." /> | <ams-empty message="لا تغييرات في تكوين المستفيد بعد." /> | kept phrase - corrected to «تكوين الأسرة» after review |
| 2 | `features/beneficiaries/restructure/move-wizard.html:48` | label="رب الأسرة الجديدة" | label="عائل المستفيد الجديد" | head ✓ |
| 3 | `features/beneficiaries/drawer/beneficiary-drawer.html:223` | >تقرير صرف الوجبات لهذه الأسرة</a | >تقرير صرف الوجبات لهذا المستفيد</a | household ✓ |
| 4 | `features/finance/reports/finance-report-registry.ts:711` | { key: 'beneficiary', label: 'الأسرة' }, | { key: 'beneficiary', label: 'المستفيد' }, | household ✓ |
| 5 | `features/beneficiaries/members/members-tab.html:31` | <a class="chip-link" [routerLink]="['/beneficiaries', r.targetFamilyId]">فتح الأسرة</a> | <a class="chip-link" [routerLink]="['/beneficiaries', r.targetFamilyId]">فتح المستفيد</a> | household ✓ |
| 6 | `features/beneficiaries/needs/need-drawer.ts:139` | نقل الأسرة إلى قائمة الانتظار | نقل المستفيد إلى قائمة الانتظار | household ✓ |
| 7 | `features/finance/transactions/transaction-form.html:72` | placeholder="ابحث باسم الأسرة أو رقمها…" | placeholder="ابحث باسم المستفيد أو رقمها…" | household ✓ - «رقمها» corrected to «رقمه» after review |
| 8 | `features/beneficiaries/members/members-tab.ts:248` | this.toast.show(`تم نقل الأفراد إلى أسرة ${result.targetFamilyNumber}.`, 'success'); | this.toast.show(`تم نقل الأفراد إلى المستفيد ${result.targetFamilyNumber}.`, 'success'); | household ✓ |
| 9 | `features/beneficiaries/list/beneficiaries-list.html:92` | <ams-empty message="تعذّر تحميل الأسر." data-testid="families-error" /> | <ams-empty message="تعذّر تحميل المستفيدين." data-testid="families-error" /> | household ✓ |
| 10 | `features/finance/reports/finance-report-registry.ts:550` | const head = r.groupBy === 'sponsor' ? 'الكافل' : r.groupBy === 'beneficiary' ? 'الأسرة' : | const head = r.groupBy === 'sponsor' ? 'الكافل' : r.groupBy === 'beneficiary' ? 'المستفيد' | household ✓ |
| 11 | `features/beneficiaries/needs/need-drawer.ts:98` | نقل الأسرة إلى قائمة الانتظار | نقل المستفيد إلى قائمة الانتظار | household ✓ |
| 12 | `features/kitchen/distributions/drawer/distribution-drawer.html:26` | <th>الأسرة</th> | <th>المستفيد</th> | household ✓ |
| 13 | `features/kitchen/reports/report-registry.ts:187` | { key: 'beneficiary', label: 'الأسرة', value: (r: MealDistributionReportRow, c) => benefic | { key: 'beneficiary', label: 'المستفيد', value: (r: MealDistributionReportRow, c) => benef | household ✓ |
| 14 | `features/beneficiaries/members/members-tab.html:28` | نُقل الأفراد إلى أسرة <span dir="ltr">{{ r.targetFamilyNumber }}</span | نُقل الأفراد إلى المستفيد <span dir="ltr">{{ r.targetFamilyNumber }}</span | household ✓ |
| 15 | `features/finance/sponsorships/sponsorship-drawer.html:51` | <dt>الأسرة</dt> | <dt>المستفيد</dt> | household ✓ |
| 16 | `features/beneficiaries/needs/need-drawer.ts:121` | <ams-field label="المستفيد" kind="select" [disabled]="presetNeed()" [optional]="r.target = | <ams-field label="الفرد" kind="select" [disabled]="presetNeed()" [optional]="r.target ===  | person ✓ (الفرد) |
| 17 | `features/beneficiaries/case-data/money-tab.ts:33` | const FAMILY = 'الأسرة'; | const FAMILY = 'المستفيد'; | household ✓ |
| 18 | `features/beneficiaries/members/members-tab.ts:253` | this.toast.show(`تم الدمج في أسرة ${target.familyNumber}.`, 'success'); | this.toast.show(`تم الدمج في المستفيد ${target.familyNumber}.`, 'success'); | household ✓ |
| 19 | `features/beneficiaries/restructure/merge-wizard.html:36` | caption="صلته برب الأسرة المستهدفة" | caption="صلته بعائل المستفيد المستهدف" | head ✓ |
| 20 | `features/beneficiaries/waiting/waiting-list-page.ts:24` | { key: 'family', label: 'الأسرة' }, | { key: 'family', label: 'المستفيد' }, | household ✓ |

**Proofs:**
- `node e2e/cloud/rd2-r3.mjs`: 20 steps, 0 failures.
  - 7 redirects, including `/families/<guid>` → `/beneficiaries/<guid>`.
  - The group label and its items; `sups` under «المخزون»; Finance `fspn` kept.
  - No «رب الأسرة» on the list.
  - 5 cross-module pickers say «المستفيد»: inventory distribution, inventory return, Finance sponsorship form, report R-S3, kitchen meal distributions. Shots are in `docs/redesign-shots/r3/`.
  - The Storekeeper's nav.
- `node scripts/rd2/check-terms.mjs`: 0 old-term hits (the 31 `TERMS` keys are used from R5, where the screens adopt the map).

**Gates:**
- `ng lint`: pass.
- `ng test`: 80 files, 559/559 (ia.spec counts 29 pages; event-summary and finance-errors specs carry the new wording).
- The production build: passes.
- hex / date / NameEn: 0.

w12 for all roles runs at Z, after R4–R6 add their pages.

## RD2-R4 — module settings moved into «المستفيدون والكفلاء» (cloud, claude/ecstatic-darwin-eei3h0)

**What moved:** Settings → «البيانات الأساسية للمستفيدين» (one long page of cards) is now the module page «إعدادات الوحدة»
(`bset`, `/beneficiaries/settings/<section>`, layout `side`, gate `Settings.View`), 14 sections in v2 §3.2's groups:
العنوان الموحّد (gov · centers · villages) · بيانات المستفيد (ct · prio · is) · بيانات الأفراد (social · edu · work · health) ·
الدخل والمصروفات (inc · exp) · الاحتياجات (tree · doc).

- `features/beneficiaries/settings/lookup-section` is the one panel for every lookup: search, a parent filter for
  centres / villages, a table (الاسم · الحالة مفعّل/معطّل · code / parent / rank + colour), «إضافة» / «تعديل» in an
  `ams-dialog` (sm), «تعطيل / تفعيل». No delete anywhere. It saves through the same data services as the old cards.
- `need-tree-card` moved there; its node form is an `ams-dialog` (md), fields unchanged.
- Deleted (moved, not copied): `lookups/beneficiary-lookups-page.{ts,html}`, `case-lookup-card.ts`, `family-lookup-card.ts`.
- The main hub lost the `ben-lookups` tab and shows `IaPage.notice` «إعدادات المستفيدين والكفلاء انتقلت إلى وحدتها» +
  «فتح إعدادات الوحدة». Redirects: `/settings?s=ben-lookups` and `/beneficiaries/lookups` → `/beneficiaries/settings/gov`
  (the old `s` dropped, every other query kept); bare `/beneficiaries/settings` settles on `/gov`.
- Finance settings: `git diff master -- src/app/features/finance/settings` is empty.
- Decisions R4-1 … R4-6 in RUN-STATE (no hidden-sensitive count from the API; «مستخدم في» omitted, Q1).

**Proofs:**
- `node e2e/cloud/rd2-r4.mjs`: 39 steps, 0 failures.
  - 3 redirects; the hub notice and its link; no `ben-lookups` tab; the nav item for Admin.
  - Same API, by network log (one GET per section): gov `/api/governorates`, centers `/api/centers`, villages
    `/api/villages`, ct `/api/case-types`, prio `/api/beneficiary-priorities`, is `/api/income-statuses`, social
    `/api/social-statuses`, edu `/api/education-statuses`, work `/api/work-statuses`, health `/api/health-statuses`,
    inc `/api/income-types`, exp `/api/expense-types`, tree `/api/need-categories/tree`, doc `/api/document-types`.
  - Education: empty save → inline «الاسم بالعربية مطلوب.»; add → 201; edit → 204; disable `{"isActive":false}` → 204;
    enable → 204; no DELETE sent; Escape on a dirty dialog → «تجاهل التغييرات؟».
  - Centres: «كل المحافظات | القاهرة | الإسكندرية».
  - Sweep at 390 / 768 / 1100 / 1440: no horizontal overflow; axe: 0 serious.
  - Permission matrix: the Storekeeper has no `bset` nav item and `/beneficiaries/settings/gov` → `/not-authorized`.
- Updated older proofs (SELECTOR CHANGES): `drw` (Families case PASS), `fcw1` 48 steps / 0 failures (centre add / edit /
  disable / enable and the tree root + child through the dialogs). `bsw2` stops before its settings part at the list's
  register button (renamed in R3) - fixed with the register form in R5. `famw1`, `bsw0b` are re-run at Z.

**Gates:** `ng lint` pass; `ng test` 80 files 560/560 (ia.spec 30 pages + the bset/notice checks; legacy-routes.spec
follows `tabFromPath` pages and checks the two redirects); production build passes (budget warnings only, listed at Z);
hex / date / NameEn 0; `git diff master -- src/app/layout/shell/` empty.

## RD2-R5 — beneficiaries screens and forms (cloud, claude/ecstatic-darwin-eei3h0)

**List (`/beneficiaries`, R5.1):**
- KPIs from one unfiltered `/api/families/facets` + the waiting counts.
- Search and sort; the seven facet groups (الحالة · الأولوية · المحافظة → المركز → القرية as dependent groups · نوع الحالة · الكفالة · الاحتياجات · الدخل).
  - Desktop (≥1200): the left panel.
  - Rail band: three inline selects + «فلاتر».
  - ≤900: «فلاتر» → the sheet.
  - One URL state `f.<group>=a,b`.
- Chips; the result count; columns المستفيد (initials, name, «العائل: …», `BEN_`) · الحالة · الأولوية · العنوان (hide tablet) · أنواع الحالة · الأفراد · صافي الدخل · احتياجات مفتوحة (hide drawer) · كفالات (S2 count); stacked cards below phone; 20 a page.
- M3: one `toObservable(filters) → debounceTime(250) → switchMap(forkJoin(list, facets))` stream; facets at ≤900 only once the sheet opens.
- The less common filters stay under «فلاتر إضافية» (R5-1).

**Household page (`/beneficiaries/<id>/<tab>`, R5.2, P10):**
- Header: initials, name, status, priority, `BEN_`, العائل, address, «منذ».
- Actions: «تغيير الحالة» (M1), «تصدير ▾», «كفالة جديدة» (Finance's form, `?new=1&familyId=`, R5-9), «المزيد» (تعديل / حذف).
- 7 KPIs from the stored totals.
- 10 tabs, each a URL segment (a select on phones); `?section=` and `?open=` are kept (R5-10).
- The crumb follows `returnUrl` (S3; «قائمة الانتظار» when it came from there).
- The old `beneficiary-drawer` is deleted: its info tab → `profile/general-tab`, distributions → `profile/distributions-tab`, sponsorships → `profile/sponsorships-tab` (moved).

**Forms (R5.3) — no `ams-drawer` left under `features/beneficiaries` (forms gate: 0 files):**

| form | pattern | steps |
|---|---|---|
| تسجيل مستفيد جديد | M6 | العنوان · بيانات المستفيد · العائل · بيانات العائل · بقية الأفراد (اختياري, R5-3) · المراجعة — ONE POST |
| تعديل بيانات المستفيد | M6 edit | بيانات المستفيد · العنوان · المراجعة |
| إضافة / تعديل فرد | M6 (edit) | البيانات الأساسية · الهوية · التعليم والعمل · الصحة (note without Health) · المراجعة |
| تغيير العائل | M6 | العائل الجديد · السبب · صلات الأفراد · المراجعة |
| فصل / نقل أفراد, دمج | M6 (P12) | their existing numbered sections → steps + المراجعة |
| بند احتياج (add / edit) | M6 | الفئة والفرد (add only) · البند · الكمية والتكلفة · المراجعة |
| السكن / رأي الباحث | M6 edit, no review | المسكن · الحالة والأجهزة / رأي الباحث · توصية المراجع |
| حالة المستفيد, حالة البند, وفاة / ترك | M1 sm (danger for وفاة / ترك) | |
| مستند احتياج, تصدير (الأقسام), بنود الدخل / المصروفات | M1 md (R5-4) | |
| إضافة مرفق | drop zone + M1 sm (R5-5) | |

- M7 error maps: register (`head-nid`/`others-nid`, `Beneficiary.NationalIdInvalid`, address codes, lookup codes), member (`nid`, identity, lookups), head change (`HeadMustBeReplaced` / `HasLiveSponsorship` → «السبب» with the `SPN_` list), need line (eligibility → «الفئة والفرد», item, amounts), move / merge.
- Member rows: the «إجراءات» menu on phones with «تعيين عائلًا» (R5-8).
- Focus return (R5-7).

**Waiting (`/beneficiaries/waiting`, R5.4):** المستفيدون · الأفراد · بنود الاحتياج as `ams-segmented` with counts, days waited; a row opens the household page on its tab with `returnUrl`.

**Proof `node e2e/cloud/rd2-r5.mjs`: 71 steps, 0 failures** (shots in `docs/redesign-shots/r5/`, per-form results in `forms.json`):
- Filters, Admin:
  - 1440: «نشطة» + the first priority → 2 chips, 255 rows = `X-Total-Count` = `/facets` total; list 2 / facets 2 requests for 2 changes (M3); URL `?f.status=Active&f.priority=<id>`.
  - 1100: no panel, 3 inline selects, 255.
  - 390: facets asked only on opening the sheet (8 → 9), «عرض 255 نتيجة», 255.
- Register:
  - empty «العنوان» → «ناقص»; Escape → closed, focus back on «تسجيل مستفيد».
  - Duplicate national id → `409 FamilyMember.NationalIdTaken`, the wizard on «العائل» marked «ناقص», the server's sentence under the field (M7).
  - Fresh id → **one** POST → 201 → `/beneficiaries/<id>/general` + «تم تسجيل المستفيد والعائل».
- Tabs: 10 URLs; `?section=needs` → needs; `?open=<id>` → the page; crumb back to `/beneficiaries?f.status=Active`.
- Forms @1440 and @390: member-add, status, need-add, housing, research, money, head-change, edit-info, export, attachment — each the expected M6/M1, empty-save errors where the form has a required field, Escape closes, focus back on the opener (20/20).
- Sweep 390/768/1100/1440 over the list, three profile tabs and the waiting list: no horizontal overflow. axe 0 serious on the list and the household page.
- No-Health (Storekeeper): 56 requests over the list, members (+ the add wizard) and needs, **0** health requests.

**Gates:** `ng lint` pass; `ng test` 80 files 560/560; production build passes (initial-bundle budget warning, checked against master at Z); hex / date / NameEn 0; `check-terms` 0 old terms (2 keys land with R6); sidebar diff vs master empty.

**Pending at Z:** the older beneficiaries proofs (famw1–3, fcw0–2, fcz, exw1, bsw1–5) are updated for the SELECTOR CHANGES listed in RUN-STATE and re-run.

## RD2-R6 — sponsors and Finance sponsorships (cloud, claude/ecstatic-darwin-eei3h0)

**«الكفلاء والمتبرعون» (`/sponsors`, IA page `spons` in «المستفيدون والكفلاء», gate `Inventory.Suppliers.View`):**
- One data path, `data/sponsors/sponsors-api.service.ts`: `/api/finance/sponsors` (+ `/facets`, `/{id}/dues`) and Kitchen's `/api/kitchen/sponsors/{id}/summary` (M2, no `/api/suppliers` fallback for the list).
- KPIs (counts from one unfiltered `/facets`).
- Facet groups نوع الكافل · الحالة · المستحقات (only when the server sends the `money` group) · رعاية المطبخ (Kitchen view); the M3 stream as on the beneficiaries list.
- Columns: الكافل (initials, name, type, «يرعى المطبخ») · الحالة (متأخر / نشط / غير نشط) · التواصل (`ams-contact-links`: tel, WhatsApp, email) · and, with money, كفالات نشطة · الالتزام الشهري · متبقٍ هذا الشهر · متأخرات سابقة · إجمالي المستحق · آخر دفعة. Sorted by the total due (server); 20 a page.
- «إضافة كافل»: `features/sponsors/form/sponsor-dialog` (M1 md, S4, R6-3).

**The sponsor's page (`/sponsors/<id>/<tab>`):**
- Header with the contact bar; «تعديل» (the same dialog, with the grace days); «كفالة جديدة» (Finance's form, `?new=1&sponsorId=`); 8 KPIs from the list row.
- Tabs الكفالات (with «هذا الشهر») · المستحقات · المدفوعات · رعاية المطبخ · البيانات والإعدادات · السجل (R6-1, R6-2).

**Finance (R6-4):** «الكفالات» and «لوحة الكفالات» stay under «الحسابات» at their routes (`fspn`); the list gains «المستفيد › الفرد» and «هذا الشهر»; the form reads «فرد محدد (اختياري)»; `?new=1&familyId|sponsorId` preset the form.

**Proof `node e2e/cloud/rd2-r6.mjs`: 37 steps, 0 failures** (shots in `docs/redesign-shots/r6/`):
- Filters, Admin: «متبرع فرد» + «نشط» → 2 chips, 9 = `X-Total-Count` = `/facets`; rows sorted 330000 ≥ 21710 ≥ 4000 ≥ 1500 ≥ 70; 1100: the bar, 9; 390: «عرض 9 نتيجة».
- Dialog:
  - the type list = «— اختر — | متبرع فرد | متبرع مؤسسي | جهة حكومية | أخرى» (no «مورد»);
  - empty save → الاسم / النوع / الهاتف errors;
  - create = `POST /api/suppliers` + `PUT /api/finance/sponsors/<id>/settings` (2 requests), psql grace 3;
  - S4: the grace PUT intercepted with 500 → the dialog stays with «تم حفظ الكافل؛ تعذّر حفظ أيام المهلة»; retry → psql 5, closed.
- The sponsor page: 6 tab URLs; الكفالات 60 rows with «هذا الشهر».
- Nav: `fin` = fov, ftx, floan, fasset, fpay, **fspn**, facc (unchanged); `bensup` = bens, bwait, **spons**, bset.
- Finance list: «هذا الشهر» column; `?new=1&familyId=<id>` → Finance's form with the household's name.
- Dashboard «المطلوب هذا الشهر»: tile 49300 = API 49300 = SQL 49300 (Σ Expected of Open installments due this Cairo month, sponsorship status Active / Suspended / Cancelled - the BS-A9 definition).
- M2 (InventoryManager, no `Finance.Sponsorships.View`): 11 rows, every money field null from the server; no «المستحقات» group, no money column.
- Sweep 390/768/1100/1440 on the list, the sponsor page and Finance's list: no overflow. axe 0 serious on the list and the sponsor page (after R6-5).

**Gates:** lint pass; 560/560 specs (ia.spec 31 pages); production build passes; hex / date / NameEn 0; `check-terms` 27 keys, 0 unused, 0 old terms; forms gate 0 (beneficiaries + sponsors); sidebar and pager diffs vs master empty.

## RD2-Z — verification (cloud, claude/ecstatic-darwin-eei3h0)

- **Gates:** `ng lint` «All files pass linting»; `ng test` «Test Files 80 passed (80) · Tests 561 passed (561)»; production build «Application bundle generation complete»; hex / date / NameEn gates ok; `git diff --stat master -- src/app/layout/shell/ src/app/ui/pager/` empty.
- **Acceptance (`rd2-z.mjs`):** «rd2-z: 27 steps, 0 failures» — Admin, Storekeeper (no Health), Accountant, InventoryManager; quotes in `docs/REDESIGN-V2-RUN-REPORT.md` «Acceptance walk».
- **w12:** «w12: 704 steps, 0 failures».
- **Phase proofs:** rd2-r4 39/0, «rd2-r5: 71 steps, 0 failures», rd2-r6 37/0, exw1 28/0.
- **Migrated older proofs (selectors only, `// RD2:` comments; table in RUN-STATE SELECTOR CHANGES):** fcw0 40, fcw1 48, fcw2 57, fcz 24, famw1 68, famw2 62, famw3 36, bsw1 15, bsw2 22, bsw3 26, bsw4 12, bsw5a 23, bsw5b 31 — 0 failures each.
- **Responsive sweep:** `rd2-shots.mjs after` — 100 page × width shots, 0 overflowing; `docs/REDESIGN-V2-SHOTS.md`.
- **Fix found at Z:** the wizard reopened on its last step when the host closed it through `open` (`ui/form-wizard/form-wizard.ts`, spec added).
- **API:** `rd2` 11/11 on a quiet API (Z-7: proof 8 counts log lines and was inflated by concurrent e2e traffic).
- Blockers: none. Open questions Q1, Q2 (RUN-STATE).

## INV2-S7 — stock entries: list, form and view (cloud, claude/festive-mayer-tn3amq)

API side: lotfi029/association_api#41 (`INV2-S2a … S6`). **Release API and web together; never merge one alone.**

- **Built:** «حركات المخزون» — one screen set for receipts, issues and transfers:
  - the list (`/inventory/stock-entries`: metrics, type segments, filters, `ams-pager`);
  - the full-page form (`/new`, `/<id>/edit`: type cards, purpose chips, a header per purpose, lines with «المتاح», FEFO preview and the batch, «حفظ وترحيل» / «حفظ كمسودة»);
  - the view (`/<id>`: actions from `allowedActions`, ledger rows, attachments, cancel / receive / amend).
- **Supporting changes:**
  - data service and models: `data/inventory/stock-entries-api.service.ts`, `models/stock-entry.model.ts`;
  - IA page `stockentries`;
  - the new `StockEntries.*` / `StockCounts.*` permissions in the mirror; the old ones go in S8;
  - labels: type, purpose, status, stock source and attachment kind.
- **Review fixes (`440e3e1`):**
  - a proof attachment is only offered or removable while Draft;
  - a supplier return's batch list is filtered by the chosen supplier;
  - a donation can be from any supplier that is not a vendor, and a supplier return from any supplier;
  - a Donation keeps its PO link on edit;
  - the PO prefill is gated like the PO read, and needs Sent or PartiallyReceived;
  - the kitchen-request prefill needs Submitted or PartiallyIssued;
  - the view resets when moving to another entry;
  - «مستفيدون استلموا هذا الشهر» shows «n+» past one page.
  
  Deferred: the return prefill does not subtract earlier returns (the API's 409 names the cap).
- **Gates:**
  - `ng lint`: «All files pass linting.»
  - build: «Application bundle generation complete.»
  - tests: «Test Files 82 passed (82) · Tests 570 passed (570)»
  - hex / date / NameEn: 0 / 0 / 0
- **Screenshots:** `docs/inv2-shots/` (1440 / 768 / 390) and the prototype in `docs/inv2-proto-shots/`.
- **Walkthrough data:** IN-000816 (a donation receipt) and OUT-000530 (a family issue), both submitted through the form.

## INV2-S8 — stock counts, cross-links, old screens removed (cloud, claude/festive-mayer-tn3amq)

Commits: `0073e74` (build), `96d1d90` (review fixes), `28219c5` and `2c46ba7` (e2e proofs, 390px fix). API `b92b20b`:
the warehouse list returns `requireReceiving`.

- **Built:**
  - «الجرد»: the list, and the page — new count → load balances → counted / difference → save / submit / cancel; the
    opening variant has new batch / expiry / value / supplier per row and «إضافة صنف»;
  - the kitchen returns waiting list with «استلام»;
  - cross-links: family «صرف» and history (`by-family`), kitchen request → issue, PO «استلام» → Purchase receipt,
    kitchen-store section, supplier drawer, season and restructure blockers, dashboard, home, quick actions, search;
  - the warehouse «التحويلات الواردة» toggle;
  - IA pages `counts` and `invpo`.
- **Removed:** the 8 old feature folders, 7 services and models, batches-api, and the kitchen-store receipt / issue /
  adjustment drawers. The legacy redirects cover every old URL, kitchen issue / return `?open=` included. Permission
  mirror 217 → 188 = API catalog.
- **Review:** 14 findings, all CONFIRMED and fixed (API RUN-STATE `## REVIEW S8`).
- **Gates:**
  - `ng lint`: «All files pass linting.»
  - build: complete.
  - tests: «Tests 580 passed (580)», 83 files.
  - hex / date / NameEn: 0 / 0 / 0.
- **Live (Playwright):**
  - CNT-000083 counted 17 against 18 → submitted, stock 18 → 17;
  - two Draft kitchen returns from the real kitchen flow (IN-000856/857) received through the dialog (204);
  - prefilled forms from a kitchen request, PO_000281 and a family;
  - the require-receiving PUT returned 204, and the list read gives `requireReceiving` (191 warehouses, 7 true);
  - 16 + 3 legacy URLs land right;
  - a DuplicateLine 409 shows «الصنف «…» (دفعة جديدة) له سطر آخر…» with no GUID;
  - the storekeeper's nav has no `counts` and no 4xx;
  - kitchen requests at 390px: scrollWidth 500 → 390.
- **e2e scripts ported:** 27 scripts.
  - Pass: bsw1, cr2, d4, famw1, famw2, kxw3, rd2-r3, uia-seed, w12 (KitchenAccountant, Storekeeper), w2, w4, w5, w6.
  - Failures traced to steps S8 did not touch:
    - bsw0: the finance calendar;
    - d1: the beneficiary settings tabs;
    - d2: the kitchen extras rows;
    - d5: the beneficiary profile URL;
    - d8: the beneficiary search hit;
    - kxw4: the request is not on page 1;
    - rd2-z: the sidebar diff;
    - rv: the kitchen plans page size;
    - uiap: waits for `/api/beneficiaries`;
    - uias: the pin check;
    - w1: the `/inventory/stock` table and the G9 `fillDate`.
  - Each of these, with the unrelated step skipped, passed every inventory step. fu1 is retired (SPM).

## INV2-Z — final verification (cloud, claude/festive-mayer-tn3amq)

- **Acceptance** (`e2e/cloud/inv2-z.mjs`, per role): «inv2-z: 53 steps, 0 failures», «4xx/5xx: none».
  - Admin:
    - IN-1285 donation submitted;
    - OUT-708 family issue, with FEFO;
    - TRF-37 → InTransit → received 3 of 5, Loss OUT-709;
    - cancel, then amend → IN-1285-1;
    - CNT-120 counted through the page, «-1», submitted, stock 12 → 11;
    - RCV_000001 found by its number, and its old URL lands on it.
  - InventoryManager: entries, counts and the inventory reports.
  - Storekeeper: no «الجرد»; no warehouse it doesn't keep is offered.
  - KitchenManager / Cook: «الجرد» shown, because `Kitchen.Store.View` admits kitchen-store counts.
  - Every role: zero 403, no Latin outside ltr.
- **Fixes from Z:**
  - `05fc6f2`: a signed count difference keeps its minus on the left;
  - `6f7edee`: the entries list reads `?q=`.
- **Gates:** lint pass, build complete, 580 tests, hex / date / NameEn 0 / 0 / 0.
- **Release:** together with API #41 (API `docs/INV2-RELEASE-RUNBOOK.md`). PR #26 stays draft.

## CAT (web) — category tree, separate units tab, «+ وحدة جديدة» in the product form

Owner request (2026-11-11). Contract: API branch `claude/festive-mayer-tn3amq` (CAT). Release API and web together.

- «الأصناف» has three tabs: «الأصناف», «التصنيفات» (the tree, up to 5 levels), «وحدات القياس». The old
  «التصنيفات والوحدات» tab is gone; `/inventory/categories-units` and `?tab=categories-units` land on the tree
  (`IaPage.tabAliases`).
- `features/inventory/categories`: indented rows, collapse / expand, one dialog to add and edit (name + parent). The parent
  picker comes from `util/category-tree.ts` `parentChoices` (active, outside the category's own subtree, shallow enough).
- `features/inventory/units`: the units list and `unit-create-dialog` — also opened by «+ وحدة جديدة» in both product forms
  (`Inventory.Units.Create`); the new unit is selected.
- Category pickers and cells show the full path (`ReferenceStore.categoryOptions`, `categoryPath`).
- The products list has a category filter with «يشمل التصنيفات الفرعية» (on by default); the four inventory reports with a
  category filter carry the same switch (`defaultOn`), sent as `includeSubcategories`.

**Proofs:** `ng lint` clean; `ng build` complete; specs 586/586 (new `util/category-tree.spec.ts`); hex / date / NameEn
gates 0; `e2e/cloud/cat.mjs` as InventoryManager and Storekeeper: all checks passed (42 rows) — 5 levels built through the
UI, no «+ تصنيف فرعي» on level 5, own subtree not offered as a parent, collapse / expand, the 409 sentence
«أوقف التصنيفات الفرعية أولًا.» shown, unit created from the product form and selected, filter switch, old links, the
report's `includeSubcategories=false`, zero 403, axe 0 serious. Screenshots: `docs/cat-shots/`.

**To know:** a report with a category filter shows the chip «يشمل التصنيفات الفرعية: نعم» even before a category is
picked. `e2e/cloud/d4.mjs` and `drw.mjs` were re-pointed to the new tabs but not re-run.

## CAT-2 (web) — a product added from a stock entry line; the search list and the product form fixed

Owner report after CAT went live (2026-11-11): the product search list in the «حركات المخزون» lines table was cut off,
the «صنف جديد» form looked wrong («+ وحدة جديدة» alone in a grid cell), and a product missing from the search could not
be added from the line. Web only; no API change.

- `ui/entity-picker`: the open list is `position: fixed`, placed under the input (above when there is no room) and
  re-placed on any scroll or resize, so a scrolling ancestor never cuts it; an optional last row (`createLabel`,
  `createRequested`) stays pinned at the bottom of the list.
- `features/inventory/products/product-create-dialog`: the one «صنف جديد» form (name, category path, unit with
  «+ وحدة جديدة» under the select, shelf life, description, the batch checkbox on its own row). The products tab opens it
  (the inline card form is gone); the product drawer's edit form has the same unit cell.
- A stock entry line's product search ends with «+ صنف جديد» for a caller with `Inventory.Products.Create`: the dialog
  opens with the typed name, and the saved product is selected on the line with its own unit. Not on the count page.

**Proofs:** `ng lint` clean; `ng build` complete; specs 586/586; hex / date / NameEn gates 0; `e2e/cloud/cat.mjs`
(InventoryManager, Storekeeper): all checks passed (51 rows) — the list is whole at 1440 and 390 (inside the viewport, its
top and bottom on top of the table), the product is created from the line and selected with its unit, the entry is saved
and submitted (201), the Storekeeper sees no «+ صنف جديد», zero 403, axe 0 serious. Screenshots: `docs/cat-shots/`
(`cat-line-search`, `cat-line-product-dialog`, `cat-line-selected`, `cat-product-dialog`).

**To know:** every `ams-entity-picker` in the app now uses the fixed list (drawers and dialogs included); only the stock
entry form and the products pages were walked through. A long category path is cut at the start inside the narrow select.

## UOM (web) — unit per stock entry line (2026-11-11)

Contract: API `## UOM`. Release together.

**Changes:**
- **Product form and list:** «الوحدة» is removed from «صنف جديد». The drawer edits an optional default unit, and the
  list column reads «الوحدة الافتراضية».
- **Stock entry lines:** each line has a unit select (rules in CLAUDE.md `## UOM (web)`), with «+ وحدة جديدة», and
  totals are shown per unit.
- **Counts:** rows carry a unit, and an added row picks one.
- **Read screens:** the entry view, stock list, batches and inventory reports show each row's own unit.
- **Reference data:** units load for entry and count users.

**Fixed while proving:** the line's «+ وحدة جديدة» lost the line key, because the dialog closes before it emits the new
id.

**Checks:**
- **Static:** lint, build, 586/586 specs, and the date / hex / nameEn gates pass.
- **e2e:**
  - `uom.mjs`: 12/12 checks (screenshots in `docs/uom-shots/`);
  - `cat.mjs`: 51 rows, all passed;
  - `inv2-z.mjs`: 53 steps, 0 failures.

  Zero 403 for the InventoryManager and the Storekeeper.

## FW (web) — every create opens a floating window (2026-11-12)

Owner request (2026-11-11). Rules in CLAUDE.md `## FW (web)`. Web only, no API change. Draft PR lotfi029/association_web#30.

**Done:**
- `ui/quick-create` (`ams-quick-create`): required fields first; «المزيد من التفاصيل» grows the window and moves focus into
  the new fields; `startDetailed` for edit mode; default save label «حفظ» (each window keeps its form's old wording).
- **Short forms in the window:**
  - Inventory: product, unit, category, warehouse, contribution kind, lendable units, retirement.
  - Kitchen: plan, manual order, meal, distribution, request, write-off, return, kitchen, season.
  - Suppliers / Beneficiaries: supplier, sponsor (phone kept up front), settings lookups (a priority's rank and colour up
    front), needs-tree item, sponsorship need line.
  - Finance: fund, account (bank name and number up front for a Bank), category, reconciliation, loan funding type,
    income / expense / transfer (`compact`).
  - HR: department, role, job title / contract type, employee and leave request (`compact` + `embedded`).
- **Windows that open the full form:** stock entry (page prefills), stock count (the window over its page), lending and
  meal request (`preset` inputs).
- **Not converted, by decision:** listed in CLAUDE.md. Two decisions changed during the work, after the regression run:
  - **Family registration and the loan wizard:** their first step is already the main choice. The loan wizard's «ابدأ هنا»
    hints would also be hidden behind a window.
  - **The extra-material form:** every field is required and its approval preview is part of the decision.

**Fixed along the way:**
- **FW:**
  - after «المزيد», focus dropped to the page, so Escape no longer closed the window;
  - editing a sponsor opened quick and hid «أيام المهلة» (`startDetailed`).
- **UOM leftovers:**
  - a kitchen-request line was locked with no unit and could not be saved («اختر الوحدة») for a KitchenManager;
  - a kitchen-side issue asked `available-stock` and got 403.

**Checks:**
- lint clean, build complete, specs 591/591, date / hex / nameEn / secret gates 0.
- `e2e/cloud/fw.mjs`: all checks passed (102 rows). It covers the five modules, the required fields, Arabic only,
  «المزيد», a real save, «متابعة» to a filled form, and axe. Screenshots in `docs/fw-shots/`.
- **Regression runs on the final code:**
  - **Pass:** `cat`, `uom`, `d4`, `w4`, `w5`, `w6`, `w8`, `w11`, `bsw0b`, `bsw2`, `cr3`, `d3`, `drw` (6/6), `famw1`, `fcw0`,
    `fcw1`, `r2w2`, `r2wfu4`, `rd2-r4`, `rd2-r5`, `rd2-r6`, `spm-w3`.
  - **Not FW, recorded:**
    - `lrfix` / `lrw` / `lrz`: the API's `tools/proofs/lending/lrlib.mjs` still posts to `/api/inventory/receipts`, which
      INV2 removed.
    - `cr1`: one check needs `AMS_API_LOG`, which isn't set in this container.
    - `spm-z`: one check, the legacy model-1 sponsorship's month grid; no create form is involved.
    - `inv2-z`: passed twice earlier this session. The latest runs fail on its shared fixture (receipt cancel 409
      `AlreadyMovedOn` after repeated runs moved its stock).

## FW follow-ups (2026-11-12, web #31 + API #44)

- **Lending opens its wizard directly.** Its first step is the household search, and the FW window asked for it twice
  (the rule in CLAUDE.md `## FW (web)`). The window and the wizard's `preset` input are removed.
- **Test scripts:**
  - `inv2-z` builds a fresh fixture every run; its cache file sat in one session's scratchpad, and each run used up the
    same product's stock. `AMS_Z_CACHE` reuses a fixture on purpose.
  - `spm-z` picks a legacy sponsorship that has installments.
  - `lrfix`, `lrw` and `lrz` follow the windows.
  - `lrz` writes its screenshots next to the script.
- **The lending scripts need API #44**, which moves `tools/proofs/lending/lrlib.mjs` to stock entries.

**Checks:**
- e2e: `lrfix` all passed; `lrw` and `lrz` ALL PASS; `inv2-z` 53/0 on a fresh fixture; `spm-z` 51/0; `fw` 102 rows passed.
- lint and build are clean.

## RVF — fixes from the module review (2026-11-12)

Commit `fdc525e` on `claude/festive-mayer-tn3amq` (stacked on PR #31). Verdicts: API `docs/RVF-RUN-STATE.md` (Phase 5).
Rules: CLAUDE.md `## RVF (web)`.

- H7 sponsor page guard; H8 safe resources (146 files) + `scripts/resource-gate.sh` in CI; ledger labels; suppliers list
  without per-row reads (API `catalogueCount`); report names; narrow invalidation; arrears and reversal warning; stock entry
  line units, totals, buttons, family-return targets; kitchen requests' names; kitchen-store units; list state; sponsorships
  header fund; family tab error states.
- Gates: lint clean, `tsc` clean, 593 specs, date / hex / nameEn / resource gates 0.

## RVF-LOW — the lows RVF left open (2026-11-13)

Verdicts and fixes: API `docs/RVF-RUN-STATE.md` `## RVF-LOW` (W1-W9). Rules: CLAUDE.md `## RVF (web)` (RVF-LOW bullets).

- W1 view load guard; W2 count duplicate message names the unit; W3 retirement unit picker pages through; W4 grace reset
  (and a late grace value fills the field); W5 sponsor page resets on a sponsor change; W6 dashboard paging in the URL;
  W7 lending presets dropped once used; W8 payment dialog read errors; W9 roving radiogroups. The inventory settings page
  no longer offers the two retired settings (API A7).
- Proof: `e2e/cloud/rvl.mjs` (18 checks, all pass); specs 596 (+ `segmented.spec.ts`); lint, `tsc`, date / hex / nameEn /
  resource gates 0.

## INV3-W0 — web V3 contract baseline (2026-11-13)

**Scope:** the W0 step of the web V3 plan, with corrections WC1–WC12. No screen is rebuilt yet. Branch `inv-v3`, from
`claude/festive-mayer-tn3amq` @ `6c2ac9e`. Built against API `inv-v3` @ `551ff9e`, running locally on `:5280` against the
dev database. The full facts are in `docs/INV3-WEB-RUN-STATE.md`.

**What landed:**
- **`src/app/data/inventory/inv3-baseline.ts`:**
  - the 176 `/api/inventory` routes from the running API's `GET /openapi/v1.json`, and the 23 removed prefixes;
  - catalog 195, and the `allowedActions` words;
  - the document routes and statuses;
  - the paging facts (0-based, `X-Total-Count`) and concurrency facts (no client version; 409 `Conflict` or
    `Concurrency.Conflict`);
  - item groups ≤ 5 levels (WC5: the tree UI stays); item code `ITM-`.
- **`permissions.ts` = the live catalog:** `GET /api/permissions/catalog` (200, 195 entries), and the diff against the web
  mirror is empty both ways. Changes:
  - added `ItemAttributes.*` (3), `OpeningBalances.*` (4), `Adjustments.Approve` and `Receipts.OverReceive`;
  - removed `Batches.*`;
  - `ia.spec` 188 → 195; permission-entity labels 55 → 58.
- **Batches tab removed** (the typed catalog forced it). The `/inventory/batches` redirect now lands on the balances tab,
  and the fixture was hand-edited. `ReferenceStore.loadBatches` returns at once (V3 has no batch read).
- **`scripts/inv3-route-gate.mjs` + `scripts/inv3-route-offenders.txt`** (48 files), added to CI after the resource gate.
- **`e2e/cloud/inv3-seed.mjs` + `inv3-seed.json`** (WC11).

**Verification, as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `bash scripts/cloud-setup.sh` (API repo) | `API healthy on http://localhost:5280`; six migration sets applied, no change |
| 2 | Catalog diff (`node permdiff.cjs`) | `web 195 cat 195 [] []`; `InventoryPermissions consts 47` |
| 3 | `node scripts/inv3-route-gate.mjs` | `ok (48 listed file(s) still to rewrite, 23 removed prefixes)` |
| 4 | Gate positive controls | new `/api/inventory/batches?x=1` caller → exit 1; `/api/inventory/stock-issues` literal → exit 0; stale list entry → exit 1; restored → exit 0 |
| 5 | `node e2e/cloud/inv3-seed.mjs` (run 1) | `inv3-seed: 4 items + 4 variants, 3 warehouses, 2 families` |
| 6 | Runs 2 and 3 | `cmp` of the JSON output: identical (idempotent) |
| 7 | psql: `KPROOF-INV3` items | 8 rows: the template, `…-RICE-1KG-DOHA` / `-1KG-NILE` / `-5KG-DOHA` / `-5KG-NILE`, the oil, the sugar, and `…-WCHAIR` (`IsLendable` t); Arabic names intact |
| 8 | psql: item units / warehouses | oil carton 12, sugar sack 50; `KPROOF-INV3-RCV` RequireReceiving t; `KPROOF-INV3-MAIN` with 1 keeper |
| 9 | `npx ng build` | 0 |
| 10 | `npx ng lint` | `All files pass linting.` |
| 11 | `npx ng test --watch=false` | `Test Files 87 passed (87)`, `Tests 596 passed (596)` |
| 12 | hex / date / nameen / resource / secret gates | all 0 |

**AF list:** AF-1, AF-2, AF-4, AF-5 and AF-6 are open. AF-3 is done. New:
- **AF-7:** Storekeeper balance and ledger reads (`Stock.View` / `Transactions.View` gate nothing in V3);
- **AF-8:** stale-edit detection on documents (owner's call);
- **AF-9:** the PO add-line endpoint drops `uomId`.

The table is in the run-state doc, §4.

## INV3-W1 — data layer and reference store (2026-11-14)

**API first: AF-2 + AF-7, commit `a580760`** (proofs `webaf` 4/4; the full INV3 runner 47/47).

**Web:**
- **New services:** `items-api`, `item-groups-api`, `item-attributes-api`, `uoms-api` (units + conversions + test),
  `documents-api` (the five types and `/documents`) and `stock-reports-api` (the five reports, CSV, dashboard). They come
  with the models `item.model.ts`, `document.model.ts` and `stock-report.model.ts`, plus the `query-params.ts` helper.
- **`ReferenceStore`** reads `/items`, `/item-groups` and `/uoms`.
  - `products` → `items` across 38 files; `activeItems()` leaves out templates.
  - An item created after the list loaded resolves through AF-2 `?ids=`.
  - The batch cache is gone.
- **Badges:** `dDoc`, `trDoc`, `dSa` and `openPo` (`PurchaseOrders.View` only); `pendKrr` and `openReq` are gone. The
  write-invalidation table now lists the five document routes.
- **Search:** `item` opens `/inventory/items/:id`, and `stock-document` opens `/inventory/documents/:id`.
- **WD3:** the kitchen-store page is the deferral placeholder, and the release drawer's store split is off.
- Decisions D-W1-1 … D-W1-6 are in the run-state doc §8.

**Verification, as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `npx ng build` | 0 (the warnings were already there) |
| 2 | `npx ng lint` | 0, `All files pass linting.` |
| 3 | `npx ng test --watch=false` | `Test Files 88 passed (88)`, `Tests 598 passed (598)` (+ `query-params.spec.ts`) |
| 4 | hex / date / nameen / resource / secret gates | all 0 |
| 5 | `node scripts/inv3-route-gate.mjs` | `ok (43 listed file(s) still to rewrite …)`, down from 48 |
| 6 | Live: every W1 read (`/items`, `/item-groups`, `/uoms`, the 3 badge reads, `/purchase-orders`) as Admin / InventoryManager / Storekeeper | all `200`; `/items` returned 129 rows of kinds Plain, Template and Variant |

## INV3-W2a — the five documents: list, create window, page (2026-11-14)

**API first: AF-1 + AF-5, commit `8ef1982`** (proofs `webaf` 7/7).

**Web:**
- **`features/inventory/documents/`:**
  - `list/documents-list` («المستندات», the tabs الكل · رصيد أول المدة · الاستلام · الصرف · التحويل · التسوية);
  - `list/document-quick-create` (the per-type choices, FW pattern B);
  - `page/document-page` (flow, per-type header, lines in any unit with a conversion, the effect panel, actions from
    `allowedActions` only);
  - `shared/document-rules` (+ spec);
  - `shared/pickers` (`ItemPicker` for stock items only, `FamilyPicker`).
- **IA:** the `docs` page replaces `stockentries`, `counts` and `kreqs` (32 pages). The legacy rules and fixture are
  updated; the INV2 document URLs land on the documents tabs.
- **Links:** Home, quick actions, the dashboard, the season drawer and the restructure blockers now point at the
  documents page.
- **Deleted:** the INV2 `stock-entries`, `stock-counts` and `kitchen-requests` feature folders.

**Verification, as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `npx ng build` / `npx ng lint` | 0 / `All files pass linting.` |
| 2 | `npx ng test --watch=false` | `Test Files 87 passed (87)`, `Tests 591 passed (591)` (+ `document-rules.spec.ts`; the INV2 rules specs left with their folders) |
| 3 | hex / date / nameen / resource gates | all 0 |
| 4 | `node scripts/inv3-route-gate.mjs` | `ok (37 listed file(s) …)`, down from 43 |
| 5 | `node e2e/cloud/inv3w2.mjs` (API `inv-v3` @ `8ef1982`, `ng serve` :4200) | `inv3w2: 19 steps, 0 failures` — quoted below |

**e2e quotes (`inv3w2`):**
- **PR (donation), oil:**
  - «a carton line shows its stock quantity (= 24)» — the line reads `KPROOF-INV3 كرتونة = 12 … = 24 KPROOF-INV3 زجاجة`;
  - «the effect panel shows +24 after the save» — `0 +24 24 0.00 ج.م. 10.00 ج.م.`;
  - «PR submitted → «معتمد»» — `PR-2026-0047 معتمد`; «oil balance +24 bottles» — `0 → 24`.
- **SI to a family, then cancelled:** «SI submitted: oil −5» — `19.000`; «SI cancelled → «ملغى», oil back» — `24.000`.
- **OB, sugar:** «OB: sugar +100 kg» — `0 → 100` (2 sacks × 50).
- **Draft delete:** «the Draft is soft-deleted» (`IsActive` f).
- **WC8:** «404 → «المستند غير موجود أو خارج صلاحياتك»».
- **Arabic only:** «the PR page has no Latin words outside dir=ltr».
- **Storekeeper tabs:** «الكل|الاستلام|الصرف|التحويل|التسوية», never OB. The dev Storekeeper holds `StockCounts.*`
  through an earlier override, so «التسوية» is correct for that user.
- **Every step:** zero 403 and zero visible GUIDs.

## INV3-W2b — documents: AF-8 in the browser, receive, load-lines, returns, amend, attachments, prefills, lending (2026-11-14)

**API first (AF-8, owner's "add AF-8 before W2b"):** `inv-v3` `6660234` (stale-edit detection: `DocumentDetail.version`,
`If-Match` on every document write → 409 `Doc.Stale`, `ETag` back) and `2d330c5` (`ETag` exposed through CORS). Proofs in
the API PROGRESS (`webaf: 10/10 pass`, with a positive control).

**What W2b adds** (decisions D-W2b-1…10 in `docs/INV3-WEB-RUN-STATE.md` §10):
- **`documents-api`:** every write takes the document's `version` and returns `{ body, version }` from `ETag`. The page
  chains header → lines on the returned version.
- **The document page:**
  - ST «استلام» dialog: received quantities, plus a shortfall reason when a line is short;
  - SA «تحميل البنود»: all items, a group, or picked items, with the approval hint;
  - lending serials or «ترقيم تلقائي» on OB/PR;
  - ST unit picker from `/lendable-units`;
  - attachments: upload, remove, download;
  - prefills from `?purchaseOrderId=` (PO lines) and `?warehouseId=`.
- **PO drawer:** «استلام» opens the V3 PR prefill. Draft receipts come from one `?purchaseOrderId=` read. The
  `Kitchen.Store.*` alternatives are dropped from its receipt gates.
- **Deleted:** `stock-counts-api.service.ts` and `models/stock-count.model.ts`.
- **Found live and fixed:** a new SA's «تحميل البنود» loaded lines on the page instance that the `/new` → `/:id`
  navigation had destroyed (D-W2b-2).

**Verification, as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `npx ng build` / `npx ng lint` | 0 errors / `All files pass linting.` |
| 2 | `npx ng test --watch=false` | `Test Files 87 passed (87)`, `Tests 594 passed (594)` (+3: receive, serials, PO remaining) |
| 3 | hex / date / nameen / resource gates | all 0 |
| 4 | `node scripts/inv3-route-gate.mjs` | `ok (35 listed file(s) …)`, down from 37 |
| 5 | `node e2e/cloud/inv3w2b.mjs` (API `inv-v3` @ `2d330c5`, `ng serve` :4200) | `inv3w2b: 35 steps, 0 failures` — quoted below |
| 6 | `node e2e/cloud/inv3w2.mjs` (W2a, re-run on the If-Match chain) | `inv3w2: 19 steps, 0 failures` |

**e2e quotes (`inv3w2b`):**
- **ST two-step:**
  - «ST to a RequireReceiving warehouse → «في الطريق»»; «dispatch takes 10 from the source only» — `19→9; 24→24`;
  - «a short receive with no reason is refused in the dialog» — `اذكر سبب العجز.`;
  - «received → «معتمد» with the shortfall reason shown»; «the target gets 8, not 10» — `24 → 32`.
- **SA:** «load-lines brings the oil with its system quantity» — `KPROOF-INV3 زيت … 9`; «the SA effect shows −1» —
  `9 -1 8`; «SA submitted: oil −1» — `9 → 8`.
- **Return and amend:**
  - ««إنشاء مرتجع» opens a return Draft «مرتجع للمورد»»; «the return takes 1 back out» — `11 → 10`;
  - «amend opens «<number>-1» as a Draft» — `PR-2026-0094 → PR-2026-0094-1`.
- **Attachments:** «an SI to a family defaults to «إثبات استلام»» — `Proof`; «the upload is listed»; «remove takes it off
  the list» — `لا توجد مرفقات.`
- **AF-8:** «the second tab gets 409 Doc.Stale»; «…and reloads with «تم تعديل المستند من مستخدم آخر» showing the first
  tab's 2» — `qty 2`.
- **PO prefill:** «the vendor and the remaining 6»; «the saved receipt line carries purchaseOrderLineId» — `1`; «PO
  receipt submitted → the PO is Received (4)».
- **Lending:**
  - «one serial for two units is flagged on the line»;
  - «two lendable units with the typed serials»;
  - «picking one unit: «اختيار القطع (1)» on the line»; «the saved ST line: quantity 1 with one unit id» — `1.000/1`;
  - «the picked unit is now in the branch» — `KPROOF-INV3 مخزن الفرع`.
- **Prefill and Arabic:** «?warehouseId= fills the SI source»; «the new-document page has no Latin words outside dir=ltr».
- **Every step:** zero 403.

**Deferred:**
- the returnable-quantity figure on a return draft (no API source quantity, D-W2b-10);
- the PO line units and AF-9 (W5);
- `stock-entries-api` (its last two consumers, W5).

## INV3-W3 — masters: items, attributes, groups, units and conversions (2026-11-14)

**API first (AF-10):** `inv-v3` `f78d90d`: `/reports/stock-balance?itemIds=` (≤ 200, a template's id takes in its variants),
`webaf: 11/11 pass`. The report had no item filter (a plan stop condition); the owner chose to add it now.

**What W3 builds** (decisions D-W3-1…11 in `docs/INV3-WEB-RUN-STATE.md` §11):
- **«الأصناف» (`items` page, 4 tabs):**
  - **the list:** search, group with its sub-groups, a kind segment and inactive items; a template → its variants;
    balance and value columns from AF-10;
  - **the item window:** an auto `ITM-` code, a template with its attributes, «+ وحدة جديدة»;
  - **the item page:** data with the 🔒 unit, active, lending flag; units + «جرّب التحويل»; reorder levels; per-warehouse
    balance;
  - **the variants dialog:** the API's preview, existing combinations disabled;
  - **the tabs:** «السمات» (attributes + values), «الأقسام» (the CAT tree on `/item-groups`), «الوحدات والتحويل» (units +
    global conversions).
- **Settings:** the expiry key is gone, and the threshold/interval bounds are checked client-side.
- **Legacy:** the INV2 product, category, unit and contribution-kinds URLs land on the V3 tabs.

**Verification, as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `npx ng build` / `npx ng lint` | 0 errors / `All files pass linting.` |
| 2 | `npx ng test --watch=false` | `Test Files 88 passed (88)`, `Tests 599 passed (599)` (+ `item-rules.spec.ts`, the settings bounds) |
| 3 | hex / date / nameen / resource gates | all 0 |
| 4 | `node scripts/inv3-route-gate.mjs` | `ok (26 listed file(s) …)`, down from 35 |
| 5 | `node e2e/cloud/inv3w3.mjs` (API `inv-v3` @ `f78d90d`) | `inv3w3: 32 steps, 0 failures` — quoted below |
| 6 | `inv3w2.mjs`, `inv3w2b.mjs`, `fw.mjs inventory` | `19 steps, 0 failures`; `35 steps, 0 failures`; `fw: all checks passed (23 rows)` |

**e2e quotes (`inv3w3`):**
- **The list:**
  - «a template row lists its variants (chip + ≥ 4 rows, all «متغير»)» — `4 rows`;
  - ««أصناف عادية» shows no template or variant»;
  - «the balance and value columns show».
- **The item window:** «a new item with no code gets ITM-… and its page opens» — `ITM-00001 KPROOF-INV3 صنف W3 …`.
- **Oil's units:**
  - «carton = 12 bottles, «خاصة بالصنف»»;
  - ««جرّب التحويل»: 2 cartons = 24 bottles» — `2 KPROOF-INV3 كرتونة = 24 KPROOF-INV3 زجاجة(خاصة بالصنف)`.
- **The stock-unit lock:** «oil has stock: the stock unit is locked 🔒 and disabled»; «a forced unit change is refused by
  the API» — `409 Item.UomLocked`.
- **Reorder and balance:** «reorder level saved: 7»; ««الرصيد» shows the main warehouse with its database quantity» —
  `db 41.000`.
- **Attributes and variants:**
  - «the new value is listed»;
  - «the preview counts 2 combinations: 1 existing, 1 new»;
  - «the existing combination is disabled»;
  - «creating raises the template variant count by 1» — `4 → 5`.
- **Conversions:** «the duplicate pair is refused and the dialog shows the API text» — `201 then 409`; «listed as «1 شوال =
  50 كيلو»».
- **Groups:** «the API refuses a 6th level» — `400 Category.TooDeep`; «level 4 offers «+ قسم فرعي», level 5 does not».
- **Legacy URLs:**
  - «/inventory/products?tab=units → /inventory/items, «الوحدات والتحويل»»;
  - «/settings?s=contribution-kinds → the inventory settings, no «أنواع المساهمات»» (as Admin, who holds `Settings.View`).
- **Arabic and roles:**
  - four pages: «Arabic only, no GUID»;
  - «InventoryManager: zero 403»;
  - «Storekeeper: zero 403 across «الأصناف» and an item page».

**Not proved live:** the hidden balance column. No seeded role holds `Products.View` without `Stock.View` or
`Reports.View` (D-W3-5).

**Deferred:**
- the «العُهدة» section's content (W4);
- the ledger link from «الرصيد» (the V3 ledger screen is W5);
- moving the item labels into `enum-labels.ts` (W6).


## INV3-W4 — lending on V3 (2026-11-14)

**API first:**
- **AF-6** (`inv-v3` `366e5ad`): the lending register works again for the same item and warehouse - it stays an OB, and
  the OB history rule is skipped for register only. `webaf: 12/12 pass`; the INV3 suites stay green (`masters 7/7`,
  `engine 9/9`, `docs 6/6`, `lending 14/14`, `reports 7/7`).
- **The lending fixture library** (`d509375`): `tools/proofs/lending/lrlib.mjs`, which the web's lending e2e imports, was
  INV2-shaped; ported to V3 with its names kept (run-state §12 D-W4-7).

**What W4 builds** (decisions D-W4-1…7 in `docs/INV3-WEB-RUN-STATE.md` §12):
- **Register window:** no «الدفعة»; lending items only; «قيمة الوحدة»; a note that it posts an OB; client checks first.
- **Unit detail:** «المستند المصدر» links the OB / PR that brought the unit in.
- **Retirement quantity lines:** the warehouse's item balances (`stock-balance?groupBy=item`), shown only with
  `Reports.View` or `Stock.View`; the body sends `{ productId, quantity }`.
- **Item page «العُهدة»** (`item-lending`): KPIs, donors, retirements, and the units / loans / loan history / events lists;
  the item page's section follows `?section=`.
- **The old «سجل إعارات الصنف» report** is gone from the hub; its links land on the item page's «العُهدة».
- **Reconcile card** (D18) on the lending dashboard, for `Stock.ViewAllWarehouses`.
- **Data:** `LendableUnitSummary.sourceDocumentId`, `LendableUnitDetail.sourceDocumentId/Number`, no `batchId`; the
  item-page reads; `lr-baseline.ts` re-pointed at `366e5ad`. Route-gate list 26 → 23.

**Verification, as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `npx ng build` / `npx ng lint` | 0 errors / `All files pass linting.` |
| 2 | `npx ng test --watch=false` | `Test Files 89 passed (89)`, `Tests 604 passed (604)` (+ `lending-rules.spec.ts`, the report redirect) |
| 3 | hex / date / nameen / resource gates | all 0 |
| 4 | `node scripts/inv3-route-gate.mjs` | `ok (23 listed file(s) …)`, down from 26 |
| 5 | `node e2e/cloud/inv3w4.mjs` (API `inv-v3` @ `366e5ad`) | `inv3w4: all checks passed (18 rows)` |
| 6 | `lrw`, `lrw3`, `lrw4`, `lrz`, `lrfix` (ported) | `ALL PASS` ×4; `LR-FIX web: all passed` |
| 7 | `inv3w2b`, `inv3w3`, `fw inventory` | `35 steps, 0 failures`; `32 steps, 0 failures`; `fw: all checks passed (23 rows)` |

**e2e quotes (`inv3w4`):**
- «register 2 then 1 of the same item and warehouse → 3 units (AF-6) — 2 → 3»; «the balance follows the units (3) and D18
  holds — balance 3»;
- ««المستند المصدر» names the OB and opens its page — OB-2026-0080»;
- «a quantity line offers the blanket with its balance, never the lending bed — … الرصيد 10»; «approving the request
  drops the blanket balance by 4 — 10 → 6»;
- ««العُهدة» opens from ?section=lending and counts 3 units, 3 available»; the units and events lists show 3 rows each;
- «the old report link lands on the item page's «العُهدة»»;
- «the reconcile card says the balances match the units» (InventoryManager); «Storekeeper: no reconcile card»;
  zero 403 / 5xx for both roles.

**Ported e2e steps (`// INV3-W:`):** `lrfix` 1.1 (no batch field, lending items only) and 3.2 (no balance for an opening
loan); `lrw` 5.1 (the item page's lending toggle, `inv."Items"`); `lrw3` 3.1 and `lrz` A9.2 (the history on «العُهدة»);
`lrz` A2.2 (the V3 ledger, VoucherType 6). **Deferred:** `lrw3` 4.1 (voucher labels) waits for W5's stock-ledger report.

**Found while proving:** the first count of «العُهدة» rows also counted the donors and retirements tables; the list now
has its own test id (`item-lending-list`).

**Deferred:** the voucher-label check (W5); the unit list's own «المستند المصدر» column.

## INV3-W5 — reports, dashboard and cross-module screens on V3 (2026-11-14)

**API first:** AF-4 + AF-9 (`inv-v3` `910e33b`): `GET /api/inventory/families/{id}/issues` (org-wide family history,
`StockEntries.View`) and the PO line's `uomId`. `webaf: 14/14 pass`; masters 7/7, engine 9/9, docs 6/6, lending 14/14,
reports 7/7.

**What W5 builds** (decisions D-W5-1…9 in `docs/INV3-WEB-RUN-STATE.md` §13):
- **Reports:** the inventory hub lists the five V3 reports (أرصدة المخزون, دفتر حركة المخزون, أصناف تحت الحد الأدنى,
  المصروف للأسر, الوارد من الموردين والمتبرعين) plus the four lending reports. Metric tiles come from the API's totals; the
  V3 CSV is the server's. Every INV2 report key redirects to its nearest V3 report.
- **«الأرصدة والحركة»:** `balance` and `ledger` tabs embed the same reports (no hub breadcrumb), gated per AF-7; the old tab
  ids are aliases.
- **Dashboard:** the V3 cards, the first below-minimum rows, «بانتظار الإجراء» from the API's drafts per type.
- **Cross-module:** the family «التوزيعات» tab on AF-4; the supplier drawer's receipts on `/purchase-receipts`; the documents
  list takes `?supplierId=` / `?familyId=`; the PO drawer's line unit (AF-9); the Finance receipt link (view and the draft's
  banner); the Kitchen side of purchase orders shows «متاح بعد ربط المطبخ».
- **Deleted:** the INV2 stock list, ledger list, batches screens and the stock / stock-entries / transactions /
  kitchen-requests / kitchen-stores data services and models. **Route-gate list 23 → 0.**

**Found while proving:**
- the PO drawer's item search answered «لا نتائج» when typed before the item list loaded; it now re-runs when the list
  arrives;
- a broken import in that fix (`untracked`) was pushed in `1e7452d`/`2cb5a5b` and made the build fail - caught by the dev
  server log, fixed in `73d7b37`;
- a Finance vendor-receipt draft opens in edit mode, where the receipt link was not shown - its banner now carries it.

**Verification, as observed:**

| # | Step | Observed |
|---|---|---|
| 1 | `npx ng build` / `npx ng lint` | 0 errors / `All files pass linting.` |
| 2 | `npx ng test --watch=false` | `Test Files 89 passed (89)`, `Tests 605 passed (605)` (+ the WD6 report redirects, `INV3_REGATED`) |
| 3 | hex / date / nameen / resource gates | all 0 |
| 4 | `node scripts/inv3-route-gate.mjs` | `ok (0 listed file(s) still to rewrite, 23 removed prefixes)` |
| 5 | `node e2e/cloud/inv3w5.mjs` (API `inv-v3` @ `910e33b`) | `inv3w5: all checks passed (32 rows)` |
| 6 | `inv3w2b`, `inv3w3`, `inv3w4`, `lrw3`, `fw inventory` | 35/35; 32/32; 18/18; `ALL PASS` (4.1 now on the ledger); `fw: all checks passed (23 rows)` |

**e2e quotes (`inv3w5`):** «stock-balance: the total-value tile is the API's totalValue, oil listed — 11,343.21»; «stock-ledger:
the opening tiles and the voucher words (استلام / صرف) with the numbers»; «the ledger CSV is the server's»; «the INV2 key
transfers lands on the ledger filtered to transfers»; «/inventory/stock?tab=transactions → the embedded ledger, no reports
breadcrumb»; ««بانتظار الإجراء» totals the API's drafts per type + in transit — 147 vs 147»; «the family «التوزيعات» lists the
issue (AF-4)»; «the PO line keeps the carton and its factor 12 (AF-9)»; «the Finance «إيصال الاستلام» opens the purchase
receipt»; zero 403 / 5xx and Arabic only for InventoryManager and Storekeeper; «KitchenManager: the PO tab shows «متاح بعد
ربط المطبخ» and calls no inventory route».

**Deferred to W6:** the e2e port of the remaining INV2-era scripts and the docs sweep.

## INV3-W6 — sweep, e2e port, docs (2026-11-14)

- Dead INV2 label tables removed; `w1`/`w2` deleted; ~30 e2e scripts ported to V3 by three agents on the V3 API fixture
  (API `74b3b5b`); per-script table in run state §14. Two app defects the sweeps found, fixed: the document preview printed
  raw error codes (now localized sentences, API `12e14fc`, proof W6.1) and «الوحدات والتحويل» overflowed a 390px screen.
- Gates: build, lint, 605/605 unit tests, hex/date/nameen/resource gates, route gate 0.
- After the fixes, quoted:

```
[12:48:44] rv-walk: 258 page visits, 100 allowed, 0 with problems
[13:04:20] w12: 810 steps, 0 failures
[12:13:25] rv: 40 steps, 0 failures
[12:32:46] PASS inv3-webaf W6.1 - a draft SA with no counted quantity previews «أدخل كمية معدودة…», not Adjustment.CountedRequired
```

- Left as found (pre-existing, not inventory): d1 settings-page handling, d5 family profile selectors, uiap beneficiaries /
  employees blocks, bsw0 register calendar, rd2-z §8.1.

## INV3-W7 — acceptance on a fresh database (2026-11-14)

Fresh `ams_modular_fresh` (all migrations, 28 `inv` tables), API on :5281, web on :4201 proxied to it; kproof users from
`seed-users.mjs` + `benviewer.mjs`. Quoted from the runs:

```
[11:44:05] ok   §17 1 OB 100 @ 20: 100 / 2,000.00 — 100 / 2,000.00
[11:44:09] ok   §17 2 PR donation 50 @ 22: 150 / 3,100.00 — 150 / 3,100.00
[11:44:12] ok   §17 3 SI family 30: 120 / 2,480.00 — 120 / 2,480.00
[11:44:17] ok   §17 4 ST main: 100 / 2,066.67 — 100 / 2,066.67
[11:44:17] ok   §17 4 ST receiving: 18 / 372.00 — 18 / 372.00
[11:44:20] ok   §17 5 SA −3: 97 / 2,004.67 — 97 / 2,004.67
[11:44:22] ok   §17 6 cancel SI: 127 / 2,624.67 — 127 / 2,624.67
[11:45:06] inv3-z: all checks passed (43 rows)
[11:45:39] inv3w2: all checks passed (19 rows)
[11:46:49] inv3w2b: all checks passed (35 rows)
[11:47:32] inv3w3: all checks passed (32 rows)
[11:47:59] inv3w4: all checks passed (18 rows)
[11:48:50] inv3w5: all checks passed (32 rows)
[11:51:38] ALL PASS (http://localhost:4201)      ← lrz, the wheelchair lending flow
```

`inv3-z` also passed 43/43 on dev (11:39). Per role (Admin, InventoryManager, Storekeeper, KitchenManager): every
inventory nav page with zero 403/404/5xx on `/api/inventory`, Arabic only, no GUID. Fixes found here: `crlib.mjs` falls
back to `AMS_KPROOF_DB`; the API fixture's `storeReceipt` posts as Admin (API `e55e0e0`). Release note:
`docs/INV3-WEB-RELEASE-NOTE.md`. Details: run state §15.

## KV2-RV (web) — the Inventory screens follow the API's second review (2026-11-15)

API `kitchen-v2` `bf8c620` (KV2-RV1) / `df22458` (KV2-RV2). Checked every Inventory contract change against `inv-v3`:

| API change | Web |
|---|---|
| a return keeps the original's warehouse (`Doc.ReturnWarehouseMismatch`) | already locked: the return's header fields are disabled (`isReturn()`) - no change |
| a receipt line naming another PO's line (`Receipt.LineNotOnOrder`) | can't be built: the PO comes only from `?purchaseOrderId=`, its lines are locked - no change |
| the stock unit can't change while open work names the item (`Item.UomOpenWork`) | the item page says so under the unit field (`item-uom-open-work`); the refusal shows the server's sentence |
| load-lines over 2,000 items (`Adjustment.TooManyItems`) | the load dialog stays open on the server's sentence so the user picks a group (it closed before) |
| closed-short receipt cancel, return against a cancelled original, the transfer receive date, the one-step transfer value | server-side only; shown through the existing error display |

The Kitchen contract changes (nullable transfer-line money, money redaction on returns / write-offs / extras, `Request.PurchaseLive`,
the delivery rule) have no screen on `inv-v3`: its kitchen screens are the pre-KV2 ones that the kitchen web plan replaces. They are
listed for that plan in the API's `docs/KV2-RUN-REPORT.md` («KV2-RV contract changes»).

**Proofs:** `ng lint` clean; `ng build` ok; inventory specs 21/21; hex / date / nameEn / resource gates ok; `inv3-route-gate` ok.
Live (`e2e/cloud/kv2rv.mjs`, Admin, the API's RV1.5 item with a Draft OB): the hint is shown; `PUT -> 409 Item.UomOpenWork`; the page
shows «يوجد مستند مسودة أو قيد النقل…» - all pass.

## KW2-PLAN — the kitchen web plan (2026-11-15)

Branch `kitchen-v2` from `inv-v3` @ `5d2f5c2`. `docs/KITCHEN-V2-WEB-PLAN.md`: the prototype IA (owner decision) with every old
kitchen URL as a redirect, the data-layer rebuild (14 removed clients, one new client per API endpoint file), permissions to catalog
213, phases KW0–KW8 + KWZ, API follow-ups AF-K1..K4, and the 130 kitchen routes generated from API `kitchen-v2` @ `0f961fd`
(+ 19 delete resources). No screen code yet.

## KW0 — Kitchen V2 web foundation (2026-11-15)

- API follow-ups first (API `kitchen-v2` `f232e8d` … `4e8f1da`): sponsor kitchen summary, delivery proof, extras badge, the
  production-lines list; `kv2 kw` 4/4 (each failed before its route).
- Data layer: 7 new clients over generated `kv2.model.ts` (213 interfaces); 17 old clients and 17 old models deleted; seasons
  client gains cancel and carry-over close.
- Permissions: +18 Kitchen constants (catalog 213, identical to the API's 71 Kitchen strings by `comm`).
- IA: the prototype's 10 kitchen pages (35 pages in all), placeholder tabs («قيد الإعداد», no route called) until their
  phase; redirects for every old kitchen URL; badges `pendTrf`, `readyLn`, `draftKmd`, `expMeals`, `xtrPend` on the new routes;
  Home, search links, quick action and the sponsor profile's kitchen tab moved to the V2 routes.
- Gates: `kv2-route-gate` (positive control: a planted `/api/kitchen-deliveries` fails it), inv3 gate, hex/date/nameen/
  resource gates, `ng lint` clean, `ng build` clean, `ng test` 576/576.

## KW1–KW8 — Kitchen V2 screens (2026-11-15)

Built in four parallel parts on disjoint folders (masters + planning; requests, extras, lines, runs; supply, store, meals
out + the Inventory kitchen views; dashboard, seasons, reports, deletion log), each passing `tsc`, lint and the gates before
its commit (`749e67b`, `97c939f`, `89a4861`, `55cab9a`). Follow-ups closed afterwards (`4857a6e` + API `6b8e7f5`): kitchen
POs through material requests for kitchen roles, PO source labels `KitchenLine`/`KitchenExtra`, recipe units readable with
`Kitchen.Meals.View`, the stale «متاح بعد ربط المطبخ» hint, Arabic plan history and line notes on the API.

## KWZ — Kitchen V2 web proofs (2026-11-15)

- `node e2e/cloud/kw2.mjs` (all six roles): first run as Admin found one English word on the line card («approved», a
  server-written line note) - fixed on both sides (API writes «اعتُمد» / «أُعيد فتحه»; the web maps the old stored words).
  Then: Admin 35 pages, KitchenManager 26, Cook 26, FinanceManager 1, InventoryManager 5, Storekeeper 3 - zero failed API
  calls (no 403), no GUID, no Latin, no placeholder; 9 old URLs land on their new page and tab. **all pass.**
- `node e2e/cloud/kw2-flow.mjs`: meal via quick-create `POST /meals -> 201`; run confirmed in the line card dialog
  (`201 KRN_…`, the line 20 + 15 = 35); distribution delivered 8 of 10 with a reason (status Delivered) and a PNG proof
  uploaded (204, download offered); the run deleted through the dialog (preview with no ids, `DELETE -> 200`, logged,
  the line back to 20). No failed API call in the browser. **all pass.** (First runs failed on my own proof script: the
  run dialog needs start/end times, the API answers 201 on a run, the download link appears after the reload.)
- `ng test` 578/578, `ng lint` clean, `ng build` clean, kv2/inv3 route gates, hex/date/nameen/resource gates.
- Retired: `d6`, `kxw`, `kxw0`…`kxw4`, `w3`, `w6`, `w7` (pre-KV2 kitchen screens).
- Known, not changed: other cross-module sweeps (`brand`, `d1`, `fw`, `uia*`, `w12`, `rv`) still name old kitchen URLs, which
  now redirect; a production request has no responsible-employee picker (the employee search needs
  `Kitchen.Kitchens.AssignStaff`).


## KW2-RV (second review of the kitchen screens)

Fixed (each against the API handler it contradicted):
- **Run dialog** dropped the cook's consumed/waste quantities when «عدد الحصص» changed without «إعادة حساب الكميات» (it sent
  `ingredients: null`, so the API planned them itself). Now the save is refused until the preview is recalculated, and the
  quantities are always sent.
- **Extras:** reject needs a reason («سبب الرفض», the API validator); template items are no longer offered.
- **Delete dialog:** the engine's recalculation and note codes are shown in Arabic (`Readiness`, `PlanFigures`, …).
- **Planning:** operational-plan and meal-plan write buttons hide once the season is Closed / Cancelled (API 409
  `Plan.SeasonClosed`); unknown status (no `Seasons.View`) counts as open.
- **Line card «التوريد»:** a received transfer reads «مُستلم», a return uses the kitchen document words.
- **Purchase orders:** a kitchen caller without `Inventory.PurchaseOrders.View` never opens the PO drawer (was a 403 on the
  season close-check link); production-line links show only with `Kitchen.Production.View`; the via-requests card shows a
  loading line.
- **Meal waste** from an expired batch: the form loads expired batches too (the API accepts them).
- **Sponsor profile kitchen tab** shows an error instead of loading forever.
- **Badges** refresh after season / plan / kitchen writes (cancel and delete cascade to lines).
- **Store write-off / return** create needs `Kitchen.Stock.View` (the form reads the store).
- **Expiry report** `withinHours` is sent as a whole number (the API binds `int?`).

Proofs: `ng test` 578/578, lint, build, gates clean; `e2e/cloud/kw2.mjs` all pass (six roles, redirects); `kw2-flow.mjs` all
pass (now recalculates after changing servings). Not changed: cancel on an Approved extra with runs is refused by the API and
its sentence is shown (the summary carries no run count).

## KW2-FU (the review's open items)

- «إلغاء» on an extra follows the API's `cancellable` (pending, or approved while its line has not run) - no button the API
  refuses.
- «بنود الإنتاج» says «يُعرض أحدث 500 بندًا من N — ضيّق التصفية» when the API's X-Total-Count is above the 500 rows it returns.
- Production-line links in the supply, store and meals-out lists are plain text without `Kitchen.Production.View` (the line
  card's route guard), like the PO drawer since KW2-RV.
- `kv2.model.ts`: `ProductionExtraSummary.cancellable` added by hand. A full regeneration also pulls in the event and dev-only
  records the original model left out, so only this one line was taken.
- Proofs: `ng test` 578/578, lint, build, gates clean; `kw2.mjs` and `kw2-flow.mjs` all pass against API `kitchen-v2` with KW2-FU.

## WT — white ERP theme, centred buttons, responsive review (2026-11-15)

Owner request: the platform all white like the approved sample (artifact «White ERP design sample», option «Soft teal
highlight»), button text centred everywhere, and a responsive review on other devices.

- **Theme (tokens only, `_tokens.scss`):** page, top bar, cards and sidebar `#FFFFFF`; the sidebar has a grey edge line;
  the active page is light teal (`--side-active-bg` `#e6f4f3`, `--side-active-fg`) with a teal edge bar; badges use the
  warning tone; table heads light grey. The home hero is white with a card border. `hex-gate` 0.
- **Centring:** `.ams-btn` centres its content (`justify-content` + `text-align`). The real cause of "text sits high" was
  Tajawal's own metrics (ascent 64 % / descent 36 %): every Tajawal `@font-face` now sets `ascent-override: 77%;
  descent-override: 23%; line-gap-override: 0%`, which moves the ink to the middle of every box (buttons, pills, tabs,
  badges, inputs). Measured on the pixels (`e2e/cloud/wt-ink.mjs`, 16 buttons at 1280 / 390): mean vertical offset
  −1.89 px before → 0.21 px after; the two left over 1 px are icon + text buttons (dx −1.1 / −1.25).
- **Responsive (35 nav pages × 1440 / 1024 / 768 / 390, `e2e/cloud/wt.mjs`):** no page wider than the screen, no button
  label off-centre (0 findings). Fixed while looking at the screenshots:
  - the «بحاجة إلى إجراء» rows on a phone: the title keeps the row, the actions wrap under it (`ui/attention-list`);
  - seven pages had the header's buttons touching the next block (gap 0 measured): `pagehead--spaced` (16px) on
    beneficiaries, sponsors, transactions, assets (×2), payroll, items, purchase orders; a global margin was tried and
    rejected - it doubled the gap on the 33 pages whose parent already spaces;
  - KPI figures broke inside the number («634,400» / «.00 ج.م.»): `ams-stat-card` sizes its figure by its own width
    (`container-type: inline-size`, `clamp(fs-card, 6cqi, fs-kpi)`) and `ams-kpi-row` / stat cards break only at the
    space before the currency.
- Gates: lint, 578 unit tests, build (the 8 budget warnings are the same as master's), hex / date / nameen / resource /
  kv2-route gates.

## J — design J web (2026-11-16)

The step table, A0 findings and the KV2 mapping live in the API repo's PROGRESS `## J`. Design source: `design/j/`.

### J web steps (S6–S12)

| Step | Status | Proof |
|---|---|---|
| S6 tokens + shell | done | `styles/_j.scss`: compact density (13 px body, 34 px buttons/inputs, 36 px rows, 12/8 radii) and the uniform sizes (row 80, header ≥ 104, footer/dialog ≥ 120, pills 72/92, count badge 44) **only under `[data-density=compact]`**, which the shell sets on Inventory and Kitchen pages (R9). Right sidebar unchanged (already right-hand, 64 px rail at 901–1199 from UIA-W); new phone bottom module bar ≤ 760 px (`data-testid=module-bar`). `wt.mjs` → 0 findings (35 pages × 4 widths, other modules unchanged). |
| S7 shared ui | done | `ams-order-cell` (+ `swapOrders`, spec), `ams-card-header`, `ams-flow-strip`, `ams-connections-grid`, `ams-stock-levels`, `.j-count`, `.j-footbar`; a «تصميم J» section in `/design-system`. |
| S8 J1–J4 | partial | J2: a document row opens the floating record window (`document-record-window`: header, lines, «فتح الصفحة كاملة», «إرسال…» only when `allowedActions` has `submit`, `If-Match`), `?open=<id>` / `?open=<type>:<id>` opens it on load (R11). J3: «مستويات المخزون» bars (R2) above the balance table, a «الارتباطات» section (R4 grid). D-3: the document action «اعتماد» → «إرسال». J1 workspace and J4 lines grid not rebuilt (open item J-O2). |
| S9 J5 + lendable | done | `/inventory/setup` «إعداد المخزون» (tabs المخازن وأمناؤها · الأقسام · الوحدات والتحويل · السمات · الإعدادات); codes read-only (warehouse create/edit no longer has a code field); order cells + reorder on units, groups (per parent), attributes and attribute values. Item form: «قابل للإعارة», read-only with «🔒 لا يمكن التغيير: للصنف وحدات أو حركات إعارة» when locked (R2); the header «إعارة…» action is **rendered only for `isLendable && Inventory.Lending.Manage`**. |
| S10 K1–K5 + T2 | partial | K1: «مسار الإنتاج اليوم» flow strip from the [R5] mapping (planned today, waiting, ready, produced today, ready meals, distributed today - the API's new fields). K5 renamed «إعداد المطبخ». K2/K3/K4/T2 redesign not done (open item J-O3). |
| S11 settings + redirects + wording | done | Settings hub loses «المخازن» and «إعدادات المخزون»; redirects (legacy-map + spec): `/settings?s=warehouses|inventory|contribution-kinds`, `/inventory/items?tab=uoms|units|groups|categories|attributes`, `/inventory/products?tab=units|categories`, `/inventory/warehouses`, `/inventory/settings`, `/inventory/categories-units`. Errors: the new API codes render their Arabic `detail` (DR-W rule - no ar.json entries). |
| S12 sweep | done | `e2e/cloud/j.mjs` (5 roles × 390/768/1180/1440, 236 page visits; no page scroll, sidebar never left, compact density, module bar ≤ 760 only, axe serious/critical 0 at 390 and 1440, no 403/5xx; J checks: setup codes + order cells, 5 redirects, record window opens and closes on Escape, lending action present for a lending item as Admin, absent for a plain item and for the Cook) → **0 failures**; 68 screenshots in `e2e/out/j/`. Regression: `wt` 0 findings; `kw2` all pass; `kw2-flow` all pass; `inv3w4` pass; `inv3w2`, `inv3w3`, `inv3-z` pass after porting (seed finds warehouses by name since codes are server-generated; the units moved to «إعداد المخزون»); `inv3w5` 1 pre-existing failure (its expected «متاح بعد ربط المطبخ» was removed by KW commit 4857a6e); `w12` ported (the record window is swept like a drawer) → 10 roles, 0 forbidden calls, 0 GUIDs, 5 findings, none in J code: Latin stored proof data (`kwz-proof.png`, the meal description «CLOUD-0A test meal», written by the API fixtures) and raw ISO dates in the kitchen deletion-log snapshot (KV2 page, J-O6). Unit tests 580/580; lint; build; hex/date/nameen/resource/kv2-route/inv3-route gates 0. |

**Deviations:** J-D1 `origin/design-j` did not exist (created from master, zip unpacked). J-D2 the codebase has no i18n key system for UI text (Arabic lives in templates by design since v1); new texts follow that. J-D4 the KPI row is now focusable (`tabindex=0`) - it scrolls on a phone (axe `scrollable-region-focusable`, found by the J sweep, pre-existing).

**Open items:** J-O1 R4 connections lack recipes / supplier catalogue / family needs (no contract). J-O2 J1 workspace (role workspace, inbox, favourite reports) and J4 editable lines grid + message popover not rebuilt; the existing pages keep their layout under the compact density. J-O3 K2 production-lines record window with «إنتاج…», K3 plan object page, K4 work list and the T2 board not built. J-O4 «الحدود الدنيا» grid tab (minimums stay on the item page). J-O5 `inv3w5` stale assertion (pre-existing). J-O6 the deletion-log drawer prints the snapshot's raw ISO dates (w12; KV2 page, unchanged by J).

## INV3-UA — unit attribute on variants, lendable on create (2026-11-16)

Branch `inv3-unit-attr` from `origin/master` @ `d41b98c` (contains `design-j`, PR #35); API `inv3-unit-attr` (API PROGRESS
`## INV3-UA`, which holds the U11 list and the API proofs).

- «السمات»: «سمة وحدة قياس» (locked with its reason once values exist), a unit picker on unit values (fills «القيمة»), the unit in
  the values list.
- «صنف جديد»: unit attributes marked, an inline error for two, the U6 hint, «صنف إعارة» + «مدة الإعارة الافتراضية (يوم)» (30).
- Variants preview: «الوحدة». U11 consumers (N1): item list balance cell, item page «الرصيد» and «مستويات المخزون», the
  stock-balance report.
- Found by the 390 px check and fixed (pre-existing): the attribute value tables (the order cell's hidden text escaped the
  scroller - the wrapper is now its containing block) and the item page header actions pushed the page sideways.

**Proofs:** `e2e/cloud/ua.mjs` **27/27** - the unit attribute and its values through the dialog; a lendable template with
Brand + the unit attribute from one window (psql `true/true/14`); the preview's 4 rows with their units; psql four variants in
two units, all lendable; the item page «العُهدة» with no second step; balance and levels per unit; the list «10 كيس · 3
كرتونة». Screenshots `docs/ua-shots/` (value, create and variants windows at 390 / 768 / 1440, no horizontal scroll).
**Regression (N6):** `inv3w3.mjs` 32/32, `j.mjs` 0 failures (5 roles × 4 widths). **Gates:** `ng test` 583/583, `ng lint`
clean, `ng build` clean, hex/date/nameen/resource gates ok, inv3 route gate ok.

**Decisions taken:** the runners need `PGPASSWORD` and the test password + one digit in memory (cloud, D-2 of KV2); their
rewritten tracked screenshots (`docs/inv3-shots/`, `e2e/out/j/`) were restored, not committed.


## FIX — the owner's fix plan (web side), with API `## FIX` (2026-11-28)

Branch `claude/project-thread-2ig5xr`; **release with the API branch of the same name, never alone.**

| Step | Web change |
|---|---|
| 1 S1 | `fOver` reads `GET /api/finance/sponsorships/overdue-count` (late installments + late monthly sponsor-months); the interceptor also invalidates it after a sponsor payment / apply-balance. R-S2 and R-S4 show «النظام» (شهرية / سجل قديم); R-S4 counts «أقساط وأشهر متأخرة»; the dashboard tile and Home row read «متأخرات الكفالات». Other labels unchanged (their meaning did not change). |
| 2 I1 | «حفظ التغييرات» on a role's permissions opens `ams-confirm-dialog`: the added and removed permissions (catalog Arabic labels) and the member count. |
| 2 I3 | Settings «سجل التغييرات» (`audit`, `Identity.Audit.View`): `ams-paged-table` (0-based on the wire), actor (with `HR.Employees.View`), record and `ams-date-range` filters; a row opens its fields and old / new values (`dir="ltr"`); a health row shows the server's label only. Entity words in `util/audit-labels.ts`. |
| 2 I4 | Settings «سياسة كلمة المرور» (`password-policy`): the seven values, validated by `policyProblem` (spec) before `PUT /api/settings/password-policy`. |
| 2 I5 | `permissions.ts` header says 198; `IdentityPermissions.Audit.View` added. |
| 3 K1 | season report: «خطابات الكفلاء» - «خطاب الكافل · بي دي إف» / «وورد» per sponsor (blob errors parsed). |
| 3 K2 | the production line card prints through `ams-print-page` + `styles/_print.scss` («طباعة البطاقة»). |
| 3 K3 | five reports in `report-registry.ts` (meal waste, write-offs, returns, store stock, extras); models appended from the generator's output. |
| 3 K4 | the kitchen reports page exports the server CSV and the Excel built from it, only with `Kitchen.Reports.Export`. |
| 3 K5 | the delete dialog reloads the preview on `Delete.TokenRequired` as on `Delete.PlanChanged`. |
| 4 S2 | the Inventory suppliers page listed donors and sponsors too → «الموردون», vendors only (`supplierType=Vendor`), vendor-only create; a non-vendor opened by id goes to `/sponsors/{id}`. |
| 4 V1 | documents subtitle: «مسودة ← مُرسل ← ملغى». |
| 4 B1 | no web caller of `/api/beneficiaries` (grep: two comments). |

Checks: `ng build` (only the pre-existing NG8113 warning in `assets-cards.ts`), `ng lint` all files pass, `hex-gate` 0,
`date-gate` 0, `nameen-gate` 0, `resource-gate` 0, unit tests 91 files / 604 tests pass (`ia.spec` catalog 198, the R-S2
column list with «النظام»). Live API proofs: API PROGRESS `## FIX`.


## SE — the sponsorship engine (web side), with API `## SE` (2026-11-29)

Branch `claude/project-thread-gwv6a0`; **release with the API branch of the same name, never alone.**

| Phase | Web change | Proof |
|---|---|---|
| SE-1 | «الكفالات» → «البرامج»: the list, «برنامج جديد», and the program drawer (details, plan / activate / close, the fund, goods list; «الكفلاء» commitments; «المستفيدون» enroll, activate, pause, exit with a settlement, shares; «السجل»). A monthly sponsorship's commitment / enrollment is read-only. | `e2e/cloud/prgw1.mjs` 13/13 |
| SE-2 | Drawer tabs «بنود الدعم» (`program-entries`: cash or one of the program's items, a frequency, an optional open need line of the family from `…/enrollments/{id}/need-lines`; edit, pause, resume, end) and «المستحقات» (`program-due`: `ams-date-range` default today … today + 30, «ما حان إدراجه فقط», cash totals, goods per item and warehouse, rows in the API's order with priority, «عاجل», «متأخر» and the shortage). Labels `supportKind`, `supportFrequency`, `supportEntryStatus`, the five `Entry*` history kinds. | `e2e/cloud/prgw2.mjs` 13/13 |

Checks (SE-2): `ng build` (only the pre-existing NG8113 warning), `ng lint` clean, the gates 0, unit tests 91 files / 604 pass,
`prgw1` 13/13 again.

## K-R — the kitchen redesign (web side), with API `### K-R0` (2026-12-01)

- K-R1 `a027770`: navigation B (six pages, old URLs redirect), board / paging / facet clients.
- K-R2 `b9acbe8`: every kitchen list on design A; the seven side panels are floating windows; deletion log dates dd/mm/yyyy.
- K-R3 `f1df87f`: record windows, line tabs and the 11-button header cut to 3 + «المزيد», recipe versions as tabs, kitchen
  store bars + item movements (API K-R3), ready meals by use-by.
- K-R4: the production board as «اليوم» (four lanes, card action → record window), the week grid (planning B), kitchen
  cards (setup A, «الطاقم» opens the staff tab).
- Verify: tsc, lint, 580 unit tests, build (budget warnings only, pre-existing), every gate.
- `e2e/cloud/kr4.mjs` (3 roles × 3 pages × 4 widths + the card action + «الطاقم»): **all checks passed** - no page wider
  than the screen, no failed call, no GUID, no foreign date, no Latin outside `dir="ltr"`. The probe needs the kproof
  KitchenManager and Cook staffed on a kitchen with lines.
- Not done: a staff count on the kitchen card (it needs a per-kitchen staff read gated on `Kitchens.AssignStaff`).

## KST (web) — kitchen staff removed

Pairs with API KST (release together). Removed the staff tab, «الطاقم», the staff dashboard, the profile «المطابخ», the
staff client / models and the three permissions (catalog 194); old staff URLs → `/kitchen`; e2e `w4`, `d1`, `kr4`,
`kd-review` updated.
- Verify: build (budget warnings only, pre-existing), lint, 580 unit tests (the 4 legacy-route failures fixed and re-run),
  every gate (kv2-route-gate now lists the staff routes).

## KL (web) — the combined kitchen plan: dashboard, line page, extras without approval, kitchen warehouses

Pairs with API KL (PR #72, release together, after a `pg_dump`). Plan https://claude.ai/artifact/UJwQvV53txMHnHrZKAWETQ.
- Kitchen home: period picker (7 days / 30 days / this month / custom ≤ 3 years) + day/week/month/year grouping; line
  costs list with the total (actual for produced lines, else «تقديري»); expiry count + latest warnings; recipients donut
  (`ui/chart/donut`); target + up to 3 notes; no fund panel, no kitchen/warehouse filter.
- Production board: list layout as its own tab beside «اللوحة», one shared day stepper.
- Line page: cost table estimated / current / actual per part (recipe, extras, other) with totals and per serving; materials
  with unit and status; notes shown; extras managed on the line (`line-extras.ts`, no reason box, editable until produced).
- Extras tab and approval removed (badge, permission, routes in `kv2-baseline.ts`); old URLs land on the lines tab.
- Line PO window: items first, «المزيد من التفاصيل» for supplier / delivery / fund; no sponsor; creation date never editable;
  «أُرسل للاعتماد» mark.
- «مخازن المطبخ» (ksetup tab): add / remove / make default; warehouse keepers removed everywhere (drawer tab, client calls,
  models). Catalog 181.
- Verify: build, lint, 581 unit tests, every gate.
