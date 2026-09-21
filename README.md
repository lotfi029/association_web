# association_web

Angular 22 web client for the Association HR & Identity API. Arabic-only, RTL. Modular monolith,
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

## Additional resources

- [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli)
- `PROGRESS.md` in this repo — session log, decisions, and verification results.
- `design/hr-module-prototype.html` — the design source. Port from it; do not work from a
  description of it.
