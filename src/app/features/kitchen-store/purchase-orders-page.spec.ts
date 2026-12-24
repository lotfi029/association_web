import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { PurchaseOrderDrawer } from './drawers/purchase-order-drawer';
import { PurchaseOrdersPage } from './purchase-orders-page';

@Component({ selector: 'app-purchase-order-drawer', template: '@if (open()) { <p data-testid="po-window">{{ storeOptions().length }}</p> }' })
class DrawerStub {
  readonly open = input(false);
  readonly poId = input<string | null>(null);
  readonly side = input<string>('');
  readonly storeOptions = input<readonly unknown[]>([]);
  readonly closed = output<void>();
  readonly changed = output<void>();
  readonly created = output<string>();
}

const MAIN = { id: 'w1', nameAr: 'المخزن الرئيسي', isActive: true, isKitchenStore: false };

describe('PurchaseOrdersPage: `?new=1`', () => {
  let held: string[];
  let operable: boolean;
  const loaded = signal(false);

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    held = ['Inventory.PurchaseOrders.View', 'Inventory.PurchaseOrders.Manage'];
    operable = true;
    loaded.set(false);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'orders', component: PurchaseOrdersPage, data: { context: 'inventory' } }]),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (list: string[]) => list.some((p) => held.includes(p)) } },
        { provide: ReferenceStore, useValue: {} },
        {
          provide: ScopeStore,
          useValue: { warehouseScope: () => ({ warehouses: loaded() ? [MAIN] : [] }), warehouseScopeLoaded: loaded, warehouseScopeError: signal(false), canOperateWarehouse: () => operable },
        },
      ],
    });
    TestBed.overrideComponent(PurchaseOrdersPage, { remove: { imports: [PurchaseOrderDrawer] }, add: { imports: [DrawerStub] } });
  });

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
    expect(TestBed.inject(Router).url).toBe('/orders');
  });

  it('opens nothing for who may write to no warehouse', async () => {
    operable = false;
    const page = await open();
    await page.load();
    expect(page.window()).toBeNull();
  });
});
