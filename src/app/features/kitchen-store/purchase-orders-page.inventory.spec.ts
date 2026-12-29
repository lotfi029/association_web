import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { ScopeStore } from '@data/reference/scope.store';
import { ORDER_ID, ORDER_URL, orderProviders } from './drawers/order-window.fixture';
import { PurchaseOrdersPage } from './purchase-orders-page';

const row = {
  id: ORDER_ID, number: 'PO_000042', warehouseId: 'w1', warehouseNameAr: 'المخزن الرئيسي', fundId: null, supplierId: null, supplierNameAr: null,
  source: 'Manual', status: 'Draft', lineCount: 1, orderedQuantity: 5, receivedQuantity: 0, createdAtUtc: '2026-12-24T08:00:00Z', toKitchen: false,
};

/** association_docs#97: the kitchen has its own list now; the inventory's list is the one from before. */
describe('PurchaseOrdersPage on the inventory side stays as it was', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** The page at `address`, behind the shell's stores. */
  async function open(address: string) {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const warehouses = [{ id: 'w1', nameAr: 'المخزن الرئيسي', isActive: true, isKitchenStore: false }];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'orders', component: PurchaseOrdersPage, data: { context: 'inventory' } }]),
        ...orderProviders(['Inventory.PurchaseOrders.View', 'Inventory.PurchaseOrders.Manage']),
        {
          provide: ScopeStore,
          useValue: { warehouseScope: () => ({ warehouses }), warehouseScopeLoaded: signal(true), warehouseScopeError: signal(false), warehouseScopeSettled: () => true, ensureWarehouseScopeLoaded: () => undefined, canOperateWarehouse: () => true },
        },
      ],
    });
    const harness = await RouterTestingHarness.create(address);
    const el = harness.routeNativeElement!;
    const http = TestBed.inject(HttpTestingController);
    const settle = async (): Promise<void> => {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      harness.detectChanges();
    };
    return { el, http, settle };
  }

  it('opened from an item it lists the orders of that item, and all of them again at one press', async () => {
    const { el, http, settle } = await open('/orders?itemId=i1');
    http.expectOne('/api/inventory/purchase-orders?kind=All&itemId=i1').flush([row]);
    await settle();
    const chip = el.querySelector('[data-testid="orders-item-chip"]')!;
    expect(chip.textContent).toContain('الصنف:');
    chip.querySelector('button')!.click();
    await settle();
    http.expectOne('/api/inventory/purchase-orders?kind=All').flush([row]);
    await settle();
    expect(el.querySelector('[data-testid="orders-item-chip"]')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/orders');
  });

  it('lists every order in eight columns, narrows by one status and opens a row in the window', async () => {
    const { el, http, settle } = await open('/orders');
    http.expectOne('/api/inventory/purchase-orders?kind=All').flush([row]);
    await settle();
    expect([...el.querySelectorAll('thead th')].map((h) => h.textContent!.trim())).toEqual(['الرقم', 'المخزن', 'للمطبخ', 'المورد', 'المصدر', 'المستلم / المطلوب', 'التاريخ', 'الحالة']);
    expect(el.querySelector('[data-row-id]')!.textContent).toContain('لم يُحدد');
    expect([...el.querySelectorAll('button')].some((b) => b.textContent!.trim() === 'أمر شراء جديد')).toBe(true);

    const status = el.querySelector('select')!;
    expect([...status.options].map((o) => o.value)).toEqual(['', 'Draft', 'InProgress', 'PartiallyReceived', 'Received', 'ClosedShort', 'Cancelled']);
    status.value = 'Draft';
    status.dispatchEvent(new Event('change'));
    await settle();
    http.expectOne('/api/inventory/purchase-orders?kind=All&status=Draft').flush([row]);
    await settle();

    el.querySelector<HTMLElement>('[data-row-id]')!.click();
    await settle();
    http.expectOne(ORDER_URL);
  });
});
