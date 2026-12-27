import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { PURCHASE_ORDER_WINDOW, type PurchaseOrderWindowOptions } from '@core/kitchen/purchase-order-window';
import { RECORD_WINDOW, type RecordRef, type RecordWindow } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { ToastBus } from '@util/toast-bus';
// The windows' own chunks, loaded with this file: a test then times no download, only the window.
import '@features/finance/accounts/account-drawer';
import '@features/finance/funds/fund-drawer';
import '@features/finance/party-accounts/party-account-window';
import '@features/finance/party-accounts/party-statement-window';
import '@features/finance/transactions/transaction-drawer';
import '@features/inventory/documents/list/document-record-window';
import '@features/kitchen/lines/line-window';
import '@features/kitchen/meals-out/meal-batch-window';
import '@features/suppliers/drawer/supplier-drawer';
import { recordWindow } from './record-window';

@Component({ template: '' })
class Blank {}

/** The real windows over the app root; only the wire is faked. */
describe('recordWindow', () => {
  let answer: (req: HttpRequest<unknown>) => Observable<HttpResponse<unknown>> | null;
  let calls: string[];
  let windows: RecordWindow;
  let orders: { readonly id: string; readonly options?: PurchaseOrderWindowOptions }[];

  beforeEach(() => {
    answer = () => null;
    calls = [];
    orders = [];
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const handle = (req: HttpRequest<unknown>) => {
      calls.push(req.url);
      return answer(req) ?? NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => null } },
        // As in the app: the account's window opens its documents through it.
        { provide: RECORD_WINDOW, useFactory: recordWindow },
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
        { provide: PURCHASE_ORDER_WINDOW, useValue: { open: (id: string, options?: PurchaseOrderWindowOptions) => orders.push({ id, options }) } },
      ],
    });
    windows = TestBed.runInInjectionContext(recordWindow);
  });
  afterEach(() => TestBed.resetTestingModule());

  const dialogs = () => [...document.body.querySelectorAll<HTMLElement>('[role="dialog"]')];
  const shown = () => vi.waitFor(() => expect(dialogs().length).toBe(1), { timeout: 10000 });
  const open = (ref: RecordRef, changed: () => void = () => undefined) => windows.open(ref, changed);

  it.each(['transaction', 'account', 'fund', 'partyAccount', 'kitchenLine', 'mealBatch'] as const)('opens each record in one side window, asking for that record: %s', async (kind) => {
    open({ kind, id: `id-${kind}` });
    await vi.waitFor(() => expect(calls.some((c) => c.includes(`id-${kind}`)), kind).toBe(true), { timeout: 10000 });
    await shown();
    expect(document.body.querySelector('.ams-drawer'), kind).not.toBeNull();
  });

  it('a record opened over another takes its place: one window at a time', async () => {
    open({ kind: 'transaction', id: 't1' });
    await shown();
    open({ kind: 'account', id: 'a1' });
    await vi.waitFor(() => expect(calls.some((c) => c.includes('a1'))).toBe(true), { timeout: 10000 });
    await shown();
  });

  it('a kitchen order opens in the order window, and what is done there is told', async () => {
    const changed = vi.fn();
    open({ kind: 'kitchenPurchaseOrder', id: 'po1' }, changed);
    await vi.waitFor(() => expect(orders.map((o) => o.id)).toEqual(['po1']));
    orders[0].options!.changed!();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['meal', '/kitchen/masters/meals/m1'],
    ['item', '/inventory/items/m1'],
  ] as const)('a %s opens on its page', async (kind, url) => {
    open({ kind, id: 'm1' });
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe(url));
    expect(dialogs()).toEqual([]);
  });

  it('a supplier has no read of its own: the window takes the row from the list', async () => {
    const rows = [{ id: 's0', nameAr: 'غيره' }, { id: 's1', nameAr: 'مورد الحبوب', supplierType: 'Vendor', isActive: true }];
    answer = (req) => (req.url === '/api/suppliers' ? of(new HttpResponse({ body: rows })) : null);
    open({ kind: 'supplier', id: 's1' });
    await shown();
    await vi.waitFor(() => expect(dialogs()[0].textContent).toContain('مورد الحبوب'));
  });

  it('a record that cannot be read says so with the server\'s words and opens nothing', async () => {
    answer = () => throwError(() => new HttpErrorResponse({ status: 404, error: { title: 'Doc.NotFound', status: 404, detail: 'المستند غير موجود.' } }));
    open({ kind: 'document', id: 'd1', tab: 'pr' });
    await vi.waitFor(() => expect(TestBed.inject(ToastBus).messages().map((m) => m.text)).toEqual(['المستند غير موجود.']), { timeout: 10000 });
    expect(dialogs()).toEqual([]);
  });

  it('closes with its button, and when the page is left', async () => {
    open({ kind: 'transaction', id: 't1' });
    await shown();
    document.body.querySelector<HTMLElement>('[data-testid="drawer-close"]')!.click();
    await vi.waitFor(() => expect(dialogs()).toEqual([]));
    open({ kind: 'transaction', id: 't2' });
    await shown();
    await TestBed.inject(Router).navigateByUrl('/elsewhere');
    expect(dialogs()).toEqual([]);
  });
});
