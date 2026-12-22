import { describe, expect, it } from 'vitest';
import type { MoneyLine } from '@data/beneficiaries/models/case-data.model';
import type { NeedCategoryNode } from '@data/beneficiaries/models/need.model';
import type { AccountLookupItem } from '@data/finance/models/finance-lookup.model';
import { EMPTY_NEED_DRAFT, type NeedDraft } from '../needs/need-fields';
import { categoryOptions, changedFields, type EffectSources, type ExpenseRow, planEffect, rowDraft, type SharedFields } from './expense-plan';

const node = (id: string, target: 'Family' | 'Beneficiary' | null, children: readonly NeedCategoryNode[] = []): NeedCategoryNode =>
  ({ id, nameAr: id, target, isActive: true, isSelectable: children.length === 0, sortOrder: 0, minAge: null, socialStatusIds: [], children }) as unknown as NeedCategoryNode;
const options = categoryOptions([node('house', 'Family', [node('rent', null), node('power', null)]), node('person', 'Beneficiary', [node('school', null)])]);
const line = (o: Partial<MoneyLine> = {}): MoneyLine => ({ id: 'l', beneficiaryId: null, beneficiaryNameAr: null, typeId: 't', typeAr: 'إيجار', amount: 100, note: 'ملاحظة', isRestricted: false, ...o });
const row = (o: Partial<ExpenseRow> = {}): ExpenseRow => ({ line: line(), own: {}, ownAfter: null, ...o });
const shared: SharedFields = { categoryId: '', accountId: 'a', expenseCategoryId: 'x', priority: 'Normal', afterConvert: 'Keep' };
const usual = new Map([['t', 'rent']]);

describe('rowDraft', () => {
  it('starts as a money need of the expense, with its type\'s usual category', () => {
    expect(rowDraft(row(), shared, usual, options, [])).toMatchObject({ type: 'Finance', amount: 100, description: 'ملاحظة', accountId: 'a', expenseCategoryId: 'x', categoryId: 'rent' });
  });
  it('takes the shared category over the usual one, and its own over both', () => {
    expect(rowDraft(row(), { ...shared, categoryId: 'power' }, usual, options, []).categoryId).toBe('power');
    expect(rowDraft(row({ own: { categoryId: 'rent' } }), { ...shared, categoryId: 'power' }, usual, options, []).categoryId).toBe('rent');
  });
  it('passes over a category its person can not take, or one the user can not see', () => {
    expect(rowDraft(row(), { ...shared, categoryId: 'school' }, usual, options, []).categoryId).toBe('rent');
    expect(rowDraft(row(), shared, new Map([['t', 'hidden']]), options, []).categoryId).toBe('');
  });
  it('keeps only what changed on the expense itself', () => {
    const before = rowDraft(row(), shared, usual, options, []);
    expect(changedFields(before, { ...before, amount: 70 })).toEqual({ amount: 70 });
  });
});

describe('planEffect', () => {
  const account = (id: string, balance: number): AccountLookupItem => ({ id, number: id, nameAr: id, type: 'Cash', fundId: 'f', fundNameAr: 'f', fundKind: 'General', balance });
  const src = (o: Partial<EffectSources> = {}): EffectSources => ({ mayPress: () => true, lendable: () => false, accounts: [account('a', 150)], defaultAccountId: null, defaultWarehouseId: null, stock: [], ...o });
  const pay = (amount: number, accountId = 'a'): NeedDraft => ({ ...EMPTY_NEED_DRAFT, type: 'Finance', amount, accountId });
  const give = (quantity: number, warehouseId = ''): NeedDraft => ({ ...EMPTY_NEED_DRAFT, type: 'Inventory', itemId: 'i', quantity, warehouseId });

  it('pays what the balance covers, in order, and keeps the rest', () => {
    const e = planEffect([pay(100), pay(80), pay(50)], src());
    expect(e.rows.map((r) => r.kept)).toEqual([null, 'الرصيد لا يكفي', null]);
    expect(e.accounts).toEqual([{ id: 'a', nameAr: 'a', before: 150, after: 0 }]);
  });
  it('falls back to the default account, and says when there is none', () => {
    expect(planEffect([pay(10, '')], src({ defaultAccountId: 'a' })).rows[0].kept).toBeNull();
    expect(planEffect([pay(10, '')], src()).rows[0].kept).toBe('لم يُحدَّد حساب');
  });
  it('takes the stock of the chosen warehouse, or the fullest', () => {
    const stock = [{ itemId: 'i', warehouses: [{ warehouseId: 'w1', freeQty: 2, freeUnits: 0 }, { warehouseId: 'w2', freeQty: 5, freeUnits: 1 }] }];
    expect(planEffect([give(4)], src({ stock })).stock).toEqual([{ itemId: 'i', warehouseId: 'w2', before: 5, after: 1 }]);
    expect(planEffect([give(4, 'w1')], src({ stock })).rows[0].kept).toBe('الكمية غير متاحة في هذا المخزن');
    expect(planEffect([give(1), give(1)], src({ stock, lendable: () => true })).rows.map((r) => r.kept)).toEqual([null, 'الكمية غير متاحة في هذا المخزن']);
  });
  it('leaves to others what the user may not execute', () => {
    expect(planEffect([pay(10), give(1)], src({ mayPress: () => false })).rows.map((r) => r.kept)).toEqual(['بانتظار المالية', 'بانتظار المخزن']);
  });
});
