import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationsWindow } from '@core/notifications/notifications-window';
import type { NotificationDetail, NotificationRow } from '@data/notifications/notification.model';
import { RECORD_WINDOW, type RecordRef } from '@core/nav/record-window';
import { type LineWorld, lineProviders, newWorld, writes } from '@features/kitchen/lines/line.fixture';
// The windows' own chunks, loaded with this file: a test then times no download, only the window.
import '@features/kitchen/lines/line-window';
import '@features/notifications/notification-list';
import '@features/notifications/notification-records';
import { ToastBus } from '@util/toast-bus';
import { notificationsWindow } from './notifications-window';

const N = '/api/notifications';
/** What the seeded roles hold of what these kinds ask about (`RoleCatalog.cs`). */
const COOK = [
  'Kitchen.MaterialRequests.Submit', 'Kitchen.MealDistributions.View', 'Kitchen.MealDistributions.Create', 'Kitchen.MealDistributions.Confirm', 'Kitchen.MealWaste.View',
  'Kitchen.MealWaste.Create', 'Kitchen.Production.View', 'Kitchen.Purchases.Receive', 'Kitchen.Stock.View', 'Kitchen.Store.View',
];

/** From the bell to the action of each kind of the kitchen's meals and purchases: the real windows; only the wire is faked. */
describe('the notifications of the kitchen\'s meals and purchases', () => {
  let world: LineWorld;
  let windows: NotificationsWindow;
  /** The records opened in a window of their own. */
  let opened: RecordRef[];

  const words = (node: Element | null | undefined): string => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const records = () => document.querySelector<HTMLElement>('app-notification-records');
  const toasts = () => TestBed.inject(ToastBus).messages().map((m) => m.text);
  const url = () => TestBed.inject(Router).url;
  const until = (check: () => void) =>
    vi.waitFor(() => {
      TestBed.inject(ApplicationRef).tick();
      check();
    }, { timeout: 10_000, interval: 5 });

  /** One notification of the kind in the list, sent with these records. */
  function start(kind: number, ids: readonly string[], held: readonly string[] = COOK): void {
    const row: NotificationRow = {
      id: 'n1', kind, module: 'kitchen', titleAr: 'عنوان الإشعار', lineAr: 'سطر الإشعار', sentAtUtc: '2026-12-30T07:15:00Z', isUnread: false, isDone: false, isLate: false,
      total: ids.length, remaining: ids.length,
    };
    const detail: NotificationDetail = { id: 'n1', kind, module: 'kitchen', titleAr: row.titleAr, total: ids.length, records: ids.map((recordId) => ({ recordId, nameAr: `اسم ${recordId}` })) };
    opened = [];
    world = newWorld({ status: 'AwaitingMaterials', toBuy: 3, held });
    world.read[N] = () => ({ items: [row], modules: ['kitchen'] });
    world.read[`${N}/n1`] = () => detail;
    world.read['/api/kitchen/meal-batches/b1'] = () => ({ id: 'b1' });
    world.read['/api/kitchen/meal-distributions/d1'] = () => ({ id: 'd1' });
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), ...lineProviders(world), { provide: RECORD_WINDOW, useValue: { open: (ref: RecordRef) => opened.push(ref) } }] });
    windows = TestBed.runInInjectionContext(notificationsWindow);
  }
  async function pick(): Promise<void> {
    windows.open();
    await until(() => expect(document.querySelector('[data-testid="notification-open"]')).not.toBeNull());
    document.querySelector<HTMLElement>('[data-testid="notification-open"]')!.click();
  }
  /** The buttons of the first record in the notification's window. */
  const buttons = () => [...(records()?.querySelector('[data-record]')?.querySelectorAll('button') ?? [])].map(words);

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  it.each([
    [19, 'الوجبات الجاهزة', ['صرف', 'هدر']],
    [25, 'أوامر شراء المطبخ', ['تأكيد الأمر']],
    [26, 'أوامر شراء المطبخ', ['استلام']],
    [27, 'صرف الوجبات', ['صرف']],
    [28, 'بنود الإنتاج', ['شراء المواد']],
  ])('%i: its window says «%s», and each record has its buttons', async (kind, title, labels) => {
    start(kind, ['r1', 'r2']);
    await pick();
    await until(() => expect(buttons()).toEqual(labels));
    expect(words(records()!.querySelector('h2'))).toBe(title);
  });

  it.each([
    ['who only hands out has no «هدر»', 19, COOK.filter((p) => p !== 'Kitchen.MealWaste.Create'), ['صرف']],
    ['who only records waste has no «صرف»', 19, COOK.filter((p) => !p.startsWith('Kitchen.MealDistributions')), ['هدر']],
    ['who may not read the batches has neither', 19, COOK.filter((p) => p !== 'Kitchen.Stock.View'), []],
    ['who may not confirm orders', 25, ['Kitchen.Purchases.Receive'], []],
    ['who may not receive', 26, ['Kitchen.MaterialRequests.Submit'], []],
    ['who may not hand out', 27, COOK.filter((p) => p !== 'Kitchen.MealDistributions.Confirm'), []],
    ['who may not see the lines', 28, ['Kitchen.MaterialRequests.Submit'], []],
  ] as const)('%s (%i)', async (_, kind, held, labels) => {
    start(kind, ['r1', 'r2'], held);
    await pick();
    await until(() => expect(words(records()?.querySelector('[data-record] strong'))).toBe('اسم r1'));
    expect(buttons()).toEqual(labels);
  });

  it('a batch: «صرف» opens a new hand-out from it, and «هدر» its waste', async () => {
    start(19, ['b1', 'r2']);
    await pick();
    await until(() => expect(buttons()).toEqual(['صرف', 'هدر']));
    records()!.querySelectorAll<HTMLButtonElement>('[data-record] button')[1].click();
    await until(() => expect(url()).toBe('/kitchen/meals?tab=waste&new=1&batch=b1'));
  });

  it('one batch alone goes straight to the hand-out', async () => {
    start(19, ['b1']);
    await pick();
    await until(() => expect(url()).toBe('/kitchen/meals?tab=distributions&new=1&batch=b1'));
    expect(writes(world)).toEqual([]);
  });

  it.each([25, 26])('an order opens in its own window, and writes nothing (%i)', async (kind) => {
    start(kind, ['po1']);
    await pick();
    await until(() => expect(world.opened.map((o) => o.id)).toEqual(['po1']));
    expect(writes(world)).toEqual([]);
  });

  it('meals recorded as waste have no button: the name of each opens its batch (20)', async () => {
    start(20, ['b1', 'r2']);
    await pick();
    await until(() => expect(buttons()).toEqual(['اسم b1']));
    expect(words(records()!.querySelector('h2'))).toBe('الوجبات الجاهزة');
    records()!.querySelector<HTMLButtonElement>('[data-record="b1"] button')!.click();
    await until(() => expect(opened).toEqual([{ kind: 'mealBatch', id: 'b1' }]));
    expect(writes(world)).toEqual([]);
  });

  it('who may not see the batches reads the name alone (20)', async () => {
    start(20, ['b1', 'r2'], ['Kitchen.MealWaste.Create']);
    await pick();
    await until(() => expect(words(records()?.querySelector('[data-record] strong'))).toBe('اسم b1'));
    expect(buttons()).toEqual([]);
  });

  it('a document of meals opens in its window, where «صرف» is', async () => {
    start(27, ['d1']);
    await pick();
    await until(() => expect(url()).toBe('/kitchen/meals?tab=distributions&open=d1'));
  });

  it('a line opens at its purchase, and writes nothing', async () => {
    start(28, ['l1']);
    await pick();
    await until(() => expect(document.querySelector('app-kitchen-purchase-rows')).not.toBeNull());
    expect(writes(world)).toEqual([]);
  });

  it.each([
    ['another order of it is on its way', 'InProgress'],
    ['another order of it is a draft', 'Draft'],
  ])('a line that still lacks materials opens at its purchase also while %s', async (_, status) => {
    start(28, ['l1']);
    world.orders = [{ id: 'po1', number: 'PO_1', status }];
    await pick();
    await until(() => expect(document.querySelector('app-kitchen-purchase-rows')).not.toBeNull());
    await until(() => expect(words(document.querySelector('[data-testid="line-main"]'))).toBe('شراء المواد'));
    expect(writes(world)).toEqual([]);
  });

  it('a line with nothing left to buy opens at the order that is on its way', async () => {
    start(28, ['l1']);
    world.toBuy = 0;
    world.orders = [{ id: 'po1', number: 'PO_1', status: 'InProgress' }];
    await pick();
    await until(() => expect(words(document.querySelector('[data-testid="line-main"]'))).toBe('استلام'));
    expect(document.querySelector('app-kitchen-purchase-rows')).toBeNull();
  });

  it.each([
    [19, 'b1', '/api/kitchen/meal-batches/b1'],
    [20, 'b1', '/api/kitchen/meal-batches/b1'],
    [27, 'd1', '/api/kitchen/meal-distributions/d1'],
    [28, 'l1', '/api/kitchen/production-lines/l1'],
  ])('deleted a moment ago, it says «تم» and opens nothing (%i)', async (kind, id, address) => {
    start(kind, [id]);
    world.lose[`GET ${address}`] = 404;
    await pick();
    await until(() => expect(toasts()).toEqual(['تم، ولا شيء ينتظر هنا.']));
    expect(url()).toBe('/');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
