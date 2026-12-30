import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationNumber } from '@core/notifications/notification-number';
import type { NotificationRow } from '@data/notifications/notification.model';
import { ToastBus } from '@util/toast-bus';
import { NotificationListWindow } from './notification-list';

const LIST = '/api/notifications';

const row = (id: string, titleAr: string, over: Partial<NotificationRow> = {}): NotificationRow => ({
  id, kind: 11, module: 'inventory', titleAr, lineAr: 'أرز، زيت، سكر', sentAtUtc: '2026-12-30T07:15:00Z', isUnread: false, isDone: false, isLate: false, total: 3, remaining: 3, ...over,
});
const UNREAD = row('n1', '3 أصناف تحت حد الطلب', { isUnread: true });
const READ = row('n2', 'صنفان تحت حد الطلب', { sentAtUtc: '2026-12-29T09:05:00Z', lineAr: 'بقي 1 من 2', total: 2, remaining: 1 });
const DONE = row('n3', 'صنف تحت حد الطلب', { sentAtUtc: '2026-12-02T22:30:00Z', lineAr: 'سكر', isDone: true, total: 1, remaining: 0 });

const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();

describe('NotificationListWindow', () => {
  const unread = signal<number | null>(1);
  const ask = vi.fn();
  const mayBuy = signal(true);
  let http: HttpTestingController;

  function open() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: NotificationNumber, useValue: { unread, ask } }],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(NotificationListWindow);
    fixture.componentRef.setInput('kinds', { 11: { pageLabel: 'الأصناف', actions: [{ label: 'شراء', allowed: mayBuy, open: () => undefined }] }, 16: { pageLabel: 'أوامر الشراء', actions: [], informs: { allowed: () => true, open: () => undefined } } });
    const picked: string[] = [];
    fixture.componentInstance.picked.subscribe((n) => picked.push(n.id));
    const el: HTMLElement = fixture.nativeElement;
    const render = () => {
      fixture.detectChanges();
      TestBed.tick();
      fixture.detectChanges();
    };
    render();
    /** Answers the list request that is on its way, and says what it asked for. */
    const answer = (items: readonly NotificationRow[], { modules = ['inventory'], total = items.length } = {}): Record<string, string> => {
      const asked = http.expectOne((r) => r.method === 'GET' && r.url === LIST);
      asked.flush({ items, modules }, { headers: { 'X-Total-Count': String(total) } });
      render();
      return Object.fromEntries(asked.request.params.keys().map((k) => [k, asked.request.params.get(k)!]));
    };
    const button = (text: string): HTMLButtonElement => {
      const found = [...el.querySelectorAll('button')].find((b) => words(b) === text);
      if (!found) throw new Error(`no button «${text}» in ${[...el.querySelectorAll('button')].map(words).join(' | ')}`);
      return found;
    };
    const press = (text: string) => {
      button(text).click();
      render();
    };
    /** The parts of each row, in the order they stand. */
    const rows = () =>
      [...el.querySelectorAll('[data-notification]')].map((r) => [...r.querySelectorAll('*')].filter((e) => !e.children.length).map(words).filter(Boolean).join(' '));
    /** What a screen reader says of each row. */
    const says = () => [...el.querySelectorAll('[data-testid="notification-open"]')].map((b) => b.getAttribute('aria-label'));
    const days = () => [...el.querySelectorAll('[data-testid="notification-day"]')].map((d) => words(d));
    const chips = () => [...el.querySelectorAll('[data-testid="notification-filters"] button')].map((b) => `${words(b)}${b.getAttribute('aria-pressed') === 'true' ? ' *' : ''}`);
    return { fixture, el, render, answer, button, press, rows, says, days, chips, picked };
  }

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-30T10:00:00Z'), toFake: ['Date'] });
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    unread.set(1);
    mayBuy.set(true);
    ask.mockReset();
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('shows the notifications by day in Cairo, each with its title, its line, its time and its state', () => {
    const { answer, days, rows, says } = open();
    answer([UNREAD, READ, DONE]);
    expect(days()).toEqual(['اليوم، 30/12/2026', 'أمس، 29/12/2026', '03/12/2026']);
    expect(rows()).toEqual([
      '3 أصناف تحت حد الطلب أرز، زيت، سكر شراء 09:15',
      'صنفان تحت حد الطلب بقي 1 من 2 شراء 11:05',
      'صنف تحت حد الطلب سكر تم 00:30',
    ]);
    expect(says()).toEqual(['3 أصناف تحت حد الطلب، غير مقروء', 'صنفان تحت حد الطلب، مقروء', 'صنف تحت حد الطلب، تم']);
  });

  it('one whose day has passed is marked «متأخر», to the eye and to a screen reader', () => {
    const { el, answer, rows, says } = open();
    answer([row('n4', 'تأخر إرجاع إعارتين', { kind: 13, isLate: true, isUnread: true, lineAr: 'أسرة أحمد، أسرة سعيد', total: 2, remaining: 2 }), READ]);
    expect(rows()[0]).toBe('تأخر إرجاع إعارتين أسرة أحمد، أسرة سعيد متأخر 09:15');
    expect(says()).toEqual(['تأخر إرجاع إعارتين، متأخر، غير مقروء', 'صنفان تحت حد الطلب، مقروء']);
    expect([...el.querySelectorAll('.is-late')].map((r) => r.getAttribute('data-notification'))).toEqual(['n4']);
  });

  it('one that only informs has no button and says nothing of «تم»; a document number in its line reads left to right', () => {
    const { el, answer, rows, says, picked } = open();
    answer([row('n5', 'تم استلام أمر الشراء', { kind: 16, isUnread: true, lineAr: 'PO-000012 · شركة النور', total: 1, remaining: 1 })]);
    expect(rows()).toEqual(['تم استلام أمر الشراء PO-000012 09:15']);
    expect(words(el.querySelector('.ntf__line'))).toBe('PO-000012 · شركة النور');
    expect([...el.querySelectorAll('.ntf__line [dir="ltr"]')].map(words)).toEqual(['PO-000012']);
    expect(says()).toEqual(['تم استلام أمر الشراء، غير مقروء']);
    el.querySelector<HTMLElement>('[data-testid="notification-open"]')!.click();
    expect(picked).toEqual(['n5']);
  });

  it('a row and its button both open the notification', () => {
    const { el, answer, press, picked } = open();
    answer([UNREAD, READ]);
    el.querySelectorAll<HTMLElement>('[data-testid="notification-open"]')[1].click();
    press('شراء');
    expect(picked).toEqual(['n2', 'n1']);
  });

  it('who may not do it, or a kind the app does not know, has no button; the row still opens', () => {
    mayBuy.set(false);
    const { el, answer, rows, picked } = open();
    answer([UNREAD, row('n9', 'شيء جديد', { kind: 99, lineAr: '' })]);
    expect(rows()).toEqual(['3 أصناف تحت حد الطلب أرز، زيت، سكر 09:15', 'شيء جديد 09:15']);
    el.querySelectorAll<HTMLElement>('[data-testid="notification-open"]')[1].click();
    expect(picked).toEqual(['n9']);
  });

  it('nothing yet: says so, without filters', () => {
    unread.set(0);
    const { el, answer, chips, button } = open();
    answer([], { modules: [] });
    expect(words(el)).toContain('لا إشعارات لك الآن');
    expect(words(el)).toContain('ما يحتاج إليك سيظهر هنا.');
    expect(chips()).toEqual([]);
    expect(button('تحديد الكل كمقروء').disabled).toBe(true);
  });

  it('the three first filters ask the server, one at a time', () => {
    unread.set(7);
    const { answer, press, chips } = open();
    expect(answer([UNREAD, READ])).toEqual({ page: '0', pageSize: '20' });
    expect(chips()).toEqual(['الكل *', 'غير مقروء (7)', 'تنتظر إجراء']);
    press('غير مقروء (7)');
    expect(answer([UNREAD])).toEqual({ unread: 'true', page: '0', pageSize: '20' });
    press('تنتظر إجراء');
    expect(answer([UNREAD, READ])).toEqual({ waiting: 'true', page: '0', pageSize: '20' });
    expect(chips()).toEqual(['الكل', 'غير مقروء (7)', 'تنتظر إجراء *']);
  });

  it('with more than one module, one filter for each; it goes with the first ones, and a second press takes it off', () => {
    const { answer, press, chips } = open();
    answer([UNREAD], { modules: ['inventory', 'kitchen'] });
    expect(chips()).toEqual(['الكل *', 'غير مقروء (1)', 'تنتظر إجراء', 'المخزون', 'المطبخ']);
    press('المطبخ');
    expect(answer([], { modules: ['inventory', 'kitchen'] })['module']).toBe('kitchen');
    press('تنتظر إجراء');
    expect(answer([], { modules: ['inventory', 'kitchen'] })).toEqual({ waiting: 'true', module: 'kitchen', page: '0', pageSize: '20' });
    expect(chips()).toEqual(['الكل', 'غير مقروء (1)', 'تنتظر إجراء *', 'المخزون', 'المطبخ *']);
    press('المطبخ');
    expect(answer([UNREAD], { modules: ['inventory', 'kitchen'] })).toEqual({ waiting: 'true', page: '0', pageSize: '20' });
  });

  it('nothing under a filter: says how to see the others', () => {
    const { el, answer, press } = open();
    answer([READ]);
    press('غير مقروء (1)');
    answer([]);
    expect(words(el)).toContain('لا إشعارات هنا');
    expect(words(el)).toContain('غيّر التصفية لترى غيرها.');
  });

  it('a read that failed says so, and «إعادة المحاولة» asks again', () => {
    const { el, render, answer, press, rows } = open();
    http.expectOne((r) => r.url === LIST).flush(null, { status: 500, statusText: 'x' });
    render();
    expect(words(el)).toContain('تعذّر تحميل الإشعارات.');
    expect(words(el)).not.toContain('لا إشعارات');
    press('إعادة المحاولة');
    answer([DONE]);
    expect(rows().length).toBe(1);
  });

  it('«عرض المزيد» adds the next page, and shows none twice when a new one came in between', () => {
    const { answer, press, says, button } = open();
    answer([UNREAD, READ], { total: 3 });
    press('عرض المزيد');
    expect(answer([READ, DONE], { total: 3 })['page']).toBe('1');
    expect(says()).toEqual(['3 أصناف تحت حد الطلب، غير مقروء', 'صنفان تحت حد الطلب، مقروء', 'صنف تحت حد الطلب، تم']);
    expect(() => button('عرض المزيد')).toThrow();
  });

  it('a next page that failed keeps the rows, and the button asks for it again', () => {
    const { el, answer, press, render, rows } = open();
    answer([UNREAD], { total: 2 });
    press('عرض المزيد');
    http.expectOne((r) => r.url === LIST).flush(null, { status: 500, statusText: 'x' });
    render();
    expect(rows().length).toBe(1);
    expect(words(el)).toContain('تعذّر تحميل المزيد.');
    press('عرض المزيد');
    expect(answer([DONE], { total: 2 })['page']).toBe('1');
    expect(rows().length).toBe(2);
  });

  it('«تحديد الكل كمقروء» marks them all, and the list and the number are read again', () => {
    const { answer, press, says, button } = open();
    answer([UNREAD]);
    press('تحديد الكل كمقروء');
    http.expectOne({ method: 'PUT', url: `${LIST}/read` }).flush(null, { status: 204, statusText: 'No Content' });
    unread.set(0);
    expect(ask).toHaveBeenCalledTimes(1);
    answer([{ ...UNREAD, isUnread: false }]);
    expect(says()).toEqual(['3 أصناف تحت حد الطلب، مقروء']);
    expect(button('تحديد الكل كمقروء').disabled).toBe(true);
  });

  it('a refused mark is said in the server\'s words, and the rows stay as they are', () => {
    const { answer, press, says } = open();
    answer([UNREAD]);
    press('تحديد الكل كمقروء');
    const put: TestRequest = http.expectOne({ method: 'PUT', url: `${LIST}/read` });
    put.flush({ status: 409, title: 'X.Y', detail: 'لم تُحفظ.' }, { status: 409, statusText: 'Conflict' });
    expect(TestBed.inject(ToastBus).messages().map((m) => m.text)).toEqual(['لم تُحفظ.']);
    expect(says()).toEqual(['3 أصناف تحت حد الطلب، غير مقروء']);
  });

  it('opens «إعدادات الإشعارات» over the list, and its close leaves the list as it is', () => {
    const { el, answer, render } = open();
    answer([UNREAD]);
    el.querySelector<HTMLElement>('[data-testid="notifications-settings"] button')!.click();
    render();
    http.expectOne('/api/notifications/kinds').flush([]);
    render();
    const windows = () => [...el.querySelectorAll('[role="dialog"] h2')].map(words);
    expect(windows()).toEqual(['الإشعارات', 'إعدادات الإشعارات']);
    [...el.querySelectorAll<HTMLElement>('[data-testid="drawer-close"]')].at(-1)!.click();
    render();
    expect(windows()).toEqual(['الإشعارات']);
  });
});
