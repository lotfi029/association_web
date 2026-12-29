import type { PillVariant } from '@ui/pill/pill';
import { countAr } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import type { DocAction, DocStatus, DocType, DocumentLine, DocumentSummary } from '@data/inventory/models/document.model';

/**
 * INV3-W2. The rules of the five V3 stock documents in one place - the list, the create window and the document page all
 * read them. Copied from the API (`DocumentRules.cs` `DocTypes.For`, `StockDocument.ValidateHeader`) and the prototype
 * (`T`, `headerFields`), never re-derived: the server checks everything again.
 */

export const DOC_TYPES: readonly DocType[] = ['OpeningBalance', 'PurchaseReceipt', 'StockIssue', 'StockTransfer', 'StockAdjustment'];

/** The «المستندات» page's tab id of each type (`/inventory/documents?tab=pr`); `all` = every type. */
export const DOC_TABS: Readonly<Record<DocType, string>> = {
  OpeningBalance: 'ob',
  PurchaseReceipt: 'pr',
  StockIssue: 'si',
  StockTransfer: 'st',
  StockAdjustment: 'sa',
};

export function docTypeOfTab(tab: string | null | undefined): DocType | null {
  return DOC_TYPES.find((t) => DOC_TABS[t] === tab) ?? null;
}

export function isDocType(value: unknown): value is DocType {
  return typeof value === 'string' && (DOC_TYPES as readonly string[]).includes(value);
}

/** The prototype's `T`: the code, the title, the sign of its effect, the one-line hint and the colour tone. */
export const DOC_META: Readonly<
  Record<DocType, { readonly code: string; readonly title: string; readonly short: string; readonly sign: '+' | '−' | '±' | '⇄'; readonly hint: string; readonly tone: string }>
> = {
  OpeningBalance: { code: 'OB', title: 'رصيد أول المدة', short: 'رصيد أول', sign: '+', hint: 'إدخال الأرصدة القائمة عند بدء العمل', tone: 'in' },
  PurchaseReceipt: { code: 'PR', title: 'استلام', short: 'استلام', sign: '+', hint: 'شراء من مورد أو تبرع عيني', tone: 'in' },
  StockIssue: { code: 'SI', title: 'صرف', short: 'صرف', sign: '−', hint: 'صرف لأسرة أو استخدام داخلي', tone: 'out' },
  StockTransfer: { code: 'ST', title: 'تحويل', short: 'تحويل', sign: '⇄', hint: 'نقل بين مخزنين', tone: 'move' },
  StockAdjustment: { code: 'SA', title: 'تسوية', short: 'تسوية', sign: '±', hint: 'تصحيح الرصيد بعد جرد فعلي', tone: 'adjust' },
};

/** The permissions the API checks per type (`DocTypes.For`): OB `OpeningBalances.*`; PR / SI / ST `StockEntries.*`;
 * SA `StockCounts.*` (its Cancel is its Submit). Header, lines, delete, amend and return take the type's Create. */
export const DOC_GATES: Readonly<Record<DocType, { readonly view: string; readonly create: string; readonly submit: string; readonly cancel: string; readonly attach: string }>> = {
  OpeningBalance: {
    view: 'Inventory.OpeningBalances.View',
    create: 'Inventory.OpeningBalances.Create',
    submit: 'Inventory.OpeningBalances.Submit',
    cancel: 'Inventory.OpeningBalances.Cancel',
    attach: 'Inventory.OpeningBalances.Create',
  },
  PurchaseReceipt: {
    view: 'Inventory.StockEntries.View',
    create: 'Inventory.StockEntries.Create',
    submit: 'Inventory.StockEntries.Submit',
    cancel: 'Inventory.StockEntries.Cancel',
    attach: 'Inventory.StockEntries.Attach',
  },
  StockIssue: {
    view: 'Inventory.StockEntries.View',
    create: 'Inventory.StockEntries.Create',
    submit: 'Inventory.StockEntries.Submit',
    cancel: 'Inventory.StockEntries.Cancel',
    attach: 'Inventory.StockEntries.Attach',
  },
  StockTransfer: {
    view: 'Inventory.StockEntries.View',
    create: 'Inventory.StockEntries.Create',
    submit: 'Inventory.StockEntries.Submit',
    cancel: 'Inventory.StockEntries.Cancel',
    attach: 'Inventory.StockEntries.Attach',
  },
  StockAdjustment: {
    view: 'Inventory.StockCounts.View',
    create: 'Inventory.StockCounts.Create',
    submit: 'Inventory.StockCounts.Submit',
    cancel: 'Inventory.StockCounts.Submit',
    attach: 'Inventory.StockCounts.Create',
  },
};

