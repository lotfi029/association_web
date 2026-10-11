#!/usr/bin/env bash
# Linux cloud container only. The pre-commit secret gate of the web chain: counts occurrences of the two password
# values (AMS_TEST_PASSWORD, AMS_SEED_ADMIN_PASSWORD) in the staged diff AND in every untracked, not-ignored file.
# Prints the counts only (never a value, never a matching line). Exits 1 if either count is not 0.
#   --ci  (DEPLOY-WEB, GitHub Actions): the password values do not exist in CI, so the value checks are skipped; instead
#         every tracked file is scanned for secret PATTERNS (private-key headers, GitHub tokens, non-placeholder
#         password/JWT assignments). Prints file:line only, never the match. Exits 1 on any hit.
set -euo pipefail
{ set +x; } 2>/dev/null
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [ "${1:-}" = "--ci" ]; then
  echo "value checks skipped in CI (AMS_TEST_PASSWORD / AMS_SEED_ADMIN_PASSWORD are local-only)"
  patterns='-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}|(AMS_SEED_ADMIN_PASSWORD|AMS_TEST_PASSWORD|POSTGRES_PASSWORD|DB_APP_PASSWORD|JWT_KEY|JwtSettings__Key)[[:space:]]*[=:][[:space:]]*["'"'"']?[^[:space:]"'"'"'<$.{}][^[:space:]"'"'"']{7,}'
  hits="$(git ls-files -z | xargs -0 grep -nIE -- "$patterns" 2>/dev/null | cut -d: -f1,2 || true)"
  count="$(printf '%s' "$hits" | grep -c . || true)"
  echo "secret patterns: $count"
  [ "$count" -eq 0 ] || { printf '%s\n' "$hits"; echo "SECRET GATE FAILED"; exit 1; }
  exit 0
fi
total=0
for name in AMS_TEST_PASSWORD AMS_SEED_ADMIN_PASSWORD; do
  value="${!name:-}"
  [ -n "$value" ] || { echo "$name: not set"; exit 1; }
  staged="$(git diff --cached | grep -cF -- "$value" || true)"
  untracked=0
  while IFS= read -r -d '' f; do
    n="$(grep -cF -- "$value" "$f" 2>/dev/null || true)"
    untracked=$((untracked + ${n:-0}))
  done < <(git ls-files --others --exclude-standard -z)
  echo "$name: staged $staged, untracked $untracked"
  total=$((total + staged + untracked))
done
[ "$total" -eq 0 ] || { echo "SECRET GATE FAILED"; exit 1; }
echo "secret gate: 0"
