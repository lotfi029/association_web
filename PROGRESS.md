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
