import type { NeedDocType, NeedDto, NeedPressKind } from '@data/beneficiaries/models/need.model';
import { BeneficiariesPermissions, FinancePermissions, InventoryPermissions } from '@core/permissions/permissions';

/**
 * NWF N5 slice B (05 `needs-table`, 01-product "One press"): what a need's row and window may do, pure so the table, the
 * bulk bar and the window agree, and each button is gated like its route (no 403 anywhere):
 * - «تنفيذ» issue → `Inventory.StockEntries.Create`, lending → `Inventory.Lending.Manage`, money → `Finance.Transactions.Create`;
 * - «شراء» → `Inventory.PurchaseOrders.Manage`; every press also needs `Inventory.Beneficiaries.View`
 *   (money: `Beneficiaries.Needs.ViewMoney` is enough);
 * - «إكمال البيانات» → `Inventory.Beneficiaries.Update`;
 * - «فتح المستند» → the document's own read permission.
 */
export type NeedRowAction = 'execute' | 'buy' | 'complete' | 'openDoc' | 'view';

export type Has = (permission: string) => boolean;

/** The press «تنفيذ» calls for this need's kind. */
export function executeKind(n: Pick<NeedDto, 'kind'>): NeedPressKind {
  return n.kind === 'Finance' ? 'spend' : n.kind === 'Lending' ? 'lend' : 'issue';
}

const PRESS_PERMISSION: Readonly<Record<NeedPressKind, string>> = {
  issue: InventoryPermissions.StockEntries.Create,
  lend: InventoryPermissions.Lending.Manage,
  buy: InventoryPermissions.PurchaseOrders.Manage,
  spend: FinancePermissions.Transactions.Create,
};

/** Finance staff: money needs only - no stock need, no family link, no attachment (the API sends none). */
export function moneyNeedsOnly(has: Has): boolean {
  return !has(BeneficiariesPermissions.Beneficiaries.View);
}

/** The caller may call this press route at all. */
export function mayPress(kind: NeedPressKind, has: Has): boolean {
  const reads = has(BeneficiariesPermissions.Beneficiaries.View) || (kind === 'spend' && has(BeneficiariesPermissions.Needs.ViewMoney));
  return reads && has(PRESS_PERMISSION[kind]);
}

/** The missing fields the confirmation window can't fill: the warehouse is chosen there, and the account by who sees accounts. */
export function missingForPress(n: Pick<NeedDto, 'missing'>, has: Has): readonly string[] {
  return n.missing.filter((m) => m !== 'المخزن' && !(m === 'الحساب' && has(FinancePermissions.Transactions.View)));
}

/** Why «تنفيذ» can't run now (shown as the disabled button's reason), or null when it can. Permission is separate. */
export function executeBlocked(n: Pick<NeedDto, 'status' | 'kind' | 'tags' | 'missing'>, has: Has): string | null {
  if (n.status !== 'Draft') return 'الاحتياج ليس مسودة';
  if (n.tags.includes('AwaitingCompletion')) return 'بانتظار إكمال المستند';
  const missing = missingForPress(n, has);
  if (missing.length > 0) return `بيانات ناقصة: ${missing.join('، ')}`;
  if (n.kind !== 'Finance' && !n.tags.includes('Available')) return 'الكمية غير متاحة في المخازن';
  return null;
}

/** «شراء»: a Draft inventory need that is not available and not already on an open order. */
export function canBuy(n: Pick<NeedDto, 'status' | 'kind' | 'tags'>): boolean {
  return n.status === 'Draft' && n.kind !== 'Finance' && n.tags.includes('Unavailable') && !n.tags.includes('Buying') && !n.tags.includes('AwaitingCompletion');
}

export function canExecute(n: NeedDto, has: Has): boolean {
  return executeBlocked(n, has) === null && mayPress(executeKind(n), has);
}

/** The document a final need was completed by, as a link the caller may open (else null). */
export function documentLink(docType: string | null, id: string | null, has: Has): { path: string; query: Record<string, string> | null } | null {
  if (!id || !docType) return null;
  // The id is the server's; it is encoded as one path segment all the same (security review, low).
  const seg = encodeURIComponent(id);
  switch (docType as NeedDocType) {
    case 'StockIssue':
      return has(InventoryPermissions.StockEntries.View) ? { path: `/inventory/documents/${seg}`, query: null } : null;
    case 'Lending':
      return has(InventoryPermissions.Lending.View) ? { path: '/inventory/lending', query: { tab: 'lendings', open: id } } : null;
    case 'PurchaseOrder':
      return has(InventoryPermissions.PurchaseOrders.View) ? { path: `/inventory/purchase-orders/${seg}`, query: null } : null;
    case 'Expense':
      return has(FinancePermissions.Transactions.View) ? { path: `/finance/transactions/${seg}`, query: null } : null;
    default:
      return null;
  }
}

/** The row's one button: complete the data, press, buy, open the document, or view. */
export function rowAction(n: NeedDto, has: Has, canUpdate: boolean): NeedRowAction {
  if (n.status === 'Draft') {
    if (n.tags.includes('AwaitingCompletion')) return 'view';
    if (canExecute(n, has)) return 'execute';
    // The warehouse is chosen in the confirmation and the account by Finance, so neither calls for an edit.
    if (n.missing.some((m) => m !== 'المخزن' && m !== 'الحساب')) return canUpdate ? 'complete' : 'view';
    if (canBuy(n) && mayPress('buy', has)) return 'buy';
    return 'view';
  }
  return documentLink(n.completedByDocType, n.completedByDocId, has) ? 'openDoc' : 'view';
}

export const ROW_ACTION_LABELS: Readonly<Record<NeedRowAction, string>> = {
  execute: 'تنفيذ',
  buy: 'شراء',
  complete: 'إكمال البيانات',
  openDoc: 'فتح المستند',
  view: 'عرض',
};

/** The bulk bar: a button shows when one selected row allows it; the confirmation lists the others with their reasons. */
export function bulkActions(rows: readonly NeedDto[], has: Has): { execute: boolean; buy: boolean } {
  return {
    execute: rows.some((n) => canExecute(n, has)),
    buy: rows.some((n) => canBuy(n)) && mayPress('buy', has),
  };
}

/** What a finished need still offers, by its document's own permission: «عكس», «استلام» of a lending, or a new need like a
 *  reversed one. */
export function finishedAction(n: Pick<NeedDto, 'status' | 'kind'>, has: Has): 'undo' | 'return' | 'again' | null {
  if (n.status === 'Reversed') return has(BeneficiariesPermissions.Beneficiaries.Update) ? 'again' : null;
  if (n.status !== 'Completed') return null;
  if (n.kind === 'Lending') return has(InventoryPermissions.Lending.Manage) && has(InventoryPermissions.Lending.View) ? 'return' : null;
  return has(n.kind === 'Finance' ? FinancePermissions.Transactions.Reverse : InventoryPermissions.StockEntries.Cancel) ? 'undo' : null;
}

/** The Arabic name of a document type (toasts, the window's «المستندات»). */
export function docTypeAr(t: string | null): string {
  switch (t) {
    case 'StockIssue':
      return 'إذن صرف';
    case 'Lending':
      return 'إعارة';
    case 'PurchaseOrder':
      return 'أمر شراء';
    case 'Expense':
      return 'مصروف مالي';
    default:
      return 'مستند';
  }
}
