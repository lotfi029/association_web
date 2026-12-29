import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PURCHASE_ORDER_WINDOW, type PurchaseOrderWindowOptions } from '@core/kitchen/purchase-order-window';
import { RECORD_WINDOW } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { shown } from '@util/shown.fixture';
import { ToastBus } from '@util/toast-bus';
import { InventoryReportsPage } from './reports-page';

@Component({ template: '' })
class Elsewhere {}

type Reply = Observable<HttpResponse<unknown>>;
const ok = (body: unknown): Reply => of(new HttpResponse({ body }));
const refuse = (status: number, title: string, detail: string): Reply => throwError(() => new HttpErrorResponse({ status, error: { title, status, detail } }));

const MAIN = { id: 'w1', nameAr: 'المخزن الرئيسي', isActive: true, isKitchenStore: false, canOperate: true };
const SECOND = { ...MAIN, id: 'w2', nameAr: 'مخزن الملابس' };
const OTHERS = { ...MAIN, id: 'w3', nameAr: 'مخزن غيره', canOperate: false };
const KITCHEN = { ...MAIN, id: 'k1', nameAr: 'مخزن المطبخ', isKitchenStore: true, canOperate: false };

const row = (item: string, name: string, warehouse = MAIN, qty = 4, minQty = 10) => ({
  itemId: item, itemCode: item.toUpperCase(), itemNameAr: name, warehouseId: warehouse.id, warehouseNameAr: warehouse.nameAr, qty, minQty, shortfall: minQty - qty,
});

