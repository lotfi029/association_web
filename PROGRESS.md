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