export const canViewDoc = (type: DocType, has: (p: string) => boolean): boolean => has(DOC_GATES[type].view);
export const canCreateDoc = (type: DocType, has: (p: string) => boolean): boolean => has(DOC_GATES[type].create);

/** Which warehouse fields a type's header carries (API `ValidateHeader`): OB, PR and SA name their warehouse in
 * `targetWarehouseId`; SI in `sourceWarehouseId`; ST both. */
export function warehouseFields(type: DocType): { readonly source: boolean; readonly target: boolean } {
  switch (type) {
    case 'StockIssue':
      return { source: true, target: false };
    case 'StockTransfer':
      return { source: true, target: true };
    default:
      return { source: false, target: true };
  }
}

/** The one warehouse a document is "in": the one its goods leave, else the one they enter (API `StockDocument.PrimaryWarehouseId`). */
export function primaryWarehouse(doc: Pick<DocumentSummary, 'docType' | 'sourceWarehouseId' | 'targetWarehouseId'>): string | null {
  return doc.sourceWarehouseId ?? doc.targetWarehouseId;
}

/** The status in words (`stockDocStatus`) and its colour. */
export function docStatusPill(status: DocStatus): { readonly variant: PillVariant; readonly label: string } {
  return { variant: STATUS_VARIANT[status] ?? 'archived', label: enumLabel('stockDocStatus', status) };
}
const STATUS_VARIANT: Readonly<Record<DocStatus, PillVariant>> = { Draft: 'archived', Submitted: 'success', InTransit: 'warning', Cancelled: 'danger' };

/** A row's type text: the title, «مرتجع» for a return, the receipt kind for a PR. */
export function docTypeText(doc: Pick<DocumentSummary, 'docType' | 'isReturn' | 'receiptKind'>): string {
  if (doc.docType === 'PurchaseReceipt') {
    if (doc.isReturn) return 'مرتجع للمورد';
    return doc.receiptKind === 'Donation' ? 'استلام تبرع عيني' : 'استلام مشتريات';
  }
  if (doc.docType === 'StockIssue' && doc.isReturn) return 'مرتجع صرف';
  return DOC_META[doc.docType].title;
}

/** The names a row needs; «—» while one is not here. */
export interface DocNames {
  readonly warehouse: (id: string | null) => string;
  readonly supplier: (id: string) => string;
  readonly family: (id: string) => string;
}

/** Who or what a document is with: the supplier, the family, the other warehouse, the reason. */
function docParty(d: DocumentSummary, names: DocNames): string | null {
  if (d.docType === 'StockTransfer') return names.warehouse(d.targetWarehouseId);
  if (d.supplierId) return names.supplier(d.supplierId);
  if (d.familyId) return names.family(d.familyId);
  if (d.issueTo === 'Internal') return d.reason || 'استخدام داخلي';
  return d.reason;
}

/** A row's title: «استلام مشتريات: مورد الحبوب». */
export function docTitle(d: DocumentSummary, names: DocNames): string {
  const party = docParty(d, names);
  return party ? `${docTypeText(d)}: ${party}` : docTypeText(d);
}

