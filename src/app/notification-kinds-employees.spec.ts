import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { allowedActions, type NotificationKinds } from '@data/notifications/notification.model';
// Loaded with this file: a test then times no download.
import '@features/home/drafts/my-drafts';
import { ToastBus } from '@util/toast-bus';
import { employeeNotificationKinds } from './notification-kinds-employees';

const HR = ['HR.Employees.View', 'HR.Employees.Unlock', 'HR.Employees.AssignRoles', 'HR.Employees.ResetPassword', 'HR.Employees.AssignPermissions', 'Identity.Roles.View'];
/** A draft order, a draft loan of money and a draft lending, as their lists answer. */
const LISTS: Readonly<Record<string, readonly object[] | object>> = {
  '/api/inventory/purchase-orders': [{
    id: 'o1', number: 'PO_000042', warehouseId: 'w1', warehouseNameAr: 'المخزن الرئيسي', supplierId: null, supplierNameAr: null, source: 'Manual', status: 'Draft', lineCount: 1,
    toKitchen: false, createdAtUtc: '2026-12-20T09:00:00Z', createdByEmployeeId: 'me',
  }],
  '/api/finance/transactions': { items: [{
    id: 't1', number: 'EXP-2026-0007', type: 'Expense', source: 'Manual', status: 'Draft', date: '2026-12-02', notes: null, isSystemGenerated: false, createdBy: 'me',
    createdAtUtc: '2026-12-21T09:00:00Z',
  }], totalCount: 1 },
};
const READERS = ['Inventory.PurchaseOrders.View', 'Inventory.PurchaseOrders.Manage', 'Finance.Transactions.View'];

describe('what the notifications of «الموظفون», my password and my drafts open', () => {
  let kinds: NotificationKinds;
  const changed = vi.fn();
  function start(held: readonly string[]): void {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        { provide: PermissionService, useValue: { employeeId: signal('me'), has: (p: string) => held.includes(p), hasAny: (all: readonly string[]) => all.some((p) => held.includes(p)) } },
      ],
    });
    kinds = TestBed.runInInjectionContext(employeeNotificationKinds);
  }
  beforeEach(() => changed.mockClear());

  const labels = (kind: number) => allowedActions(kinds[kind]).map((a) => a.label);
  const url = () => TestBed.inject(Router).url;
  const toasts = () => TestBed.inject(ToastBus).messages().map((m) => m.text);
  /** Presses the main button for a record, and answers every list: those named in `fails` with an error. */
  async function press(kind: number, recordId: string, until: () => void, fails: readonly string[] = []): Promise<void> {
    allowedActions(kinds[kind])[0].open(recordId, changed);
    await vi.waitFor(() => {
      for (const r of TestBed.inject(HttpTestingController).match(() => true)) {
        if (r.cancelled) continue;
        if (fails.includes(r.request.url)) r.flush({ title: 'x', status: 500, detail: 'تعذّر قراءة القائمة.' }, { status: 500, statusText: 'x' });
        else r.flush(LISTS[r.request.url] ?? []);
      }
      until();
    }, { timeout: 5000, interval: 5 });
  }

  it.each([
    [34, 'فك القفل', '/employees?open=e1&do=unlock'],
    [35, 'إسناد دور', '/employees?open=e1&do=role'],
    [36, 'إعادة تعيين كلمة المرور', '/employees?open=e1&do=password'],
    [37, 'عرض الاستثناء', '/employees?open=e1&do=exceptions'],
  ])('%i: «%s» opens the employee at it', async (kind, label, at) => {
    start(HR);
    expect(labels(kind)).toEqual([label]);
    await press(kind, 'e1', () => expect(url()).toBe(at));
  });

  it('has no button on an employee for who may not press the one of the page', () => {
    start(['HR.Employees.View', 'HR.Employees.AssignRoles']);
    expect([34, 35, 36, 37].map(labels)).toEqual([[], [], [], []]);
  });

  it('40: my own exception informs me: it is under «صلاحياتك» and has no button, for who manages employees too', () => {
    start(HR);
    expect(kinds[40].pageLabel).toBe('صلاحياتك');
    expect(labels(40)).toEqual([]);
  });

  it('38: my password opens where it is changed, for anyone', async () => {
    start([]);
    expect(labels(38)).toEqual(['تغيير كلمة المرور']);
    await press(38, 'me', () => expect(url()).toBe('/change-password'));
  });

  it.each([
    ['o1', '/inventory/purchase-orders/o1'],
    ['t1', '/finance/transactions?tab=register&open=t1'],
  ])('39: «إكمال» of the draft %s goes where «أكمل ما بدأته» does', async (id, at) => {
    start(READERS);
    expect(labels(39)).toEqual(['إكمال']);
    await press(39, id, () => expect(url()).toBe(at));
    expect(toasts()).toEqual([]);
  });

  it('39: a draft that is no longer one is said to be so, and the bell asks again', async () => {
    start(READERS);
    await press(39, 'gone', () => expect(toasts()).toEqual(['لم تعد هذه المسودة بانتظارك.']));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(url()).toBe('/');
  });

  it('39: a list that failed does not hide a draft of another, and is not taken for «no longer a draft»', async () => {
    start(READERS);
    await press(39, 'o1', () => expect(url()).toBe('/inventory/purchase-orders/o1'), ['/api/finance/transactions']);
    await press(39, 't1', () => expect(toasts().length).toBe(1), ['/api/finance/transactions']);
    expect(toasts()[0]).not.toBe('لم تعد هذه المسودة بانتظارك.');
    expect(changed).not.toHaveBeenCalled();
  });
});
