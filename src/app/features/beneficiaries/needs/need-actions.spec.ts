import { describe, expect, it } from 'vitest';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { bulkActions, canBuy, documentLink, executeBlocked, executeKind, mayPress, moneyNeedsOnly, rowAction, finishedAction } from './need-actions';

const need = (o: Partial<NeedDto>): NeedDto =>
  ({ id: 'n', kind: 'Issue', status: 'Draft', tags: [], missing: [], completedByDocType: null, completedByDocId: null, ...o }) as NeedDto;
const all = (): boolean => true;
const only = (...perms: string[]) => (p: string): boolean => perms.includes(p);
const VIEW = 'Inventory.Beneficiaries.View';

describe('NWF N5: the one-press rules', () => {
  it('picks the press by kind', () => {
    expect(executeKind({ kind: 'Issue' })).toBe('issue');
    expect(executeKind({ kind: 'Lending' })).toBe('lend');
    expect(executeKind({ kind: 'Finance' })).toBe('spend');
  });

  it('blocks «تنفيذ» with the reason: missing data names the fields, a waiting document, no stock', () => {
    expect(executeBlocked(need({ missing: ['اسم المستلم'] }), all)).toBe('بيانات ناقصة: اسم المستلم');
    // The confirmation window fills these two; the account only for who sees accounts.
    expect(executeBlocked(need({ missing: ['المخزن'], tags: ['Available'] }), all)).toBeNull();
    expect(executeBlocked(need({ kind: 'Finance', missing: ['الحساب'] }), all)).toBeNull();
    expect(executeBlocked(need({ kind: 'Finance', missing: ['الحساب'] }), only(VIEW))).toBe('بيانات ناقصة: الحساب');
    expect(executeBlocked(need({ tags: ['AwaitingCompletion', 'Available'] }), all)).toBe('بانتظار إكمال المستند');
    expect(executeBlocked(need({ tags: ['Unavailable'] }), all)).toBe('الكمية غير متاحة في المخازن');
    expect(executeBlocked(need({ tags: ['Available'] }), all)).toBeNull();
    expect(executeBlocked(need({ kind: 'Finance' }), all)).toBeNull();
    expect(executeBlocked(need({ status: 'Completed', tags: ['Available'] }), all)).not.toBeNull();
  });

  it('chooses the row button and gates it like its route', () => {
    expect(rowAction(need({ tags: ['Available'] }), all, true)).toBe('execute');
    expect(rowAction(need({ tags: ['Available'] }), only(VIEW), true)).toBe('view');
    expect(rowAction(need({ tags: ['Available'] }), only(VIEW, 'Inventory.StockEntries.Create'), false)).toBe('execute');
    expect(rowAction(need({ tags: ['Unavailable'] }), all, true)).toBe('buy');
    expect(rowAction(need({ tags: ['Unavailable', 'Buying'] }), all, true)).toBe('view');
    expect(rowAction(need({ missing: ['الحساب'], kind: 'Finance' }), all, true)).toBe('execute');
    expect(rowAction(need({ missing: ['الحساب'], kind: 'Finance' }), only(VIEW), true)).toBe('view');
    expect(rowAction(need({ missing: ['بند المصروف'], kind: 'Finance' }), all, false)).toBe('view');
    expect(rowAction(need({ missing: ['المخزن'], tags: ['Unavailable'] }), all, true)).toBe('buy');
    expect(rowAction(need({ missing: ['اسم المستلم'], tags: ['Available'] }), all, true)).toBe('complete');
    expect(rowAction(need({ status: 'Completed', completedByDocType: 'Expense', completedByDocId: 'x' }), all, true)).toBe('openDoc');
    expect(rowAction(need({ status: 'Completed', completedByDocType: 'Expense', completedByDocId: 'x' }), only(VIEW), true)).toBe('view');
  });

  it('lets Finance staff press money needs only', () => {
    const accountant = only('Beneficiaries.Needs.ViewMoney', 'Finance.Transactions.Create', 'Inventory.StockEntries.Create');
    expect(moneyNeedsOnly(accountant)).toBe(true);
    expect(moneyNeedsOnly(only(VIEW))).toBe(false);
    expect(rowAction(need({ kind: 'Finance' }), accountant, false)).toBe('execute');
    expect(mayPress('issue', accountant)).toBe(false);
    expect(mayPress('spend', only('Finance.Transactions.Create'))).toBe(false);
  });

  it('shows a bulk button when one row allows it', () => {
    const a = need({ id: 'a', tags: ['Available'] });
    const b = need({ id: 'b', tags: ['Unavailable'] });
    expect(bulkActions([a], all)).toEqual({ execute: true, buy: false });
    expect(bulkActions([a, b], all)).toEqual({ execute: true, buy: true });
    expect(bulkActions([a, b], only(VIEW))).toEqual({ execute: false, buy: false });
    expect(bulkActions([b], all)).toEqual({ execute: false, buy: true });
    expect(canBuy(need({ kind: 'Finance', tags: ['Unavailable'] }))).toBe(false);
  });

  it('links each document type to its own screen, or to nothing without its read permission', () => {
    expect(documentLink('StockIssue', 'd', all)).toEqual({ path: '/inventory/documents/d', query: null });
    expect(documentLink('Lending', 'l', all)).toEqual({ path: '/inventory/lending', query: { tab: 'lendings', open: 'l' } });
    expect(documentLink('PurchaseOrder', 'p', all)?.path).toBe('/inventory/purchase-orders/p');
    expect(documentLink('Expense', 'e', all)?.path).toBe('/finance/transactions/e');
    expect(documentLink('Expense', 'e', only(VIEW))).toBeNull();
  });
});

describe('finishedAction', () => {
  const all = (): boolean => true;
  const cancelsStock = (p: string): boolean => p === 'Inventory.StockEntries.Cancel';
  it('offers what the finished document still allows', () => {
    expect(finishedAction({ status: 'Completed', kind: 'Finance' }, all)).toBe('undo');
    expect(finishedAction({ status: 'Completed', kind: 'Issue' }, all)).toBe('undo');
    expect(finishedAction({ status: 'Completed', kind: 'Lending' }, all)).toBe('return');
    expect(finishedAction({ status: 'Reversed', kind: 'Issue' }, all)).toBe('again');
    expect(finishedAction({ status: 'Draft', kind: 'Issue' }, all)).toBeNull();
    expect(finishedAction({ status: 'Returned', kind: 'Lending' }, all)).toBeNull();
  });
  it("asks for that document's own permission", () => {
    expect(finishedAction({ status: 'Completed', kind: 'Issue' }, cancelsStock)).toBe('undo');
    expect(finishedAction({ status: 'Completed', kind: 'Finance' }, cancelsStock)).toBeNull();
    expect(finishedAction({ status: 'Completed', kind: 'Lending' }, cancelsStock)).toBeNull();
    expect(finishedAction({ status: 'Reversed', kind: 'Issue' }, cancelsStock)).toBeNull();
  });
});
