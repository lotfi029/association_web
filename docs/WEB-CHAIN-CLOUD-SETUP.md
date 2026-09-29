# Web chain in a cloud session: settings and preparation

For running `WEB-CHAIN-PLAN.md` (W0 → W13) in **Claude Code on the web**. The cloud container starts empty: no .NET, no Postgres, no users, and no local files. It sees **only what is pushed to GitHub**.

The API repo already has working cloud scripts (`accosiation_api/scripts/cloud-*.sh`, `docs/CLOUD-SETUP.md`). They are up to date with Finance:
- 7 contexts, catalog 184;
- roles Accountant and FinanceManager;
- 11 `kproof.<role>@local` users, including `kproof.accountant`, `kproof.financemanager` and `kproof.kitchenaccountant`.

---

## 1. Before you start (local, once)

The cloud can't see `D:\Freelance\Association\...`. Put everything the session needs into the repos and push.

### Web repo `association_web`

It has never been pushed past M9.4, so publish it as a branch; the remote `master` isn't touched.

```bash
cd D:\Freelance\Association\repos\association_web
git checkout master
git status                      # must be clean
copy ..\..\docs\WEB-CHAIN-PLAN.md docs\
copy ..\..\docs\WEB-CHAIN-CLOUD-SETUP.md docs\
copy ..\..\association-prototype.html design\association-prototype.html   # v3.5
git add docs/WEB-CHAIN-PLAN.md docs/WEB-CHAIN-CLOUD-SETUP.md design/association-prototype.html
git commit -m "docs: web-chain plan + cloud setup + prototype v3.5"
git push -u origin master:web-next
```

Check that `docs/` already holds the plans W1–W6 cite: `M9.5-PLAN.md`, `DIST-BY-SOURCE-PLAN.md`, `KITCHEN-WORKFLOW-PLAN.md`, `KITCHEN-SEPARATION-PLAN.md` and `KITCHEN-SEASONS-PLAN.md`. They are there locally.

### API repo `accosiation_api`

The API target must be **pushed**: the newest of `master` (if PR #10 is merged), `finance-fix1` or `finance`, containing Kitchen FIX-6 and Finance F9 (+ FIN-FIX-1).

```bash
cd D:\Freelance\Association\repos\accosiation_api
git fetch origin
git branch -vv                  # the target branch shows no "ahead"
git push origin <target-branch> # only if it's ahead
```

### GitHub access

The Claude GitHub app must have access to **both** repos: read for the API, write for the web. It also needs write on the API for session WA (branch `web-gaps`).

---

## 2. Cloud environment settings

Open the environment menu in the session title bar, then **Edit**. Create one environment, e.g. `ams-web-chain`.

### 2.1 Network access

Pick **Full**. If you want it tighter, pick **Custom** with these hosts:

| Hosts | Why |
|---|---|
| `dot.net`, `builds.dotnet.microsoft.com`, `dotnetcli.azureedge.net`, `dotnetcli.blob.core.windows.net`, `ci.dot.net` | .NET SDK 10.0.4xx (`global.json`) |
| `api.nuget.org` | NuGet restore, `dotnet-ef` |
| `registry-1.docker.io`, `auth.docker.io`, `production.cloudflare.docker.com` | `postgres:17` image |
| `apt.postgresql.org`, `packages.microsoft.com` | Postgres fallback without Docker; Microsoft apt |
| `registry.npmjs.org` | `npm ci` for Angular |
| `playwright.azureedge.net`, `cdn.playwright.dev`, `playwright.download.prss.microsoft.com` | Chromium for the live proofs, only if the image has no browser |
| `github.com`, `codeload.github.com` | cloning the API repo next to the web repo |

**Why not "Trusted":** CLOUD-0A found the .NET SDK hosts blocked, and Ubuntu's own SDK (10.0.104) is rejected by `global.json`.

### 2.2 Environment variables (names only; values never in a file, commit or chat)

| Name | Value rule | Used by |
|---|---|---|
| `AMS_SEED_ADMIN_PASSWORD` | Any strong value. | `AdminSeeder`: the API won't boot on an empty DB without it. |
| `AMS_TEST_PASSWORD` | **Different** from the one above. ≥ 8 characters, with upper case, lower case and a digit. | Every `kproof.<role>@local` login, and `admin@local` after the forced change. |
| `AMS_API_TARGET_BRANCH` | e.g. `finance-fix1` | The API branch the web session clones and runs. |
| `AMS_API_REPO` | e.g. `https://github.com/<owner>/accosiation_api.git` | Where to clone the API from. |

No JWT key or connection string: `cloud-setup.sh` generates the JWT key into `$HOME/.ams-env` (chmod 600) and uses the compose Postgres credentials.

### 2.3 Repository and branch for the session

- Repo **`association_web`**, branch **`web-next`**. W0 creates `web-chain` from it.
- The API is cloned by the session into `../accosiation_api` (see the prompt). If the UI lets you attach a second repo, attach `accosiation_api` too. The clone step then becomes a checkout.

---

## 3. What changes from the local plan (the cloud prompt already says this)

| Local plan | Cloud |
|---|---|
| Windows paths `D:\...` | `docs/WEB-CHAIN-PLAN.md` and `design/association-prototype.html` in the repo; the API at `../accosiation_api`. |
| Your dev DB with history and KPROOF data | A **fresh** DB, from these API scripts in order: `cloud-setup.sh` (SDK, Postgres, migrations for the 7 contexts, API on :5280), `cloud-seed-users.sh`, then `cloud-kproof-data.sh`. Proof data is created by each session through the API. Old document numbers (KMD_000015, …) don't exist. |
| Admin resets passwords in the UI | Log in as `kproof.<role>@local` with `AMS_TEST_PASSWORD`. The Kitchen-only accountant is scoped once through the API, using the same calls as `finlib.mjs` `scopeKitchenAccountant`. |
| Browser tool | Playwright + headless Chromium, driven by node scripts in `e2e/cloud/`. Nothing in them writes credentials or storage state to disk. |
| Push only at W13 | **Push `web-chain` after every commit.** The container can end at any time, and unpushed work is lost. Never push `master`, never merge. |
| API on your machine | `../accosiation_api` at `$AMS_API_TARGET_BRANCH`. WA commits there on `web-gaps` and pushes it. |
| Auth rate limit | `/api/auth/*` allows 10 requests/min per IP. Reuse tokens per role within a run, and on 429 wait for `Retry-After` (the API's `lib/ams-client.mjs` does this). |

---

## 4. Checks after W0 (the session reports them)

- `scripts/cloud-verify.sh` in the API passes:
  - every login 200;
  - catalog 184;
  - Admin 184, FinanceManager 23, Accountant 17, KitchenManager 45, Cook 25, InventoryManager 78, Storekeeper 39, HR 27;
  - `kit` 31 tables.
- `npm ci`, `ng lint` and `ng build --configuration production` are clean.
- A Playwright login works for each of the 8 roles.
- `web-chain` is pushed.

## 5. If something can't run in the cloud

- Anything the container can't do (e.g. the API clone is refused) is listed in PROGRESS under **«Deferred to local»**.
- The session never reports a proof that didn't run.
- The API not starting after 3 retries is the only stop.
