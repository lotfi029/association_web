#!/usr/bin/env bash
# The design-system gate (first built as NWF N5, association_docs needs-workflow 08 §3.4; the numbers: association_docs#232). It reads
# all the app's code: everything under src (src/app, index.html, main.ts, the styles), without the specs. It fails on:
#   1. a colour that is not a token: hex, rgb()/rgba()/hsl(), or a named colour on a colour property;
#   2. a font size that is not a name of the type scale (--fs-*), and a name that is given a size outside it;
#   3. spacing off the scale (margin / padding / gap / inset in px: 0 4 8 12 16 24 32 40 48 only);
#   4. a physical side (left / right properties or values; logical properties only);
#   5. an inline style attribute (`style="…"`);
#   6. `any` in TypeScript (`: any`, `as any`, `<any>`, `any[]`) or `$any(` in a template;
#   7. a control height written as a number (height / min-height / block-size of 26 to 50px): --ctl-h* and --s* are the names; and a
#      lower one, down to 10px, on something that is pressed or typed in (by its selector, or `cursor: pointer`): only the box of a
#      checkbox or a radio is that small;
#   8. a font weight other than 400, 500 and 700;
#   9. a plain `<button` outside the shared parts (src/app/ui and src/app/layout).
# Comments are skipped. Prints every hit and exits 1 unless the count is 0.
#
# No folder waits for the rules: a new one follows them from its first day.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

ROOTS=(src)
INCLUDE=(--include=*.ts --include=*.html --include=*.scss)
COMMENT='^[^:]+:[0-9]+:\s*(//|\*|/\*|<!--)'
# Paper is outside these rules (association_docs#232): black on white, its own sizes, its sides as the letter is drawn.
PAPER='^src/(styles/_print\.scss|app/ui/print-page/)'

hits=""
add() { # $1 = rule name, stdin = grep -n output
  local found
  found="$(grep -vE "$COMMENT" | grep -vE '\.spec\.ts:' || true)"
  [ -z "$found" ] || hits+="$(printf '%s\n' "$found" | sed "s/^/[$1] /")"$'\n'
}

find_in() { grep -rnE -e "$1" "${ROOTS[@]}" "${@:2}" || true; }

add colour < <(find_in '#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(' "${INCLUDE[@]}" | grep -vE "$PAPER|^src/styles/_tokens\.scss:")
add named-colour < <(find_in '\b(color|background|background-color|border(-[a-z-]+)?|outline|fill|stroke)\s*:\s*[^;]*\b(white|black|red|green|blue|gray|grey|orange|yellow|purple|pink)\b' \
  "${INCLUDE[@]}")
add font-size < <(find_in '(^|[^-a-z])font(-size)?\s*:[^;]*[0-9](px|r?em|%)' "${INCLUDE[@]}" | grep -vE "$PAPER")
add physical-side < <(find_in '\b(margin|padding|border)-(left|right)\b|(^|[^-a-z])(left|right)\s*:|text-align\s*:\s*(left|right)|float\s*:\s*(left|right)' "${INCLUDE[@]}" | grep -vE "$PAPER")
add inline-style < <(find_in '\sstyle="' --include=*.html --include=*.ts)
add any < <(find_in ':\s*any\b|\bas any\b|<any>|\bany\[\]|\$any\(' --include=*.ts --include=*.html)

