import { number } from '@core/format/format';
import type { KitchenReturnSummary, MaterialQtyValue, MaterialWriteOffSummary } from '@data/kitchen/models/kv2.model';
import { countAr } from '@util/date';
import { enumLabel } from '@util/enum-labels';

/** What leaves the kitchen store: a return to another warehouse, or a write-off (the names `KITCHEN_DELETABLE` uses). */
export type OutKind = 'return' | 'writeOff';
export const OUT_KIND_LABELS: Readonly<Record<OutKind, string>> = { return: 'مرتجع', writeOff: 'إتلاف' };

/** One record of «الصادر», whichever of the two reads it came from. */
export interface OutRow {
  readonly id: string;
  readonly kind: OutKind;
  readonly number: string;
  /** `Draft` (only a write-off waits), `Confirmed` or `Cancelled`. */
  readonly status: string;
  readonly lineId: string | null;
  readonly lineNumber: string | null;
  /** In words: the return's own text, or the label of the write-off's reason. */
  readonly reason: string;
  readonly notes: string | null;
  /** Where a return went; a write-off goes nowhere. */
  readonly warehouseId: string | null;
  /** The stock document: the return's transfer, or the write-off's adjustment. */
  readonly documentNumber: string | null;
  readonly confirmedAtUtc: string | null;
  readonly lines: readonly MaterialQtyValue[];
}

const ofReturn = (r: KitchenReturnSummary): OutRow => ({
  id: r.id,
  kind: 'return',
  number: r.number,
  status: r.status,
  lineId: r.lineId,
  lineNumber: r.lineNumber,
  reason: r.reason || '—',
  notes: null,
  warehouseId: r.targetWarehouseId,
  documentNumber: r.transferDocumentNumber,
  confirmedAtUtc: r.confirmedAtUtc,
  lines: r.lines,
});

const ofWriteOff = (w: MaterialWriteOffSummary): OutRow => ({
  id: w.id,
  kind: 'writeOff',
  number: w.number,
  status: w.status,
  lineId: w.lineId,
  lineNumber: w.lineNumber,
  reason: enumLabel('materialWriteOffReason', w.reason),
  notes: w.notes,
  warehouseId: null,
  documentNumber: w.saDocumentNumber,
  confirmedAtUtc: w.confirmedAtUtc,
  lines: w.lines,
});

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7/i;

/** When a record was written. Neither read sends it, and a draft has no other date; the API's ids (UUIDv7) begin with it.
 * Without such an id: when it was confirmed, and a draft counts as the newest. */
function writtenAt(row: OutRow): number {
  if (UUID_V7.test(row.id)) return parseInt(row.id.slice(0, 8) + row.id.slice(9, 13), 16);
  return row.confirmedAtUtc ? Date.parse(row.confirmedAtUtc) : Infinity;
}

/** The two reads as one list, newest first. The API sends each newest first, and that order is kept inside each kind. */
export function outRows(returns: readonly KitchenReturnSummary[], writeOffs: readonly MaterialWriteOffSummary[]): readonly OutRow[] {
  const a = returns.map(ofReturn);
  const b = writeOffs.map(ofWriteOff);
  const rows: OutRow[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) rows.push(writtenAt(a[i]) > writtenAt(b[j]) ? a[i++] : b[j++]);
  return [...rows, ...a.slice(i), ...b.slice(j)];
}

/** «بصل و3 أصناف أخرى»: what left, by its first item. */
export function itemsText(lines: readonly MaterialQtyValue[]): string {
  const first = lines[0]?.itemNameAr ?? '—';
  const others = lines.length - 1;
  return others > 0 ? `${first} و${countAr(others, 'صنف آخر', 'صنفان آخران', 'أصناف أخرى', 'صنفًا آخر')}` : first;
}

/** The quantity of the one item; items have different units, so several are counted, never added. */
export function quantityText(lines: readonly MaterialQtyValue[]): string {
  return lines.length === 1 ? number(lines[0].qty) : countAr(lines.length, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا');
}
