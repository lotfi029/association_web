import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KitchenPermissions } from '@core/permissions/permissions';
import type { NotificationDetail } from '@data/notifications/notification.model';
import { itemsWorld, type ItemsWorld, ok, refuse, screen, words } from '@features/inventory/items/item.fixture';
// The windows' own chunks, loaded with this file: a test then times no download, only the window.
import '@features/notifications/notification-list';
import '@features/notifications/notification-records';
import { ToastBus } from '@util/toast-bus';
import { notificationsWindow } from './notifications-window';

const N = '/api/notifications';
const { Production, MaterialRequests } = KitchenPermissions;
const COOK = [Production.View, Production.Produce, MaterialRequests.Submit];
const LINES = [{ recordId: 'line1', nameAr: 'غداء السبت' }, { recordId: 'line2', nameAr: 'عشاء الأحد' }];

/** The kitchen's lines (association_docs#300), from the bell to the line at its action; only the wire is faked. */
describe('kitchenLineNotificationKinds', () => {
  let world: ItemsWorld;
  let detail: NotificationDetail;

  /** The bell's list with one notification of this kind about these lines, and its row pressed. */
  async function pick(kind: number, records: NotificationDetail['records'], held: readonly string[]): Promise<void> {
    detail = { id: 'n1', kind, module: 'kitchen', titleAr: 'بنود إنتاج', total: records.length, records };
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), ...world.providers(held)] });
    TestBed.runInInjectionContext(notificationsWindow).open();
    await until(() => expect(document.querySelector('[data-testid="notification-open"]')).not.toBeNull());
    document.querySelector<HTMLElement>('[data-testid="notification-open"]')!.click();
  }
  const until = (check: () => void) =>
    vi.waitFor(
      () => {
        TestBed.inject(ApplicationRef).tick();
        check();
      },
      { timeout: 10_000, interval: 5 },
    );
  const records = () => [...document.querySelectorAll('app-notification-records [data-record]')].map(words);
  const url = () => TestBed.inject(Router).url;

  beforeEach(() => {
    screen();
    world = itemsWorld();
    world.answer = (req) => {
      if (req.url === N) {
        const { id, kind, module, titleAr, total } = detail;
        const row = { id, kind, module, titleAr, total, lineAr: 'غداء السبت', sentAtUtc: '2026-12-30T07:15:00Z', isUnread: false, isDone: false, isLate: false, remaining: total };
        return ok({ items: [row], modules: ['kitchen'] }, 1);
      }
      return req.url === `${N}/n1` ? ok(detail) : null;
    };
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });

  it.each([
    [21, 'شراء المواد'],
    [22, 'بدء الإنتاج'],
    [23, 'إنهاء الإنتاج'],
    [24, 'إرجاع للمخزن'],
  ])('kind %i: each line has «%s», which opens the line among the lines and sends nothing', async (kind, label) => {
    await pick(kind, LINES, COOK);
    await until(() => expect(records()).toEqual([`غداء السبت${label}`, `عشاء الأحد${label}`]));
    expect(words(document.querySelector('app-notification-records h2'))).toBe('بنود الإنتاج');
    document.querySelectorAll<HTMLElement>('app-notification-records [data-record] button')[1].click();
    await until(() => expect(url()).toBe('/kitchen/production?tab=lines&open=line2'));
    expect(world.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('one line alone opens at once', async () => {
    await pick(22, LINES.slice(0, 1), COOK);
    await until(() => expect(url()).toBe('/kitchen/production?tab=lines&open=line1'));
    expect(document.querySelector('app-notification-list')).toBeNull();
  });

  it.each([21, 22, 23, 24])('a line deleted a moment ago says «تم», and nothing opens (%i)', async (kind) => {
    const answer = world.answer;
    world.answer = (req) => (req.url === '/api/kitchen/production-lines/line1' ? refuse(404, 'Kitchen.LineNotFound', 'البند غير موجود.') : answer(req));
    await pick(kind, LINES.slice(0, 1), COOK);
    await until(() => expect(TestBed.inject(ToastBus).messages().map((m) => m.text)).toEqual(['تم، ولا شيء ينتظر هنا.']));
    expect(url()).toBe('/');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it.each([
    ['may not act on it', 21, [Production.View, Production.Produce]],
    ['may not act on it', 24, [Production.View, MaterialRequests.Submit]],
    ['may not open the lines', 22, [Production.Produce]],
  ])('who %s sees the name without the button (kind %i)', async (_, kind, held) => {
    await pick(kind, LINES.slice(0, 1), held);
    await until(() => expect(records()).toEqual(['غداء السبت']));
  });
});
