import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allowedCreateTypes } from '@core/nav/create-type-rules';
import { CREATE_TYPES } from '@core/nav/create-types';
import { PermissionService } from '@core/permissions/permission.service';
import { OverlayStack } from '@ui/overlay/overlay-stack';
import { HomeCreate } from './home-create';

const PREFERENCES = '/api/employees/me/preferences';
const COUNT = '[data-testid="home-create-count"]';
const FULL = 'أزرارك ستة. أزل واحدًا أولًا.';
const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('HomeCreate', () => {
  let fixture: ComponentFixture<HomeCreate>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const links = (): string[] => [...el().querySelectorAll('[data-create-id]')].map((a) => a.getAttribute('data-create-id')!);
  const button = (name: string): HTMLButtonElement | undefined => [...el().querySelectorAll('button')].find((b) => text(b) === name || b.getAttribute('aria-label') === name);
  const box = (): HTMLInputElement => el().querySelector<HTMLInputElement>('input[type="search"]')!;
  const status = (): string => text(el().querySelector('[role="status"]'));
  /** The person's create pins on the server; `refuse` makes it refuse the next save. */
  let server: { pins: readonly string[]; refuse: boolean };
  const answer = (): void => {
    const http = TestBed.inject(HttpTestingController);
    const lists = () => ({ menuPins: [], createPins: server.pins, reportPins: [] });
    http.match({ method: 'GET', url: PREFERENCES }).forEach((r) => r.flush(lists()));
    for (const put of http.match({ method: 'PUT', url: `${PREFERENCES}/createPins` })) {
      if (server.refuse) {
        put.error(new ProgressEvent('error'));
        continue;
      }
      server.pins = (put.request.body as { ids: readonly string[] }).ids;
      put.flush(lists());
    }
  };
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    answer();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const type = async (value: string): Promise<void> => {
    box().value = value;
    box().dispatchEvent(new Event('input'));
    await settle();
  };
  const escape = async (from: Element): Promise<void> => {
    from.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
  };
  const press = async (name: string): Promise<void> => {
    button(name)!.focus();
    button(name)!.click();
    await settle();
  };

  /** The pin button of a type, in the list on screen. */
  const pin = (id: string): HTMLButtonElement => el().querySelector(`[data-create-id="${id}"]`)!.closest('li')!.querySelector('button')!;
  const pressPin = async (id: string): Promise<void> => {
    pin(id).focus();
    pin(id).click();
    await settle();
  };
  const holding = (...held: string[]) => (p: string) => held.includes(p);
  const keeper = holding('Inventory.StockEntries.Create', 'Inventory.StockEntries.View');

  async function show({ phone = false, has = (() => true) as (p: string) => boolean, pinned = [] as readonly string[] } = {}): Promise<void> {
    server = { pins: pinned, refuse: false };
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: phone && q.includes('560'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal('innerWidth', phone ? 390 : 1440);
    fixture = TestBed.createComponent(HomeCreate);
    fixture.componentRef.setInput('types', allowedCreateTypes(has));
    document.body.appendChild(fixture.nativeElement);
    await settle();
  }

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: PermissionService, useValue: { employeeId: () => 'sara' } }] });
  });
  afterEach(() => {
    fixture.nativeElement.remove();
    vi.unstubAllGlobals();
  });

  describe('on a computer', () => {
    it('shows the six usual types as links with their full names', async () => {
      await show();
      expect(text(el().querySelector('h2'))).toBe('ماذا تريد أن تضيف؟');
      expect(links()).toEqual(['stock-issue', 'expense', 'production-line', 'stock-receipt', 'income', 'meal-distribution']);
      const first = el().querySelector('[data-create-id="stock-issue"]')!;
      expect(first.getAttribute('href')).toBe('/inventory/documents?tab=si&new=1&type=StockIssue');
      expect(text(first)).toContain('صرف أصناف');
      expect(text(first)).toContain('لأسرة أو استخدام داخلي');
    });

    it('opens every type in place by group, and closes it again', async () => {
      await show();
      expect(button('كل الأنواع')?.getAttribute('aria-expanded')).toBe('false');
      await press('كل الأنواع');
      expect(links()).toEqual(CREATE_TYPES.map((t) => t.id));
      expect([...el().querySelectorAll('h3')].map(text)).toEqual(['المخزون', 'الحسابات', 'المطبخ', 'الأشخاص']);
      // Under its group's title a type has its short name.
      expect([...el().querySelectorAll('h3 + ul')].map((list) => [...list.querySelectorAll('b')].map(text))).toEqual([
        ['استلام', 'صرف', 'تحويل', 'تسوية', 'إعارة', 'أمر شراء', 'رصيد أول المدة'],
        ['قبض', 'صرف', 'تحويل', 'تسوية بسيطة', 'تحصيل قسط', 'قرض جديد', 'جرد خزينة'],
        ['بند إنتاج', 'صرف وجبات', 'هدر وجبات', 'مرتجع للمخزن', 'إتلاف مواد'],
        ['أسرة جديدة', 'موظف جديد'],
      ]);
      expect(button('إغلاق القائمة')?.getAttribute('aria-expanded')).toBe('true');
      await press('إغلاق القائمة');
      expect(links()).toHaveLength(6);
    });

    it('shows the results while there is text, even with the full list open', async () => {
      await show();
      await type('هدر');
      expect(links()).toEqual(['meal-waste']);
      await type('');
      expect(links()).toHaveLength(6);
      await press('كل الأنواع');
      await type('خزينه');
      expect(links()).toEqual(['cash-count']);
      expect(el().querySelector('h3')).toBeNull();
    });

    it('says when no document has that name', async () => {
      await show();
      await type('قطار');
      expect(links()).toEqual([]);
      expect(text(el().querySelector('[data-testid="home-create-results"]'))).toBe('لا يوجد مستند بهذا الاسم.');
    });

    it('announces the number of matches from one region that is always there', async () => {
      await show();
      const region = el().querySelector('[role="status"]');
      expect(region).not.toBeNull();
      expect(status()).toBe('');
      await type('تسوية');
      expect(status()).toBe('نتيجتان');
      await type('هدر');
      expect(status()).toBe('نتيجة واحدة');
      await type('المطبخ');
      expect(status()).toBe('5 نتائج');
      await type('قطار');
      expect(status()).toBe('لا يوجد مستند بهذا الاسم.');
      expect(el().querySelectorAll('[role="status"]')).toHaveLength(1);
      expect(el().querySelector('[role="status"]')).toBe(region);
    });

    it('Escape clears the search and keeps the focus in it', async () => {
      await show();
      box().focus();
      await type('هدر');
      await escape(box());
      expect(box().value).toBe('');
      expect(links()).toHaveLength(6);
      expect(document.activeElement).toBe(box());
    });

    it('Escape on a type of the full list closes the list and gives the focus to its button', async () => {
      await show();
      await press('كل الأنواع');
      const link = el().querySelector<HTMLElement>('[data-create-id="employee"]')!;
      link.focus();
      await escape(link);
      expect(links()).toHaveLength(6);
      expect(document.activeElement).toBe(button('كل الأنواع'));
    });

    it('Escape with the list open and text typed clears both and keeps the focus', async () => {
      await show();
      await press('كل الأنواع');
      box().focus();
      await type('هدر');
      await escape(box());
      expect(box().value).toBe('');
      expect(el().querySelector('h3')).toBeNull();
      expect(links()).toHaveLength(6);
      expect(document.activeElement).toBe(box());
    });

    it('Escape closes the list after a click on an empty part of the page, and takes no focus', async () => {
      await show();
      await press('كل الأنواع');
      (document.activeElement as HTMLElement).blur();
      await escape(document.body);
      expect(links()).toHaveLength(6);
      expect(document.activeElement).toBe(document.body);
    });

    it('leaves Escape to a window, a menu or the search that is open over the page', async () => {
      await show();
      await press('كل الأنواع');
      const stack = TestBed.inject(OverlayStack);
      const above = Symbol('window');
      stack.push(above);
      await escape(document.body);
      expect(links()).toHaveLength(21);
      stack.pop(above);
      await escape(document.body);
      expect(links()).toHaveLength(6);
    });

    it('Escape on a result gives the focus back to the search', async () => {
      await show();
      await type('هدر');
      const link = el().querySelector<HTMLElement>('[data-create-id="meal-waste"]')!;
      link.focus();
      await escape(link);
      expect(document.activeElement).toBe(box());
    });

    it('shows only what the person may create, with no empty group', async () => {
      const held = ['HR.Employees.Create', 'HR.Employees.View', 'Finance.Loans.Manage', 'Finance.Loans.View'];
      await show({ has: (p) => held.includes(p) });
      expect(links()).toEqual([]);
      await press('كل الأنواع');
      expect(links()).toEqual(['loan', 'employee']);
      expect([...el().querySelectorAll('h3')].map(text)).toEqual(['الحسابات', 'الأشخاص']);
      await type('قبض');
      expect(links()).toEqual([]);
    });
  });

  describe('the pins', () => {
    it('pinning a type adds it after the buttons already there, and unpinning removes it', async () => {
      await show({ has: keeper });
      expect(links()).toEqual(['stock-issue', 'stock-receipt']);
      await press('كل الأنواع');
      await pressPin('stock-transfer');
      await press('إغلاق القائمة');
      expect(links()).toEqual(['stock-issue', 'stock-receipt', 'stock-transfer']);
      expect(server.pins).toEqual(['stock-issue', 'stock-receipt', 'stock-transfer']);
      await press('كل الأنواع');
      await pressPin('stock-issue');
      await press('إغلاق القائمة');
      expect(links()).toEqual(['stock-receipt', 'stock-transfer']);
      expect(server.pins).toEqual(['stock-receipt', 'stock-transfer']);
    });

    it('says how many of six are pinned, beside the list', async () => {
      await show({ has: keeper });
      expect(el().querySelector(COUNT)).toBeNull();
      await press('كل الأنواع');
      expect(text(el().querySelector(COUNT))).toBe('ثبّت ما تستخدمه كثيرًا ليظهر في أزرارك: 2 من 6');
      await pressPin('stock-transfer');
      expect(text(el().querySelector(COUNT))).toBe('ثبّت ما تستخدمه كثيرًا ليظهر في أزرارك: 3 من 6');
      await type('صرف');
      expect(text(el().querySelector(COUNT))).toContain('3 من 6');
    });

    it('refuses a seventh with a sentence beside the count, read out each time, until one is removed', async () => {
      await show();
      await press('كل الأنواع');
      expect(text(el().querySelector(COUNT))).toContain('6 من 6');
      await pressPin('loan');
      expect(text(el().querySelector(COUNT))).toContain(FULL);
      expect(status()).toBe(FULL);
      expect(pin('loan').getAttribute('aria-pressed')).toBe('false');
      expect(server.pins).toEqual([]);
      // A screen reader reads what is added to the region: the same sentence again is a new node.
      const said = el().querySelector('[role="status"]')!.firstElementChild;
      await pressPin('family');
      expect(status()).toBe(FULL);
      expect(el().querySelector('[role="status"]')!.firstElementChild).not.toBe(said);
      await pressPin('expense');
      expect(text(el())).not.toContain(FULL);
      await pressPin('loan');
      expect(server.pins).toEqual(['stock-issue', 'production-line', 'stock-receipt', 'income', 'meal-distribution', 'loan']);
      await press('إغلاق القائمة');
      expect(links()).toEqual(server.pins);
    });

    it('a type found by the search is refused in the same place, and the sentence leaves with the search', async () => {
      await show();
      await type('المطبخ');
      expect(status()).toBe('5 نتائج');
      await pressPin('meal-waste');
      expect(status()).toBe(FULL);
      expect(text(el().querySelector(COUNT))).toContain(FULL);
      await type('هدر');
      expect(status()).toBe('نتيجة واحدة');
      expect(text(el())).not.toContain(FULL);
    });

    it('with the last pin removed the usual buttons are back, and the list says so', async () => {
      await show({ pinned: ['loan'] });
      expect(links()).toEqual(['loan']);
      await press('كل الأنواع');
      await pressPin('loan');
      expect(server.pins).toEqual([]);
      expect(status()).toBe('لم يبقَ زر مثبّت، فعادت الأزرار المعتادة.');
      expect(text(el().querySelector(COUNT))).toContain('6 من 6');
    });

    it('shows the same buttons on another device, in the order they were pinned', async () => {
      await show({ pinned: ['loan', 'stock-receipt'] });
      expect(links()).toEqual(['loan', 'stock-receipt']);
    });

    it('leaves out a pinned type the person can no longer create, and does not count it', async () => {
      await show({ has: keeper, pinned: ['loan', 'stock-transfer'] });
      expect(links()).toEqual(['stock-transfer']);
      await press('كل الأنواع');
      expect(text(el().querySelector(COUNT))).toContain('1 من 6');
      await pressPin('stock-issue');
      expect(server.pins).toEqual(['loan', 'stock-transfer', 'stock-issue']);
    });

    it('a change the server refuses is put back', async () => {
      await show();
      await press('كل الأنواع');
      server.refuse = true;
      await pressPin('expense');
      expect(pin('expense').getAttribute('aria-pressed')).toBe('true');
      expect(text(el().querySelector(COUNT))).toContain('6 من 6');
    });
  });

  describe('on a phone', () => {
    const tabs = (): HTMLButtonElement[] => [...el().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const sheet = (): HTMLElement | null => el().querySelector('[role="dialog"]');
    const pressPinInSheet = async (id: string): Promise<void> => {
      sheet()!.querySelector(`[data-create-id="${id}"]`)!.closest('li')!.querySelector('button')!.click();
      await settle();
    };
    const inSheet = (): string[] => [...(sheet()?.querySelectorAll('[data-create-id]') ?? [])].map((a) => a.getAttribute('data-create-id')!);

    it('shows the six and one button; the search waits in the sheet', async () => {
      await show({ phone: true });
      expect(links()).toHaveLength(6);
      expect(box()).toBeNull();
      expect(sheet()).toBeNull();
      await press('ابحث في كل الأنواع');
      expect(text(sheet()?.querySelector('h2'))).toBe('كل الأنواع');
      expect(tabs().map(text)).toEqual(['المخزون', 'الحسابات', 'المطبخ', 'الأشخاص']);
      expect(inSheet()).toEqual(CREATE_TYPES.filter((t) => t.group === 'inventory').map((t) => t.id));
      expect(text(sheet()?.querySelector('[data-create-id="stock-transfer"]'))).toContain('تحويل أصناف');
    });

    it('has the pins in the sheet, with the count and the refusal at its foot', async () => {
      await show({ phone: true });
      await press('ابحث في كل الأنواع');
      const foot = () => text(sheet()?.querySelector('.ams-drawer__foot'));
      expect(foot()).toContain('6 من 6');
      await pressPinInSheet('stock-transfer');
      expect(foot()).toContain(FULL);
      expect(text(sheet()?.querySelector('[role="status"]'))).toBe(FULL);
      await pressPinInSheet('stock-issue');
      await pressPinInSheet('stock-transfer');
      expect(foot()).toBe('ثبّت ما تستخدمه كثيرًا ليظهر في أزرارك: 6 من 6');
      await press('إغلاق');
      expect(links()).toEqual(['expense', 'production-line', 'stock-receipt', 'income', 'meal-distribution', 'stock-transfer']);
    });

    it('typing searches every group, and a tab clears the text', async () => {
      await show({ phone: true });
      await press('ابحث في كل الأنواع');
      await type('تسوية');
      expect(inSheet()).toEqual(['stock-adjustment', 'entry']);
      expect(tabs().every((t) => t.getAttribute('aria-selected') === 'false')).toBe(true);
      // The tab that was open before the search answers as well.
      tabs()[0].click();
      await settle();
      expect(box().value).toBe('');
      expect(inSheet()).toHaveLength(7);
      await type('قطار');
      expect(text(sheet()?.querySelector('[role="status"]'))).toBe('لا يوجد مستند بهذا الاسم.');
      expect(sheet()?.querySelectorAll('[role="status"]')).toHaveLength(1);
      tabs()[3].click();
      await settle();
      expect(inSheet()).toEqual(['family', 'employee']);
    });

    it('a chosen tab points at its panel, and no tab points at one while searching', async () => {
      await show({ phone: true });
      await press('ابحث في كل الأنواع');
      const panel = tabs()[0].getAttribute('aria-controls')!;
      expect(document.getElementById(panel)?.getAttribute('role')).toBe('tabpanel');
      await type('هدر');
      expect(tabs().map((t) => t.getAttribute('aria-controls'))).toEqual([null, null, null, null]);
    });

    it('closes on Escape and on its button, and starts clean the next time', async () => {
      await show({ phone: true });
      await press('ابحث في كل الأنواع');
      await type('هدر');
      await escape(box());
      expect(sheet()).toBeNull();
      expect(document.activeElement).toBe(button('ابحث في كل الأنواع'));
      await press('ابحث في كل الأنواع');
      expect(box().value).toBe('');
      await press('إغلاق');
      expect(sheet()).toBeNull();
    });

    it('has a tab only for a group with a type in it', async () => {
      const held = ['HR.Employees.Create', 'HR.Employees.View'];
      await show({ phone: true, has: (p) => held.includes(p) });
      await press('ابحث في كل الأنواع');
      expect(tabs().map(text)).toEqual(['الأشخاص']);
      expect(inSheet()).toEqual(['employee']);
    });
  });
});
