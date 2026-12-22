import { describe, expect, it } from 'vitest';
import type { NeedDto, NeedPressDocument, NeedPressPlan } from '@data/beneficiaries/models/need.model';
import { curedBy, mayAttach, planKey, pressGroups, takeFile } from './need-press-plan';

const need = (o: Partial<NeedDto>): NeedDto => ({ id: 'n', kind: 'Issue', status: 'Draft', tags: [], missing: [], ...o }) as NeedDto;
const all = (): boolean => true;
const issue = (warehouseId: string, ...needIds: string[]): NeedPressPlan => ({
  docType: 'StockIssue', finishes: false, requiredFile: 'DistributionProof', warehouseId, lines: needIds.map((needId) => ({ needId, qty: 1, before: 2, after: 1 })),
});

describe('the confirmation of a press', () => {
  it('asks each route for its own needs and names the reason of the ones left out', () => {
    const rows = [need({ id: 'a' }), need({ id: 'b', kind: 'Finance' }), need({ id: 'c', kind: 'Lending' })];
    expect([...pressGroups('execute', rows, all).groups]).toEqual([['issue', ['a']], ['spend', ['b']], ['lend', ['c']]]);
    const store = pressGroups('execute', rows, (p) => p !== 'Finance.Transactions.Create');
    expect(store.groups.has('spend')).toBe(false);
    expect(Object.keys(store.skipped)).toEqual(['b']);
    expect(Object.keys(pressGroups('buy', rows, all).skipped)).toEqual(['b']);
  });

  it('offers a picker only where it can cure the refusal', () => {
    const bare = need({ kind: 'Finance', missing: ['الحساب'] });
    expect(curedBy(bare, { code: 'Need.Incomplete' }, true)).toBe('account');
    expect(curedBy(bare, { code: 'Need.Incomplete' }, false)).toBeNull();
    expect(curedBy(need({ kind: 'Finance', missing: ['الحساب', 'بند المصروف'] }), { code: 'Need.Incomplete' }, true)).toBeNull();
    expect(curedBy(need({ kind: 'Finance' }), { code: 'Finance.InsufficientBalance' }, true)).toBe('account');
    expect(curedBy(need({ kind: 'Finance' }), { code: 'Need.HasLiveDocument' }, true)).toBeNull();
    expect(curedBy(need({ missing: ['المخزن'] }), { code: 'Need.Incomplete' }, false)).toBe('warehouse');
    expect(curedBy(need({}), { code: 'Need.NotAvailable' }, true)).toBeNull();
  });

  it('gives each made document its own file, once, a split need in the plan order', () => {
    const plans = [issue('w1', 'a'), issue('w2', 'a'), issue('w1', 'b')];
    const [f1, f2] = [new File([], '1.pdf'), new File([], '2.pdf')];
    const files = new Map([[planKey(plans[0]), f1], [planKey(plans[1]), f2]]);
    const doc = (id: string, ...needIds: string[]): NeedPressDocument => ({ docType: 'StockIssue', id, number: id, status: 'Draft', needIds });
    expect(takeFile(doc('1', 'b'), plans, files)).toBeNull();
    expect(takeFile(doc('2', 'a'), plans, files)).toBe(f1);
    expect(takeFile(doc('3', 'a'), plans, files)).toBe(f2);
    expect(takeFile(doc('4', 'a'), plans, files)).toBeNull();
  });

  it('asks for a file only of someone who can finish the document with it', () => {
    expect(mayAttach(issue('w', 'a'), all)).toBe(true);
    expect(mayAttach(issue('w', 'a'), (p) => p !== 'Inventory.StockEntries.View')).toBe(false);
    expect(mayAttach({ ...issue('w', 'a'), requiredFile: null }, all)).toBe(false);
  });
});
