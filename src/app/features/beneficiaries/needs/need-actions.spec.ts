import { describe, expect, it } from 'vitest';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { bulkActions, canBuy, documentLink, executeBlocked, executeKind, mayPress, moneyNeedsOnly, rowAction } from './need-actions';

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
    expect(executeBlocked(need({ missing: ['المخزن'] }))).toBe('بيانات ناقصة: المخزن');
    expect(executeBlocked(need({ tags: ['AwaitingCompletion', 'Available'] }))).toBe('بانتظار إكمال المستند');
    expect(executeBlocked(need({ tags: ['Unavailable'] }))).toBe('الكمية غير متاحة في المخازن');
    expect(executeBlocked(need({ tags: ['Available'] }))).toBeNull();
    expect(executeBlocked(need({ kind: 'Finance' }))).toBeNull();
    expect(executeBlocked(need({ status: 'Completed', tags: ['Available'] }))).not.toBeNull();
  });

  it('chooses the row button and gates it like its route', () => {
    expect(rowAction(need({ tags: ['Available'] }), all, true)).toBe('execute');
    expect(rowAction(need({ tags: ['Available'] }), only(VIEW), true)).toBe('view');
    expect(rowAction(need({ tags: ['Available'] }), only(VIEW, 'Inventory.StockEntries.Create'), false)).toBe('execute');
    expect(rowAction(need({ tags: ['Unavailable'] }), all, true)).toBe('buy');
    expect(rowAction(need({ tags: ['Unavailable', 'Buying'] }), all, true)).toBe('view');
    expect(rowAction(need({ missing: ['الحساب'], kind: 'Finance' }), all, true)).toBe('complete');
    expect(rowAction(need({ missing: ['الحساب'], kind: 'Finance' }), all, false)).toBe('view');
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

  it('shows a bulk button only when every row allows it', () => {
    const a = need({ id: 'a', tags: ['Available'] });
    const b = need({ id: 'b', tags: ['Unavailable'] });
    expect(bulkActions([a], all)).toEqual({ execute: true, buy: false });
    expect(bulkActions([a, b], all)).toEqual({ execute: false, buy: false });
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
