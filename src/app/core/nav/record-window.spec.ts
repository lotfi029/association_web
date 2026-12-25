import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { RECORD_WINDOW, RecordRef, injectRecordOpener } from './record-window';

describe('injectRecordOpener', () => {
  const setup = (has: (p: string) => boolean) => {
    const opened: unknown[] = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: PermissionService, useValue: { has } },
        { provide: RECORD_WINDOW, useValue: { open: (ref: RecordRef, changed: () => void) => opened.push([ref, changed]) } },
      ],
    });
    return { opener: TestBed.runInInjectionContext(injectRecordOpener), opened };
  };
  const changed = () => undefined;

  it('opens a record its own list would open for the same caller', () => {
    const { opener, opened } = setup((p) => p === 'Finance.Transactions.View');
    const ref: RecordRef = { kind: 'transaction', id: 't1' };
    opener(ref, changed)!();
    expect(opened).toEqual([[ref, changed]]);
  });

  it('gives nothing for a caller who may not see the record, or a row that names none', () => {
    const { opener } = setup((p) => p === 'Inventory.StockCounts.View');
    expect(opener({ kind: 'transaction', id: 't1' }, changed)).toBeUndefined();
    expect(opener({ kind: 'document', id: 'd1', tab: 'pr' }, changed)).toBeUndefined();
    expect(opener({ kind: 'document', id: 'd1', tab: 'sa' }, changed)).toBeDefined();
    expect(opener(null, changed)).toBeUndefined();
  });

  it('a kitchen order opens for who may read it, not for everyone its tab lists it to; a batch, a meal and an item as their pages do', () => {
    const opens = (kind: 'kitchenPurchaseOrder' | 'mealBatch' | 'meal' | 'item', permission: string) => {
      TestBed.resetTestingModule();
      return !!setup((p) => p === permission).opener({ kind, id: 'x' }, changed);
    };
    for (const p of ['Inventory.PurchaseOrders.View', 'Kitchen.Purchases.Receive', 'Kitchen.Purchases.Manage', 'Kitchen.MaterialRequests.Submit']) expect(opens('kitchenPurchaseOrder', p), p).toBe(true);
    expect(opens('kitchenPurchaseOrder', 'Kitchen.Store.View')).toBe(false);
    expect([opens('mealBatch', 'Kitchen.Stock.View'), opens('meal', 'Kitchen.Meals.View'), opens('item', 'Inventory.Products.View')]).toEqual([true, true, true]);
    expect([opens('mealBatch', 'Kitchen.Dashboard.View'), opens('meal', 'Kitchen.Dashboard.View'), opens('item', 'Kitchen.Dashboard.View')]).toEqual([false, false, false]);
  });

  it('every kind names a list that exists', () => {
    const { opener } = setup(() => true);
    for (const kind of ['transaction', 'account', 'fund', 'partyAccount', 'supplier', 'warehouse', 'kitchenLine', 'kitchenPurchaseOrder', 'mealBatch', 'meal', 'item'] as const) {
      expect(opener({ kind, id: 'x' }, changed), kind).toBeDefined();
    }
    for (const tab of ['ob', 'pr', 'si', 'st', 'sa']) expect(opener({ kind: 'document', id: 'x', tab }, changed), tab).toBeDefined();
  });
});
