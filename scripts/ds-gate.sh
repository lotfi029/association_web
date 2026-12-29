#!/usr/bin/env bash
# The design-system gate (first built as NWF N5, association_docs needs-workflow 08 §3.4; the numbers: association_docs#232). It reads the
# code of every shared part (src/app/ui, src/app/layout, src/styles) and of every feature that has moved to the rules. It fails on:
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
# What is not covered yet stands in scripts/ds-gate-later.txt, and nowhere else. That list only gets shorter: a line that was not in
# it at the base of this change fails (a line may be split into folders inside it).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

LATER=scripts/ds-gate-later.txt
ROOTS=(src/app/ui src/app/layout src/app/features src/styles src/styles.scss)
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

# ---- the list of what waits: `<how much> <folder>` ----
nothing="" first="" # a pattern of the folders where no rule is on yet, and of those where only rules 1 to 6 are, with 20px still allowed
rows() { sed -E 's/#.*//; s/[[:space:]]+/ /g; s/^ | $//g' | grep -E '.' || true; }
while read -r much folder; do
  [ -e "$folder" ] || hits+="[later] $LATER: $folder is not there. Take it off the list"$'\n'
  case "$much" in
    nothing) nothing+="|$folder" ;;
    first-rules) first+="|$folder" ;;
    *) hits+="[later] $LATER: «$much $folder»: a line is «nothing <folder>» or «first-rules <folder>»"$'\n' ;;
  esac
done < <(rows <"$LATER")
covered() { grep -vE "^(-${nothing})(/|:)" || true; }
moved() { grep -vE "^(-${nothing}${first})(/|:)" || true; }

# The base, as in e2e/cloud/rules/lists.mjs: in CI the first parent, on a computer where the branch left origin/master.
if [ "${GITHUB_ACTIONS:-}" = true ]; then base="HEAD^1"; else base="$(git merge-base HEAD origin/master 2>/dev/null || true)"; fi
base="$(git rev-parse --verify --quiet "${RULES_BASE:-$base}^{commit}" || true)"
if [ -z "$base" ]; then
  hits+="[later] the base of this change cannot be read, so nobody can say whether $LATER grew (git fetch origin master; in CI fetch-depth: 2)"$'\n'
elif git cat-file -e "$base:$LATER" 2>/dev/null; then
  before="$(git show "$base:$LATER" | rows)"
  while read -r much folder; do
    known=""
    while read -r had old; do
      if [ "$folder" = "$old" ] || [[ "$folder" == "$old"/* ]]; then
        if [ "$had" = nothing ] || [ "$much" = first-rules ]; then known=1; fi
      fi
    done <<<"$before"
    [ -n "$known" ] || hits+="[later] $LATER: «$much $folder» was added. The list only gets shorter: a new folder follows the rules from its first day"$'\n'
  done < <(rows <"$LATER")
fi

find_in() { grep -rnE -e "$1" "${ROOTS[@]}" "${@:2}" || true; }

# ---- the first rules ----
add colour < <(find_in '#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(' "${INCLUDE[@]}" | grep -vE "$PAPER|^src/styles/_tokens\.scss:" | covered)
add named-colour < <(find_in '\b(color|background|background-color|border(-[a-z-]+)?|outline|fill|stroke)\s*:\s*[^;]*\b(white|black|red|green|blue|gray|grey|orange|yellow|purple|pink)\b' \
  "${INCLUDE[@]}" | covered)
add font-size < <(find_in '(^|[^-a-z])font(-size)?\s*:[^;]*[0-9](px|r?em|%)' "${INCLUDE[@]}" | grep -vE "$PAPER" | covered)
add physical-side < <(find_in '\b(margin|padding|border)-(left|right)\b|(^|[^-a-z])(left|right)\s*:|text-align\s*:\s*(left|right)|float\s*:\s*(left|right)' "${INCLUDE[@]}" | grep -vE "$PAPER" | covered)
add inline-style < <(find_in '\sstyle="' --include=*.html --include=*.ts | covered)
add any < <(find_in ':\s*any\b|\bas any\b|<any>|\bany\[\]|\$any\(' --include=*.ts --include=*.html | covered)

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
spaced="$(find_in "\b$SPACING\s*:[^;]*[0-9]px" "${INCLUDE[@]}")"
on_scale spacing "$SPACING" "$SPACES" < <(printf '%s\n' "$spaced" | moved)
on_scale spacing "$SPACING" "$SPACES 20" < <(printf '%s\n' "$spaced" | covered | grep -E "^(-${first})(/|:)" || true)

# ---- the rules a page takes when it moves ----
on_scale font-scale '--fs-[a-z-]+' '26 20 18 16 14 13 12 28' < <(find_in '--fs-[a-z-]+\s*:[^;]*px' "${INCLUDE[@]}" | moved)
on_scale spacing-scale '--s[1-9]' "$SPACES" < <(find_in '--s[1-9]\s*:[^;]*px' "${INCLUDE[@]}" | moved)
add control-height < <(find_in '(^|[^-a-z])(min-|max-)?(height|block-size)\s*:\s*(2[6-9]|3[0-9]|4[0-9]|50)(\.[0-9]+)?px' "${INCLUDE[@]}" | grep -vE "$PAPER|^src/styles/_tokens\.scss:" | moved)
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
[ "${#styles[@]}" -eq 0 ] || add control-height < <(small_controls "${styles[@]}" | grep -vE "$PAPER" | moved)
add weight < <(find_in 'font-weight\s*:\s*([1-3689]00|bold|normal|lighter|bolder)' "${INCLUDE[@]}" | grep -vE "$PAPER|^src/styles/_fonts\.scss:" | moved)
add plain-button < <(find_in '<button\b' --include=*.html --include=*.ts | grep -vE '^src/app/(ui|layout)/' | moved)

count="$(printf '%s' "$hits" | grep -c . || true)"
echo "ds gate: $count"
[ "$count" -eq 0 ] || { printf '%s' "$hits"; exit 1; }
