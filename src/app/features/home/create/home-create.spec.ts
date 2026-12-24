import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allowedCreateTypes } from '@core/nav/create-type-rules';
import { CREATE_TYPES } from '@core/nav/create-types';
import { OverlayStack } from '@ui/overlay/overlay-stack';
import { HomeCreate } from './home-create';

const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('HomeCreate', () => {
  let fixture: ComponentFixture<HomeCreate>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const links = (): string[] => [...el().querySelectorAll('[data-create-id]')].map((a) => a.getAttribute('data-create-id')!);
  const button = (name: string): HTMLButtonElement | undefined => [...el().querySelectorAll('button')].find((b) => text(b) === name || b.getAttribute('aria-label') === name);
  const box = (): HTMLInputElement => el().querySelector<HTMLInputElement>('input[type="search"]')!;
  const status = (): string => text(el().querySelector('[role="status"]'));
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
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

  async function show({ phone = false, has = (() => true) as (p: string) => boolean } = {}): Promise<void> {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: phone && q.includes('560'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal('innerWidth', phone ? 390 : 1440);
    fixture = TestBed.createComponent(HomeCreate);
    fixture.componentRef.setInput('types', allowedCreateTypes(has));
    document.body.appendChild(fixture.nativeElement);
    await settle();
  }

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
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
        ['إيراد', 'مصروف', 'تحويل', 'تسوية', 'تحصيل قسط', 'قرض جديد', 'جرد خزينة'],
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
      await type('إيراد');
      expect(links()).toEqual([]);
    });
  });

  describe('on a phone', () => {
    const tabs = (): HTMLButtonElement[] => [...el().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const sheet = (): HTMLElement | null => el().querySelector('[role="dialog"]');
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
