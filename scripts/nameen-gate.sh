#!/usr/bin/env bash
# BS-W0b non-negotiable (API BS-A1b, change #10): data is Arabic-only — no English name anywhere in the web: models,
# requests, forms, lists, report registries. Mirrors the API's scripts/check-nameen.sh. Exits 1 unless the count is 0.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
hits="$(grep -rnE 'nameEn|NameEn|fullNameEn|firstNameEn|lastNameEn|labelEn' src || true)"
count="$(printf '%s' "$hits" | grep -c . || true)"
echo "NameEn gate: $count"
[ "$count" -eq 0 ] || { printf '%s\n' "$hits"; exit 1; }
