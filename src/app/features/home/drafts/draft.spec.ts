import { describe, expect, it } from 'vitest';
import type { EntryItem } from '@data/finance/models/entry.model';
import type { LoanListItem } from '@data/finance/models/loan.model';
import type { DocumentSummary } from '@data/inventory/models/document.model';
import type { LendingSummary } from '@data/inventory/models/lending.model';
import type { PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import type { MealDistributionSummary, ProductionLineSummary } from '@data/kitchen/models/kv2.model';
import { distributionDraft, documentDraft, entryDraft, lendingDraft, lineDraft, loanDraft, newestFirst, purchaseOrderDraft } from './draft';

const TODAY = '2026-12-24';
const doc = (id: string, createdAtUtc: string) => documentDraft({ id, number: id, createdAtUtc } as DocumentSummary);
const line = (id: string, plannedDate: string) => lineDraft({ id, number: id, plannedDate } as ProductionLineSummary);
const entry = (id: string, date: string) => entryDraft({ id, number: id, date } as EntryItem);

describe('newestFirst', () => {
  it("orders a date still to come as today's, after what was created today", () => {
    const nextWeek = line('next-week', '2026-12-31');
    const drafts = [
      nextWeek,
      entry('tomorrow', '2026-12-25'),
      doc('yesterday', '2026-12-23T09:00:00Z'),
      doc('morning', '2026-12-24T06:00:00Z'),
      doc('noon', '2026-12-24T10:00:00Z'),
      entry('last-week', '2026-12-17'),
    ];
    const ids = drafts.sort(newestFirst(TODAY)).map((d) => d.id);
    expect(ids.slice(0, 2)).toEqual(['noon', 'morning']);
    expect([...ids.slice(2, 4)].sort()).toEqual(['next-week', 'tomorrow']);
    expect(ids.slice(4)).toEqual(['yesterday', 'last-week']);
    // The row still shows its own date.
    expect(nextWeek.day).toBe('2026-12-31');
  });
});

describe('where a purchase order is finished, for who may view the inventory\'s orders', () => {
  const VIEW = 'Inventory.PurchaseOrders.View';
  const INVENTORY = 'Inventory.PurchaseOrders.Manage';
  const MANAGE = 'Kitchen.Purchases.Manage';
  const SUBMIT = 'Kitchen.MaterialRequests.Submit';
  const RECEIVE = 'Kitchen.Purchases.Receive';
  const byHand: Partial<PurchaseOrderSummary> = { source: 'Manual', toKitchen: false };
  const forKitchen: Partial<PurchaseOrderSummary> = { source: 'Manual', toKitchen: true };
  const raised: Partial<PurchaseOrderSummary> = { source: 'KitchenLine', toKitchen: false };
  const page = (held: readonly string[], over: Partial<PurchaseOrderSummary>) =>
    purchaseOrderDraft({ id: 'o1', status: 'Draft', lineCount: 1, createdAtUtc: '2026-12-20T09:00:00Z', ...over } as PurchaseOrderSummary, (p) => [VIEW, ...held].includes(p)).path;

  it.each([
    ['who manages the kitchen\'s orders, one for the kitchen', [MANAGE], forKitchen],
    ['the same, before anything is on it', [MANAGE], { ...forKitchen, lineCount: 0 }],
    ['who starts what the kitchen raised, one it raised', [SUBMIT], raised],
  ])('on the kitchen\'s page: %s', (_, held, over) => {
    expect(page(held, over)).toBe('/kitchen/supply/purchase-orders/o1');
  });

  it.each([
    ['an order that is not the kitchen\'s', [MANAGE, SUBMIT], byHand],
    ['who manages the inventory\'s orders too, one for the kitchen', [INVENTORY, MANAGE], forKitchen],
    ['who manages the inventory\'s orders too, one the kitchen raised', [INVENTORY, SUBMIT], raised],
    // The kitchen's page would be read only as well.
    ['one the kitchen raised for a main warehouse, for who manages those delivered to it', [MANAGE], raised],
    ['one typed by hand for the kitchen, for who starts only what it raised', [SUBMIT], forKitchen],
    ['who only receives: there is nothing to receive in a draft', [RECEIVE], forKitchen],
  ])('on the inventory\'s page: %s', (_, held, over) => {
    expect(page(held, over)).toBe('/inventory/purchase-orders/o1');
  });
});

describe('a loan, a meal distribution and a lending', () => {
  const at = '2026-12-22T22:30:00Z';
  const drafts = (createdAtUtc?: string | null) => [
    loanDraft({ id: 'loan', registrationDate: '2026-12-01', createdAtUtc } as LoanListItem),
    distributionDraft({ id: 'distribution', plannedDate: '2026-12-02', createdAtUtc } as MealDistributionSummary),
    lendingDraft({ id: 'lending', lentOn: '2026-12-03', createdAtUtc } as LendingSummary),
  ];

  it('stands at the time it was created, on its Cairo day', () => {
    expect(drafts(at).map((d) => [d.day, d.at])).toEqual(Array.from({ length: 3 }, () => ['2026-12-23', Date.parse(at)]));
  });

  it('keeps its own date when the row does not say when it was created', () => {
    for (const none of [null, undefined]) expect(drafts(none).map((d) => [d.day, d.at])).toEqual([['2026-12-01', 0], ['2026-12-02', 0], ['2026-12-03', 0]]);
  });
});
