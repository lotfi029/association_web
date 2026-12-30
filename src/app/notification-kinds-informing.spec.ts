import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenStore } from '@core/auth/token-store';
import { NotificationNumber } from '@core/notifications/notification-number';
import type { NotificationsWindow } from '@core/notifications/notifications-window';
import type { NotificationDetail, NotificationRow } from '@data/notifications/notification.model';
import { itemsWorld, type ItemsWorld, ok, screen, words } from '@features/inventory/items/item.fixture';
// The windows' own chunks, loaded with this file: a test then times no download, only the window.
import '@features/notifications/notification-list';
import '@features/notifications/notification-records';
import { notificationsWindow } from './notifications-window';

const N = '/api/notifications';

/** Kind 16, a received purchase order: it only informs, and its row opens the order. */
describe('a notification that only informs', () => {
  let world: ItemsWorld;
  let windows: NotificationsWindow;
  let rows: NotificationRow[];
  let detail: NotificationDetail;

  const received = (records: readonly (readonly [string, string])[]): void => {
    rows = [
      {
        id: 'n1', kind: 16, module: 'inventory', titleAr: 'تم استلام أمر الشراء', lineAr: records.map(([, name]) => name).join('، '), sentAtUtc: '2026-12-30T07:15:00Z',
        isUnread: true, isDone: false, isLate: false, total: records.length, remaining: records.length,
      },
    ];
    detail = { id: 'n1', kind: 16, module: 'inventory', titleAr: 'تم استلام أمر الشراء', total: records.length, records: records.map(([recordId, nameAr]) => ({ recordId, nameAr })) };
  };

  function start(held: readonly string[]): void {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), ...world.providers(held)] });
    const later = new Date(Date.now() + 15 * 60_000).toISOString();
    TestBed.inject(TokenStore).set({ accessToken: 'h.e30.s', accessTokenExpiresAt: later, sessionExpiresAt: later, mustChangePassword: false });
    TestBed.inject(NotificationNumber).start();
    windows = TestBed.runInInjectionContext(notificationsWindow);
  }

  beforeEach(() => {
    screen();
    world = itemsWorld();
    received([['order1', 'PO-000012 · شركة النور']]);
    world.answer = (req) => {
      if (req.url === N) return ok({ items: rows, modules: ['inventory'] }, rows.length);
      if (req.url === `${N}/unread-count`) return ok({ unread: 1 });
      if (req.url === `${N}/n1` && req.method === 'GET') return ok(detail);
      return req.url === `${N}/n1/read` ? ok(null) : null;
    };
  });
  afterEach(() => {
    TestBed.inject(NotificationNumber).stop();
    screen();
    TestBed.resetTestingModule();
  });

  const list = () => document.querySelector<HTMLElement>('app-notification-list');
  const records = () => document.querySelector<HTMLElement>('app-notification-records');
  const url = () => TestBed.inject(Router).url;
  const until = (check: () => void) =>
    vi.waitFor(
      () => {
        TestBed.inject(ApplicationRef).tick();
        check();
      },
      { timeout: 10_000, interval: 5 },
    );
  async function pick(): Promise<void> {
    windows.open();
    await until(() => expect(list()!.querySelector('[data-testid="notification-open"]')).not.toBeNull());
    expect(list()!.querySelectorAll('[data-notification] ams-button').length).toBe(0);
    list()!.querySelector<HTMLElement>('[data-testid="notification-open"]')!.click();
  }

  it('its row goes straight to the order, and it is marked read', async () => {
    start(['Inventory.PurchaseOrders.View']);
    await pick();
    await until(() => expect(url()).toBe('/inventory/purchase-orders/order1'));
    expect(list()).toBeNull();
    expect(records()).toBeNull();
    expect(world.calls.filter((c) => c.method === 'PUT').map((c) => c.url)).toEqual([`${N}/n1/read`]);
  });

  it('who made it from the kitchen, and does not read the orders of the store, goes to the kitchen\'s page of it', async () => {
    start(['Kitchen.Purchases.Manage']);
    await pick();
    await until(() => expect(url()).toBe('/kitchen/supply/purchase-orders/order1'));
  });

  it('who may read no order any more sees its name, and nothing to press', async () => {
    start([]);
    await pick();
    await until(() => expect(records()).not.toBeNull());
    expect([...records()!.querySelectorAll('[data-record]')].map(words)).toEqual(['PO-000012 · شركة النور']);
    expect([...records()!.querySelectorAll('[data-record] [dir="ltr"]')].map(words)).toEqual(['PO-000012']);
    expect(records()!.querySelectorAll('[data-record] button').length).toBe(0);
  });

  it('one of several records lists them, and each name opens its own, with no other button', async () => {
    received([['order1', 'PO-000012 · شركة النور'], ['order2', 'PO-000013 · شركة النور']]);
    start(['Inventory.PurchaseOrders.View']);
    await pick();
    await until(() => expect(records()).not.toBeNull());
    expect(records()!.querySelectorAll('[data-record] ams-button').length).toBe(0);
    records()!.querySelector<HTMLElement>('[data-record="order2"] button')!.click();
    await until(() => expect(url()).toBe('/inventory/purchase-orders/order2'));
  });
});
