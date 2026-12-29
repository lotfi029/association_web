import type { HttpRequest } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { InventoryPermissions } from '@core/permissions/permissions';
import { DEVICES, lent, unit, unitDetail } from './device.fixture';
import { DevicePage } from './device-page';
import { Manage, openScreen, Refusal, Rows, View, type Answer } from './lending.fixture';
import { LendingUnitsTab } from './units-tab';

const FREE = unit(1);
const OUT = lent(2, { memberNameAr: 'منى أحمد' });
const REPAIR = unit(3, { status: 'UnderMaintenance', statusAr: 'في الصيانة', condition: 'Poor', conditionAr: 'ضعيف', serialNumber: null });
const GONE = unit(4, { status: 'Retired', statusAr: 'مُكهَّن', warehouseId: null });
const ALL = [FREE, OUT, REPAIR, GONE];

const which = (req: HttpRequest<unknown>): readonly unknown[] => ALL.filter((u) => !req.params.get('status') || u.status === req.params.get('status'));
const answer: Answer = (req) => (req.url === DEVICES ? (req.params.get('pageSize') === '1' ? new Rows([], which(req).length) : which(req)) : undefined);

/** «الأجهزة»; only the wire is faked. */
describe('LendingUnitsTab', () => {
  it('opens on all the devices, with each state one press away', async () => {
    const { el, rows, press, words } = await openScreen(LendingUnitsTab, { answer });
    expect([...el.querySelectorAll('[data-testid^="ready-"]')].map(words)).toEqual(['الكل 4', 'متاحة 1', 'لدى الأسر 1', 'في الصيانة 1', 'تنتظر التكهين 0']);
    expect(rows()).toHaveLength(4);
    await press('في الصيانة');
    expect(rows()).toEqual([expect.stringContaining('AST_000003')]);
  });

  it('the figure «أجهزة لدى الأسر» of «نظرة عامة» opens it on those devices (?list=OnLoan)', async () => {
    const { rows, press } = await openScreen(LendingUnitsTab, { answer, query: '?tab=units&list=OnLoan' });
    expect(rows()).toEqual([expect.stringContaining('AST_000002')]);
    await press('الكل');
    expect(rows()).toHaveLength(4);
  });

  it('a row says the device, where it is or who has it, its condition and its state', async () => {
    const { rows } = await openScreen(LendingUnitsTab, { answer });
    expect(rows()[0]).toMatch(/كرسي متحرك.*AST_000001 · SN-1.*المخزن الرئيسي.*جيد.*2.*متاح/);
    expect(rows()[1]).toMatch(/AST_000002.*أسرة 1.*منى أحمد.*معار/);
    expect(rows()[2]).toMatch(/AST_000003.*المخزن الرئيسي.*ضعيف.*في الصيانة/);
    expect(rows()[3]).toMatch(/AST_000004.*—.*مُكهَّن/);
  });

  it('the search and «تصفية» narrow the list and its counts; a state looks through all of them', async () => {
    const { el, calls, press, settle, dialog } = await openScreen(LendingUnitsTab, { answer });
    const reads = () => calls.filter((c) => c.url === DEVICES && c.params.get('pageSize') !== '1');
    const asked = (...keys: string[]) => keys.map((k) => reads().at(-1)!.params.get(k));
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'AST_000001';
    search.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 350));
    await settle();
    expect(asked('search')).toEqual(['AST_000001']);
    expect(calls.filter((c) => c.params.get('pageSize') === '1').at(-1)!.params.get('search')).toBe('AST_000001');
    await press('متاحة');
    expect(asked('status')).toEqual(['Available']);
    await press('تصفية');
    const pick = async (label: string, value: string): Promise<void> => {
      const field = [...dialog()!.querySelectorAll('label')].find((l) => l.textContent!.trim() === label)!;
      const select = document.getElementById(field.getAttribute('for')!) as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await settle();
    };
    await pick('الحالة الفنية', 'Poor');
    await pick('الحالة', 'Retired');
    expect(asked('condition', 'status')).toEqual(['Poor', 'Retired']);
    expect(el.querySelector('[data-testid="ready-all"]')!.getAttribute('aria-pressed')).toBe('true');
    await press('مسح التصفية', dialog());
    expect(asked('condition', 'status', 'search')).toEqual([null, null, 'AST_000001']);
  });

  it('a link opens a device in its window; closing it leaves the list', async () => {
    const { dialog, press } = await openScreen(LendingUnitsTab, {
      query: `?tab=units&open=${OUT.id}`,
      answer: (req) => (req.url === `${DEVICES}/${OUT.id}` ? unitDetail(OUT) : answer(req)),
    });
    expect(dialog()!.textContent).toContain('جهاز AST_000002');
    await press('إغلاق', dialog());
    expect(dialog()).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/inventory/lending?tab=units');
  });

  it('the window leads to the page of the device, on the tab it shows', async () => {
    const { dialog, press } = await openScreen(LendingUnitsTab, {
      query: `?tab=units&open=${OUT.id}&at=log`,
      answer: (req) => (req.url === `${DEVICES}/${OUT.id}` ? unitDetail(OUT) : req.url.endsWith('/history') ? [] : answer(req)),
    });
    const router = TestBed.inject(Router);
    router.resetConfig([...router.config, { path: 'inventory/lending/devices/:id', component: DevicePage }]);
    await press('فتح كصفحة', dialog());
    expect(router.url).toBe(`/inventory/lending/devices/${OUT.id}?at=log`);
  });

  describe('«تسجيل أجهزة»', () => {
    const chair = { id: 'p1', code: 'WC', nameAr: 'كرسي متحرك', stockUomId: 'u1', isActive: true, isLendable: true, kind: 'Stock' };
    const bed = { ...chair, id: 'p3', code: 'BD', nameAr: 'سرير طبي' };
    const rice = { ...chair, id: 'p2', code: 'RC', nameAr: 'أرز', isLendable: false };
    const held = [View, Manage, InventoryPermissions.Products.View];
    const open = async (said: unknown) => {
      const screen = await openScreen(LendingUnitsTab, {
        held,
        answer: (req) => (req.method === 'POST' ? said : req.url === '/api/inventory/items' ? [chair, bed, rice] : req.url === '/api/inventory/uoms' ? [] : answer(req)),
      });
      await screen.press('تسجيل أجهزة');
      const field = (label: string): HTMLInputElement => {
        const found = [...screen.dialog()!.querySelectorAll('label')].find((l) => l.textContent!.trim() === label);
        if (!found) throw new Error(`no field «${label}» in ${screen.words(screen.dialog())}`);
        return document.getElementById(found.getAttribute('for')!) as HTMLInputElement;
      };
      const type = async (label: string, value: string): Promise<void> => {
        const input = field(label);
        input.value = value;
        input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
        await screen.settle();
      };
      return { ...screen, field, type };
    };

    it('takes an item that is lent, its warehouse, how many and their serial numbers, and reads the list again', async () => {
      const { field, type, press, sent, dialog, calls } = await open({ ids: ['a', 'b'] });
      expect([...field('الصنف').querySelectorAll('option')].map((o) => o.textContent!.trim())).toContain('كرسي متحرك');
      expect([...field('الصنف').querySelectorAll('option')].map((o) => o.textContent!.trim())).not.toContain('أرز');
      await type('الصنف', 'p1');
      await type('عدد الأجهزة', '2');
      await press('المزيد من التفاصيل', dialog());
      await type('الأرقام التسلسلية (اختياري، رقم لكل جهاز)', 'A1\nA2');
      const before = calls.length;
      await press('تسجيل', dialog());
      expect(sent('POST').map((c) => [c.url, c.body])).toEqual([
        [`${DEVICES}/register`, { productId: 'p1', warehouseId: 'w1', count: 2, condition: 'Good', serialNumbers: ['A1', 'A2'], notes: null, acquiredOn: null, unitValue: null }],
      ]);
      expect(dialog()).toBeNull();
      expect(calls.slice(before).some((c) => c.method === 'GET' && c.url === DEVICES)).toBe(true);
    });

    it('says what is wrong before it asks the server, and what the server said', async () => {
      const { type, press, sent, dialog } = await open(new Refusal(409, 'المخزن موقوف.'));
      await press('تسجيل', dialog());
      expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('اختر الصنف.');
      expect(sent('POST')).toEqual([]);
      await type('الصنف', 'p1');
      await press('تسجيل', dialog());
      expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('المخزن موقوف.');
    });

    it('a link from an item with variants shows their devices and says so until it is dropped; the form asks which of them', async () => {
      const template = { ...chair, id: 'p9', code: 'CH', nameAr: 'كراسي متحركة', kind: 'Template' };
      const { el, calls, press, dialog, words, settle } = await openScreen(LendingUnitsTab, {
        held, query: '?tab=units&productId=p9',
        answer: (req) => (req.url === '/api/inventory/items' ? [chair, bed, template] : req.url === '/api/inventory/uoms' ? [] : answer(req)),
      });
      const asked = () => calls.filter((c) => c.url === DEVICES).at(-1)!.params.get('productId');
      expect(asked()).toBe('p9');
      expect(words(el)).toContain('أجهزة كراسي متحركة فقط');
      await press('تسجيل أجهزة');
      expect(dialog()!.querySelector('select')!.value).toBe('');
      await press('إلغاء', dialog());
      await press('عرض كل الأصناف');
      await settle();
      expect(asked()).toBeNull();
      expect(words(el)).not.toContain('كراسي متحركة فقط');
    });

    it('is only for who may change devices', async () => {
      const { el } = await openScreen(LendingUnitsTab, { held: [View], answer });
      expect(el.textContent).not.toContain('تسجيل أجهزة');
    });
  });
});