# Every px number of a name or a property that must be on a scale. $1 = rule, $2 = the property, $3 = the numbers it may have.
on_scale() {
  local line rest value n last
  while IFS= read -r line; do
    rest="${line#*:*:}"
    while [[ "$rest" =~ (^|[^-a-z])($2)[[:space:]]*:([^\;]*)(.*) ]]; do
      last=$((${#BASH_REMATCH[@]} - 1)) # $2 has groups of its own
      value="${BASH_REMATCH[last - 1]}"; value="${value//-1px/}" # over a border, or off the screen of who sees
      rest="${BASH_REMATCH[last]}"
      while [[ "$value" =~ ([0-9.]+)px(.*) ]]; do
        n="${BASH_REMATCH[1]}" value="${BASH_REMATCH[2]}"
        [[ " $3 " == *" $n "* ]] || { hits+="[$1] $line"$'\n'; rest=""; break; }
      done
    done
  done < <(grep -vE "$COMMENT" | grep -vE '\.spec\.ts:|'"$PAPER" || true)
}
SPACING='(margin|padding|gap|row-gap|column-gap|inset)(-[a-z-]+)?'
SPACES='0 4 8 12 16 24 32 40 48'
on_scale spacing "$SPACING" "$SPACES" < <(find_in "\b$SPACING\s*:[^;]*[0-9]px" "${INCLUDE[@]}")
on_scale font-scale '--fs-[a-z-]+' '26 20 18 16 14 13 12 28' < <(find_in '--fs-[a-z-]+\s*:[^;]*px' "${INCLUDE[@]}")
on_scale spacing-scale '--s[1-9]' "$SPACES" < <(find_in '--s[1-9]\s*:[^;]*px' "${INCLUDE[@]}")

add control-height < <(find_in '(^|[^-a-z])(min-|max-)?(height|block-size)\s*:\s*(2[6-9]|3[0-9]|4[0-9]|50)(\.[0-9]+)?px' "${INCLUDE[@]}" | grep -vE "$PAPER|^src/styles/_tokens\.scss:")
# A lower height is a mark or a dot, unless its own block is a control's: the innermost block is read whole, so the order of its lines is free.
small_controls() {
  awk '
    FNR == 1 { depth = 0; delete low; delete name; delete hand; delete wide; delete high }
    { line = $0; sub(/\/\/.*/, "", line) }
    line ~ /\{/ { depth++; name[depth] = line; low[depth] = ""; hand[depth] = 0; wide[depth] = "-"; high[depth] = "" }
    line ~ /cursor[ ]*:[ ]*pointer/ { hand[depth] = 1 }
    match(line, /(^|[^-a-z])width[ ]*:[ ]*[0-9.]+px/) { wide[depth] = substr(line, RSTART, RLENGTH); gsub(/[^0-9.]/, "", wide[depth]) }
    match(line, /(^|[^-a-z])(min-|max-)?(height|block-size)[ ]*:[ ]*(1[0-9]|2[0-5])(\.[0-9]+)?px/) { low[depth] = FILENAME ":" FNR ":" $0; high[depth] = substr(line, RSTART, RLENGTH); gsub(/[^0-9.]/, "", high[depth]) }
    line ~ /\}/ {
      if (low[depth] != "" && (hand[depth] || name[depth] ~ /(^|[^-a-z])(button|select|input|textarea)([^-a-z]|$)|btn|__clear|__close/) && name[depth] !~ /check|radio|::/ && !(name[depth] ~ /input/ && wide[depth] == high[depth])) print low[depth]
      if (depth > 0) depth--
    }' "$@"
}
mapfile -t styles < <(grep -rlE '(height|block-size)\s*:\s*(1[0-9]|2[0-5])(\.[0-9]+)?px' "${ROOTS[@]}" --include=*.ts --include=*.scss || true)
[ "${#styles[@]}" -eq 0 ] || add control-height < <(small_controls "${styles[@]}" | grep -vE "$PAPER")
add weight < <(find_in 'font-weight\s*:\s*([1-3689]00|bold|normal|lighter|bolder)' "${INCLUDE[@]}" | grep -vE "$PAPER|^src/styles/_fonts\.scss:")
add plain-button < <(find_in '<button\b' --include=*.html --include=*.ts | grep -vE '^src/app/(ui|layout)/')

count="$(printf '%s' "$hits" | grep -c . || true)"
echo "ds gate: $count"
[ "$count" -eq 0 ] || { printf '%s' "$hits"; exit 1; }
