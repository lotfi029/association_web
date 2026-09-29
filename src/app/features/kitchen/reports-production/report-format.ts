import { number } from '@core/format/format';
import { enumLabel } from '@util/enum-labels';

/** W6 (SE-W W4/W5): small display helpers shared by the R1/R2 report pages. */

/** True when at least one row carries a value — a money column whose every cell is `null` (no
 * `Kitchen.Costing.View`) is hidden, never shown as «0». */
export function anyValue<T>(
  rows: readonly T[],
  pick: (row: T) => number | null | undefined,
): boolean {
  return rows.some((r) => pick(r) != null);
}

/** Hours (2 dp from the API) → «3.5 ساعة»; `—` when missing. */
export function hours(value: number | null | undefined): string {
  return value == null ? '—' : `${number(value)} ساعة`;
}

/** A stock batch's number; `(none)` is stock held without one. */
export function batchLabel(value: string | null | undefined): string {
  return !value || value === '(none)' ? 'بدون دفعة' : value;
}

/** A system note is stored in Latin (`created`, `materials in`) — only a note with Arabic text is shown. */
export function arabicNote(note: string | null | undefined): string | null {
  return note && /[؀-ۿ]/.test(note) ? note : null;
}

/** `MaterialRequest:TopUp` → «طلب مواد (استكمال)»; the other kinds map one-to-one. */
export function documentKindLabel(kind: string): string {
  const [base, purpose] = kind.split(':');
  const label = enumLabel('productionDocumentKind', base);
  return purpose ? `${label} (${enumLabel('materialRequestPurpose', purpose)})` : label;
}

/** Percent with one decimal, signed; `—` when missing. */
export function percent(value: number | null | undefined): string {
  return value == null ? '—' : `${number(Math.round(value * 10) / 10)}%`;
}
