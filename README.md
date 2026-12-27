# association_web

The Angular 22 web client of AMS (Association Management System): Arabic only, right-to-left. The API is
`lotfi029/association_api`.

**All documentation lives in [`lotfi029/association_docs`](https://github.com/lotfi029/association_docs)**: the web
architecture (`architecture/web.md`), every module's pages, tabs, components and API clients (`modules/<module>/web.md`),
development setup and proofs (`operations/development.md`), and the deploy notes (`operations/web-notes.md`).
`CLAUDE.md` here keeps only the working rules in force.

## Quick start

```bash
npm ci
npx ng serve --port 4200        # proxies /api to the API on http://localhost:5280
npm run check                   # every check that CI runs (on Windows: from Git Bash)
```

Code comments that cite an old plan (for example `docs/DESIGN-V2-PLAN.md`) point to files kept in the git history of
`association_docs` (commit `66e2d8f`, folder `history/web/`).
