import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { NewKitchenOrder } from './drawers/new-kitchen-order';
import { PurchaseOrderDrawer } from './drawers/purchase-order-drawer';
import { PurchaseOrdersPage } from './purchase-orders-page';

@Component({ selector: 'app-purchase-order-drawer', template: '' })
class DrawerStub {
  readonly open = input(false);
  readonly poId = input<string | null>(null);
  readonly side = input<string>('');
  readonly notice = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();
}

@Component({ selector: 'app-new-kitchen-order', template: '@if (open()) { <p data-testid="po-window">{{ stores().length }}</p> }' })
class NewOrderStub {
  readonly open = input(false);
  readonly side = input<string>('');
  readonly stores = input<readonly unknown[]>([]);
  readonly closed = output<void>();
  readonly created = output<unknown>();
  readonly unsure = output<void>();
}

const MAIN = { id: 'w1', nameAr: 'المخزن الرئيسي', isActive: true, isKitchenStore: false };

describe('PurchaseOrdersPage: `?new=1`', () => {
  let held: string[];
  let operable: boolean;
  const loaded = signal(false);
  const failed = signal(false);
  let loads: number;
  const said = (): string[] => TestBed.inject(ToastBus).messages().map((m) => m.text);

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    held = ['Inventory.PurchaseOrders.View', 'Inventory.PurchaseOrders.Manage'];
    operable = true;
    loaded.set(false);
    failed.set(false);
    loads = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'orders', component: PurchaseOrdersPage, data: { context: 'inventory' } }]),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (list: string[]) => list.some((p) => held.includes(p)) } },
        { provide: ReferenceStore, useValue: { suppliers: () => new Map(), items: () => new Map(), searchSuppliers: () => Promise.resolve([]) } },
        {
          provide: ScopeStore,
          useValue: { warehouseScope: () => ({ warehouses: loaded() ? [MAIN] : [] }), warehouseScopeLoaded: loaded, warehouseScopeError: failed, warehouseScopeSettled: () => loaded() || failed(), ensureWarehouseScopeLoaded: () => loads++, canOperateWarehouse: () => operable },
        },
      ],
    });
    TestBed.overrideComponent(PurchaseOrdersPage, { remove: { imports: [PurchaseOrderDrawer, NewKitchenOrder] }, add: { imports: [DrawerStub, NewOrderStub] } });
  });

  afterEach(() => vi.useRealTimers());

  async function open(): Promise<{ window: () => Element | null; load: () => Promise<void> }> {
    const harness = await RouterTestingHarness.create('/orders?new=1');
    const settle = async (): Promise<void> => {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      harness.detectChanges();
    };
    await settle();
    return {
      window: () => harness.routeNativeElement!.querySelector('[data-testid="po-window"]'),
      load: async () => {
        loaded.set(true);
        await settle();
      },
    };
  }

  it('waits for the warehouses, opens the create window once and leaves the address', async () => {
    const page = await open();
    expect(page.window()).toBeNull();
    await page.load();
    expect(page.window()?.textContent).toBe('1');
    expect(TestBed.inject(Router).url).toBe('/orders');
  });

  it('opens nothing for who may only read the orders', async () => {
    held = ['Inventory.PurchaseOrders.View'];
    const page = await open();
    await page.load();
    expect(page.window()).toBeNull();
    expect(said()).toEqual([]);
    expect(TestBed.inject(Router).url).toBe('/orders');
  });

  it('says why it opens nothing for who may write to no warehouse', async () => {
    operable = false;
    const page = await open();
    expect(said()).toEqual([]);
    await page.load();
    expect(page.window()).toBeNull();
    expect(said()).toEqual(['لا يوجد مخزن مسند إليك — اطلب من مدير المخزون إسنادك إلى مخزن.']);
  });

  it('says that the warehouses did not load', async () => {
    const page = await open();
    failed.set(true);
    TestBed.tick();
    expect(page.window()).toBeNull();
    expect(said()).toEqual(['تعذّر تحميل المخازن، فلم يُفتح أمر الشراء.']);
  });

  it('starts the load itself, and still opens when it takes longer than the time limit', async () => {
    vi.useFakeTimers();
    const harness = await RouterTestingHarness.create('/orders?new=1');
    harness.detectChanges();
    expect(loads).toBe(1);
    await vi.advanceTimersByTimeAsync(6000);
    loaded.set(true);
    harness.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    harness.detectChanges();
    expect(harness.routeNativeElement!.querySelector('[data-testid="po-window"]')).not.toBeNull();
    expect(said()).toEqual([]);
  });
});
