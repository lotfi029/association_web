#!/usr/bin/env bash
# D0 (design v2) non-negotiable: no hex colour and no rgba() inside components — only the tokens of
# src/styles/_tokens.scss. Counts matches in src/app (styles, templates, inline styles); exits 1 unless 0.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
hits="$(grep -rnE '#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(' src/app --include=*.scss --include=*.html --include=*.ts \
  | grep -vE '^[^:]+:[0-9]+:\s*(//|\*|/\*)' || true)"
count="$(printf '%s' "$hits" | grep -c . || true)"
echo "hex gate: $count"
[ "$count" -eq 0 ] || { printf '%s\n' "$hits"; exit 1; }
