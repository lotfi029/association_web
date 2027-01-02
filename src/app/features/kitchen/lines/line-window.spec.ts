import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GETS_A_PDF, onDevice, PRINTS_ITSELF } from '@util/apple-device.fixture';
import { fileToSave } from '@util/file-to-save';
import { COOK, MANAGER, lineProviders, newWorld, writes, type LineWorld } from './line.fixture';
import { KitchenLineWindow } from './line-window';

const LINE = '/api/kitchen/production-lines/l1';

describe('KitchenLineWindow', () => {
  let fixture: ComponentFixture<KitchenLineWindow>;
  let w: LineWorld;
  let closed: number;

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    closed = 0;
  });
  afterEach(() => TestBed.resetTestingModule());

  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  async function open(world: Partial<LineWorld>, inputs: Record<string, unknown> = {}): Promise<void> {
    w = newWorld(world);
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...lineProviders(w)] });
    fixture = TestBed.createComponent(KitchenLineWindow);
    fixture.componentRef.setInput('lineId', 'l1');
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.componentInstance.closed.subscribe(() => closed++);
    await settle();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const q = (selector: string) => el().querySelector<HTMLElement>(selector);
  const byId = (id: string) => q(`[data-testid="${id}"]`);
  const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  const main = () => text(byId('line-main'));
  const tabs = () => [...el().querySelectorAll('[data-inner-tab-id]')].map((t) => t.getAttribute('data-inner-tab-id'));
  const shownPane = () => [...el().querySelectorAll<HTMLElement>('[role="tabpanel"]')].filter((p) => !p.hidden).map((p) => p.id);
  const menu = () => [...el().querySelectorAll('[data-testid="line-more"] ~ * [data-action-id]')].map((i) => i.getAttribute('data-action-id'));
  const dialogs = () => [...el().querySelectorAll('[role="dialog"]')];
  const click = async (node: HTMLElement | null) => {
    (node!.querySelector('button') ?? node!).click();
    await settle();
  };
  const choose = (id: string) => click(q(`[data-action-id="${id}"]`));
  const goTo = (id: string) => click(q(`[data-inner-tab-id="${id}"]`));
  const buttonNamed = (name: string) => [...el().querySelectorAll('button')].filter((b) => text(b) === name).at(-1)!;
  const type = async (label: string, value: string) => {
    const field = [...el().querySelectorAll('ams-field')].find((f) => f.textContent!.includes(label))!.querySelector<HTMLInputElement>('input, textarea, select')!;
    field.value = value;
    field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
    await settle();
  };

  describe('«طباعة البطاقة»', () => {
    const EXPORT = '/api/kitchen/production-lines/export';
    let restore: () => void;
    let printed: number;
    beforeEach(() => {
      printed = 0;
      vi.stubGlobal('print', () => printed++);
    });
    afterEach(() => {
      restore();
      vi.unstubAllGlobals();
      fileToSave.set(null);
    });

    it.each(GETS_A_PDF)('%s, from the home screen %s: the server makes the PDF once, and it waits for the share sheet', async (device, fromHomeScreen) => {
      ({ restore } = onDevice(device, { fromHomeScreen }));
      const made = new Subject<void>();
      await open({ hold: { [`POST ${EXPORT}`]: made }, reply: { [`POST ${EXPORT}`]: new Blob(['%PDF'], { type: 'application/pdf' }) } });
      await choose('print');
      await choose('print');
      expect(writes(w)).toEqual([{ method: 'POST', url: EXPORT, body: { ids: ['l1'], format: 'pdf' } }]);
      made.next();
      await settle();
      expect([fileToSave()?.use, fileToSave()?.file.type, printed]).toEqual(['print', 'application/pdf', 0]);
    });

    it.each(PRINTS_ITSELF)('%s, from the home screen %s: the browser prints, as before', async (device, fromHomeScreen) => {
      ({ restore } = onDevice(device, { fromHomeScreen }));
      await open({});
      await choose('print');
      expect([printed, writes(w), fileToSave()]).toEqual([1, [], null]);
    });
  });

  describe('the frame', () => {
    it('is one side window with the name, the status and four tabs, opened on «الآن»', async () => {
      await open({});
      expect(dialogs().length).toBe(1);
      expect(q('.ams-drawer')).not.toBeNull();
      expect(text(q('.ams-drawer h2'))).toBe('غداء الجمعة');
      expect(text(byId('drawer-chips'))).toBe('جاهز للإنتاج');
      expect(tabs()).toEqual(['now', 'materials', 'cost', 'log']);
      expect(shownPane()).toEqual(['tabpanel-line-now']);
    });

    it.each([
      ['Draft', 'مسودة'],
      ['AwaitingPurchase', 'بانتظار المواد'],
      ['Ready', 'جاهز للإنتاج'],
      ['ToClose', 'قيد الإنتاج'],
      ['ClosedShort', 'مكتمل الإنتاج'],
      ['Cancelled', 'ملغى'],
    ])('shows %s as «%s»', async (status, label) => {
      await open({ status });
      expect(text(byId('drawer-chips'))).toBe(label);
    });

    it('keeps the number of the line apart from its portions, which would swap places in a right-to-left line', async () => {
      await open({});
      expect(byId('drawer-meta')!.textContent).toContain('\u2066KPO_0001\u2069 · 50 حصة');
    });

    it('tells its opener which tab is open, and its page opens on that tab', async () => {
      await open({}, { tab: 'log' });
      const told: (string | null)[] = [];
      fixture.componentInstance.tab.subscribe((t) => told.push(t));
      expect(shownPane()).toEqual(['tabpanel-line-log']);
      await goTo('materials');
      expect(told).toEqual(['materials']);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await click(byId('drawer-page-link'));
      expect(navigate).toHaveBeenCalledWith('/kitchen/lines/l1?at=materials');
    });

    it('fills the screen on a phone, with the main button in its footer', async () => {
      const real = window.innerWidth;
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
      try {
        await open({});
        expect(q('.ams-drawer--full')).not.toBeNull();
        expect(q('.ams-drawer__foot [data-testid="line-main"]')).not.toBeNull();
      } finally {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: real });
      }
    });

    it('says so in the server\'s place when the line cannot be read, and can try again', async () => {
      await open({ refuse: { [`GET ${LINE}`]: 'x' } });
      expect(q('ams-load-error')).not.toBeNull();
      w.refuse = {};
      await click(byId('load-retry'));
      expect(q('ams-load-error')).toBeNull();
      expect(text(q('.ams-drawer h2'))).toBe('غداء الجمعة');
    });
  });

  describe('money', () => {
    it('without Kitchen.Costing.View there is no «التكلفة» tab and no cost of one meal', async () => {
      await open({ held: COOK }, { tab: 'cost' });
      expect(tabs()).toEqual(['now', 'materials', 'log']);
      expect(shownPane()).toEqual(['tabpanel-line-now']);
      expect(byId('line-meal-cost')).toBeNull();
      expect(text(q('app-kitchen-line-now-tab'))! + text(q('app-kitchen-line-log-pane'))!).not.toContain('ج.م');
      expect(w.calls.map((c) => c.url)).not.toContain(`${LINE}/other-costs`);
    });

    it('with it, «الآن» says whether the cost of one meal is an estimate', async () => {
      await open({});
      expect(text(byId('line-meal-cost'))).toBe('تكلفة الوجبة التقديرية18.50 ج.م.');
      TestBed.resetTestingModule();
      await open({ status: 'Produced', runCount: 1 });
      expect(text(byId('line-meal-cost'))).toBe('تكلفة الوجبة الفعلية18.50 ج.م.');
    });

    it('with nothing produced and nothing to estimate from, the cost of one meal is still not «الفعلية»', async () => {
      await open({ cost: { perServingEstimated: false, totalPerServing: null, estTotalPerServing: null } });
      expect(text(byId('line-meal-cost'))).toBe('تكلفة الوجبة التقديرية—');
    });
  });

  describe('«الآن»: what it says, its one button and what the button does', () => {
    it.each<[string, Partial<LineWorld>, string | null, string]>([
      ['a draft', { status: 'Draft' }, 'تفعيل', 'مسودة: لم يُفعَّل بعد'],
      ['short', { status: 'AwaitingMaterials', toBuy: 3 }, 'شراء المواد', 'ينقص صنف واحد'],
      ['a draft order', { status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'Draft' }] }, 'تأكيد الأمر', 'لم يُؤكَّد'],
      ['an order on the way', { status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'InProgress' }] }, 'استلام', 'في الطريق'],
      ['an order being made', { status: 'AwaitingMaterials', orders: [{ id: 'po1', number: null, status: 'Pending' }] }, null, 'يُنشأ أمر الشراء'],
      ['ready', { status: 'Ready' }, 'بدء الإنتاج', 'كل المواد في المخزن'],
      ['in production', { status: 'InProduction' }, 'إنهاء الإنتاج', 'الإنتاج جارٍ'],
      ['materials left', { status: 'Produced', runCount: 1, retained: 2 }, 'إرجاع للمخزن', 'بقيت مواد'],
      ['meals left', { status: 'Produced', runCount: 1, batch: { remaining: 7, inWarehouse: 0 } }, 'صرف', 'اكتمل البند'],
      ['nothing left', { status: 'Produced', runCount: 1, batch: { remaining: 0, inWarehouse: 0 } }, null, 'اكتمل البند'],
      ['cancelled', { status: 'Cancelled' }, null, 'أُلغي البند'],
    ])('%s', async (_, world, button, says) => {
      await open(world);
      expect(main()).toBe(button);
      expect(text(byId('line-step'))).toContain(says);
    });

    it('a reader sees the step without a button', async () => {
      await open({ held: ['Kitchen.Production.View'] });
      expect(main()).toBeNull();
      expect(text(byId('line-step'))).toContain('كل المواد في المخزن');
    });

    it('the button belongs to «الآن» only', async () => {
      await open({});
      await goTo('log');
      expect(main()).toBeNull();
    });

    it('«بدء الإنتاج» is one click, with no window, and the window goes on from there', async () => {
      await open({});
      w.status = 'InProduction';
      await click(byId('line-main'));
      expect(writes(w).map((c) => [c.method, c.url])).toEqual([['POST', `${LINE}/start`]]);
      expect(dialogs().length).toBe(1);
      expect(main()).toBe('إنهاء الإنتاج');
    });

    it('a refusal shows the server\'s sentence in the window, and the step stays', async () => {
      await open({ refuse: { [`POST ${LINE}/start`]: 'لم تعد المواد كافية.' } });
      await click(byId('line-main'));
      expect(text(q('[role="alert"]'))).toBe('لم تعد المواد كافية.');
      expect(main()).toBe('بدء الإنتاج');
    });

    it('a draft is activated and a draft order started, each in one click', async () => {
      await open({ status: 'Draft' });
      await click(byId('line-main'));
      expect(writes(w).map((c) => c.url)).toEqual([`${LINE}/activate`]);
      TestBed.resetTestingModule();
      await open({ status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'Draft' }] });
      await click(byId('line-main'));
      expect(writes(w).map((c) => [c.method, c.url])).toEqual([['PUT', '/api/inventory/purchase-orders/po1/send']]);
    });

    it('«استلام» receives in the window itself; the order\'s number leads to its page, and what is still short can be bought', async () => {
      await open({ status: 'AwaitingMaterials', toBuy: 2, orders: [{ id: 'po1', number: 'PO_1', status: 'InProgress' }] });
      await click(byId('line-main'));
      expect(writes(w).map((c) => [c.method, c.url])).toEqual([['POST', '/api/kitchen/purchase-orders/po1/receive']]);
      expect(text(byId('line-still-short'))).toContain('أرز');
      expect(byId('line-order-po1')!.getAttribute('href')).toBe('/kitchen/supply/purchase-orders/po1');
      await click(byId('line-buy-rest'));
      expect(main()).toBe('شراء المواد');
      expect(dialogs().length).toBe(1);
    });

    it('who may not read purchase orders sees the number of the order, not a link that would be refused', async () => {
      await open({ held: ['Kitchen.Production.View'], status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'InProgress' }] });
      expect(byId('line-order-po1')!.getAttribute('href')).toBeNull();
      expect(text(byId('line-order-po1'))).toContain('PO_1');
    });

    it('«شراء المواد» buys in the window itself', async () => {
      await open({ status: 'AwaitingMaterials', toBuy: 1 });
      await click(byId('line-main'));
      expect(dialogs().length).toBe(1);
      expect(writes(w)).toMatchObject([{ method: 'POST', url: `${LINE}/purchase-order`, body: { sendForApproval: true, items: [{ itemId: 'i1', quantity: 1 }] } }]);
    });

    it('«صرف» opens a new hand-out of the line\'s meal, from its batch', async () => {
      await open({ status: 'Produced', runCount: 1, batch: { remaining: 7, inWarehouse: 0 } });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await click(byId('line-main'));
      expect(navigate).toHaveBeenCalledWith(['/kitchen/meals'], { queryParams: { tab: 'distributions', new: '1', meal: 'm1', batch: 'b1' } });
    });

    it('a card frozen when the line finished does not bring back what was returned or handed out since', async () => {
      await open({ status: 'Produced', runCount: 1, retained: 0, batch: { remaining: 0, inWarehouse: 0 } });
      expect(byId('line-step')!.getAttribute('data-step')).toBe('done');
      expect(main()).toBeNull();
      expect(text(byId('line-batch'))).toContain('بقي 0 من 50');
      TestBed.resetTestingModule();
      // Without the stock permission the batches are not asked for, and the card's own are shown.
      await open({ held: COOK.filter((p) => p !== 'Kitchen.Stock.View'), status: 'Produced', runCount: 1, batch: { remaining: 0, inWarehouse: 0 } });
      expect(w.calls.map((c) => c.url)).not.toContain('/api/kitchen/meal-batches');
      expect(text(byId('line-batch'))).toContain('بقي 50 من 50');
    });

    it('a card\'s button runs its step once, when the line still waits for it', async () => {
      await open({}, { startAction: 'start' });
      expect(writes(w).map((c) => c.url)).toEqual([`${LINE}/start`]);
      TestBed.resetTestingModule();
      await open({ status: 'InProduction' }, { startAction: 'start' });
      expect(writes(w)).toEqual([]);
      expect(dialogs().length).toBe(1);
    });
  });

  describe('«المزيد»', () => {
    it('holds every other action the line and the reader allow', async () => {
      await open({});
      expect(menu()).toEqual(['purchase', 'edit', 'extra', 'other-cost', 'print', 'cancel', 'delete', 'pdf']);
      TestBed.resetTestingModule();
      await open({ held: COOK });
      expect(menu()).toEqual(['purchase', 'edit', 'print', 'pdf']);
      TestBed.resetTestingModule();
      await open({ status: 'Produced', runCount: 1, batch: { remaining: 7, inWarehouse: 2 } });
      expect(menu()).toEqual(['edit', 'other-cost', 'meals-out', 'meals-back', 'print', 'delete', 'pdf']);
    });

    it('cancel asks for a reason in its own window on top', async () => {
      await open({});
      await choose('cancel');
      expect(dialogs().length).toBe(2);
      buttonNamed('إلغاء البند').click();
      await settle();
      expect(writes(w)).toEqual([]);
      await type('السبب', 'تأجل الإفطار');
      buttonNamed('إلغاء البند').click();
      await settle();
      expect(writes(w)).toMatchObject([{ url: `${LINE}/cancel`, body: { reason: 'تأجل الإفطار' } }]);
      expect(dialogs().length).toBe(1);
    });

    it('delete shows what it undoes in its own window on top', async () => {
      await open({});
      await choose('delete');
      expect(dialogs().length).toBe(2);
      expect(text(byId('kitchen-delete-preview'))).toContain('طلبات المواد: 2');
    });

    it('a line with production cannot be cancelled', async () => {
      await open({ status: 'InProduction', runCount: 1 });
      expect(menu()).not.toContain('cancel');
    });
  });

  describe('«بيانات البند»', () => {
    const fields = () => [...byId('line-data')!.querySelectorAll('ams-field label, ams-supplier-lookup-picker label')].map((l) => text(l));

    it('shows them, with the name of the sponsor', async () => {
      await open({ sponsorSupplierId: 's1' });
      const data = text(byId('line-data'));
      for (const part of ['أرز بالدجاج', '50', '25/12/2026', 'الكفيلمحسن كريم', 'مخزن المطبخ', 'بلا ملح']) expect(data).toContain(part);
      expect(data).not.toContain('الصندوق');
    });

    it('a line with no sponsor says «بلا كفيل»', async () => {
      await open({ status: 'Ready' });
      expect(text(byId('line-data'))).toContain('بلا كفيل');
      await choose('edit');
      const sponsor = byId('line-data')!.querySelector<HTMLInputElement>('ams-supplier-lookup-picker input')!;
      sponsor.focus();
      sponsor.dispatchEvent(new Event('focus'));
      await settle();
      expect(text(document.body)).toContain('اتركه فارغًا لبند بلا كفيل.');
    });

    it.each<[string, readonly string[]]>([
      ['Draft', ['اسم البند', 'الكفيل', 'عدد الحصص', 'التاريخ المخطط', 'نسخة الوصفة', 'مخزن المواد', 'ملاحظات']],
      ['Ready', ['اسم البند', 'الكفيل']],
      ['Produced', ['اسم البند']],
    ])('%s: what can be changed is what could be changed before', async (status, expected) => {
      await open({ status });
      await choose('edit');
      expect(dialogs().length).toBe(1);
      const shown = fields().join(' | ');
      for (const name of ['اسم البند', 'الكفيل', 'عدد الحصص', 'التاريخ المخطط', 'نسخة الوصفة', 'مخزن المواد', 'ملاحظات']) expect(shown.includes(name), name).toBe(expected.includes(name));
    });

    it('sends only what changed', async () => {
      await open({ status: 'Draft' });
      await choose('edit');
      await type('اسم البند', 'إفطار المسجد');
      await click(byId('line-data-save'));
      expect(writes(w).map((c) => [c.url, c.body])).toEqual([[`${LINE}/name`, { nameAr: 'إفطار المسجد' }]]);
      expect(byId('line-data-save')).toBeNull();
    });

    it('sends the plan of a draft whole', async () => {
      await open({ status: 'Draft' });
      await choose('edit');
      await type('عدد الحصص', '60');
      await click(byId('line-data-save'));
      expect(writes(w)).toMatchObject([
        { method: 'PUT', url: LINE, body: { servings: 60, plannedDate: '2026-12-25', recipeVersionId: 'v1', warehouseId: 'w1', setSources: true, notes: 'بلا ملح', setNotes: true } },
      ]);
    });

    it('a refusal keeps the form and what was typed', async () => {
      await open({ refuse: { [`PUT ${LINE}/name`]: 'الاسم مستخدم.' } });
      await choose('edit');
      await type('اسم البند', 'مكرر');
      await click(byId('line-data-save'));
      expect(text(byId('line-data')!.querySelector('[role="alert"]'))).toBe('الاسم مستخدم.');
      expect(byId('line-data')!.querySelector<HTMLInputElement>('input')!.value).toBe('مكرر');
    });
  });

  describe('«المواد»', () => {
    it('the used extras have a cell under every header', async () => {
      await open({}, { tab: 'materials' });
      const table = byId('line-extras')!;
      expect(table.querySelectorAll('tbody tr:first-child td').length).toBe(table.querySelectorAll('thead th').length);
    });

    it('never asks for the extras without their permission', async () => {
      await open({ held: COOK }, { tab: 'materials' });
      expect(w.calls.map((c) => c.url)).not.toContain('/api/kitchen/extras');
    });
  });

  describe('«الإنتاج والسجل»', () => {
    const produced: Partial<LineWorld> = { status: 'Produced', runCount: 1, batch: { remaining: 7, inWarehouse: 2 } };

    it('a run opens inside its line', async () => {
      await open(produced, { tab: 'log' });
      expect(w.calls.map((c) => c.url)).not.toContain('/api/kitchen/production-runs/r1');
      await click(byId('line-run-r1'));
      expect(text(byId('line-run'))).toContain('SI_1');
      expect(q('a[href*="/kitchen/runs"]')).toBeNull();
      expect(dialogs().length).toBe(1);
    });

    it('opens on the run it is asked for', async () => {
      await open(produced, { tab: 'log', run: 'r1' });
      expect(text(byId('line-run'))).toContain('SI_1');
      expect(byId('line-run-r1')!.getAttribute('aria-expanded')).toBe('true');
    });

    it('the history speaks the five statuses, and leaves out a step between two names of one', async () => {
      await open({}, { tab: 'log' });
      const rows = [...byId('line-timeline')!.querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('td')].slice(1, 3).map(text));
      expect(rows).toEqual([
        ['—', 'مسودة'],
        ['مسودة', 'بانتظار المواد'],
        ['بانتظار المواد', 'قيد الإنتاج'],
      ]);
    });

    it('moves ready meals to a warehouse in the tab itself', async () => {
      await open(produced);
      await choose('meals-out');
      expect(shownPane()).toEqual(['tabpanel-line-log']);
      expect(dialogs().length).toBe(1);
      await type('عدد الحصص', '9');
      await click(byId('line-move-save'));
      expect(text(byId('line-move')!.querySelector('[role="alert"]'))).toBe('أدخل عدد حصص صحيحًا من 1 إلى 7.');
      expect(writes(w)).toEqual([]);
    });
  });

  it('shows no id to a cook or a manager', async () => {
    for (const held of [COOK, MANAGER]) {
      await open({ held, status: 'Produced', runCount: 1, batch: { remaining: 1, inWarehouse: 0 } }, { tab: 'log' });
      expect(el().textContent).not.toMatch(/\b(l1|m1|f1|w1|b1)\b/);
      TestBed.resetTestingModule();
    }
    expect(closed).toBe(0);
  });
});
