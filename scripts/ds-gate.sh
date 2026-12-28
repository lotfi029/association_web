#!/usr/bin/env bash
# The design-system gate (first built as NWF N5, association_docs needs-workflow 08 §3.4). It is turned on for each
# module as that module moves onto the shared parts: the files are listed below, with no exclusions. It fails on:
#   1. a colour that is not a token: hex, rgb()/rgba()/hsl(), or a named colour on a colour property;
#   2. a raw px font size (only the --fs-* scale);
#   3. spacing off the 4px scale (margin / padding / gap / inset in px: 0 4 8 12 16 20 24 32 40 only);
#   4. a physical side (left / right properties or values; logical properties only);
#   5. an inline style attribute (`style="…"`);
#   6. `any` in TypeScript (`: any`, `as any`, `<any>`, `any[]`) or `$any(` in a template.
# Comments are skipped. Prints every hit and exits 1 unless the count is 0.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

FILES=(
  # The Beneficiaries module.
  src/app/features/beneficiaries
  # The kitchen module (association_docs#104).
  src/app/features/kitchen src/app/features/kitchen-store
  # The pages outside the modules (association_docs#65): the frame, «الرئيسية», «التقارير», «الإعدادات» and sign-in.
  src/app/layout src/styles/_shell.scss
  src/app/features/home src/app/features/auth src/app/features/settings src/app/features/organization
  src/app/features/identity/password-policy src/app/features/identity/audit-log
  src/app/features/inventory/reports
  # The finance module (association_docs#159).
  src/app/features/finance
  # Shared parts.
  src/app/ui/{button,need-chips,record-top,module-home,settings-card,list-frame,load-state,page-frame} src/styles/_frame.scss
  src/app/ui/{report-shell,pager,table,field,card,brand-mark,pin-button,drawer,receive-rows,entry-row,fund-note}
)
INCLUDE=(--include=*.ts --include=*.html --include=*.scss)
COMMENT='^[^:]+:[0-9]+:\s*(//|\*|/\*|<!--)'

hits=""
add() { # $1 = rule name, stdin = grep -n output
  local found
  found="$(grep -vE "$COMMENT" | grep -vE '\.spec\.ts:' || true)"
  [ -z "$found" ] || hits+="$(printf '%s\n' "$found" | sed "s/^/[$1] /")"$'\n'
}

add colour < <(grep -rnE '#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(' "${FILES[@]}" "${INCLUDE[@]}" || true)
add named-colour < <(grep -rnE '\b(color|background|background-color|border(-[a-z-]+)?|outline|fill|stroke)\s*:\s*[^;]*\b(white|black|red|green|blue|gray|grey|orange|yellow|purple|pink)\b' \
  "${FILES[@]}" "${INCLUDE[@]}" || true)
add font-px < <(grep -rnE 'font-size\s*:\s*[0-9.]+px' "${FILES[@]}" "${INCLUDE[@]}" || true)

# Spacing: every px number in a margin / padding / gap / inset declaration must be on the scale.
while IFS= read -r line; do
  decl="${line#*:*:}"
  value="${decl#*:}"
  while [[ "$value" =~ ([0-9.]+)px(.*) ]]; do
    n="${BASH_REMATCH[1]}" value="${BASH_REMATCH[2]}"
    case "$n" in 0|4|8|12|16|20|24|32|40) ;; *) hits+="[spacing] $line"$'\n'; break ;; esac
  done
done < <(grep -rnE '\b(margin|padding|gap|row-gap|column-gap|inset)(-[a-z-]+)?\s*:[^;]*[0-9]px' "${FILES[@]}" "${INCLUDE[@]}" | grep -vE "$COMMENT" || true)

add physical-side < <(grep -rnE '\b(margin|padding|border)-(left|right)\b|(^|[^-a-z])(left|right)\s*:|text-align\s*:\s*(left|right)|float\s*:\s*(left|right)' \
  "${FILES[@]}" --include=*.scss --include=*.ts --include=*.html || true)
add inline-style < <(grep -rnE '\sstyle="' "${FILES[@]}" --include=*.html --include=*.ts || true)
add any < <(grep -rnE ':\s*any\b|\bas any\b|<any>|\bany\[\]|\$any\(' "${FILES[@]}" --include=*.ts --include=*.html || true)

count="$(printf '%s' "$hits" | grep -c . || true)"
echo "ds gate: $count"
[ "$count" -eq 0 ] || { printf '%s' "$hits"; exit 1; }
