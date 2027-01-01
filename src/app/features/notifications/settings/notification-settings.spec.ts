import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { MyNotificationKind } from '@data/notifications/notification.model';
import { TypedWork } from '@ui/overlay/typed-work';
import { ToastBus } from '@util/toast-bus';
import { NotificationSettingsWindow } from './notification-settings';

const KINDS = '/api/notifications/kinds';
const DAYS = '/api/notifications/days';
const LENDING = '/api/inventory/settings';
const EXCEPTIONS = '/api/settings/exception-notice';
const KITCHEN = '/api/kitchen/settings';
const FINANCE = '/api/finance/settings';

const kind = (n: number, module: string, number: number | null = null, isOn = true): MyNotificationKind => ({ kind: n, module, isOn, number });
const setting = (key: string, value: string) => ({ key, value, category: 'Lending', description: null });

const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('NotificationSettingsWindow', () => {
  let held: string[];
  let http: HttpTestingController;

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(NotificationSettingsWindow);
    const el: HTMLElement = fixture.nativeElement;
    /** A resource has its answer a moment after the request does. */
    const render = async () => {
      fixture.detectChanges();
      await new Promise((done) => setTimeout(done));
      fixture.detectChanges();
    };
    await render();
    const answer = async (method: string, url: string, body: unknown, status = 200) => {
      const asked = http.expectOne((r) => r.method === method && r.url === url);
      asked.flush(body as never, { status, statusText: status < 400 ? 'OK' : 'Refused' });
      await render();
      return asked.request.body as unknown;
    };
    const lose = async (method: string, url: string) => {
      http.expectOne((r) => r.method === method && r.url === url).error(new ProgressEvent('error'));
      await render();
    };
    const at = (n: number) => el.querySelector(`[data-kind="${n}"]`)!;
    /** Each group, then its rows. */
    const shown = () =>
      [...el.querySelectorAll('[data-module]')].flatMap((g) => [
        `# ${words(g.querySelector('h3'))}`,
        ...[...g.querySelectorAll('li')].map((li) => {
          const [turn, field] = [li.querySelector('[role="switch"]'), li.querySelector('input')];
          return [...li.querySelectorAll('.ns__name, .ns__when, .ns__error')].map(words).join(' | ') + (turn ? ` | ${turn.getAttribute('aria-checked')}` : '') + (field ? ` | ${field.value}` : '');
        }),
      ]);
    const turn = async (n: number) => {
      at(n).querySelector<HTMLElement>('[role="switch"]')!.click();
      await render();
    };
    const write = async (n: number, value: string) => {
      const input = at(n).querySelector('input')!;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await render();
    };
    const leave = async (n: number) => {
      at(n).querySelector('input')!.dispatchEvent(new Event('focusout', { bubbles: true }));
      await render();
    };
    const label = (n: number) => at(n).querySelector('input')!.getAttribute('aria-label');
    const tabs = () => [...el.querySelectorAll('[role="tab"]')].map(words);
    const tab = async (label: string) => {
      [...el.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => words(t) === label)!.click();
      await render();
    };
    const toasts = () => TestBed.inject(ToastBus).messages().map((m) => m.text);
    return { fixture, el, render, answer, lose, shown, turn, write, leave, label, tabs, tab, toasts };
  }

  /** The three places the days live in, as an API nobody changed answers. */
  const days = async (w: Awaited<ReturnType<typeof open>>) => {
    await w.answer('GET', DAYS, [{ kind: 1, days: 3 }, { kind: 3, days: 30 }]);
    await w.answer('GET', LENDING, [setting('Lending.DueSoonDays', '7'), setting('Lending.OpenFollowUpDays', '180'), setting('Lending.PledgeRequired', 'true')]);
    await w.answer('GET', EXCEPTIONS, { days: 7 });
  };

  beforeEach(() => {
    held = [];
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('shows what the person can receive, by module, each with when it is sent, and no days for everyone', async () => {
    const w = await open();
    await w.answer('GET', KINDS, [kind(11, 'inventory'), kind(13, 'inventory', 7), kind(14, 'inventory', 180, false), kind(1, 'sponsorships', 2), kind(25, 'kitchen'), kind(39, 'me', 1), kind(40, 'me', 7), kind(99, 'inventory')]);
    expect(w.shown()).toEqual([
      '# الكفالات',
      'موعد دفع الكفيل | قبل الموعد بيومين، ثم عند التأخر | true',
      '# المخزون',
      'صنف تحت حد الطلب | عند النقص | true',
      'موعد إرجاع جهاز | قبل الموعد بـ 7 أيام، ثم عند التأخر | true',
      'إعارة مفتوحة تحتاج متابعة | بعد 180 يومًا | false',
      '# المطبخ',
      'أمر شراء للمطبخ ينتظر التأكيد | إذا طال انتظاره | true',
      '# لي',
      'مسوداتك التي لم تكتمل | بعد يوم واحد | true',
      'استثناء في صلاحياتك ينتهي قريبًا | قبل النهاية بـ 7 أيام | true',
    ]);
    expect(w.tabs()).toEqual([]);
  });

  it('turns a kind off and on for the person, and says so once it is in', async () => {
    const w = await open();
    await w.answer('GET', KINDS, [kind(11, 'inventory')]);
    await w.turn(11);
    expect(w.shown()[1]).toBe('صنف تحت حد الطلب | عند النقص | true');
    await w.turn(11); // on its way: not asked twice
    expect(await w.answer('PUT', `${KINDS}/11`, null)).toEqual({ isOn: false });
    expect(w.shown()[1]).toBe('صنف تحت حد الطلب | عند النقص | false');
    await w.turn(11);
    expect(await w.answer('PUT', `${KINDS}/11`, null)).toEqual({ isOn: true });
    expect(w.toasts()).toEqual(['لن يصلك هذا الإشعار بعد الآن', 'سيصلك هذا الإشعار']);
  });

  it('leaves the switch as it is when the change is refused, and says why', async () => {
    const w = await open();
    await w.answer('GET', KINDS, [kind(11, 'inventory')]);
    await w.turn(11);
    await w.answer('PUT', `${KINDS}/11`, { title: 'Notification.KindNotFound', status: 404, detail: 'هذا النوع من الإشعارات غير موجود.' }, 404);
    expect(w.shown()[1]).toBe('صنف تحت حد الطلب | عند النقص | true');
    expect(w.toasts()).toEqual(['هذا النوع من الإشعارات غير موجود.']);
  });

  describe('a change whose answer was lost', () => {
    const LOST = (what: string) => `انقطع الاتصال قبل وصول الرد، وقد يكون ${what}. راجع حالته قبل المحاولة مرة أخرى.`;
    const DONE = (what: string) => `انقطع الاتصال قبل وصول الرد، ثم تبيّن أن ${what}. لا حاجة إلى إعادة المحاولة.`;

    it.each([
      ['was made', false, DONE('التغيير حُفظ')],
      ['was not made', true, LOST('التغيير حُفظ')],
    ])('a kind turned off: read again, it %s', async (_, isOn, said) => {
      const w = await open();
      await w.answer('GET', KINDS, [kind(11, 'inventory')]);
      await w.turn(11);
      await w.lose('PUT', `${KINDS}/11`);
      await w.answer('GET', KINDS, [kind(11, 'inventory', null, isOn)]);
      expect(w.shown()[1]).toBe(`صنف تحت حد الطلب | عند النقص | ${isOn}`);
      expect(w.toasts()).toEqual([said]);
    });

    it('a kind that could not be read again stays as it was, and it is said', async () => {
      const w = await open();
      await w.answer('GET', KINDS, [kind(11, 'inventory')]);
      await w.turn(11);
      await w.lose('PUT', `${KINDS}/11`);
      await w.lose('GET', KINDS);
      expect(w.shown()[1]).toBe('صنف تحت حد الطلب | عند النقص | true');
      expect(w.toasts()).toEqual([LOST('التغيير حُفظ')]);
    });

    /** «المواعيد للجميع» with the answer of a 5 written for kind 1 lost. */
    const lostNumber = async () => {
      held = ['Notifications.Settings.Manage'];
      const w = await open();
      await w.answer('GET', KINDS, []);
      await w.tab('المواعيد للجميع');
      await w.answer('GET', DAYS, [{ kind: 1, days: 3 }]);
      await w.answer('GET', EXCEPTIONS, { days: 7 });
      await w.write(1, '5');
      expect(TestBed.inject(TypedWork).any()).toBe(true);
      await w.leave(1);
      await w.lose('PUT', `${DAYS}/1`);
      return w;
    };

    it('a number: read again, it was saved', async () => {
      const w = await lostNumber();
      await w.answer('GET', DAYS, [{ kind: 1, days: 5 }]);
      await w.answer('GET', EXCEPTIONS, { days: 7 });
      expect(w.shown()[1]).toBe('موعد دفع الكفيل | قبل الموعد بـ 5 أيام، ثم عند التأخر | 5');
      // Saved, though its field is still there: a press on a push asks nothing about it.
      expect(TestBed.inject(TypedWork).any()).toBe(false);
      expect(w.toasts()).toEqual([DONE('الرقم حُفظ')]);
    });

    it('a number: read again, it was not saved; what was written stays, and it is said under it', async () => {
      const w = await lostNumber();
      await w.answer('GET', DAYS, [{ kind: 1, days: 3 }]);
      await w.answer('GET', EXCEPTIONS, { days: 7 });
      expect(w.shown()[1]).toBe(`موعد دفع الكفيل | قبل الموعد بـ 3 أيام، ثم عند التأخر | ${LOST('الرقم حُفظ')} | 5`);
      expect(w.toasts()).toEqual([]);
    });

    it('a number that could not be read again: it is said, and the numbers stay on screen', async () => {
      const w = await lostNumber();
      await w.answer('GET', EXCEPTIONS, { days: 7 });
      await w.lose('GET', DAYS);
      expect(w.shown()[1]).toBe(`موعد دفع الكفيل | قبل الموعد بـ 3 أيام، ثم عند التأخر | ${LOST('الرقم حُفظ')} | 5`);
    });

    it.each([
      ['kitchen', 19, KITCHEN, KITCHEN, { mealsExpiringHours: 24 }, { mealsExpiringHours: 48 }],
      ['finance', 32, FINANCE, `${FINANCE}/Finance.Accounts.CheckAfterDays`, [setting('Finance.Accounts.CheckAfterDays', '24')], [setting('Finance.Accounts.CheckAfterDays', '48')]],
    ])('a number of the %s: read again where it lives', async (_, n, read, sent, before, after) => {
      held = ['Notifications.Settings.Manage', ...(n === 19 ? ['Kitchen.Settings.View', 'Kitchen.Settings.Update'] : ['Finance.Settings.Manage'])];
      const w = await open();
      const all = async (numbers: unknown) => {
        await w.answer('GET', DAYS, []);
        await w.answer('GET', EXCEPTIONS, { days: 7 });
        await w.answer('GET', read, numbers);
      };
      await w.answer('GET', KINDS, []);
      await w.tab('المواعيد للجميع');
      await all(before);
      await w.write(n, '48');
      await w.leave(n);
      await w.lose('PUT', sent);
      await all(before);
      expect(w.shown()[1]).toContain(` | ${LOST('الرقم حُفظ')} | 48`);
      await w.leave(n);
      await w.lose('PUT', sent);
      await all(after);
      expect(w.toasts()).toEqual([DONE('الرقم حُفظ')]);
    });

    it('a number of a window that was closed: in a toast', async () => {
      held = ['Notifications.Settings.Manage'];
      const w = await open();
      await w.answer('GET', KINDS, []);
      await w.tab('المواعيد للجميع');
      await w.answer('GET', DAYS, [{ kind: 1, days: 3 }]);
      await w.answer('GET', EXCEPTIONS, { days: 7 });
      await w.write(1, '5');
      await w.leave(1);
      const sent = http.expectOne(`${DAYS}/1`);
      w.fixture.destroy();
      sent.error(new ProgressEvent('error'));
      http.expectOne(EXCEPTIONS).flush({ days: 7 });
      http.expectOne(DAYS).error(new ProgressEvent('error'));
      expect(w.toasts()).toEqual([LOST('الرقم حُفظ')]);
    });
  });

  it('reads the kinds again after a failure', async () => {
    const w = await open();
    await w.answer('GET', KINDS, null, 500);
    w.el.querySelector<HTMLElement>('[data-testid="load-retry"] button')!.click();
    await w.render();
    await w.answer('GET', KINDS, [kind(11, 'inventory')]);
    expect(w.shown()).toHaveLength(2);
  });

  it('shows whoever may set them the days for everyone, from the three places they live in', async () => {
    held = ['Notifications.Settings.Manage', 'Inventory.Settings.Manage'];
    const w = await open();
    await w.answer('GET', KINDS, []);
    expect(w.tabs()).toEqual(['ما يصلني', 'المواعيد للجميع']);
    await w.tab('المواعيد للجميع');
    await days(w);
    expect(w.shown()).toEqual([
      '# الكفالات',
      'موعد دفع الكفيل | قبل الموعد بـ 3 أيام، ثم عند التأخر | 3',
      'كفالة تنتهي قريبًا | قبل النهاية بـ 30 يومًا، ثم في يومها | 30',
      '# المخزون',
      'موعد إرجاع جهاز | قبل الموعد بـ 7 أيام، ثم عند التأخر | 7',
      'إعارة مفتوحة تحتاج متابعة | بعد 180 يومًا | 180',
      '# الموظفون',
      'استثناء صلاحية ينتهي قريبًا | قبل النهاية بـ 7 أيام | 7',
    ]);
  });

  it('asks nothing of a module for a person who may not change its settings', async () => {
    held = ['Notifications.Settings.Manage', 'Kitchen.Settings.View'];
    const w = await open();
    await w.answer('GET', KINDS, []);
    await w.tab('المواعيد للجميع');
    await w.answer('GET', DAYS, [{ kind: 1, days: 3 }]);
    await w.answer('GET', EXCEPTIONS, { days: 7 });
    expect(w.shown()).toHaveLength(4);
  });

  it('saves a number where it lives when its field is left', async () => {
    held = ['Notifications.Settings.Manage', 'Inventory.Settings.Manage'];
    const w = await open();
    await w.answer('GET', KINDS, []);
    await w.tab('المواعيد للجميع');
    await days(w);
    await w.leave(1); // as it was: nothing is sent
    await w.write(1, '2');
    await w.leave(1);
    expect(await w.answer('PUT', `${DAYS}/1`, null)).toEqual({ days: 2 });
    expect(w.shown()[1]).toBe('موعد دفع الكفيل | قبل الموعد بيومين، ثم عند التأخر | 2');
    await w.write(13, '0');
    await w.leave(13);
    expect(await w.answer('PUT', `${LENDING}/Lending.DueSoonDays`, null)).toEqual({ value: '0' });
    await w.write(14, '400');
    await w.leave(14);
    expect(await w.answer('PUT', `${LENDING}/Lending.OpenFollowUpDays`, null)).toEqual({ value: '400' });
    await w.write(37, '1');
    await w.leave(37);
    expect(await w.answer('PUT', EXCEPTIONS, null)).toEqual({ days: 1 });
    expect(w.shown().at(-1)).toBe('استثناء صلاحية ينتهي قريبًا | قبل النهاية بيوم واحد | 1');
    expect(w.toasts()).toEqual(['حُفظ', 'حُفظ', 'حُفظ', 'حُفظ']);
  });

  it('shows the hours and the days that the kitchen keeps, and saves each alone in its settings', async () => {
    held = ['Notifications.Settings.Manage', 'Kitchen.Settings.View', 'Kitchen.Settings.Update'];
    const w = await open();
    await w.answer('GET', KINDS, []);
    await w.tab('المواعيد للجميع');
    await w.answer('GET', DAYS, []);
    await w.answer('GET', EXCEPTIONS, { days: 7 });
    await w.answer('GET', KITCHEN, { defaultWarehouseId: 'w1', defaultWarehouseNameAr: 'مخزن', mealsExpiringHours: 24, draftOrderDays: 3, lineShortDays: 3, lineFinishDays: 1 });
    expect(w.shown().slice(0, 5)).toEqual([
      '# المطبخ',
      'وجبات تنتهي صلاحيتها | قبلها بـ 24 ساعة | 24',
      'بند إنتاج تنقصه مواد | قبل موعده بـ 3 أيام | 3',
      'بند إنتاج لم يُنهَ | بعد يوم واحد | 1',
      'أمر شراء للمطبخ ينتظر التأكيد | بعد 3 أيام | 3',
    ]);
    expect([19, 21, 23, 25].map((n) => w.label(n))).toEqual([
      'وجبات تنتهي صلاحيتها، بالساعات', 'بند إنتاج تنقصه مواد، بالأيام', 'بند إنتاج لم يُنهَ، بالأيام', 'أمر شراء للمطبخ ينتظر التأكيد، بالأيام',
    ]);
    await w.write(19, '169');
    await w.leave(19);
    expect(w.shown()[1]).toBe('وجبات تنتهي صلاحيتها | قبلها بـ 24 ساعة | اكتب رقمًا من 1 إلى 168. | 169');
    for (const [n, value, sent] of [
      [19, '2', { mealsExpiringHours: 2 }],
      [21, '5', { lineShortDays: 5 }],
      [23, '365', { lineFinishDays: 365 }],
      [25, '11', { draftOrderDays: 11 }],
    ] as const) {
      await w.write(n, value);
      await w.leave(n);
      expect(await w.answer('PUT', KITCHEN, {})).toEqual({ defaultWarehouseId: null, ...sent });
    }
    expect(w.shown()[1]).toBe('وجبات تنتهي صلاحيتها | قبلها بساعتين | 2');
  });

  it('shows the days that the finance keeps, and saves them in its settings', async () => {
    held = ['Notifications.Settings.Manage', 'Finance.Settings.Manage'];
    const w = await open();
    await w.answer('GET', KINDS, []);
    await w.tab('المواعيد للجميع');
    await w.answer('GET', DAYS, []);
    await w.answer('GET', EXCEPTIONS, { days: 7 });
    await w.answer('GET', FINANCE, [setting('Finance.AttachmentMaxMb', '10'), setting('Finance.Accounts.CheckAfterDays', '30')]);
    expect(w.shown().slice(0, 2)).toEqual(['# الحسابات', 'حساب لم يُراجَع | بعد 30 يومًا | 30']);
    expect(w.label(32)).toBe('حساب لم يُراجَع، بالأيام');
    await w.write(32, '366');
    await w.leave(32);
    expect(w.shown()[1]).toBe('حساب لم يُراجَع | بعد 30 يومًا | اكتب رقمًا من 1 إلى 365. | 366');
    await w.write(32, '45');
    await w.leave(32);
    expect(await w.answer('PUT', `${FINANCE}/Finance.Accounts.CheckAfterDays`, null)).toEqual({ value: '45' });
    expect(w.shown()[1]).toBe('حساب لم يُراجَع | بعد 45 يومًا | 45');
  });

  it('has no row for a number that an older API does not send', async () => {
    held = ['Notifications.Settings.Manage', 'Kitchen.Settings.View', 'Kitchen.Settings.Update', 'Finance.Settings.Manage'];
    const w = await open();
    await w.answer('GET', KINDS, []);
    await w.tab('المواعيد للجميع');
    await w.answer('GET', DAYS, [{ kind: 1, days: 3 }]);
    await w.answer('GET', EXCEPTIONS, { days: 7 });
    await w.answer('GET', KITCHEN, { defaultWarehouseId: null, defaultWarehouseNameAr: null });
    await w.answer('GET', FINANCE, [setting('Finance.AttachmentMaxMb', '10')]);
    expect(w.shown()).toHaveLength(4);
  });

  it('sends no number outside the limits of its kind, and says them under it', async () => {
    held = ['Notifications.Settings.Manage', 'Inventory.Settings.Manage'];
    const w = await open();
    await w.answer('GET', KINDS, []);
    await w.tab('المواعيد للجميع');
    await days(w);
    for (const wrong of ['0', '366', '1.5', '']) {
      await w.write(1, wrong);
      await w.leave(1);
      expect(w.shown()[1]).toBe(`موعد دفع الكفيل | قبل الموعد بـ 3 أيام، ثم عند التأخر | اكتب رقمًا من 1 إلى 365. | ${wrong}`);
    }
    await w.write(1, '3');
    await w.leave(1);
    expect(w.shown()[1]).toBe('موعد دفع الكفيل | قبل الموعد بـ 3 أيام، ثم عند التأخر | 3');
  });

  it('keeps what was written when the API refuses it, says why, and sends it again when the field is left again', async () => {
    held = ['Notifications.Settings.Manage'];
    const w = await open();
    await w.answer('GET', KINDS, []);
    await w.tab('المواعيد للجميع');
    await w.answer('GET', DAYS, [{ kind: 1, days: 3 }]);
    await w.answer('GET', EXCEPTIONS, { days: 7 });
    await w.write(1, '5');
    await w.leave(1);
    await w.answer('PUT', `${DAYS}/1`, { title: 'Validation.Failed', status: 400, detail: 'x', errors: { Days: ['عدد الأيام من 1 إلى 365.'] } }, 400);
    expect(w.shown()[1]).toBe('موعد دفع الكفيل | قبل الموعد بـ 3 أيام، ثم عند التأخر | عدد الأيام من 1 إلى 365. | 5');
    await w.leave(1);
    await w.answer('PUT', `${DAYS}/1`, null);
    expect(w.shown()[1]).toBe('موعد دفع الكفيل | قبل الموعد بـ 5 أيام، ثم عند التأخر | 5');
  });

  it('reads the kinds after a number that is still being saved, so they never show the old one', async () => {
    held = ['Notifications.Settings.Manage'];
    const w = await open();
    await w.answer('GET', KINDS, [kind(1, 'sponsorships', 3)]);
    await w.tab('المواعيد للجميع');
    await w.answer('GET', DAYS, [{ kind: 1, days: 3 }]);
    await w.answer('GET', EXCEPTIONS, { days: 7 });
    await w.write(1, '5');
    await w.leave(1);
    await w.tab('ما يصلني');
    http.expectNone(KINDS);
    await w.answer('PUT', `${DAYS}/1`, null);
    await w.answer('GET', KINDS, [kind(1, 'sponsorships', 5)]);
    expect(w.shown()).toEqual(['# الكفالات', 'موعد دفع الكفيل | قبل الموعد بـ 5 أيام، ثم عند التأخر | true']);
  });
});