/** «أمر شراء» on the low-stock report, through the real page, router and HTTP client; only the wire is faked. */
describe('«أمر شراء» from the low-stock report', () => {
  let rows: ReturnType<typeof row>[];
  let scope: (typeof MAIN)[];
  let kitchenStores: string[];
  let denied: string[];
  let levels: (item: string) => Reply;
  let answer: (req: HttpRequest<unknown>) => Reply | null;
  let calls: HttpRequest<unknown>[];
  let opened: { id: string; options: PurchaseOrderWindowOptions }[];

  beforeEach(() => {
    rows = [row('i1', 'عدس'), row('i2', 'أرز', MAIN, 0, 2.5)];
    scope = [MAIN, SECOND, OTHERS];
    kitchenStores = [];
    denied = [];
    levels = (item) => ok(rows.filter((r) => r.itemId === item).map((r) => ({ warehouseId: r.warehouseId, onOrder: 0, minimum: r.minQty, uomId: 'kg', uomNameAr: 'كجم' })));
    answer = () => null;
    calls = [];
    opened = [];
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    let made = 0;
    const handle = (req: HttpRequest<unknown>): Reply => {
      calls.push(req);
      const own = answer(req);
      if (own) return own;
      const path = req.url;
      if (path.endsWith('/low-stock')) {
        const [page, size] = [Number(req.params.get('page')), Number(req.params.get('pageSize'))];
        const listed = rows.filter((r) => !req.params.get('warehouseId') || r.warehouseId === req.params.get('warehouseId'));
        return of(new HttpResponse({ body: listed.slice(page * size, page * size + size), headers: new HttpHeaders({ 'X-Total-Count': String(listed.length) }) }));
      }
      if (path.endsWith('/stock-balance')) return ok({ rows: [], totalCount: 0, totalValue: 0 });
      if (path === '/api/inventory/warehouses/mine') return ok({ hasAll: false, canOperateAll: false, warehouses: scope });
      if (path === '/api/kitchen/warehouses') return ok(kitchenStores.map((id) => ({ id: `kw-${id}`, warehouseId: id, warehouseNameAr: KITCHEN.nameAr, warehouseIsActive: true })));
      if (path.endsWith('/stock-levels')) return levels(path.split('/').at(-2)!);
      if (path === '/api/inventory/uoms') return ok([{ id: 'kg', nameAr: 'كجم', allowsFractions: true, isActive: true }, { id: 'pc', nameAr: 'قطعة', allowsFractions: false, isActive: true }]);
      if (req.method === 'POST' && path === '/api/inventory/purchase-orders') return ok({ id: `po${++made}` });
      if (req.method === 'POST' && path.endsWith('/lines')) return ok({ id: 'line' });
      return req.method === 'GET' ? ok([]) : NEVER; // the reference lists
    };
    const has = (p: string) => !denied.includes(p);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'reports', component: InventoryReportsPage }, { path: 'elsewhere', component: Elsewhere }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: RECORD_WINDOW, useValue: { open: () => undefined } },
        { provide: PURCHASE_ORDER_WINDOW, useValue: { open: (id: string, options: PurchaseOrderWindowOptions) => opened.push({ id, options }) } },
        { provide: PermissionService, useValue: { has, hasAny: (list: readonly string[]) => list.some(has), employeeId: () => null } },
      ],
    });
  });

  const open = async (query = 'r=low-stock') => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/reports?m=inventory&${query}`, InventoryReportsPage);
    const el = harness.routeNativeElement!;
    const settle = async (times = 3) => {
      for (let i = 0; i < times; i++) {
        await new Promise((r) => setTimeout(r, 5));
        harness.detectChanges();
      }
    };
    await settle();
    const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text);
    const dialog = () => el.querySelector<HTMLElement>('[role="dialog"]');
    const item = (name: string) => [...el.querySelectorAll<HTMLElement>('[data-order-item]')].find((r) => r.textContent!.includes(name))!;
    const tick = (name: string) => item(name).querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const amount = (name: string) => item(name).querySelector<HTMLInputElement>('input[type="number"]')!;
    const type = async (name: string, value: string) => {
      amount(name).value = value;
      amount(name).dispatchEvent(new Event('input'));
      await settle(1);
    };
    const press = async (text: string) => {
      button(text)!.click();
      await settle(6);
    };
    const said = () => dialog()!.querySelector('[data-testid="order-says"]')!.textContent!.trim();
    return { harness, el, settle, button, dialog, item, tick, amount, type, press, said };
  };
  /** Replies kept back until the test lets them go, one at a time, each with what it leads to (promises only, no timer). */
  const heldReplies = () => {
    const waiting: (() => void)[] = [];
    return {
      hold: (reply: Reply, before: () => void = () => undefined): Reply => new Observable((out) => void waiting.push(() => (before(), reply.subscribe(out)))),
      letGo: async () => {
        for (let next = waiting.shift(); next; next = waiting.shift()) {
          next();
          await new Promise((r) => setTimeout(r));
        }
      },
    };
  };
  const posted = () => calls.filter((c) => c.method === 'POST').map((c) => ({ url: c.url.replace('/api/inventory/purchase-orders', ''), body: c.body }));

  it('opens a window with every row that matches, not only the page on screen, each ticked with its shortage', async () => {
    // 230 rows are read, in two pages; 180 are of a warehouse not ordered for, so counted and not drawn: drawing all takes seconds.
    rows = Array.from({ length: 230 }, (_, i) => row(`i${i}`, `صنف رقم ${i + 1}.`, i < 25 || i >= 205 ? MAIN : OTHERS, 1, i + 2));
    const { el, press, dialog, item, tick, amount } = await open('r=low-stock&pageSize=20');
    expect(el.querySelectorAll('tbody tr').length).toBe(20);
    await press('أمر شراء');
    expect(dialog()!.querySelectorAll('[data-order-item]').length).toBe(50);
    expect(dialog()!.querySelector('[data-testid="order-left-out"]')!.textContent).toContain('180 صنفًا');
    expect([...dialog()!.querySelectorAll<HTMLInputElement>('[data-order-item] input[type="checkbox"]')].every((c) => c.checked)).toBe(true);
    expect(tick('صنف رقم 230.').checked).toBe(true);
    expect(amount('صنف رقم 230.').value).toBe('230');
    expect(item('صنف رقم 230.').textContent!.replace(/\s+/g, ' ')).toContain('الرصيد 1 · حد الطلب 231');
  });

  describe('who may order', () => {
    const offered = async (query?: string) => !!(await open(query)).button('أمر شراء');

    it('the button is on this report only', async () => {
      const { harness, settle, button } = await open();
      expect(button('أمر شراء')!.disabled).toBe(false);
      await harness.navigateByUrl('/reports?m=inventory&r=stock-balance');
      await settle();
      expect(button('أمر شراء')).toBeUndefined();
    });

    it('not for who may not create orders, and then no scope or kitchen warehouse is asked for', async () => {
      denied = ['Inventory.PurchaseOrders.Manage', 'Kitchen.Purchases.Manage'];
      expect(await offered()).toBe(false);
      expect(calls.some((c) => c.url.endsWith('/warehouses/mine') || c.url === '/api/kitchen/warehouses')).toBe(false);
    });

    it('not for who could create an order but not open it', async () => {
      denied = ['Inventory.PurchaseOrders.View', 'Kitchen.Purchases.Manage'];
      expect(await offered()).toBe(false);
    });

    it('not when every row listed is in a warehouse the person does not operate', async () => {
      rows = [row('i1', 'عدس', OTHERS)];
      expect(await offered()).toBe(false);
    });

    it('not when nothing is short', async () => {
      rows = [];
      expect(await offered()).toBe(false);
    });

    it('not when the filter names a warehouse the person does not operate', async () => {
      rows = [row('i1', 'عدس'), row('i2', 'أرز', OTHERS)];
      expect(await offered('r=low-stock&f.warehouseId=w3')).toBe(false);
    });

    it('offers no row of a warehouse the person cannot order for, and says how many were left out', async () => {
      rows = [row('i1', 'عدس'), row('i2', 'أرز', OTHERS)];
      const { press, dialog } = await open();
      await press('أمر شراء');
      expect(dialog()!.querySelectorAll('[data-order-item]').length).toBe(1);
      expect(dialog()!.textContent).not.toContain('أرز');
      expect(dialog()!.querySelector('[data-testid="order-left-out"]')!.textContent).toContain('صنف واحد');
    });

    it('a kitchen warehouse is offered to who manages the kitchen\'s purchases', async () => {
      denied = ['Inventory.PurchaseOrders.Manage'];
      kitchenStores = ['k1'];
      rows = [row('i1', 'عدس', KITCHEN), row('i2', 'أرز')];
      const { press, dialog } = await open();
      await press('أمر شراء');
      expect([...dialog()!.querySelectorAll('[data-order-item]')].map((r) => r.textContent!.includes('عدس'))).toEqual([true]);
    });

    it('closes when the report behind it changes', async () => {
      const { harness, press, settle, dialog } = await open();
      await press('أمر شراء');
      await harness.navigateByUrl('/reports?m=inventory&r=low-stock&f.warehouseId=w1');
      await settle();
      expect(dialog()).toBeNull();
    });
  });

  describe('the unit and the open purchase order of a row', () => {
    const level = (warehouseId: string, onOrder: number) => ({ warehouseId, onOrder, minimum: 10, uomId: 'kg', uomNameAr: 'كجم' });

    it('an item on an open order in its warehouse says so and starts unticked; the same item in another warehouse does not', async () => {
      rows = [row('i1', 'عدس'), row('i1', 'عدس', SECOND)];
      levels = () => ok([level('w1', 6), level('w2', 0)]);
      const { press, dialog } = await open();
      await press('أمر شراء');
      const [main, second] = dialog()!.querySelectorAll('[data-order-item]');
      expect(main.textContent).toContain('في أمر شراء مفتوح');
      expect(main.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
      expect(main.textContent).toContain('كجم');
      expect(second.textContent).not.toContain('في أمر شراء مفتوح');
      expect(second.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
      expect(calls.filter((c) => c.url.endsWith('/stock-levels')).length).toBe(1);
    });

    it('the rows are there at once; their units come a few at a time, and one that fails costs its row nothing', async () => {
      rows = Array.from({ length: 12 }, (_, i) => row(`i${i}`, `صنف ${i + 1}.`));
      let now = 0;
      let most = 0;
      const { hold, letGo } = heldReplies();
      levels = (item) => {
        most = Math.max(most, ++now);
        const reply = item === 'i0' ? refuse(500, 'Server.Error', 'خطأ') : ok([level('w1', 0)]);
        return hold(reply, () => now--);
      };
      const { el, button, dialog, tick } = await open();
      await shown(el, () => button('أمر شراء')?.disabled === false);
      button('أمر شراء')!.click();
      await shown(el, () => dialog()?.querySelectorAll('[data-order-item]').length === 12);
      expect(dialog()!.textContent).not.toContain('كجم');
      await letGo();
      await shown(el, () => dialog()!.textContent!.split('كجم').length - 1 === 11);
      expect(most).toBeLessThanOrEqual(4);
      expect(tick('صنف 1.').checked).toBe(true);
    });

    it('a row the person ticked or unticked stays as they left it when its note arrives', async () => {
      rows = [row('i1', 'عدس')];
      const note = new Subject<HttpResponse<unknown>>();
      levels = () => note;
      const { el, button, tick, item } = await open();
      await shown(el, () => button('أمر شراء')?.disabled === false);
      button('أمر شراء')!.click();
      await shown(el, () => !!item('عدس'));
      tick('عدس').click();
      tick('عدس').click();
      expect(item('عدس').textContent).not.toContain('في أمر شراء مفتوح');
      note.next(new HttpResponse({ body: [level('w1', 6)] }));
      note.complete();
      await shown(el, () => item('عدس').textContent!.includes('في أمر شراء مفتوح'));
      expect(tick('عدس').checked).toBe(true);
    });
  });

  describe('before confirming', () => {
    it('says how many orders it will make: one for each warehouse with a ticked row', async () => {
      rows = [row('i1', 'عدس'), row('i2', 'أرز'), row('i3', 'بطانية', SECOND)];
      const { press, said, tick, settle, button } = await open();
      await press('أمر شراء');
      expect(said()).toBe('سيُنشأ أمرا شراء، أمر لكل مخزن.');
      tick('بطانية').click();
      await settle(1);
      expect(said()).toBe('سيُنشأ أمر شراء واحد.');
      expect(button('إنشاء أمر الشراء')!.disabled).toBe(false);
    });

    it('its buttons end with «إلغاء», which closes it with nothing sent', async () => {
      const { press, dialog } = await open();
      await press('أمر شراء');
      expect([...dialog()!.querySelectorAll('.ams-drawer__foot button')].map((b) => b.textContent!.trim())).toEqual(['إنشاء أمر الشراء', 'إلغاء']);
      await press('إلغاء');
      expect(dialog()).toBeNull();
      expect(posted()).toEqual([]);
    });

    it('with nothing ticked the confirm button is off; one tick over the list takes all of them', async () => {
      const { press, dialog, settle, button, said } = await open();
      await press('أمر شراء');
      const all = dialog()!.querySelector<HTMLInputElement>('[data-testid="order-all"]')!;
      expect(all.checked).toBe(true);
      expect(dialog()!.querySelector('.ams-drawer__foot')!.contains(button('إنشاء أمر الشراء')!)).toBe(true);
      all.click();
      await settle(1);
      expect(said()).toBe('اختر صنفًا واحدًا على الأقل.');
      expect(button('إنشاء أمر الشراء')!.disabled).toBe(true);
      all.click();
      await settle(1);
      expect(button('إنشاء أمر الشراء')!.disabled).toBe(false);
    });

    it('a quantity must be above zero, and whole for a whole unit; only the ticked rows count', async () => {
      const { press, type, item, amount, tick, settle, button, said } = await open();
      levels = () => ok([{ warehouseId: 'w1', onOrder: 0, minimum: 1, uomId: 'pc', uomNameAr: 'قطعة' }]);
      await press('أمر شراء');
      expect(item('أرز').textContent).toContain('لا تقبل الكسور');
      await type('أرز', '3');
      expect(button('إنشاء أمر الشراء')!.disabled).toBe(false);
      for (const wrong of ['0', '-1', '']) {
        await type('عدس', wrong);
        expect(amount('عدس').getAttribute('aria-invalid'), wrong).toBe('true');
        expect(button('إنشاء أمر الشراء')!.disabled, wrong).toBe(true);
      }
      expect(said()).toBe('صحّح الكميات المعلّمة أولًا.');
      tick('عدس').click();
      await settle(1);
      expect(button('إنشاء أمر الشراء')!.disabled).toBe(false);
    });

    it('waits until every ticked item was checked for an open order', async () => {
      levels = (item) => (item === 'i1' ? NEVER : ok([]));
      const { press, tick, settle, button, said } = await open();
      await press('أمر شراء');
      expect(button('إنشاء أمر الشراء')!.disabled).toBe(true);
      expect(said()).toBe('جارٍ التحقق من أوامر الشراء المفتوحة…');
      tick('عدس').click();
      await settle(1);
      expect(button('إنشاء أمر الشراء')!.disabled).toBe(false);
    });
  });

  describe('creating', () => {
    const header = (warehouseId: string) => ({ url: '', body: { warehouseId, supplierId: null, notes: null } });
    const line = (po: string, productId: string, quantity: number) => ({ url: `/${po}/lines`, body: { productId, quantity } });

    it('one warehouse: a draft with no supplier, the ticked rows with their quantities, then the order opens in its window', async () => {
      rows = [row('i1', 'عدس'), row('i2', 'أرز'), row('i3', 'سكر')];
      const { press, type, tick, dialog } = await open();
      await press('أمر شراء');
      await type('عدس', '7.5');
      tick('أرز').click();
      await press('إنشاء أمر الشراء');
      expect(posted()).toEqual([header('w1'), line('po1', 'i1', 7.5), line('po1', 'i3', 6)]);
      expect(opened).toEqual([{ id: 'po1', options: { side: 'inventory', stores: [{ id: 'w1', nameAr: 'المخزن الرئيسي' }] } }]);
      expect(dialog()).toBeNull();
    });

    it.each([
      ['the report\'s own order', '', 'عدس'],
      ['a sorted report', '&sort=-shortfall', 'ملح'],
    ])('%s: the same rows ticked, and the same orders with the same lines', async (_, sort, onTop) => {
      rows = [row('i1', 'عدس'), row('i2', 'أرز', SECOND), row('i3', 'سكر'), row('i4', 'زيت'), row('i5', 'ملح')];
      const own = levels;
      levels = (item) => (item === 'i3' ? ok([{ warehouseId: 'w1', onOrder: 6, minimum: 10, uomId: 'kg', uomNameAr: 'كجم' }]) : own(item));
      // The server's sort turns the rows round.
      answer = (req) => (req.url.endsWith('/low-stock') && req.params.has('sort') ? of(new HttpResponse({ body: [...rows].reverse(), headers: new HttpHeaders({ 'X-Total-Count': '5' }) })) : null);
      const { el, press, dialog } = await open(`r=low-stock${sort}`);
      expect(el.querySelector('tbody td')!.textContent).toContain(onTop);
      await press('أمر شراء');
      const listed = [...dialog()!.querySelectorAll('[data-order-item]')].map((r) => `${['عدس', 'أرز', 'سكر', 'زيت', 'ملح'].find((n) => r.textContent!.includes(n))} ${r.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked}`);
      expect(listed).toEqual(['عدس true', 'سكر false', 'زيت true', 'ملح true', 'أرز true']);
      await press('إنشاء أوامر الشراء');
      expect(posted()).toEqual([header('w1'), line('po1', 'i1', 6), line('po1', 'i4', 6), line('po1', 'i5', 6), header('w2'), line('po2', 'i2', 6)]);
    });

    it('two warehouses: one order each, listed as links that open them over the list', async () => {
      kitchenStores = ['k1'];
      rows = [row('i1', 'عدس'), row('i2', 'أرز', KITCHEN)];
      const { press, dialog } = await open();
      await press('أمر شراء');
      await press('إنشاء أوامر الشراء');
      expect(posted()).toEqual([header('w1'), line('po1', 'i1', 6), header('k1'), line('po2', 'i2', 6)]);
      expect(opened).toEqual([]);
      await press('أمر شراء مخزن المطبخ');
      await press('أمر شراء المخزن الرئيسي');
      expect(opened.map((o) => [o.id, o.options.side])).toEqual([['po2', 'kitchen'], ['po1', 'inventory']]);
      expect(dialog()).not.toBeNull();
    });

    it('a refused item: the rest go in, the window says which and why, and tries only that one again', async () => {
      let refused = true;
      answer = (req) => (refused && (req.body as { productId?: string } | null)?.productId === 'i1' ? refuse(409, 'PurchaseOrder.ItemInactive', 'الصنف موقوف.') : null);
      const { press, dialog, button, type, said } = await open();
      await press('أمر شراء');
      await press('إنشاء أمر الشراء');
      expect(posted()).toEqual([header('w1'), line('po1', 'i1', 6), line('po1', 'i2', 2.5)]);
      expect(opened).toEqual([]);
      expect(said()).toBe('لم يُضف صنف واحد. الأوامر المنشأة باقية مسودات بما أُضيف إليها.');
      const left = dialog()!.querySelectorAll('[data-order-item]');
      expect(left.length).toBe(1);
      expect(left[0].textContent).toContain('عدس');
      expect(left[0].textContent).toContain('الصنف موقوف.');
      expect(button('أمر شراء المخزن الرئيسي')).toBeDefined();
      expect(dialog()!.querySelector('.ams-drawer__foot')!.contains(button('إعادة المحاولة')!)).toBe(true);

      refused = false;
      calls = [];
      await type('عدس', '5');
      await press('إعادة المحاولة');
      expect(posted()).toEqual([line('po1', 'i1', 5)]);
      expect(opened.map((o) => o.id)).toEqual(['po1']);
      expect(dialog()).toBeNull();
    });

    it('an order that was not created says why, and only it is created again', async () => {
      let refused = true;
      answer = (req) => (refused && (req.body as { warehouseId?: string } | null)?.warehouseId === 'w2' ? refuse(409, 'Warehouse.Inactive', 'المخزن غير نشط.') : null);
      rows = [row('i1', 'عدس'), row('i2', 'بطانية', SECOND)];
      const { press, dialog, button } = await open();
      await press('أمر شراء');
      await press('إنشاء أوامر الشراء');
      expect(dialog()!.textContent).toContain('المخزن غير نشط.');
      expect(button('أمر شراء مخزن الملابس')).toBeUndefined();
      refused = false;
      calls = [];
      await press('إعادة المحاولة');
      expect(posted()).toEqual([header('w2'), line('po2', 'i2', 6)]);
      expect(button('أمر شراء مخزن الملابس')).toBeDefined();
      expect(button('إعادة المحاولة')).toBeUndefined();
    });

    it('an item whose answer was lost, and that the server then says is there, counts as added', async () => {
      let tries = 0;
      answer = (req) => {
        if ((req.body as { productId?: string } | null)?.productId !== 'i1') return null;
        return ++tries === 1 ? throwError(() => new HttpErrorResponse({ status: 0 })) : refuse(409, 'PurchaseOrder.DuplicateProduct', 'هذا الصنف موجود بالفعل في أمر الشراء.');
      };
      const { press } = await open();
      await press('أمر شراء');
      await press('إنشاء أمر الشراء');
      expect(opened).toEqual([]);
      await press('إعادة المحاولة');
      expect(opened.map((o) => o.id)).toEqual(['po1']);
    });

    it('cannot be closed or sent twice while it is creating', async () => {
      answer = (req) => (req.method === 'POST' ? NEVER : null);
      const { press, dialog, button, settle } = await open();
      await press('أمر شراء');
      await press('إنشاء أمر الشراء');
      expect(button('إنشاء أمر الشراء')).toBeUndefined();
      dialog()!.querySelector<HTMLElement>('[data-testid="drawer-close"]')!.click();
      await settle();
      expect(dialog()).not.toBeNull();
      expect(posted().length).toBe(1);
    });

    it('left while it is creating: the order gets the rest of its items, a message says so, and no window opens', async () => {
      const { hold, letGo } = heldReplies();
      answer = (req) => (req.url.endsWith('/lines') ? hold(ok({ id: 'line' })) : null);
      const { harness, press, button } = await open();
      await press('أمر شراء');
      button('إنشاء أمر الشراء')!.click();
      await harness.navigateByUrl('/elsewhere');
      await letGo();
      await vi.waitFor(() => expect(TestBed.inject(ToastBus).messages().map((m) => m.text)).toEqual(['أُنشئت مسودة أمر الشراء.']));
      expect(posted()).toEqual([header('w1'), line('po1', 'i1', 6), line('po1', 'i2', 2.5)]);
      expect(opened).toEqual([]);
    });
  });
});
