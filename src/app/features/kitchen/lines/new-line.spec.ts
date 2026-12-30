import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse } from '@angular/common/http';
import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { type Observable, Subject, switchMap, take, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReferenceStore } from '@data/reference/reference-store';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { reader, screen, words } from '../meals-out/hand-out.fixture';
import { COOK as LINE_COOK, MANAGER as LINE_MANAGER, lineProviders, newWorld, record, writes, type LineWorld } from './line.fixture';
import { ProductionLinesList } from './production-lines-list';

const LINES = '/api/kitchen/production-lines';
const PREVIEW = `${LINES}/preview`;
const ACTIVATE = `${LINES}/l1/activate`;
const BUY = `${LINES}/l1/purchase-order`;
const SETTINGS = '/api/kitchen/settings';
const SUBMIT = 'Kitchen.MaterialRequests.Submit';
/** The seeded roles read the settings too. */
const COOK = [...LINE_COOK, 'Kitchen.Settings.View'];
const MANAGER = [...LINE_MANAGER, 'Kitchen.Settings.View'];

const DEFAULTS = { defaultWarehouseId: 'w1', defaultWarehouseNameAr: 'مخزن المطبخ' };
const store = (warehouseId: string, warehouseNameAr: string, isDefault = false) => ({ id: `k-${warehouseId}`, warehouseId, warehouseNameAr, warehouseIsActive: true, isDefault });
/** What the recipe needs of an item for one meal, and what the warehouse has of it. */
interface Stock {
  readonly itemId: string;
  readonly itemNameAr: string;
  readonly each: number;
  readonly has: number;
}
const RICE: Stock = { itemId: 'i1', itemNameAr: 'أرز', each: 0.1, has: 1.1 };
const OIL: Stock = { itemId: 'i2', itemNameAr: 'زيت', each: 0.01, has: 9 };

