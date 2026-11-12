#!/usr/bin/env bash
# RVF (H8): Angular 22's resource.value() THROWS in the error state. Every resource is created through
# src/app/util/safe-resource.ts (safeHttpResource / safeRxResource / safeResource), whose value is undefined then.
# Exits 1 on a direct httpResource( / rxResource( / resource( call anywhere else (comments and specs excluded).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
hits="$(grep -rnE '(^|[^.A-Za-z0-9_])(httpResource|rxResource|resource)[[:space:]]*[(<]' src/app --include='*.ts' \
  | grep -v '\.spec\.ts:' | grep -v 'src/app/util/safe-resource\.ts:' | grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|\*|/\*)' || true)"
count="$(printf '%s' "$hits" | grep -c . || true)"
echo "resource gate: $count"
[ "$count" -eq 0 ] || { printf '%s\n' "$hits"; exit 1; }
