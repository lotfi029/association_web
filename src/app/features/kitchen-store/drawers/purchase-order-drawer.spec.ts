import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { GETS_A_PDF, onDevice, PRINTS_ITSELF } from '@util/apple-device.fixture';
import { fileToSave } from '@util/file-to-save';
import { button, openOrderWindow, order as sentOrder } from './order-window.fixture';
import { PurchaseOrderDrawer } from './purchase-order-drawer';

const ID = '0193a000-0000-7000-8000-000000000042';
const MANAGE = 'Kitchen.Purchases.Manage';
const RECEIVE = 'Kitchen.Purchases.Receive';
const SUBMIT = 'Kitchen.MaterialRequests.Submit';

const order = (over: Record<string, unknown>) => ({
  id: ID, number: 'PO_000042', warehouseId: 'w-kitchen', warehouseNameAr: 'مخزن المطبخ', fundId: null, supplierId: null,
  supplierNameAr: null, source: 'Manual', status: 'Draft', notes: null, cancelReason: null, createdAtUtc: '2026-12-24T08:00:00Z',
  sentAtUtc: null, toKitchen: true, kitchenLineId: null, kitchenLineNumber: null, requestedDeliveryDate: null, sentByEmployeeId: null,
  kitchenRaised: false, needs: null,
  lines: [{ id: 'l1', productId: 'p1', productNameAr: 'أرز', quantity: 5, receivedQuantity: 0, notes: null, estimatedUnitCost: null, uomId: null, conversionFactor: null }],
  ...over,
});

/** The window as the home and the order's own page open it: `side`, `poId` and `open` only, no `storeOptions`. */
describe('PurchaseOrderDrawer opened outside the «أوامر الشراء» tab', () => {
  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  async function shown(held: readonly string[], over: Record<string, unknown>, side = 'kitchen'): Promise<string[]> {
    const names = signal(new Map());
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
        { provide: ReferenceStore, useValue: { warehouses: names, suppliers: names, units: names, items: names, activeItems: names, searchSuppliers: () => Promise.resolve([]), resolveSuppliers: () => undefined } },
        { provide: ScopeStore, useValue: { canOperateWarehouse: () => true } },
      ],
    });
    const fixture = TestBed.createComponent(PurchaseOrderDrawer);
    fixture.componentRef.setInput('side', side);
    fixture.componentRef.setInput('poId', ID);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne(`/api/inventory/purchase-orders/${ID}`).flush(order(over));
    await fixture.whenStable();
    fixture.detectChanges();
    return ['po-finance-approve', 'po-kitchen-receive', 'po-receive'].filter((id) => document.querySelector(`[data-testid="${id}"]`));
  }

  it('the kitchen manager starts a Draft for a kitchen warehouse', async () => {
    expect(await shown([MANAGE, RECEIVE], {})).toEqual(['po-finance-approve']);
  });

  it('nobody in the kitchen starts a manual Draft for another warehouse', async () => {
    expect(await shown([MANAGE, RECEIVE, SUBMIT], { toKitchen: false })).toEqual([]);
  });

  it('the cook starts a Draft the kitchen raised, and no other', async () => {
    expect(await shown([SUBMIT, RECEIVE], { kitchenRaised: true, source: 'KitchenLine' })).toEqual(['po-finance-approve']);
    TestBed.resetTestingModule();
    expect(await shown([SUBMIT, RECEIVE], {})).toEqual([]);
  });

  it('the cook receives an order in progress for a kitchen warehouse', async () => {
    expect(await shown([RECEIVE], { status: 'InProgress' })).toEqual(['po-kitchen-receive']);
    TestBed.resetTestingModule();
    expect(await shown([RECEIVE], { status: 'PartiallyReceived' })).toEqual(['po-kitchen-receive']);
  });

  it('without the permission, or once received, there is no «استلام في المطبخ»', async () => {
    expect(await shown([SUBMIT], { status: 'InProgress' })).toEqual([]);
    TestBed.resetTestingModule();
    expect(await shown([RECEIVE], { status: 'Received' })).toEqual([]);
  });

  describe('«طباعة التقرير»', () => {
    const EXPORT = { method: 'POST', url: '/api/inventory/purchase-orders/export' };
    let restore: () => void;
    let printed: number;
    beforeEach(() => {
      printed = 0;
      vi.stubGlobal('print', () => printed++);
    });
    afterEach(() => {
      restore();
      vi.unstubAllGlobals();
      fileToSave.set(null);
    });
    const open = () => openOrderWindow({ side: 'kitchen', held: [MANAGE], order: sentOrder() });

    it.each(GETS_A_PDF)('%s, from the home screen %s: the server makes the PDF once, and it waits for the share sheet', async (device, fromHomeScreen) => {
      ({ restore } = onDevice(device, { fromHomeScreen }));
      const { http, settle } = await open();
      button('طباعة التقرير')!.click();
      await settle();
      button('طباعة التقرير')!.click();
      await settle();
      const asked = http.expectOne(EXPORT);
      expect(asked.request.body).toEqual({ ids: [ID], format: 'pdf' });
      asked.flush(new Blob(['%PDF'], { type: 'application/pdf' }));
      await settle();
      expect([fileToSave()?.use, fileToSave()?.file.type, printed]).toEqual(['print', 'application/pdf', 0]);
    });

    it.each(PRINTS_ITSELF)('%s, from the home screen %s: the browser prints, as before', async (device, fromHomeScreen) => {
      ({ restore } = onDevice(device, { fromHomeScreen }));
      const { http, settle } = await open();
      button('طباعة التقرير')!.click();
      await settle();
      http.expectNone(EXPORT);
      expect([printed, fileToSave()]).toEqual([1, null]);
    });
  });

  it('the paper has no column of buttons', async () => {
    await shown([MANAGE], {});
    const titles = () => [...document.querySelectorAll('.ams-print thead th')].map((th) => th.textContent!.trim());
    expect(titles()).toContain('الإجراء');
    window.dispatchEvent(new Event('beforeprint'));
    expect(titles()).toEqual(['الصنف', 'الوحدة', 'المطلوب', 'المستلم', 'المتبقي']);
    window.dispatchEvent(new Event('afterprint'));
    TestBed.inject(ApplicationRef).tick();
    expect(titles()).toContain('الإجراء');
  });
});
