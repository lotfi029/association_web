#!/usr/bin/env bash
# Linux cloud container only. The pre-commit secret gate of the web chain: counts occurrences of the two password
# values (AMS_TEST_PASSWORD, AMS_SEED_ADMIN_PASSWORD) in the staged diff AND in every untracked, not-ignored file.
# Prints the counts only (never a value, never a matching line). Exits 1 if either count is not 0.
set -euo pipefail
{ set +x; } 2>/dev/null
cd "$(dirname "${BASH_SOURCE[0]}")/.."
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
