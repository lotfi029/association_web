import type { DocType, DocumentHeaderInput, DocumentLine, DocumentLineInput } from '@data/inventory/models/document.model';
import { parseSerials, serialsProblem, warehouseFields } from '../shared/document-rules';

/** One line as it is typed. `uomId` null is the item's stock unit. */
export interface DraftLine {
  readonly key: number;
  readonly itemId: string;
  readonly uomId: string | null;
  readonly qty: number | null;
  readonly rate: number | null;
  /** The devices of a «صنف عهدة» that comes in: numbered by themselves, or by the numbers typed, one on each line. */
  readonly autoNumber: boolean;
  readonly serials: string;
  /** The devices that a transfer moves; their number is the quantity. */
  readonly unitIds: readonly string[];
  /** «تحديث سعر الصنف؟» */
  readonly updatePrice: boolean;
  /** The line of the purchase order it receives: its item and its unit stay those of the order. */
  readonly purchaseOrderLineId: string | null;
  /** A note that came with the line; it goes back with it. */
  readonly notes: string | null;
}
export const newLine = (key: number, itemId: string): DraftLine =>
  ({ key, itemId, uomId: null, qty: null, rate: null, autoNumber: true, serials: '', unitIds: [], updatePrice: false, purchaseOrderLineId: null, notes: null });

/** A line of a saved draft, as it was typed. */
export const savedLine = (key: number, l: DocumentLine): DraftLine => ({
  key, itemId: l.itemId, uomId: l.uomId === l.stockUomId ? null : l.uomId, qty: l.qty || null, rate: l.rate, autoNumber: !l.serialNumbers?.length,
  serials: (l.serialNumbers ?? []).join('\n'), unitIds: l.unitIds ?? [], updatePrice: l.updatePrice ?? false, purchaseOrderLineId: l.purchaseOrderLineId, notes: l.notes,
});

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
export function missingData(type: DocType, h: DocumentHeaderInput): Missing {
  const need = warehouseFields(type);
  const out: { -readonly [K in keyof Missing]: Missing[K] } = {};
  if (need.source && !h.sourceWarehouseId) out.sourceWarehouseId = 'اختر المخزن.';
  if (need.target && !h.targetWarehouseId) out.targetWarehouseId = 'اختر المخزن.';
  else if (type === 'StockTransfer' && h.sourceWarehouseId === h.targetWarehouseId) out.targetWarehouseId = 'اختر مخزنًا آخر.';
  if (!h.postingDate) out.postingDate = 'اكتب التاريخ.';
  if (type === 'PurchaseReceipt' && !h.supplierId) out.supplierId = h.receiptKind === 'Donation' ? 'اختر المتبرع.' : 'اختر المورد.';
  if (h.issueTo === 'Family' && !h.familyId) out.familyId = 'اختر الأسرة.';
  if (h.issueTo === 'Internal' && !h.reason?.trim()) out.reason = 'اكتب سبب الصرف.';
  return out;
}

/** What a line still needs before the server is asked about it. */
export function missingInLine(l: DraftLine, { type, isLendable, stockQty }: LineFacts): string | null {
  if (isLendable && type === 'StockTransfer') return l.unitIds.length ? null : 'اختر الأجهزة التي تُنقل.';
  if ((l.qty ?? 0) <= 0) return 'اكتب الكمية.';
  if (isLendable && takesNumbers(type)) return serialsProblem(l.autoNumber, parseSerials(l.serials), stockQty);
  return null;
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
    itemId: l.itemId, uomId: l.uomId, qty: l.qty ?? 0, rate: l.rate, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: l.purchaseOrderLineId,
    serialNumbers: numbers && !l.autoNumber ? parseSerials(l.serials) : null, autoNumber: numbers && l.autoNumber,
    unitIds: isLendable && type === 'StockTransfer' ? l.unitIds : null, notes: l.notes, updatePrice: isPurchase && l.updatePrice,
  };
}
