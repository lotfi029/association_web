/**
 * M0. Display formatting for the Inventory/Suppliers/Beneficiaries/Kitchen modules —
 * `docs/WEB-MODULES-PLAN.md` §3.5's `core/format` row. Every function is null-safe (`—`, an
 * em-dash, for a missing value — matching this repo's existing `formatDateOnly`/
 * `formatInstantCairo` convention in `core/date/date.ts`) and formats with western digits via the
 * `en-US` locale, the same choice `core/date/date.ts` made for `todayCairo()` (`en-CA`) — Arabic UI
 * text throughout this app, but numerals stay western, not Eastern Arabic-Indic (٠١٢...).
 */

const EM_DASH = '—';

/** Grouped integer/decimal formatting with no unit or currency — `1,234.5`, not `1234.5`. Strips
 * trailing zeroes beyond what the value actually needs (`maximumFractionDigits: 3`, no
 * `minimumFractionDigits`) since a quantity or count rarely wants forced decimals. */
export function number(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format(value);
}

/** A quantity with its unit symbol/name appended (`qty(4.5, 'كجم')` -> `"4.5 كجم"`). Pass the
 * unit's `nameAr`/`symbol` from `ReferenceStore.units()`/`.products()` — this function only knows
 * how to join the two, not how to look one up. With no unit given, behaves exactly like
 * `number()`. */
export function qty(value: number | null | undefined, unit?: string | null): string {
  const formatted = number(value);
  if (formatted === EM_DASH || !unit) return formatted;
  return `${formatted} ${unit}`;
}

/** EGP, 2 decimals always shown (`12` -> `"12.00 ج.م."`), em-dash for `null`/`undefined` — the
 * plan's own §3.5 spec verbatim. */
export function money(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  // A negative amount starts with a left-to-right mark, so the minus stays in front of the digits in RTL text.
  return value < 0 ? `\u200E${formatted} ج.م.` : `${formatted} ج.م.`;
}

/** A document/entity code or number (`RCV_000087`, `EMP_0001`, a warehouse `code`) — passed
 * through as-is (the server already formats these), just made null-safe so a template can write
 * `{{ code(row.ref) }}` unconditionally instead of `{{ row.ref ?? '—' }}` everywhere. */
export function code(value: string | null | undefined): string {
  return value && value.length > 0 ? value : EM_DASH;
}
