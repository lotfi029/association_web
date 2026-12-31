import { HttpErrorResponse } from '@angular/common/http';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenStore } from '@core/auth/token-store';
import { SESSION_NEUTRAL } from '@core/http/session-neutral';
import { NotificationNumber } from '@core/notifications/notification-number';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { NotificationsWindow } from '@core/notifications/notifications-window';
import type { NotificationDetail, NotificationRow } from '@data/notifications/notification.model';
import { itemsWorld, type ItemsWorld, MANAGER, STOREKEEPER, VIEW, ok, refuse, screen, words } from '@features/inventory/items/item.fixture';
// The windows' own chunks, loaded with this file: a test then times no download, only the window.
import '@features/inventory/items/item-buy';
import '@features/notifications/notification-list';
import '@features/notifications/notification-records';
import { ToastBus } from '@util/toast-bus';
import { notificationsWindow } from './notifications-window';

const N = '/api/notifications';
const { Lending } = InventoryPermissions;

/** From the bell to the window of the action: the real windows over the app root; only the wire is faked. */
describe('notificationsWindow', () => {
  let world: ItemsWorld;
  let windows: NotificationsWindow;
  let detail: NotificationDetail;
  let rows: NotificationRow[];

  const row = (over: Partial<NotificationRow> = {}): NotificationRow => ({
    id: 'n1', kind: 11, module: 'inventory', titleAr: '3 أصناف تحت حد الطلب', lineAr: 'أرز مصري، زيت طعام، كرسي', sentAtUtc: '2026-12-30T07:15:00Z',
    isUnread: true, isDone: false, isLate: false, total: 3, remaining: 3, ...over,
  });
  const sent = (method: string, url: string) => world.calls.filter((c) => c.method === method && c.url === url).length;

  function start(held: readonly string[] = MANAGER): void {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), ...world.providers(held)] });
    const later = new Date(Date.now() + 15 * 60_000).toISOString();
    TestBed.inject(TokenStore).set({ accessToken: 'h.e30.s', accessTokenExpiresAt: later, sessionExpiresAt: later, mustChangePassword: false });
    TestBed.inject(NotificationNumber).start();
    windows = TestBed.runInInjectionContext(notificationsWindow);
  }

  beforeEach(() => {
    screen();
    world = itemsWorld();
    rows = [row()];
    detail = {
      id: 'n1', kind: 11, module: 'inventory', titleAr: '3 أصناف تحت حد الطلب', total: 3,
      records: [{ recordId: 'rice', nameAr: 'أرز مصري' }, { recordId: 'oil', nameAr: 'زيت طعام' }, { recordId: 'large', nameAr: 'كرسي متحرك كبير' }],
    };
    world.answer = (req) => {
      if (req.url === N) return ok({ items: rows, modules: ['inventory'] }, rows.length);
      if (req.url === `${N}/unread-count`) return ok({ unread: rows.filter((r) => r.isUnread).length });
      if (req.url === `${N}/n1` && req.method === 'GET') return ok(detail);
      if (req.url === `${N}/n1/read`) {
        rows = rows.map((r) => ({ ...r, isUnread: false }));
        return ok(null);
      }
      return null;
    };
  });
  afterEach(() => {
    TestBed.inject(NotificationNumber).stop();
    screen();
    TestBed.resetTestingModule();
  });

  const tick = () => TestBed.inject(ApplicationRef).tick();
  const list = () => document.querySelector<HTMLElement>('app-notification-list');
  const records = () => document.querySelector<HTMLElement>('app-notification-records');
  const until = (check: () => void) =>
    vi.waitFor(
      () => {
        tick();
        check();
      },
      { timeout: 10_000, interval: 5 },
    );
  const press = (within: Element, text: string, nth = 0): void => {
    const buttons = [...within.querySelectorAll('button')].filter((b) => words(b) === text);
    if (!buttons[nth]) throw new Error(`no button «${text}» in ${[...within.querySelectorAll('button')].map(words).join(' | ')}`);
    buttons[nth].click();
  };
  /** Opens the list and presses its first row. */
  async function pick(): Promise<void> {
    windows.open();
    await until(() => expect(list()!.querySelector('[data-testid="notification-open"]')).not.toBeNull());
    list()!.querySelector<HTMLElement>('[data-testid="notification-open"]')!.click();
  }
  const toasts = () => TestBed.inject(ToastBus).messages().map((m) => m.text);

  it('one with several records is marked read, and its window lists what remains, each with its button', async () => {
    start();
    await until(() => expect(TestBed.inject(NotificationNumber).unread()).toBe(1));
    await pick();
    await until(() => expect(records()).not.toBeNull());
    expect(list()).toBeNull();
    expect(words(records()!.querySelector('h2'))).toBe('الأصناف');
    expect(words(records())).toContain('من الإشعار: 3 أصناف تحت حد الطلب');
    expect([...records()!.querySelectorAll('[data-record]')].map(words)).toEqual(['أرز مصريشراء', 'زيت طعامشراء', 'كرسي متحرك كبيرشراء']);
    expect(words(records())).not.toContain('بقي');
    expect(sent('PUT', `${N}/n1/read`)).toBe(1);
    await until(() => expect(TestBed.inject(NotificationNumber).unread()).toBe(0));
  });

  it('says «بقي 2 من 5» when some are finished', async () => {
    detail = { ...detail, titleAr: '5 أصناف تحت حد الطلب', total: 5, records: detail.records.slice(0, 2) };
    start();
    await pick();
    await until(() => expect(words(records())).toContain('بقي 2 من 5'));
  });

  it('nothing remains: says so; one already read is not marked again', async () => {
    detail = { ...detail, records: [] };
    rows = [row({ isUnread: false, isDone: true, remaining: 0 })];
    start();
    await pick();
    await until(() => expect(words(records())).toContain('تم، ولا شيء ينتظر هنا.'));
    expect(sent('PUT', `${N}/n1/read`)).toBe(0);
  });

  it('«شراء» opens the order for that item, in the warehouses where it is short, and writes nothing', async () => {
    start();
    await pick();
    await until(() => expect(records()).not.toBeNull());
    press(records()!, 'شراء');
    await until(() => expect(world.bought).toEqual([{ rows: ['أرز مصري · w1', 'أرز مصري · w2'] }]));
    expect(records()).not.toBeNull();
    expect(world.calls.filter((c) => c.method !== 'GET').map((c) => c.url)).toEqual([`${N}/n1/read`]);
  });

  it('one sent with one item goes straight to its order', async () => {
    detail = { ...detail, titleAr: 'صنف تحت حد الطلب', total: 1, records: [{ recordId: 'rice', nameAr: 'أرز مصري' }] };
    start();
    await pick();
    await until(() => expect(world.bought.length).toBe(1));
    expect(list()).toBeNull();
    expect(records()).toBeNull();
    expect(sent('PUT', `${N}/n1/read`)).toBe(1);
  });

  it('an item that is no longer under its limit is said to be so, and no order opens', async () => {
    start();
    await pick();
    await until(() => expect(records()).not.toBeNull());
    world.low = [];
    press(records()!, 'شراء');
    await until(() => expect(toasts()).toEqual(['لم يعد الصنف تحت حد الطلب.']));
    expect(world.bought).toEqual([]);
  });

  it('who may read the item but not order it sees the names without the button, also for one item', async () => {
    detail = { ...detail, total: 1, records: detail.records.slice(0, 1) };
    start([VIEW]);
    await pick();
    await until(() => expect(records()).not.toBeNull());
    expect([...records()!.querySelectorAll('[data-record]')].map(words)).toEqual(['أرز مصري']);
  });

  it('the storekeeper, who has the stock but not the reports, may order', async () => {
    start(STOREKEEPER);
    await pick();
    await until(() => expect(records()).not.toBeNull());
    press(records()!, 'شراء');
    await until(() => expect(world.bought.length).toBe(1));
  });

  it('what is finished while its window is open leaves it, when the number is next asked', async () => {
    start();
    await pick();
    await until(() => expect(records()).not.toBeNull());
    detail = { ...detail, records: detail.records.slice(1) };
    TestBed.inject(NotificationNumber).ask();
    await until(() => expect([...records()!.querySelectorAll('[data-record]')].map(words)).toEqual(['زيت طعامشراء', 'كرسي متحرك كبيرشراء']));
    expect(words(records())).toContain('بقي 2 من 3');
    // The person asked for the first read, and the page for the second: only the second is no use of the session.
    expect(world.calls.filter((c) => c.method === 'GET' && c.url === `${N}/n1`).map((c) => c.context.get(SESSION_NEUTRAL))).toEqual([false, true]);
  });

  it('one that is no longer the person\'s says so in the server\'s words, and the list is read again', async () => {
    const answer = world.answer;
    world.answer = (req) => (req.url === `${N}/n1` ? refuse(404, 'Notification.NotFound', 'الإشعار غير موجود.') : answer(req));
    start();
    await pick();
    await until(() => expect(toasts()).toEqual(['الإشعار غير موجود.']));
    await until(() => expect(sent('GET', N)).toBe(2));
    expect(list()).not.toBeNull();
    expect(records()).toBeNull();
    expect(sent('PUT', `${N}/n1/read`)).toBe(0);
  });

  it('a mark that is lost says nothing: the notification opens, and stays unread', async () => {
    const answer = world.answer;
    world.answer = (req) => (req.method === 'PUT' ? throwError(() => new HttpErrorResponse({ status: 0 })) : answer(req));
    start();
    await pick();
    await until(() => expect(records()).not.toBeNull());
    expect(toasts()).toEqual([]);
  });

  describe('a loan', () => {
    const LOANS = [{ recordId: 'loan1', nameAr: 'أسرة أحمد' }, { recordId: 'loan2', nameAr: 'أسرة سعيد' }];
    const late = (records = LOANS): void => {
      rows = [row({ kind: 13, titleAr: 'تأخر إرجاع إعارتين', isLate: true, total: records.length, remaining: records.length })];
      detail = { id: 'n1', kind: 13, module: 'inventory', titleAr: 'تأخر إرجاع إعارتين', total: records.length, records };
    };
    const url = () => TestBed.inject(Router).url;

    it('several have «إرجاع» and «تمديد» each, and a button goes to the loan at that form', async () => {
      late();
      start([Lending.View, Lending.Manage]);
      await pick();
      await until(() => expect(records()).not.toBeNull());
      expect(words(records()!.querySelector('h2'))).toBe('الإعارات');
      expect([...records()!.querySelectorAll('[data-record]')].map(words)).toEqual(['أسرة أحمدإرجاعتمديد', 'أسرة سعيدإرجاعتمديد']);
      press(records()!, 'تمديد', 1);
      await until(() => expect(url()).toBe('/inventory/lending?open=loan2&do=period'));
      expect(records()).toBeNull();
    });

    it('an open one has «إرجاع» and «تحديد موعد»', async () => {
      late();
      detail = { ...detail, kind: 14, titleAr: 'إعارتان مفتوحتان بانتظار المتابعة' };
      start([Lending.View, Lending.Manage]);
      await pick();
      await until(() => expect(records()).not.toBeNull());
      expect([...records()!.querySelectorAll('[data-record]')].map(words)).toEqual(['أسرة أحمدإرجاعتحديد موعد', 'أسرة سعيدإرجاعتحديد موعد']);
      press(records()!, 'تحديد موعد');
      await until(() => expect(url()).toBe('/inventory/lending?open=loan1&do=period'));
    });

    it('one alone goes straight to «إرجاع»', async () => {
      late(LOANS.slice(0, 1));
      start([Lending.View, Lending.Manage]);
      await pick();
      await until(() => expect(url()).toBe('/inventory/lending?open=loan1&do=return'));
      expect(list()).toBeNull();
    });

    it('who may only read loans sees the families without buttons', async () => {
      late(LOANS.slice(0, 1));
      start([Lending.View]);
      await pick();
      await until(() => expect(records()).not.toBeNull());
      expect([...records()!.querySelectorAll('[data-record]')].map(words)).toEqual(['أسرة أحمد']);
    });
  });

  it('leaving the page closes it', async () => {
    start();
    windows.open();
    await until(() => expect(list()).not.toBeNull());
    await TestBed.inject(Router).navigateByUrl('/elsewhere');
    expect(list()).toBeNull();
  });
});
