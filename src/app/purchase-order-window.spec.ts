import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { NEVER, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PurchaseOrderWindow } from '@core/kitchen/purchase-order-window';
import { PermissionService } from '@core/permissions/permission.service';
import { ScopeStore } from '@data/reference/scope.store';
// The window's own chunk, loaded with this file: a test then times no download, only the window.
import '@features/kitchen-store/drawers/purchase-order-drawer';
import { purchaseOrderWindow } from './purchase-order-window';

@Component({ template: '' })
class Blank {}

/** The real purchase-order window over the app root; only the wire is faked. */
describe('purchaseOrderWindow', () => {
  let windows: PurchaseOrderWindow;

  beforeEach(async () => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const order = { id: 'po1', number: 'PO_000007', warehouseId: 'w1', warehouseNameAr: 'المخزن الرئيسي', source: 'Manual', status: 'Draft', createdAtUtc: '2026-12-24T08:00:00Z', lines: [{ id: 'l1', productId: 'p1', productNameAr: 'أرز', quantity: 5, receivedQuantity: 0, notes: null, estimatedUnitCost: null, uomId: null, conversionFactor: null }], toKitchen: false };
    const handle = (req: HttpRequest<unknown>) => {
      if (req.url === '/api/inventory/purchase-orders/po1') return of(new HttpResponse({ body: order }));
      if (req.url === '/api/inventory/warehouses/mine') return of(new HttpResponse({ body: { hasAll: true, canOperateAll: true, warehouses: [] } }));
      return NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => null } },
      ],
    });
    TestBed.inject(ScopeStore).ensureWarehouseScopeLoaded();
    windows = TestBed.runInInjectionContext(purchaseOrderWindow);
  });
  afterEach(() => TestBed.resetTestingModule());

  const dialogs = () => [...document.body.querySelectorAll<HTMLElement>('[role="dialog"]')];
  /** The window with its order read, and whether that draft can be worked on in it. */
  const manageable = async () => {
    await vi.waitFor(() => expect(dialogs()[0]?.textContent).toContain('PO_000007'), { timeout: 10000 });
    return [...dialogs()[0].querySelectorAll('button')].some((b) => b.textContent!.includes('بدء التنفيذ'));
  };

  it('opens on the inventory side, where a draft of a main warehouse can be completed', async () => {
    windows.open('po1', { side: 'inventory' });
    expect(await manageable()).toBe(true);
  });

  it('opens on the kitchen side for the stores it is given; with none the order is read only, as before', async () => {
    windows.open('po1', { side: 'kitchen', stores: [{ id: 'w1', nameAr: 'المخزن الرئيسي' }] });
    expect(await manageable()).toBe(true);
    dialogs()[0].querySelector<HTMLElement>('[data-testid="drawer-close"]')!.click();
    await vi.waitFor(() => expect(dialogs()).toEqual([]));
    windows.open('po1');
    expect(await manageable()).toBe(false);
  });

  it('#88: from the kitchen its own confirmations open at the side too; the inventory\'s stay centred', async () => {
    const ask = async (label: string) => {
      expect(await manageable()).toBe(true);
      [...dialogs()[0].querySelectorAll('button')].find((b) => b.textContent!.trim() === label)!.click();
      await vi.waitFor(() => expect(dialogs()).toHaveLength(2));
      return !!document.body.querySelector('.ams-dialog');
    };
    windows.open('po1', { side: 'inventory' });
    expect(await ask('بدء التنفيذ')).toBe(true);
    // #97: the kitchen starts an order in one click, so the window it asks in is the one for a reason.
    windows.open('po1', { stores: [{ id: 'w1', nameAr: 'المخزن الرئيسي' }] });
    expect(await ask('إلغاء الأمر')).toBe(false);
    expect(document.body.querySelector('.ams-reason-dialog')).toBeNull();
  });

  it('closes with its button and says so, and goes when the page is left', async () => {
    const closed = vi.fn();
    windows.open('po1', { closed });
    await manageable();
    dialogs()[0].querySelector<HTMLElement>('[data-testid="drawer-close"]')!.click();
    await vi.waitFor(() => expect(dialogs()).toEqual([]));
    expect(closed).toHaveBeenCalledTimes(1);
    windows.open('po1');
    await manageable();
    await TestBed.inject(Router).navigateByUrl('/elsewhere');
    expect(dialogs()).toEqual([]);
  });
});
