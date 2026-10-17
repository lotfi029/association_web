#!/usr/bin/env bash
# BS-W0 non-negotiable: one date formatter (core/date/date.ts) and one date field (ams-field kind="date"/"month").
# Fails on: a raw `| date` pipe or DatePipe; a native date input (type="date" / "datetime-local" / "month");
# toLocaleDateString / toLocaleString / toLocaleTimeString; an Intl.DateTimeFormat outside util/date; an Arabic-Indic
# digit; a template that
# interpolates a date-shaped field (…Date, …On, …AtUtc, …At) without the formatter. Exits 1 unless the count is 0.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
hits=""
add() { [ -n "$1" ] && hits+="$1"$'\n' || true; }
add "$(grep -rnE '\|\s*date\b|\bDatePipe\b' src/app --include=*.ts --include=*.html || true)"
add "$(grep -rnE 'type="(date|datetime-local|month|week)"|type: *.(date|datetime-local)' src/app --include=*.ts --include=*.html || true)"
add "$(grep -rnE 'toLocale(Date|Time)?String\(' src/app --include=*.ts --include=*.html || true)"
add "$(grep -rnE 'Intl\.DateTimeFormat' src/app --include=*.ts | grep -vE '^src/app/(core/date|util)/date' || true)"
# {{ x.fooDate }}, {{ x.registeredOn }}, {{ x.createdAtUtc }}, {{ x.sentAt }} — a date reaches the screen unformatted.
add "$(grep -rnE '\{\{[^}|]*\.[a-zA-Z]*([Dd]ate[A-Za-z]*|On|AtUtc|At|By|Until)\s*((\?\?|\|\|)[^}]*)?\}\}' src/app --include=*.html --include=*.ts | grep -vE '[a-z]ToDate\b' || true)"
# A table cell or label returning a date-shaped field as is: `return row.receiptDate;` (cellText switches).
add "$(grep -rnE "return [a-z]+\.[a-zA-Z]*([Dd]ate[A-Za-z]*|On|AtUtc|At|By|Until)( \?\? '—')?;" src/app --include=*.ts | grep -vE '[a-z]ToDate\b' || true)"
# Latin digits only: an Arabic-Indic digit in a template or a string (util/date.ts reads them from typed input).
add "$(LC_ALL=C.UTF-8 grep -rnE '[٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹]' src/app --include=*.html --include=*.ts | grep -v '^src/app/util/date\.ts:' || true)"
# Specs may name the forbidden shapes (they assert their absence); comments are skipped.
hits="$(printf '%s' "$hits" | grep -vE '^[^:]+\.spec\.ts:' | grep -vE '^[^:]+:[0-9]+:\s*(//|\*|/\*)' | grep . || true)"
count="$(printf '%s' "$hits" | grep -c . || true)"
echo "date gate: $count"
[ "$count" -eq 0 ] || { printf '%s\n' "$hits"; exit 1; }
