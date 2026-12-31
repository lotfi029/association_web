import { describe, expect, it } from 'vitest';
import { IA_GROUPS } from './ia';
import { waitingLabel, waitingPlaces, waitingTotal, waitingUnknown, waitingWork } from './waiting-work';

const everything = () => true;
const holder = (...permissions: string[]) => (p: string) => permissions.includes(p);
const counts = (values: Record<string, number>) => (key: string) => values[key] ?? null;
const lines = (rows: ReturnType<typeof waitingWork>) => rows.map((r) => `${r.group.id}/${r.page.id}/${r.tab.id} ${r.key} ${r.count}`);

describe('waitingWork: what waits for one person, each piece once', () => {
  it('a count that two pages show belongs to the first of them in the menu', () => {
    expect(lines(waitingWork(everything, counts({ openPo: 4 })))).toEqual(['inv/invpo/purchase-orders openPo 4']);
  });

  it('it belongs to the second page for a person who may not open the first', () => {
    expect(lines(waitingWork(holder('Kitchen.Store.View'), counts({ openPo: 4 })))).toEqual(['kit/ksupply/purchase-orders openPo 4']);
  });

  it('draft documents leave out the draft adjustments, which have their own line', () => {
    const rows = waitingWork(everything, counts({ dDoc: 5, dSa: 2, trDoc: 1 }));
    expect(lines(rows)).toEqual(['inv/docs/all dDoc 3', 'inv/docs/st trDoc 1', 'inv/docs/sa dSa 2']);
    expect(waitingTotal(rows)).toBe(6);
  });

  it('only draft adjustments wait: one line, and never a count below zero while the two reads differ', () => {
    expect(lines(waitingWork(everything, counts({ dDoc: 2, dSa: 2 })))).toEqual(['inv/docs/sa dSa 2']);
    expect(lines(waitingWork(everything, counts({ dDoc: 1, dSa: 2 })))).toEqual(['inv/docs/sa dSa 2']);
  });

  it('draft documents stay whole for a person who has no line for the adjustments', () => {
    expect(lines(waitingWork(holder('Inventory.StockEntries.View'), counts({ dDoc: 5, dSa: 2 })))).toEqual(['inv/docs/all dDoc 5']);
  });

  it('has no row for a zero, a count that is not in, or a page the person may not open', () => {
    expect(waitingWork(everything, counts({ fRev: 0 }))).toEqual([]);
    expect(waitingWork(holder('Kitchen.Production.View'), counts({ fRev: 3 }))).toEqual([]);
    expect(waitingTotal([])).toBe(0);
  });

  it('follows the order of the menu', () => {
    const rows = waitingWork(everything, counts({ lnLate: 1, readyLn: 1, needsNow: 1, trDoc: 1, fRev: 1 }));
    expect(rows.map((r) => r.key)).toEqual(['trDoc', 'needsNow', 'readyLn', 'fRev', 'lnLate']);
  });

  it('#88: the kitchen\'s counts are on the pages that hold the work', () => {
    const kitchen = holder('Kitchen.Production.View', 'Kitchen.Stock.View', 'Kitchen.Store.View', 'Kitchen.MealDistributions.View', 'Kitchen.Deliveries.View');
    expect(lines(waitingWork(kitchen, counts({ readyLn: 1, openPo: 2, pendTrf: 3, expMeals: 4, draftKmd: 5 })))).toEqual([
      'kit/kprod/lines readyLn 1',
      'kit/ksupply/purchase-orders openPo 2',
      'kit/ksupply/material-requests pendTrf 3',
      'kit/kmeals/batches expMeals 4',
      'kit/kmeals/distributions draftKmd 5',
    ]);
  });

  it('#88: a page that is not in the person\'s menu has no count, so «الرئيسية» never says more than the menu', () => {
    expect(waitingPlaces(holder('Kitchen.Deliveries.View'))).toEqual([]);
    expect(waitingWork(holder('Kitchen.Deliveries.View'), counts({ pendTrf: 3 }))).toEqual([]);
  });

  it('names every count the person has a place for, whatever it says', () => {
    const places = (has: (p: string) => boolean) => waitingPlaces(has).map((p) => `${p.group.id} ${p.key}`);
    expect(places(holder('Inventory.PurchaseOrders.View', 'Kitchen.Store.View'))).toEqual(['inv openPo']);
    expect(places(holder('Kitchen.Store.View'))).toEqual(['kit openPo']);
    expect(places(holder('HR.Employees.View'))).toEqual([]);
  });

  it('says which counts are not in: still loading, or failed, and only those the person has a place for', () => {
    const service = (loading: readonly string[], failed: readonly string[]) => ({
      pending: (key: string) => loading.includes(key) || failed.includes(key),
      failed: (key: string) => failed.includes(key),
    });
    const unknown = (has: (p: string) => boolean, loading: readonly string[], failed: readonly string[]) => {
      const state = waitingUnknown(has, service(loading, failed));
      return [state.loading, state.failed.map((p) => p.key)];
    };
    expect(unknown(everything, [], [])).toEqual([false, []]);
    expect(unknown(everything, ['fRev'], [])).toEqual([true, []]);
    expect(unknown(everything, [], ['fRev'])).toEqual([false, ['fRev']]);
    expect(unknown(everything, ['fRev'], ['dDoc'])).toEqual([true, ['dDoc']]);
    expect(unknown(holder('Kitchen.Production.View'), ['fRev'], ['dDoc'])).toEqual([false, []]);
  });

  it('every count of the navigation table says in words what waits', () => {
    const keys = IA_GROUPS.flatMap((g) => g.pages.flatMap((p) => p.tabs.flatMap((t) => t.badgeKeys ?? [])));
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((key) => !waitingLabel(key))).toEqual([]);
  });
});