export function itemsText(n: number): string {
  return n === 0 ? 'بلا أصناف' : countAr(n, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا');
}

/** The SA reasons the prototype offers (`SA_REASONS`); the API takes the chosen text (free text, required). */
export const ADJUSTMENT_REASONS: readonly string[] = ['جرد دوري', 'تالف', 'مفقود', 'خطأ إدخال', 'أخرى'];

const ACTION_LABELS: Readonly<Record<Exclude<DocAction, 'submit'>, string>> = {
  edit: 'تعديل',
  delete: 'حذف المسودة',
  dispatch: 'إرسال', // the first step of a two-step transfer, and nothing else
  receive: 'استلام',
  cancel: 'إلغاء المستند',
  amend: 'تعديل في نسخة جديدة',
  return: 'إنشاء مرتجع',
};

/** The button of an `allowedActions` word on this document. */
export function actionLabel(action: DocAction, doc: Pick<DocumentSummary, 'docType' | 'isReturn'>): string {
  return action === 'submit' ? docVerb(doc) : ACTION_LABELS[action];
}

/** What a document that is not finished waits for: a sentence, the reader's own step, or both. */
export interface DocWait {
  readonly text: string | null;
  readonly step: { readonly action: DocAction; readonly label: string } | null;
}

const VERBS: Readonly<Record<DocType, string>> = {
  OpeningBalance: 'تسجيل الرصيد',
  PurchaseReceipt: 'استلام',
  StockIssue: 'صرف',
  StockTransfer: 'تحويل',
  StockAdjustment: 'تسوية',
};

/** The button that finishes a document names what happens. */
export function docVerb(doc: Pick<DocumentSummary, 'docType' | 'isReturn'>): string {
  return doc.isReturn ? 'تنفيذ المرتجع' : VERBS[doc.docType];
}

/** The last column of the list. The server says why a draft cannot be finished and which step this reader may take. */
export function docWait(doc: Pick<DocumentSummary, 'docType' | 'isReturn' | 'status' | 'blockedReason' | 'nextAction'>): DocWait | null {
  if (doc.status !== 'Draft' && doc.status !== 'InTransit') return null;
  const action = doc.nextAction ?? null;
  const step = action && { action, label: action === 'edit' ? 'إكمال البيانات' : actionLabel(action, doc) };
  const waits = doc.status === 'InTransit' ? 'ينتظر الاستلام' : 'ينتظر التنفيذ';
  return { text: doc.blockedReason ?? (step ? null : waits), step };
}

/** What a line is worth at its own price; null when the price is not typed yet or is hidden from the reader. */
export function lineAmount(line: Pick<DocumentLine, 'qty' | 'rate'>): number | null {
  return line.rate === null ? null : Math.round(line.qty * line.rate * 100) / 100;
}

/** Known only when every price is: a price that is missing or hidden makes no total. */
export function linesTotal(lines: readonly Pick<DocumentLine, 'qty' | 'rate'>[]): number | null {
  const amounts = lines.map(lineAmount);
  return amounts.some((a) => a === null) ? null : amounts.reduce<number>((sum, a) => sum + (a ?? 0), 0);
}

/** The flow steps of a document (prototype `flowHtml`): two-step transfers pass «في الطريق». */
export function flowSteps(twoStep: boolean): readonly { readonly status: DocStatus; readonly label: string }[] {
  return twoStep
    ? [
        { status: 'Draft', label: 'مسودة' },
        { status: 'InTransit', label: 'في الطريق' },
        { status: 'Submitted', label: 'منفَّذ' },
      ]
    : [
        { status: 'Draft', label: 'مسودة' },
        { status: 'Submitted', label: 'منفَّذ' },
      ];
}

/** The attachment kinds a document page offers (API `AttachmentKind`; Signature/Pledge belong to lending). */
export const ATTACHMENT_KINDS: readonly { readonly value: string; readonly label: string }[] = [
  { value: 'Proof', label: 'إثبات استلام' },
  { value: 'Photo', label: 'صورة' },
  { value: 'Other', label: 'مستند آخر' },
];

export function attachmentKindText(kind: string): string {
  return ATTACHMENT_KINDS.find((k) => k.value === kind)?.label ?? (kind === 'Signature' ? 'توقيع' : kind === 'Pledge' ? 'تعهد' : 'مرفق');
}

/** ST receive: a line received below its dispatched quantity needs a shortfall reason (API
 * `TransferShortfallReasonRequired`); received never above dispatched or below zero. */
export interface ReceiveRow {
  readonly lineId: string;
  readonly qty: number;
  readonly received: number | null;
}

export function receiveProblem(rows: readonly ReceiveRow[], reason: string): string | null {
  if (rows.some((r) => r.received === null || r.received < 0)) return 'أدخل الكمية المستلمة لكل سطر.';
  if (rows.some((r) => (r.received ?? 0) > r.qty)) return 'لا تزيد الكمية المستلمة على المُرسَلة.';
  if (rows.some((r) => (r.received ?? 0) < r.qty) && !reason.trim()) return 'اذكر سبب العجز.';
  return null;
}

/** A lending item in OB / PR: either numbered automatically, or one serial per stock unit. */
export function parseSerials(text: string): string[] {
  return text
    .split(/\r?\n|,/)
    .map((x) => x.trim())
    .filter((x) => x.length > 0);
}

export function serialsProblem(autoNumber: boolean, serials: readonly string[] | null, stockQty: number | null): string | null {
  if (autoNumber || stockQty === null) return null;
  const list = serials ?? [];
  if (list.length !== stockQty) return `عدد الأرقام التسلسلية (${list.length}) لا يساوي الكمية (${stockQty}).`;
  if (new Set(list).size !== list.length) return 'رقم تسلسلي مكرر.';
  return null;
}

/** A PO line still to receive, in the PO line's own unit (the API keeps `receivedQuantity` in that unit). */
export function poRemaining(line: { readonly quantity: number; readonly receivedQuantity: number }): number {
  return Math.max(0, Math.round((line.quantity - line.receivedQuantity) * 1000) / 1000);
}

