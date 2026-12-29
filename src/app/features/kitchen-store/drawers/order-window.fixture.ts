import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AMS_WINDOW_PLACEMENT, type WindowPlacement } from '@ui/overlay/window-placement';
import { PurchaseOrderDrawer } from './purchase-order-drawer';

export const ORDER_ID = '0193a000-0000-7000-8000-000000000042';
export const ORDER_URL = `/api/inventory/purchase-orders/${ORDER_ID}`;

export const orderLine = (over: Record<string, unknown> = {}) => ({
  id: 'l1', productId: 'p1', productNameAr: 'أرز', quantity: 5, receivedQuantity: 0, notes: null, estimatedUnitCost: null, uomId: 'kg', conversionFactor: 1, ...over,
});

export const order = (over: Record<string, unknown> = {}) => ({
  id: ORDER_ID, number: 'PO_000042', warehouseId: 'w1', warehouseNameAr: 'مخزن المطبخ', fundId: null, supplierId: 's1',
  supplierNameAr: 'مورد الحبوب', source: 'Manual', status: 'Draft', notes: null, cancelReason: null, createdAtUtc: '2026-12-24T08:00:00Z',
  sentAtUtc: null, toKitchen: true, kitchenLineId: null, kitchenLineNumber: null, requestedDeliveryDate: null, sentByEmployeeId: null,
  kitchenRaised: false, needs: null, lines: [orderLine()], ...over,
});

const names = <T>(entries: readonly (readonly [string, T])[] = []) => signal(new Map(entries));

/** The reference names, permissions and scope a purchase-order screen reads; the wire itself is faked per spec. */
export function orderProviders(held: readonly string[]) {
  return [
    provideHttpClient(),
    provideHttpClientTesting(),
    { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
    {
      provide: ReferenceStore,
      useValue: {
        warehouses: names(), suppliers: names([['s1', { nameAr: 'مورد الحبوب' }]]), items: names(), activeItems: names(),
        units: names([['kg', { nameAr: 'كجم', allowsFractions: true }]]),
        searchSuppliers: () => Promise.resolve([{ id: 's1', nameAr: 'مورد الحبوب', supplierType: 'Vendor', isActive: true }]),
        resolveSuppliers: () => undefined, resolveItems: () => undefined,
      },
    },
    { provide: ScopeStore, useValue: { canOperateWarehouse: () => true, ensureWarehouseScopeLoaded: () => undefined } },
  ];
}

export interface OrderWindow {
  readonly fixture: ComponentFixture<PurchaseOrderDrawer>;
  readonly http: HttpTestingController;
  settle(): Promise<void>;
}

/** The order's window on one side, its order read. `order: null` opens it for a new order. */
export async function openOrderWindow(options: {
  readonly side: 'kitchen' | 'inventory';
  readonly held: readonly string[];
  readonly order: ReturnType<typeof order> | null;
  readonly stores?: readonly { readonly id: string; readonly nameAr: string }[];
}): Promise<OrderWindow> {
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  // The routes of both sides open their windows at the side (`app.pages.ts`).
  const placement: WindowPlacement = 'side';
  TestBed.configureTestingModule({ providers: [provideRouter([]), ...orderProviders(options.held), { provide: AMS_WINDOW_PLACEMENT, useValue: placement }] });
  const fixture = TestBed.createComponent(PurchaseOrderDrawer);
  fixture.componentRef.setInput('side', options.side);
  fixture.componentRef.setInput('storeOptions', options.stores ?? []);
  fixture.componentRef.setInput('poId', options.order ? ORDER_ID : null);
  fixture.componentRef.setInput('open', true);
  const http = TestBed.inject(HttpTestingController);
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  };
  fixture.detectChanges();
  if (options.order) http.expectOne(ORDER_URL).flush(options.order);
  await settle();
  return { fixture, http, settle };
}

const visible = (root: ParentNode, text: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll('button')].find((b) => b.textContent!.trim() === text);

/** The window open on top of the order's own (a confirmation, a reason, a receipt), or null. */
export function onTop(): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].slice(1).at(-1) ?? null;
}

/** The button that reads `text` in the topmost window that has one. */
export function button(text: string): HTMLButtonElement | null {
  const windows = [...document.querySelectorAll('[role="dialog"]')].reverse();
  for (const w of windows) {
    const found = visible(w, text);
    if (found) return found;
  }
  return null;
}

/** The control under the label `label`, inside `root`. */
export function control(label: string, root: ParentNode = document): HTMLInputElement {
  const found = [...root.querySelectorAll('label')].find((l) => l.textContent!.trim() === label);
  return root.querySelector<HTMLInputElement>(`#${found?.getAttribute('for')}`)!;
}

export function type(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

export const refusal = (detail: string) => [{ title: 'Test.Refused', detail, status: 409 }, { status: 409, statusText: 'Conflict' }] as const;