/** association_docs#93: «بند إنتاج جديد», from the lines list and over a faked API, until the window is the new line. */
describe('NewLine: a new line that buys what it lacks', () => {
  let harness: RouterTestingHarness;
  let w: LineWorld;
  let settings: unknown;
  let warehouses: unknown[];
  let recipe: readonly Stock[];
  /** The status a line gets when it is activated. */
  let activated: string;
  /** `METHOD url` → its answer waits for this. */
  let gates: Record<string, Subject<void>>;
  /** `METHOD url` → no answer comes at all. */
  let lost: string[];
  let previews: Record<string, string | null>[];

  beforeEach(() => {
    localStorage.clear();
    screen();
    vi.useFakeTimers();
    settings = DEFAULTS;
    warehouses = [store('w1', 'مخزن المطبخ', true), store('w2', 'مخزن سنورس')];
    recipe = [RICE, OIL];
    activated = 'AwaitingMaterials';
    gates = {};
    lost = [];
    previews = [];
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  function preview(req: HttpRequest<unknown>) {
    const servings = Number(req.params.get('servings'));
    previews.push({ mealId: req.params.get('mealId'), servings: req.params.get('servings'), warehouseId: req.params.get('warehouseId') });
    const money = w.held.includes('Kitchen.Costing.View');
    const items = recipe.map((r) => {
      const needed = Math.round(r.each * servings * 1000) / 1000;
      return { itemId: r.itemId, itemNameAr: r.itemNameAr, unitNameAr: 'كجم', needed, inStore: 0, inWarehouse: r.has, enough: r.has >= needed, unitPrice: money ? 30 : null, priceSource: 'Stock', value: null };
    });
    return { recipeVersionId: 'v1', servings, items, allEnough: items.every((i) => i.enough), estimatedTotal: money ? 900 : null, estimatedPerServing: money ? 18 : null };
  }

  function providers(): unknown[] {
    const base = lineProviders(w) as { provide?: unknown; useValue?: Record<string, unknown> }[];
    const line = base.find((p) => p.provide === HttpBackend)!.useValue as unknown as HttpBackend;
    const reference = base.find((p) => p.provide === ReferenceStore)!.useValue!;
    const meals = new Map([['m1', { id: 'm1', nameAr: 'أرز بالدجاج' }], ['m2', { id: 'm2', nameAr: 'عدس' }]]);
    const answer = (req: HttpRequest<unknown>): Observable<unknown> => {
      const key = `${req.method} ${req.url}`;
      if (lost.includes(key)) {
        record(w, req);
        return throwError(() => new HttpErrorResponse({ status: 0 }));
      }
      if (!w.refuse[key]) {
        if (key === `GET ${SETTINGS}`) w.reply[key] = settings;
        else if (key === 'GET /api/kitchen/warehouses') w.reply[key] = warehouses;
        else if (key === `GET ${PREVIEW}`) w.reply[key] = preview(req);
        else if (key === `POST ${LINES}`) [w.reply[key], w.status] = [{ id: 'l1' }, 'Draft'];
        else if (key === `POST ${ACTIVATE}`) w.status = activated;
        else if (key === `POST ${BUY}`) w.reply[key] = { purchaseOrderId: 'po1', appended: false, lines: [{ itemId: 'i1', quantity: 3.9 }], ...(w.reply[key] as object) };
      }
      return line.handle(req).pipe(switchMap((res) => [req.method === 'GET' && key in w.reply ? new HttpResponse({ body: w.reply[key] }) : res]));
    };
    return [
      provideRouter([{ path: 'lines', component: ProductionLinesList }]),
      ...base,
      { provide: ReferenceStore, useValue: { ...reference, activeMeals: () => meals, searchSuppliers: () => Promise.resolve([{ id: 's1', nameAr: 'محسن كريم', supplierType: 'IndividualDonor', isActive: true }]) } },
      { provide: HttpBackend, useValue: { handle: (req: HttpRequest<unknown>) => gates[`${req.method} ${req.url}`]?.pipe(take(1), switchMap(() => answer(req))) ?? answer(req) } },
    ];
  }

  const settle = async (ms = 0): Promise<void> => {
    if (ms) await vi.advanceTimersByTimeAsync(ms);
    for (let i = 0; i < 6; i++) {
      harness.detectChanges();
      await vi.advanceTimersByTimeAsync(0);
    }
    harness.detectChanges();
  };
  const page = reader(() => harness.routeNativeElement!, () => settle());
  async function open(held: readonly string[] = COOK, world: Partial<LineWorld> = {}): Promise<void> {
    w = newWorld({ held, ...world });
    TestBed.configureTestingModule({ providers: providers() as Provider[] });
    harness = await RouterTestingHarness.create('/lines?tab=lines&new=1');
    await settle();
  }

  const form = () => page.byId('line-create');
  const said = () => words(form());
  const foot = () => [...form()!.querySelectorAll('.qc-side__foot button')].map(words);
  /** The words of the option a select shows. */
  const chosen = (label: string) => words((page.field(label) as unknown as HTMLSelectElement).selectedOptions[0]);
  const posts = () => writes(w).map((c) => `${c.method} ${c.url}`);
  const url = () => TestBed.inject(Router).url;
  const alerts = () => page.all('[role="alert"]').filter((a) => !a.closest('[hidden]')).map(words);
  /** The window's own «المزيد من التفاصيل»: the purchase has one too. */
  const more = async () => {
    page.byId('quick-more')!.querySelector('button')!.click();
    await settle();
  };
  /** The line window's own button: the row behind the window has one with the same words. */
  const pressMain = async (name: string) => {
    const main = page.byId('line-main')!.querySelector('button')!;
    expect(words(main)).toBe(name);
    main.click();
    await settle();
  };
  /** The materials check waits for the typing to stop. */
  const check = () => settle(300);
  async function fill(meal = 'm1', servings = '50'): Promise<void> {
    await page.type(page.field('الوجبة'), meal);
    await page.type(page.field('عدد الحصص'), servings);
    await check();
  }

  describe('what it asks for', () => {
    it('asks for the meal, the servings and the date only, the rest under «المزيد من التفاصيل» filled from the defaults', async () => {
      await open();
      expect([page.has('الوجبة'), page.has('عدد الحصص'), page.has('تاريخ الإنتاج')]).toEqual([true, true, true]);
      const rest = ['اسم البند (اختياري)', 'الكفيل (اختياري)', 'المخزن', 'ملاحظات (اختياري)'];
      expect(rest.filter(page.has)).toEqual([]);
      await more();
      expect(rest.filter(page.has)).toEqual(rest);
      expect(chosen('المخزن')).toBe('مخزن المطبخ');
      expect(page.has('الصندوق')).toBe(false);
      expect(url()).toBe('/lines?tab=lines');
    });

    it('sends what was typed and the defaults, and nothing before the meal and the servings are right', async () => {
      await open();
      await page.press('إنشاء');
      expect(said()).toContain('اختر الوجبة.');
      await page.type(page.field('الوجبة'), 'm1');
      await page.type(page.field('عدد الحصص'), '2.5');
      await page.press('إنشاء');
      expect(said()).toContain('عددًا صحيحًا أكبر من صفر');
      expect([writes(w), previews]).toEqual([[], []]);
      await page.type(page.field('عدد الحصص'), '10');
      await check();
      await more();
      await page.type(page.field('اسم البند (اختياري)'), ' غداء ');
      await page.type(page.field('المخزن'), 'w2');
      await page.type(page.field('ملاحظات (اختياري)'), 'بلا ملح');
      await page.press('إنشاء');
      expect(writes(w)).toEqual([
        {
          method: 'POST',
          url: LINES,
          body: { mealId: 'm1', servings: 10, plannedDate: todayCairo(), recipeVersionId: null, sponsorSupplierId: null, warehouseId: 'w2', nameAr: 'غداء', notes: 'بلا ملح' },
        },
      ]);
    });

    it.each([
      ['no default is set', COOK],
      ['the person may not read the settings', COOK.filter((p) => p !== 'Kitchen.Settings.View')],
    ])('asks for the warehouse first when %s', async (_, held) => {
      settings = { defaultWarehouseId: null, defaultWarehouseNameAr: null };
      warehouses = [store('w1', 'مخزن المطبخ'), store('w2', 'مخزن سنورس')];
      await open(held);
      expect(w.calls.some((c) => c.url === SETTINGS)).toBe(held === COOK);
      expect([page.has('المخزن'), page.has('ملاحظات (اختياري)')]).toEqual([true, false]);
      await fill('m1', '10');
      await page.press('إنشاء');
      expect(said()).toContain('اختر المخزن.');
      expect(writes(w)).toEqual([]);
      await page.type(page.field('المخزن'), 'w2');
      await page.press('إنشاء');
      expect(writes(w)).toMatchObject([{ body: { warehouseId: 'w2' } }]);
    });

    it('is the three-quarter sheet that can be pulled on a phone, not the whole screen', async () => {
      vi.stubGlobal('innerWidth', 390);
      try {
        await open();
        const sheet = form()!.querySelector<HTMLElement>('[role="dialog"]')!;
        expect(sheet.style.getPropertyValue('--win-h')).toBe('75dvh');
        expect(sheet.querySelector('[role="separator"][aria-label="تغيير ارتفاع النافذة"]')).not.toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('asks before what was typed is dropped, and starts empty again', async () => {
      await open();
      await page.press('إلغاء');
      expect(form()).toBeNull();
      await page.press('بند إنتاج جديد');
      await fill();
      await page.press('إلغاء');
      expect(said()).toContain('تجاهل التغييرات؟');
      await page.press('تجاهل');
      await page.press('بند إنتاج جديد');
      expect([page.field('الوجبة').value, page.field('عدد الحصص').value]).toEqual(['', '']);
    });
  });

  describe('the materials check', () => {
    it('waits for the meal and the servings, then follows them and the warehouse, one read for each stop in the typing', async () => {
      await open();
      expect(said()).toContain('اختر الوجبة وعدد الحصص لنعرف ما يكفي وما ينقص.');
      await page.type(page.field('الوجبة'), 'm1');
      await page.type(page.field('عدد الحصص'), '5');
      await page.type(page.field('عدد الحصص'), '50');
      await check();
      expect(previews).toEqual([{ mealId: 'm1', servings: '50', warehouseId: 'w1' }]);
      await page.type(page.field('عدد الحصص'), '20');
      await more();
      await page.type(page.field('المخزن'), 'w2');
      await page.type(page.field('اسم البند (اختياري)'), 'غداء');
      await check();
      expect(previews.slice(1)).toEqual([{ mealId: 'm1', servings: '20', warehouseId: 'w2' }]);
    });

    it('says what each item needs, what there is of it and what is short', async () => {
      await open(MANAGER);
      await fill();
      const rows = page.all('[data-testid="line-check"] tbody tr').map((r) => [...r.children].map(words));
      expect(rows).toEqual([
        ['أرزكجم', '5', '1.1', '3.9'],
        ['زيتكجم', '0.5', '9', '—'],
      ]);
      expect(said()).toContain('ينقص صنف واحد');
      expect(said()).toContain('تكلفة الوجبة التقديرية 18.00 ج.م.');
    });

    it('a cook sees no money, not even a zero', async () => {
      await open();
      await fill();
      expect(said()).not.toContain('ج.م.');
      expect(page.field('سعر الوحدة (اختياري)').value).toBe('');
    });

    it('with nothing short there is one button and no purchase', async () => {
      await open();
      await fill('m1', '10');
      expect(said()).toContain('كل المواد متاحة في المخزن.');
      expect(foot()).toEqual(['إنشاء', 'المزيد من التفاصيل', 'إلغاء']);
      expect(page.byId('line-buy')!.hidden).toBe(true);
    });

    it('with something short the purchase shows in the same window, filled, with its button first', async () => {
      await open(MANAGER);
      await fill();
      expect(foot()).toEqual(['إنشاء وشراء المواد', 'إنشاء فقط', 'المزيد من التفاصيل', 'إلغاء']);
      expect(page.all('[role="dialog"]').length).toBe(1);
      expect(page.byId('line-buy')!.hidden).toBe(false);
      expect(page.all('[data-testid="line-buy"] [role="group"]').map((r) => r.getAttribute('aria-label'))).toEqual(['أرز']);
      expect([page.field('الكمية').value, page.field('سعر الوحدة (اختياري)').value]).toEqual(['3.9', '30']);
    });

    it('who may not buy sees what is short, and one button', async () => {
      await open(COOK.filter((p) => p !== SUBMIT));
      await fill();
      expect(said()).toContain('ينقص صنف واحد');
      expect([page.byId('line-buy'), foot()[0], foot().includes('إنشاء فقط')]).toEqual([null, 'إنشاء', false]);
    });

    it('new servings keep what was typed in the purchase; another meal starts it over', async () => {
      await open();
      await fill();
      await page.type(page.field('سعر الوحدة (اختياري)'), '25');
      await page.type(page.field('عدد الحصص'), '');
      await page.type(page.field('عدد الحصص'), '100');
      await check();
      expect([page.field('الكمية').value, page.field('سعر الوحدة (اختياري)').value]).toEqual(['8.9', '25']);
      await page.type(page.field('الوجبة'), 'm2');
      await check();
      expect(page.field('سعر الوحدة (اختياري)').value).toBe('');
    });

    it('a refused check says why, can be asked again, and does not stop the line', async () => {
      await open(COOK, { refuse: { [`GET ${PREVIEW}`]: 'لا نسخة وصفة حالية لهذه الوجبة.' } });
      await fill();
      expect(said()).toContain('لا نسخة وصفة حالية لهذه الوجبة.');
      expect(foot()[0]).toBe('إنشاء');
      w.refuse = {};
      await page.press('إعادة المحاولة');
      await check();
      expect(said()).toContain('ينقص صنف واحد');
    });
  });

  describe('the three steps', () => {
    const buyAll = async () => {
      await fill();
      await page.press('إنشاء وشراء المواد');
    };

    it('creates the line, activates it and buys what is short; the window becomes the line', async () => {
      await open();
      await fill();
      await page.type(page.field('سعر الوحدة (اختياري)'), '31.5');
      await page.press('إنشاء وشراء المواد');
      expect(posts()).toEqual([`POST ${LINES}`, `POST ${ACTIVATE}`, `POST ${BUY}`]);
      expect(writes(w)[2].body).toEqual({
        lineIds: null, destinationWarehouseId: null, supplierId: null, purchaseOrderId: null, requestedDeliveryDate: null, notes: null, sendForApproval: true,
        items: [{ itemId: 'i1', quantity: 3.9, uomId: null, unitPrice: 31.5, lineId: 'l1' }],
      });
      expect([form(), page.all('[role="dialog"]').length, url()]).toEqual([null, 1, '/lines?tab=lines&open=l1']);
      expect(words(page.all('.ams-drawer h2')[0])).toBe('غداء الجمعة');
      expect(alerts()).toEqual([]);
    });

    it('«إنشاء فقط» stops after the line', async () => {
      await open();
      await fill();
      await page.press('إنشاء فقط');
      expect(posts()).toEqual([`POST ${LINES}`]);
      expect([url(), page.byId('line-step')!.dataset['step'], alerts()]).toEqual(['/lines?tab=lines&open=l1', 'activate', []]);
    });

    it('a wrong row is said before anything is made', async () => {
      await open();
      await fill();
      await page.type(page.field('الكمية'), '0');
      await page.press('إنشاء وشراء المواد');
      expect(alerts()).toEqual(['أدخل كمية «أرز» أكبر من صفر.']);
      expect(posts()).toEqual([]);
    });

    it('a refused line stays in its window with the reason, and can be sent again', async () => {
      await open(COOK, { refuse: { [`POST ${LINES}`]: 'المخزن غير نشط.' } });
      await buyAll();
      expect(posts()).toEqual([`POST ${LINES}`]);
      expect(alerts()).toEqual(['المخزن غير نشط.']);
      expect(page.field('عدد الحصص').value).toBe('50');
      w.refuse = {};
      await page.press('إنشاء وشراء المواد');
      expect(url()).toContain('open=l1');
    });

    it('a refused activation opens the draft and says what is missing; trying again makes no second line', async () => {
      await open(COOK, { refuse: { [`POST ${ACTIVATE}`]: 'لا مكونات في الوصفة.' } });
      await buyAll();
      expect(posts()).toEqual([`POST ${LINES}`, `POST ${ACTIVATE}`]);
      expect([form(), url(), page.byId('line-step')!.dataset['step']]).toEqual([null, '/lines?tab=lines&open=l1', 'activate']);
      expect(alerts()).toEqual(['أُنشئ البند، ولم يكتمل تفعيله ولا شراء مواده: لا مكونات في الوصفة.']);
      w.refuse = {};
      await pressMain('تفعيل');
      expect(posts()).toEqual([`POST ${LINES}`, `POST ${ACTIVATE}`, `POST ${ACTIVATE}`]);
      expect(alerts()).toEqual([]);
    });

    it('a refused purchase opens the active line on its purchase, with the reason', async () => {
      await open(COOK, { toBuy: 3.9, refuse: { [`POST ${BUY}`]: 'المورد موقوف.' } });
      await buyAll();
      expect([url(), page.byId('line-step')!.dataset['step']]).toEqual(['/lines?tab=lines&open=l1', 'buy']);
      expect(alerts()).toEqual(['أُنشئ البند وفُعّل، ولم يكتمل شراء مواده: المورد موقوف.']);
      w.refuse = {};
      await pressMain('شراء المواد');
      expect(posts()).toEqual([`POST ${LINES}`, `POST ${ACTIVATE}`, `POST ${BUY}`, `POST ${BUY}`]);
    });

    describe('the one-time number of the purchase', () => {
      const SAFE = 'انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.';
      const numbers = () => w.numbers.filter((n) => n.call === `POST ${BUY}`).map((n) => n.number);

      it('goes on to the line\'s own window when its answer was lost, and is the first the purchase there uses', async () => {
        await open(COOK, { toBuy: 3.9 });
        lost = [`POST ${BUY}`];
        await buyAll();
        expect([page.byId('line-step')!.dataset['step'], alerts()]).toEqual(['buy', [`أُنشئ البند وفُعّل، ولم يكتمل شراء مواده: ${SAFE}`]]);
        await pressMain('شراء المواد');
        lost = [];
        await pressMain('شراء المواد');
        const sent = numbers();
        expect(sent[0]).toMatch(/^[0-9a-f-]{36}$/);
        expect(sent).toEqual([sent[0], sent[0], sent[0]]);
        const [first, second] = writes(w).filter((c) => c.url === BUY);
        expect(second.body).toEqual(first.body);
        // It went through: buying again on purpose is a request of its own.
        await pressMain('شراء المواد');
        expect(numbers()[3]).not.toBe(sent[0]);
      });

      it.each([
        ['lost', SAFE, [`أُنشئ البند وفُعّل، ولم يكتمل شراء مواده: ${SAFE}`]],
        ['refused', 'المورد موقوف.', []],
      ])('what is said of a purchase that was %s, after another tab', async (how, why, then) => {
        await open(COOK, { toBuy: 3.9, refuse: how === 'refused' ? { [`POST ${BUY}`]: why } : {} });
        if (how === 'lost') lost = [`POST ${BUY}`];
        await buyAll();
        expect(alerts()).toEqual([`أُنشئ البند وفُعّل، ولم يكتمل شراء مواده: ${why}`]);
        for (const tab of ['materials', 'now']) {
          (page.all(`[data-inner-tab-id="${tab}"]`)[0] as HTMLElement).click();
          await settle();
        }
        expect(alerts()).toEqual(then);
      });

      it('is kept after a refusal', async () => {
        await open(COOK, { toBuy: 3.9, refuse: { [`POST ${BUY}`]: 'المورد موقوف.' } });
        await buyAll();
        w.refuse = {};
        await pressMain('شراء المواد');
        const [first, second] = numbers();
        expect(second).toBe(first);
      });

      it('is spent once the line shows the order, so buying more there is not taken for a repeat', async () => {
        await open(COOK, { toBuy: 2 });
        lost = [`POST ${BUY}`];
        w.orders = [{ id: 'po1', number: 'PO_1', status: 'InProgress', lines: [{ purchaseQty: 3.9 }] }];
        await buyAll();
        expect(alerts()).toEqual(['انقطع الاتصال قبل وصول الرد، ثم تبيّن أن أمر الشراء أُنشئ. لا حاجة إلى إعادة المحاولة.']);
        lost = [];
        page.byId('line-buy-rest')!.querySelector('button')!.click();
        await settle();
        await pressMain('شراء المواد');
        const [first, second] = numbers();
        expect(second).not.toBe(first);
      });

      it('is not spent by a purchase that someone else made for the line', async () => {
        await open(COOK, { toBuy: 2 });
        lost = [`POST ${BUY}`];
        w.orders = [{ id: 'po1', number: 'PO_1', status: 'InProgress', lines: [{ purchaseQty: 1 }] }];
        await buyAll();
        expect(alerts()).toEqual([`أُنشئ البند وفُعّل، ولم يكتمل شراء مواده: ${SAFE}`]);
      });

      it('what the new line had to say is said once: not with the same line opened again, nor on another', async () => {
        await open(COOK, { toBuy: 3.9 });
        lost = [`POST ${BUY}`];
        await buyAll();
        for (const id of ['l2', 'l1']) {
          // The address changes without the window's own button.
          await TestBed.inject(Router).navigateByUrl(`/lines?tab=lines&open=${id}`);
          await settle();
          expect([id, alerts()]).toEqual([id, []]);
        }
      });

      it('does not come back with the same line opened again, nor go to another new line', async () => {
        await open(COOK, { toBuy: 3.9 });
        lost = [`POST ${BUY}`];
        await buyAll();
        // The browser's own «back» closes the window without its button.
        await TestBed.inject(Router).navigateByUrl('/lines?tab=lines');
        await settle();
        await TestBed.inject(Router).navigateByUrl('/lines?tab=lines&open=l1');
        await settle();
        lost = [];
        await pressMain('شراء المواد');
        page.byId('drawer-close')!.click();
        await settle();
        await page.press('بند إنتاج جديد');
        await buyAll();
        expect(new Set(numbers()).size).toBe(3);
      });

      it('with the page left, what is said asks for no other try', async () => {
        const gate = (gates[`POST ${BUY}`] = new Subject<void>());
        const toast = vi.spyOn(ToastBus.prototype, 'show');
        await open();
        lost = [`POST ${BUY}`];
        await buyAll();
        harness.fixture.destroy();
        gate.next();
        await vi.advanceTimersByTimeAsync(0);
        expect(toast.mock.calls).toEqual([['أُنشئ البند وفُعّل، ولم يكتمل شراء مواده: انقطع الاتصال قبل وصول الرد.', 'danger']]);
        toast.mockRestore();
      });
    });

    it('the reason goes with its line: closed and opened again, the line does not repeat it', async () => {
      await open(COOK, { refuse: { [`POST ${ACTIVATE}`]: 'لا مكونات في الوصفة.' } });
      await buyAll();
      page.byId('drawer-close')!.click();
      await settle();
      page.all<HTMLElement>('ams-list-frame tbody tr')[0].click();
      await settle();
      expect([url(), alerts()]).toEqual(['/lines?tab=lines&open=l1', []]);
    });

    it('a second click, typing or reading during a call never makes a second line', async () => {
      const gate = (gates[`POST ${LINES}`] = new Subject<void>());
      const sent = () => writes(w).filter((c) => c.url === LINES).length;
      await open();
      await fill();
      const button = page.all<HTMLButtonElement>('button').find((b) => words(b) === 'إنشاء وشراء المواد')!;
      button.click();
      button.click();
      await settle();
      expect([button.disabled, page.field('عدد الحصص').disabled, page.field('الكمية').disabled]).toEqual([true, true, true]);
      button.click();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await check();
      expect(form()).not.toBeNull();
      gate.next();
      button.click();
      await settle();
      expect([sent(), url()]).toEqual([1, '/lines?tab=lines&open=l1']);
    });

    it('no answer about the line: it may have been made, so the list is read again and this is said', async () => {
      await open();
      lost = [`POST ${LINES}`];
      await fill();
      const reads = () => w.calls.filter((c) => c.method === 'GET' && c.url === LINES).length;
      const before = reads();
      await page.press('إنشاء فقط');
      expect(alerts()).toEqual(['انقطع الاتصال قبل وصول الرد، وقد يكون البند أُنشئ. راجع قائمة البنود قبل المحاولة مرة أخرى.']);
      expect(reads()).toBe(before + 1);
    });

    it('items added to a draft order: the button says so, and the line waits for them before it can start the order', async () => {
      const draft = { id: 'po7', number: 'PO_7', supplierId: null, supplierNameAr: null, orderedQuantity: 5 };
      await open(COOK, { drafts: [draft], reply: { [`POST ${BUY}`]: { purchaseOrderId: 'po7', appended: true } } });
      await fill();
      page.byId('purchase-more')!.querySelector('button')!.click();
      await settle();
      await page.type(page.field('أمر الشراء'), 'po7');
      expect(foot()[0]).toBe('إنشاء وإضافة إلى أمر الشراء');
      w.orders = [{ id: 'po7', number: 'PO_7', status: 'Draft' }];
      await page.press('إنشاء وإضافة إلى أمر الشراء');
      expect(writes(w)[2].body).toMatchObject({ purchaseOrderId: 'po7', sendForApproval: false });
      expect([page.byId('line-step')!.dataset['step'], page.byId('line-main')]).toEqual(['start-order', null]);
    });

    it('the same when the answer was lost and the line shows that they were added', async () => {
      const draft = { id: 'po7', number: 'PO_7', supplierId: null, supplierNameAr: null, orderedQuantity: 5 };
      await open(COOK, { drafts: [draft] });
      lost = [`POST ${BUY}`];
      await fill();
      page.byId('purchase-more')!.querySelector('button')!.click();
      await settle();
      await page.type(page.field('أمر الشراء'), 'po7');
      w.orders = [{ id: 'po7', number: 'PO_7', status: 'Draft', lines: [{ purchaseQty: 3.9 }] }];
      await page.press('إنشاء وإضافة إلى أمر الشراء');
      expect(alerts()).toEqual(['انقطع الاتصال قبل وصول الرد، ثم تبيّن أن طلب المواد أُضيف إلى أمر الشراء. لا حاجة إلى إعادة المحاولة.']);
      expect([page.byId('line-step')!.dataset['step'], page.byId('line-main')]).toEqual(['start-order', null]);
    });

    it('the draft order it joined is waited for once, not each time the line is opened', async () => {
      const draft = { id: 'po7', number: 'PO_7', supplierId: null, supplierNameAr: null, orderedQuantity: 5 };
      await open(COOK, { drafts: [draft], reply: { [`POST ${BUY}`]: { purchaseOrderId: 'po7', appended: true } } });
      await fill();
      page.byId('purchase-more')!.querySelector('button')!.click();
      await settle();
      await page.type(page.field('أمر الشراء'), 'po7');
      w.orders = [{ id: 'po7', number: 'PO_7', status: 'Draft' }];
      await page.press('إنشاء وإضافة إلى أمر الشراء');
      expect(page.byId('line-main')).toBeNull();
      await TestBed.inject(Router).navigateByUrl('/lines?tab=lines');
      await settle();
      await TestBed.inject(Router).navigateByUrl('/lines?tab=lines&open=l1');
      await settle();
      expect(words(page.byId('line-main'))).toBe('تأكيد الأمر');
    });

    it('left while the calls go on, they finish, and what is missing is still said', async () => {
      const gate = (gates[`POST ${LINES}`] = new Subject<void>());
      const toast = vi.spyOn(ToastBus.prototype, 'show');
      await open(COOK, { refuse: { [`POST ${ACTIVATE}`]: 'لا مكونات في الوصفة.' } });
      await buyAll();
      harness.fixture.destroy();
      gate.next();
      await vi.advanceTimersByTimeAsync(0);
      expect(posts()).toEqual([`POST ${LINES}`, `POST ${ACTIVATE}`]);
      expect(toast.mock.calls).toEqual([['أُنشئ البند، ولم يكتمل تفعيله ولا شراء مواده: لا مكونات في الوصفة.', 'danger']]);
      toast.mockRestore();
    });
  });
});
