import { number } from '@core/format/format';
import type { DocType, DocumentDetail, DocumentHeaderInput, DocumentLine, DocumentLineInput } from '@data/inventory/models/document.model';
import { parseSerials, serialsProblem, warehouseFields } from '../shared/document-rules';

/** One line as it is typed. `uomId` null is the item's stock unit. */
export interface DraftLine {
  readonly key: number;
  readonly itemId: string;
  readonly uomId: string | null;
  readonly qty: number | null;
  readonly rate: number | null;
  /** What was found on the shelf (stock unit); null while the item is not counted. Of a count only. */
  readonly counted: number | null;
  /** The devices of a «صنف عهدة» that comes in: numbered by themselves, or by the numbers typed, one on each line. */
  readonly autoNumber: boolean;
  readonly serials: string;
  /** The devices that a transfer moves; their number is the quantity. */
  readonly unitIds: readonly string[];
  /** «تحديث سعر الصنف؟» */
  readonly updatePrice: boolean;
  /** The line of the purchase order it receives: its item and its unit stay those of the order. */
  readonly purchaseOrderLineId: string | null;
  /** Of a return: the line of the original it takes back from. */
  readonly returnAgainstLineId: string | null;
  /** Of a return: what is left of that line, in the stock unit; null when it is not known. */
  readonly remaining: number | null;
  /** A note that came with the line; it goes back with it. */
  readonly notes: string | null;
}
export const newLine = (key: number, itemId: string): DraftLine =>
  ({ key, itemId, uomId: null, qty: null, rate: null, counted: null, autoNumber: true, serials: '', unitIds: [], updatePrice: false, purchaseOrderLineId: null, returnAgainstLineId: null, remaining: null, notes: null });

/** A line of a saved draft, as it was typed. */
export const savedLine = (key: number, l: DocumentLine): DraftLine => ({
  key, itemId: l.itemId, uomId: l.uomId === l.stockUomId ? null : l.uomId, qty: l.qty || null, rate: l.rate, counted: l.countedQty, autoNumber: !l.serialNumbers?.length,
  serials: (l.serialNumbers ?? []).join('\n'), unitIds: l.unitIds ?? [], updatePrice: l.updatePrice ?? false, purchaseOrderLineId: l.purchaseOrderLineId, returnAgainstLineId: l.returnAgainstLineId, remaining: null, notes: l.notes,
});

/** The rows of a return: one for each line of its original that has something left, blank until its quantity is typed. What is typed
 * already keeps its row, whatever is left. */
export function returnRows(original: DocumentDetail, typed: readonly DraftLine[], key: () => number): readonly DraftLine[] {
  return original.lines.flatMap((o) => {
    const remaining = o.leftToReturn ?? null;
    const mine = typed.filter((l) => l.returnAgainstLineId === o.id);
    if (mine.length) return mine.map((l) => ({ ...l, remaining }));
    return remaining ? [{ ...newLine(key(), o.itemId), returnAgainstLineId: o.id, remaining }] : [];
  });
}

/** What the rules of a line need to know about its item and its document. */
export interface LineFacts {
  readonly type: DocType;
  /** Bought from a supplier: only then has the item a price there. */
  readonly isPurchase: boolean;
  readonly isLendable: boolean;
  readonly stockQty: number | null;
}

export type Missing = Partial<Record<keyof DocumentHeaderInput, string>>;

/** What the data still needs, by its field (the API's `StockDocument.SetHeader`, which checks it again). A draft needs it too. */
export function missingData(type: DocType, h: DocumentHeaderInput, isReturn = false): Missing {
  const need = warehouseFields(type);
  const out: { -readonly [K in keyof Missing]: Missing[K] } = {};
  if (isReturn) return h.postingDate ? out : { postingDate: 'اكتب التاريخ.' }; // the rest is its original's
  if (need.source && !h.sourceWarehouseId) out.sourceWarehouseId = 'اختر المخزن.';
  if (need.target && !h.targetWarehouseId) out.targetWarehouseId = 'اختر المخزن.';
  else if (type === 'StockTransfer' && h.sourceWarehouseId === h.targetWarehouseId) out.targetWarehouseId = 'اختر مخزنًا آخر.';
  if (!h.postingDate) out.postingDate = 'اكتب التاريخ.';
  if (type === 'PurchaseReceipt' && !h.supplierId) out.supplierId = h.receiptKind === 'Donation' ? 'اختر المتبرع.' : 'اختر المورد.';
  if (h.issueTo === 'Family' && !h.familyId) out.familyId = 'اختر الأسرة.';
  if (h.issueTo === 'Internal' && !h.reason?.trim()) out.reason = 'اكتب سبب الصرف.';
  if (type === 'StockAdjustment' && !h.reason?.trim()) out.reason = 'اختر السبب.';
  return out;
}

/** What a line still needs before the server is asked about it. */
export function missingInLine(l: DraftLine, { type, isLendable, stockQty }: LineFacts): string | null {
  if (type === 'StockAdjustment') return (l.counted ?? 0) < 0 ? 'لا يقل المعدود عن صفر.' : null; // what is not counted keeps its balance
  if (isLendable && type === 'StockTransfer') return l.unitIds.length ? null : 'اختر الأجهزة التي تُنقل.';
  if ((l.qty ?? 0) <= 0) return 'اكتب الكمية.';
  if (l.returnAgainstLineId) return overLeft(l, stockQty);
  if (isLendable && takesNumbers(type)) return serialsProblem(l.autoNumber, parseSerials(l.serials), stockQty);
  return null;
}
/** More than what is left of the line it takes back from. */
export function overLeft(l: DraftLine, stockQty: number | null): string | null {
  return l.remaining !== null && stockQty !== null && stockQty > l.remaining ? `الباقي من المستند الأصلي ${number(l.remaining)}، ولا يُرتجع أكثر منه.` : null;
}
/** A device gets its number, and with it its record, where it first comes in. */
export const takesNumbers = (type: DocType): boolean => type === 'PurchaseReceipt' || type === 'OpeningBalance';

/** The data as the API takes it: a text with nothing in it is no text. */
export function headerInput(h: DocumentHeaderInput): DocumentHeaderInput {
  const text = (t: string | null): string | null => t?.trim() || null;
  return { ...h, reason: text(h.reason), referenceNumber: text(h.referenceNumber), notes: text(h.notes) };
}

/** The line as the API takes it. */
export function lineInput(l: DraftLine, { type, isLendable, isPurchase }: LineFacts): DocumentLineInput {
  const numbers = isLendable && takesNumbers(type);
  return {
    itemId: l.itemId, uomId: l.uomId, qty: l.qty ?? 0, rate: l.rate, countedQty: l.counted, returnAgainstLineId: l.returnAgainstLineId, purchaseOrderLineId: l.purchaseOrderLineId,
    serialNumbers: numbers && !l.autoNumber ? parseSerials(l.serials) : null, autoNumber: numbers && l.autoNumber,
    unitIds: isLendable && type === 'StockTransfer' ? l.unitIds : null, notes: l.notes, updatePrice: isPurchase && l.updatePrice,
  };
}
