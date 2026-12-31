import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InventoryPermissions } from '@core/permissions/permissions';
import { allowedActions, allowedInforms } from '@data/notifications/notification.model';
import { itemsWorld } from '@features/inventory/items/item.fixture';
import { inventoryNotificationKinds } from './notification-kinds-inventory';

const { Lending, PurchaseOrders, Retirement, StockEntries } = InventoryPermissions;

/** What each kind of the stock opens, and for whom; the windows themselves are in `notifications-window.spec.ts`. */
describe('inventoryNotificationKinds', () => {
  afterEach(() => TestBed.resetTestingModule());

  function kind(number: number, held: readonly string[]) {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), ...itemsWorld().providers(held)] });
    const kind = TestBed.runInInjectionContext(inventoryNotificationKinds)[number];
    return { page: kind.pageLabel, buttons: allowedActions(kind), informs: allowedInforms(kind) };
  }

  it.each([
    [12, 'المستندات', 'استلام', [StockEntries.View, StockEntries.Receive], '/inventory/documents?open=r1&do=receive'],
    [15, 'أوامر الشراء', 'استلام', [PurchaseOrders.View, PurchaseOrders.Manage, StockEntries.Create], '/inventory/documents/new?type=PurchaseReceipt&receiptKind=Purchase&purchaseOrderId=r1'],
    [17, 'التكهين', 'تكهين', [Retirement.Request], '/inventory/lending?tab=retirement&open=r1&do=retire'],
  ])('kind %s, of «%s»: «%s» opens at the action', async (number, page, label, held, address) => {
    const shown = kind(number, held);
    expect([shown.page, shown.buttons.map((b) => b.label)]).toEqual([page, [label]]);
    shown.buttons[0].open('r1', () => undefined);
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe(address));
  });

  it('kind 18, of «الإعارات», only informs: it opens the loan as it is, with no button', async () => {
    const { page, buttons, informs } = kind(18, [Lending.View, Lending.Manage]);
    expect([page, buttons]).toEqual(['الإعارات', []]);
    informs!.open('r1', () => undefined);
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/inventory/lending?open=r1'));
    TestBed.resetTestingModule();
    expect(kind(18, [Lending.Manage]).informs).toBeNull(); // the page would refuse them
  });

  it.each([
    [12, 'who receives for the kitchen only', ['Kitchen.Deliveries.Receive', StockEntries.Receive]],
    [15, 'who may order but write no receipt', [PurchaseOrders.View, PurchaseOrders.Manage]],
    [15, 'who may not read the order that the receipt is filled from', [PurchaseOrders.Manage, StockEntries.Create]],
    [17, 'who may only read loans', [Lending.View]],
  ])('kind %s: %s has no button', (number, _, held) => {
    expect(kind(number, held).buttons).toEqual([]);
  });
});
