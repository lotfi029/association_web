#!/usr/bin/env bash
# Linux cloud container only. Not for local Windows.
#
# Web-chain bring-up (docs/WEB-CHAIN-CLOUD-SETUP.md), idempotent - run it again after any container restart:
#   1. the API repo next to this one ($AMS_API_DIR, default ../association_api) at $AMS_API_TARGET_BRANCH (clone, else
#      fetch + pull);
#   2. the API: scripts/cloud-setup.sh -> cloud-seed-users.sh -> cloud-kproof-data.sh (each is idempotent itself);
#   3. the Kitchen-only accountant scoped (e2e/cloud/scope-kitchen-accountant.mjs, idempotent, proves the fund scope);
#   4. the web: npm ci (only when node_modules is missing), the e2e/cloud Playwright package, `ng serve` in the
#      background on :4200 with proxy.conf.json -> http://localhost:5280.
# The work branch is WEB_CHAIN_BRANCH below: after a restart, `git checkout` it from origin whatever the session's
# designated branch is called.
#
# Secrets: AMS_* values are never printed (set +x around every use); the API repo URL is checked, never echoed.
set -euo pipefail
{ set +x; } 2>/dev/null

WEB_CHAIN_BRANCH=ben-sponsor-changes-web

WEB_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# BS-W0: the API checkout is ../association_api (the old default misspelt it, so a second copy was cloned).
API_DIR="${AMS_API_DIR:-$(cd "$WEB_ROOT/.." && pwd)/association_api}"
WEB_LOG="$HOME/ams-web.log"
WEB_PID="$HOME/ams-web.pid"

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { printf '[%s] ERROR: %s\n' "$(date +%H:%M:%S)" "$*" >&2; exit 1; }

# --- 0) environment -----------------------------------------------------------------------------
[ -n "${AMS_API_REPO:-}" ] || die "AMS_API_REPO is not set. Add it in the cloud environment settings (the association_api repository URL)."
case "$AMS_API_REPO" in
  *association_api*) ;;
  *) die "AMS_API_REPO does not name the association_api repository. Fix the value in the cloud environment settings (it is not printed here)." ;;
esac
[ -n "${AMS_API_TARGET_BRANCH:-}" ] || die "AMS_API_TARGET_BRANCH is not set."
[ -n "${AMS_TEST_PASSWORD:-}" ] || die "AMS_TEST_PASSWORD is not set."
[ -n "${AMS_SEED_ADMIN_PASSWORD:-}" ] || die "AMS_SEED_ADMIN_PASSWORD is not set."

# --- 1) API repo ----------------------------------------------------------------------------------
if [ -d "$API_DIR/.git" ]; then
  log "API repo present: fetching $AMS_API_TARGET_BRANCH"
  git -C "$API_DIR" fetch origin "$AMS_API_TARGET_BRANCH" --quiet
  current="$(git -C "$API_DIR" branch --show-current)"
  # A WA session leaves the API on web-gaps; keep it there (it is the target plus additive reads).
  if [ "$current" = "web-gaps" ]; then
    log "API repo on web-gaps (WA) - kept"
  else
    git -C "$API_DIR" checkout --quiet "$AMS_API_TARGET_BRANCH"
    git -C "$API_DIR" pull --ff-only --quiet origin "$AMS_API_TARGET_BRANCH"
  fi
else
  log "cloning the API repo into $API_DIR"
  git clone --quiet --depth 200 --branch "$AMS_API_TARGET_BRANCH" "$AMS_API_REPO" "$API_DIR" \
    || die "cannot clone the API repo (GitHub access for the session? see docs/WEB-CHAIN-CLOUD-SETUP.md)"
fi
log "API at $(git -C "$API_DIR" branch --show-current) @ $(git -C "$API_DIR" rev-parse --short HEAD)"
# BS-W0: the web targets the BS API (ben-sponsor-changes @ 7f2cadd, data/bs-baseline.ts).
for section in '## KITCHEN FIX-6' '## FINANCE F9' '## BS-A7' '## BS-A8/A9'; do
  grep -q "^$section" "$API_DIR/PROGRESS.md" || die "API PROGRESS has no '$section' - wrong target branch?"
done
if grep -q '^## FINANCE FIX-1' "$API_DIR/PROGRESS.md"; then log "API has FINANCE FIX-1"; else log "API has no FINANCE FIX-1"; fi

# --- 2) API up --------------------------------------------------------------------------------------
# The API's root dotnet-tools.json makes `dotnet ef` a local tool: a first run that installed the SDK stops at the
# migrations with «Run "dotnet tool restore"». Restore and run it once more (it is idempotent).
if ! (cd "$API_DIR" && bash scripts/cloud-setup.sh); then
  log "API setup failed once - dotnet tool restore, then again"
  (cd "$API_DIR" && PATH="$HOME/.dotnet:$HOME/.dotnet/tools:$PATH" DOTNET_ROOT="$HOME/.dotnet" dotnet tool restore >/dev/null)
  (cd "$API_DIR" && bash scripts/cloud-setup.sh)
fi
(cd "$API_DIR" && bash scripts/cloud-seed-users.sh)
(cd "$API_DIR" && bash scripts/cloud-kproof-data.sh)

# --- 3) Kitchen-only accountant ------------------------------------------------------------------------
[ -d "$WEB_ROOT/e2e/cloud/node_modules/playwright" ] || (cd "$WEB_ROOT/e2e/cloud" && npm ci --no-audit --no-fund --silent)
AMS_API_DIR="$API_DIR" node "$WEB_ROOT/e2e/cloud/scope-kitchen-accountant.mjs"

# --- 4) web -------------------------------------------------------------------------------------------
# Angular CLI 22 needs Node >= 22.22.3 or >= 24.15; the image's Node can be older. Node 24 LTS goes into $HOME/.node.
if [ -x "$HOME/.node/bin/node" ]; then export PATH="$HOME/.node/bin:$PATH"; fi
if ! node -e 'const [a,b,c]=process.versions.node.split(".").map(Number);process.exit((a===22&&(b>22||(b===22&&c>=3)))||(a===24&&b>=15)||a>=26?0:1)'; then
  v="$(curl -fsSL https://nodejs.org/dist/index.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).find(r=>r.lts&&r.version.startsWith("v24")).version))')"
  log "installing Node $v (LTS) into $HOME/.node"
  mkdir -p "$HOME/.node"
  curl -fsSL "https://nodejs.org/dist/$v/node-$v-linux-x64.tar.xz" | tar -xJ -C "$HOME/.node" --strip-components=1
  export PATH="$HOME/.node/bin:$PATH"
fi
log "node $(node -v)"
cd "$WEB_ROOT"
[ -d node_modules/@angular/core ] || npm ci --no-audit --no-fund
if [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:4200/ || true)" = "200" ]; then
  log "ng serve already up on :4200"
else
  log "starting ng serve (log: $WEB_LOG)"
  nohup npx ng serve --port 4200 --proxy-config proxy.conf.json >"$WEB_LOG" 2>&1 &
  echo $! >"$WEB_PID"
  for i in $(seq 1 180); do
    [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:4200/ || true)" = "200" ] && break
    sleep 1
    [ "$i" -lt 180 ] || die "ng serve not up after 180 s - see $WEB_LOG"
  done
  log "ng serve up on :4200"
fi
[ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:4200/api/permissions/catalog || true)" = "401" ] \
  || die "the /api proxy does not reach the API (expected 401 unauthenticated)"
log "web ready: http://localhost:4200 (work branch: $WEB_CHAIN_BRANCH)"
