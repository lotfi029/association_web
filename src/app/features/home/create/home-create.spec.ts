import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allowedCreateTypes } from '@core/nav/create-type-rules';
import { CREATE_TYPES } from '@core/nav/create-types';
import { HomeCreate } from './home-create';

const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('HomeCreate', () => {
  let fixture: ComponentFixture<HomeCreate>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const links = (): string[] => [...el().querySelectorAll('[data-create-id]')].map((a) => a.getAttribute('data-create-id')!);
  const button = (name: string): HTMLButtonElement | undefined => [...el().querySelectorAll('button')].find((b) => text(b) === name || b.getAttribute('aria-label') === name);
  const box = (): HTMLInputElement => el().querySelector<HTMLInputElement>('input[type="search"]')!;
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
      expect(text(el().querySelector('[role="status"]'))).toBe('لا يوجد مستند بهذا الاسم.');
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
      tabs()[3].click();
      await settle();
      expect(inSheet()).toEqual(['family', 'employee']);
    });

    it('closes on Escape and on its button, and starts clean the next time', async () => {
      await show({ phone: true });
      await press('ابحث في كل الأنواع');
      await type('هدر');
      await escape(box());
      expect(sheet()).toBeNull();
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
