import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LineOtherCost, ProductionExtraSummary } from '@data/kitchen/models/kv2.model';
import { ToastBus } from '@util/toast-bus';
import { reader, words } from '../meals-out/hand-out.fixture';
import { type LineWorld, MANAGER, openLine, orderLine, writes } from './line.fixture';

const L1 = '/api/kitchen/production-lines/l1';
const BUY = `POST ${L1}/purchase-order`;
const RECEIPT = 'POST /api/kitchen/purchase-orders/po1/receive';
const EXTRA = 'POST /api/kitchen/extras';
const RETURN = `POST ${L1}/return-leftover`;
const COST = `POST ${L1}/other-costs`;
const OUT = `POST ${L1}/meals/to-warehouse`;
const BACK = `POST ${L1}/meals/from-warehouse`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SAFE = 'انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.';
/** The line says it with the words of the step's button (association_docs#274). */
const SAFE_BUY = `شراء المواد: ${SAFE}`;
const SAFE_RECEIVE = `استلام: ${SAFE}`;
const SAFE_RETURN = `إرجاع للمخزن: ${SAFE}`;
const SAVED = 'حُفظ هذا الطلب من قبل، ولم يتكرر. راجع السجل، ثم أعد الطلب إذا أردت طلبًا جديدًا.';
const done = (what: string) => `انقطع الاتصال قبل وصول الرد، ثم تبيّن أن ${what}. لا حاجة إلى إعادة المحاولة.`;
const maybe = (what: string) => `انقطع الاتصال قبل وصول الرد، وقد يكون ${what}. راجع حالته قبل المحاولة مرة أخرى.`;
const onTheWay = { id: 'po1', number: 'PO_1', status: 'InProgress' };
const WAREHOUSE = { '/api/kitchen/lookups/warehouses': () => [{ id: 'wh1', code: 'W1', nameAr: 'المخزن الرئيسي', isActive: true }] };

const extra = (over: Partial<ProductionExtraSummary> = {}): ProductionExtraSummary => ({
  id: 'x9', number: 'KXR_000009', lineId: 'l1', lineNumber: 'KPO_0001', mealId: 'm1', mealNameAr: 'أرز بالدجاج', itemId: 'i3', itemNameAr: 'ملح', kind: 'OutsideRecipe',
  quantity: 2, reasonCategory: 'Other', reasonText: null, charge: 'Production', estimatedValue: 30, status: 'Approved', requestedByEmployeeId: 'e1',
  requestedAtUtc: '2026-12-24T09:00:00Z', suggestRecipeUpdate: false, cancellable: true, editable: true, ...over,
});
const cost = (over: Partial<LineOtherCost> = {}): LineOtherCost => ({
  id: 'c9', lineId: 'l1', lineNumber: 'KPO_0001', lineNameAr: null, nameAr: 'غاز', unitAmount: 20, quantity: 1, total: 20, note: null, expenseId: 'e1',
  expenseNumber: 'EXP_000007', paymentStatus: 'Draft', paymentNeedsReview: false, byEmployeeId: null, atUtc: '2026-12-24T09:00:00Z', ...over,
});

/** The line's window, and what a person does in it. */
async function open(world: Partial<LineWorld>, inputs: Record<string, unknown> = {}) {
  const line = await openLine(world, inputs);
  const page = reader(() => line.el, line.settle);
  const inside = (id: string) => reader(() => line.byId(id)!, line.settle);
  const go = async (tab: string) => {
    line.el.querySelector<HTMLElement>(`[data-inner-tab-id="${tab}"]`)!.click();
    await line.settle();
  };
  const choose = async (action: string) => {
    line.byId('line-more')!.click();
    await line.settle();
    line.el.querySelector<HTMLElement>(`[data-action-id="${action}"]`)!.click();
    await line.settle();
  };
  const alerts = () => page.all('[role="alert"]').filter((a) => !a.closest('[hidden]')).map(words);
  const numbers = (call: string) => line.w.numbers.filter((n) => n.call === call).map((n) => n.number);
  /** What is said anywhere: on screen, or in a toast. */
  const told = () => [...alerts(), ...TestBed.inject(ToastBus).messages().map((m) => m.text)];
  return { ...line, page, inside, go, choose, alerts, numbers, told };
}
type Line = Awaited<ReturnType<typeof open>>;

interface Step {
  readonly name: string;
  readonly call: string;
  /** What may have happened when its answer is lost. */
  readonly may: string;
  /** What is said of it then, while pressing again is safe: on the line, or in its own row or form. */
  readonly safe: string;
  readonly tab: string;
  readonly world: Partial<LineWorld>;
  /** Makes the step ready to send, from wherever it is. */
  readonly fill: (line: Line) => Promise<void>;
  readonly press: (line: Line) => Promise<void>;
  /** What was typed, as it is on screen. */
  readonly typed: (line: Line) => string;
}

const move = (action: string, warehouseField = 'المخزن') => async (line: Line) => {
  if (!line.byId('line-move')) await line.choose(action);
  await line.inside('line-move').type(line.inside('line-move').field('عدد الحصص'), '3');
  await line.inside('line-move').type(line.inside('line-move').field(warehouseField), 'wh1');
};
const moving = { press: (line: Line) => line.click('line-move-save'), typed: (line: Line) => line.inside('line-move').field('عدد الحصص').value };

const STEPS: readonly Step[] = [
  {
    name: 'buying', call: BUY, may: 'أمر الشراء أُنشئ', safe: SAFE_BUY, tab: 'now', world: { status: 'AwaitingMaterials', toBuy: 3 },
    fill: (line) => line.type('الكمية', '4', 'أرز'), press: (line) => line.click('line-main'), typed: (line) => line.field('الكمية', 'أرز')!.value,
  },
  {
    name: 'receiving', call: RECEIPT, may: 'الاستلام سُجّل', safe: SAFE_RECEIVE, tab: 'now', world: { status: 'AwaitingMaterials', orders: [onTheWay] },
    fill: (line) => line.type('المستلم', '4', 'أرز'), press: (line) => line.click('line-main'), typed: (line) => line.field('المستلم', 'أرز')!.value,
  },
  {
    name: 'an added material', call: EXTRA, may: 'الصنف أُضيف إلى البند', safe: SAFE, tab: 'materials', world: {},
    fill: async (line) => {
      if (!words(line.byId('extra-add')).includes('ملح')) await line.inside('extra-add').choose('الصنف', 0);
      await line.inside('extra-add').type(line.inside('extra-add').field('الكمية (كجم)'), '4');
    },
    press: (line) => line.inside('extra-add').press('إضافة'), typed: (line) => line.inside('extra-add').field('الكمية (كجم)').value,
  },
  {
    name: 'another cost', call: COST, may: 'المبلغ أُضيف إلى البند', safe: SAFE, tab: 'cost', world: {},
    fill: async (line) => {
      await line.inside('other-cost-add').type(line.inside('other-cost-add').field('البيان'), 'غاز');
      await line.inside('other-cost-add').type(line.inside('other-cost-add').field('المبلغ'), '20');
    },
    press: (line) => line.inside('other-cost-add').press('إضافة'), typed: (line) => line.inside('other-cost-add').field('المبلغ').value,
  },
  { name: 'meals to a warehouse', call: OUT, may: 'النقل تم', safe: SAFE, tab: 'log', world: { status: 'Produced', runCount: 1, batch: { remaining: 7, inWarehouse: 5 }, read: WAREHOUSE }, fill: move('meals-out'), ...moving },
  { name: 'meals back to the kitchen', call: BACK, may: 'الإرجاع تم', safe: SAFE, tab: 'log', world: { status: 'Produced', runCount: 1, batch: { remaining: 7, inWarehouse: 5 }, read: WAREHOUSE }, fill: move('meals-back'), ...moving },
  {
    name: 'returning what is left', call: RETURN, may: 'الإرجاع تم', safe: SAFE_RETURN, tab: 'now', world: { status: 'Produced', runCount: 1, retained: 2 },
    fill: (line) => line.type('يُرجع', '0.5', 'أرز'), press: (line) => line.click('line-main'), typed: (line) => line.field('يُرجع', 'أرز')!.value,
  },
];

describe('the one-time number of a line\'s steps', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => TestBed.resetTestingModule());

  describe.each(STEPS)('$name', ({ call, may, safe, tab, world, fill, press, typed }) => {
    const start = async (over: Partial<LineWorld> = {}) => {
      const line = await open({ ...world, ...over });
      if (tab !== 'now') await line.go(tab);
      await fill(line);
      return line;
    };
    const awayAndBack = async (line: Line) => {
      await line.go(tab === 'now' ? 'materials' : 'now');
      await line.go(tab);
    };

    it('goes with a number, and a new one after each success', async () => {
      const line = await start();
      await press(line);
      await fill(line);
      await press(line);
      const [first, second] = line.numbers(call);
      expect(first).toMatch(UUID);
      expect(second).toMatch(UUID);
      expect(second).not.toBe(first);
    });

    it.each([0, 504])('an answer lost with %i: says that pressing again is safe, and sends the same request with the same number, also after another tab', async (status) => {
      const line = await start({ lose: { [call]: status } });
      await press(line);
      expect(line.alerts()).toEqual([safe]);
      expect(writes(line.w).length).toBe(1);
      await awayAndBack(line);
      line.w.lose = {};
      await press(line);
      const [first, second] = line.numbers(call);
      expect(second).toBe(first);
      const [sent, again] = writes(line.w);
      expect(again.body).toEqual(sent.body);
      // It went through: the next one is a request of its own.
      await fill(line);
      await press(line);
      expect(line.numbers(call)[2]).not.toBe(first);
    });

    it('keeps the number while the line cannot be read and its parts are gone', async () => {
      const line = await start();
      line.w.lose = { [call]: 0, [`GET ${L1}`]: 0 };
      await press(line);
      expect(line.byId('line-step')).toBeNull();
      line.w.lose = {};
      await line.click('load-retry');
      await fill(line);
      await press(line);
      const [first, second] = line.numbers(call);
      expect(second).toBe(first);
    });

    it('a refusal keeps the number for the corrected request, also after another tab', async () => {
      const line = await start({ refuse: { [call]: 'الصنف غير نشط.' } });
      await press(line);
      expect(line.alerts()).toEqual(['الصنف غير نشط.']);
      await awayAndBack(line);
      line.w.refuse = {};
      await press(line);
      const [first, second] = line.numbers(call);
      expect(second).toBe(first);
    });

    it('a number that was used: the server\'s words, the line read again, what was typed kept, and nothing sent until a new press', async () => {
      const line = await start({ refuse: { [call]: SAVED }, codes: { [call]: 'Kitchen.RequestAlreadySaved' } });
      const reads = () => line.w.calls.filter((c) => c.method === 'GET' && c.url === L1).length;
      const [before, kept] = [reads(), typed(line)];
      await press(line);
      expect([line.alerts(), typed(line), reads(), writes(line.w).length]).toEqual([[SAVED], kept, before + 1, 1]);
      line.w.refuse = {};
      await press(line);
      const [first, second] = line.numbers(call);
      expect(second).toMatch(UUID);
      expect(second).not.toBe(first);
    });

    it('its answer lost after the window was closed: a toast says what may have happened', async () => {
      const late = new Subject<void>();
      const line = await start({ hold: { [call]: late }, lose: { [call]: 0 } });
      await press(line);
      await line.show(null);
      late.next();
      await line.settle();
      expect(line.told()).toEqual([maybe(may)]);
    });

    it('its answer lost after the window was closed and opened again: the number is another, so nothing says that pressing again is safe', async () => {
      const late = new Subject<void>();
      const line = await start({ hold: { [call]: late }, lose: { [call]: 0 } });
      await press(line);
      await line.show(null);
      await line.show('l1');
      late.next();
      await line.settle();
      expect(line.told()).toContain(maybe(may));
      expect(line.told()).not.toContain(safe);
      [line.w.hold, line.w.lose] = [{}, {}];
      if (tab !== 'now') await line.go(tab);
      await fill(line);
      await press(line);
      const [first, second] = line.numbers(call);
      expect(second).not.toBe(first);
    });
  });

  // A section for moving meals starts with a new number each time it is opened (below), the window closed or not.
  it.each([...STEPS.slice(0, 4), STEPS[6]])('$name: the window closed and opened again starts with a new number', async ({ call, tab, world, fill, press }) => {
    const line = await open({ ...world, lose: { [call]: 0 } });
    for (const lose of [{ [call]: 0 }, {}]) {
      line.w.lose = lose;
      if (tab !== 'now') await line.go(tab);
      await fill(line);
      await press(line);
      await line.show(null);
      await line.show('l1');
    }
    const [first, second] = line.numbers(call);
    expect(second).not.toBe(first);
  });

  it('each step has a number of its own', async () => {
    const line = await open({ status: 'AwaitingMaterials', orders: [onTheWay], toBuy: 2, lose: { [RECEIPT]: 0, [BUY]: 0 } });
    await line.click('line-main');
    await line.click('line-buy-rest');
    await line.click('line-main');
    expect(new Set(line.w.numbers.map((n) => n.number)).size).toBe(2);
  });

  it('each order has a number of its own', async () => {
    const second = { id: 'po2', number: 'PO_2', status: 'InProgress', submittedAtUtc: '2026-12-25T10:00:00Z' };
    const line = await open({ status: 'AwaitingMaterials', orders: [second, onTheWay], lose: { [RECEIPT]: 0 } });
    // Someone else cancels the first order, so the second is the one to receive.
    line.w.orders = [second, { ...onTheWay, status: 'Cancelled' }];
    await line.click('line-main');
    await line.click('line-main');
    expect(line.w.numbers.map((n) => n.call)).toEqual([RECEIPT, 'POST /api/kitchen/purchase-orders/po2/receive']);
    expect(line.w.numbers[1].number).not.toBe(line.w.numbers[0].number);
  });

  describe('what was sent comes back with its part, after a read that failed took it away', () => {
    const NO_LIST = MANAGER.filter((p) => p !== 'Kitchen.Extras.View');
    it.each<[string, Step, Partial<LineWorld>, (line: Line) => unknown[]]>([
      ['meals to a warehouse', STEPS[4], {}, (line) => ['عدد الحصص', 'المخزن'].map((f) => line.inside('line-move').field(f).value)],
      ['meals back to the kitchen', STEPS[5], {}, (line) => ['عدد الحصص', 'المخزن'].map((f) => line.inside('line-move').field(f).value)],
      ['an added material, whose list may not be read', STEPS[2], { held: NO_LIST }, (line) => [line.inside('extra-add').field('الكمية (كجم)').value, words(line.byId('extra-add')).includes('ملح')]],
      ['another cost', STEPS[3], {}, (line) => ['البيان', 'المبلغ'].map((f) => line.inside('other-cost-add').field(f).value)],
      ['what goes back', STEPS[6], {}, (line) => [line.field('يُرجع', 'أرز')!.value]],
    ])('%s', async (_, step, over, shown) => {
      const line = await open({ ...step.world, ...over });
      if (step.tab !== 'now') await line.go(step.tab);
      await step.fill(line);
      const before = shown(line);
      line.w.lose = { [step.call]: 0, [`GET ${L1}`]: 0 };
      await step.press(line);
      expect(line.byId('line-step')).toBeNull();
      line.w.lose = {};
      await line.click('load-retry');
      expect([shown(line), line.alerts()]).toEqual([before, [step.safe]]);
      await step.press(line);
      const [sent, again] = writes(line.w);
      expect(again.body).toEqual(sent.body);
      const [first, second] = line.numbers(step.call);
      expect(second).toBe(first);
    });
  });

  describe('each lost step is watched by itself', () => {
    const TWO = { status: 'AwaitingMaterials', toBuy: 2, orders: [onTheWay] };
    const received = (receivedQuantity: number) => ({ lines: [orderLine({ receivedQuantity })] });

    it.each([false, true])('a receipt seen only after another purchase: the same quantity again is a receipt of its own (refused in between: %s)', async (refused) => {
      const line = await open({ ...TWO, lose: { [RECEIPT]: 0 } });
      await line.type('المستلم', '2', 'أرز');
      await line.click('line-main');
      expect(line.alerts()).toEqual([SAFE_RECEIVE]);
      line.w.lose = {};
      if (refused) {
        line.w.refuse = { [RECEIPT]: 'المخزن مقفل للجرد.' };
        await line.click('line-main');
        line.w.refuse = {};
      }
      line.w.order = received(2);
      await line.click('line-buy-rest');
      await line.click('line-main');
      expect([line.field('المستلم', 'أرز')!.value, line.alerts()]).toEqual(['3', [done('الاستلام سُجّل')]]);
      await line.type('المستلم', '2', 'أرز');
      await line.click('line-main');
      const sent = line.numbers(RECEIPT);
      expect(sent.at(-1)).not.toBe(sent[0]);
    });

    it('a purchase seen only after a receipt: buying the same again is a purchase of its own', async () => {
      const line = await open({ ...TWO, lose: { [BUY]: 0 } });
      await line.click('line-buy-rest');
      await line.click('line-main');
      await line.click('line-buying-back');
      line.w.lose = {};
      line.w.orders = [{ id: 'po2', number: 'PO_2', status: 'InProgress', submittedAtUtc: '2026-12-25T10:00:00Z', lines: [{ purchaseQty: 2 }] }, onTheWay];
      await line.type('المستلم', '1', 'أرز');
      await line.click('line-main');
      await line.click('line-buy-rest');
      await line.click('line-main');
      const [first, second] = line.numbers(BUY);
      expect(second).not.toBe(first);
    });

    it('two are lost, and one is seen: what is said of the other stays', async () => {
      const line = await open({ ...TWO, lose: { [RECEIPT]: 0, [BUY]: 0 } });
      await line.type('المستلم', '2', 'أرز');
      await line.click('line-main');
      await line.click('line-buy-rest');
      line.w.order = received(2);
      await line.click('line-main');
      expect(line.alerts()).toEqual([SAFE_BUY]);
      expect(line.told()).toContain(done('الاستلام سُجّل'));
      line.w.lose = {};
      await line.click('line-main');
      const [first, second] = line.numbers(BUY);
      expect(second).toBe(first);
    });

    it('an added material that was refused after its answer was lost, and is seen later', async () => {
      const line = await open({ lose: { [EXTRA]: 0 } });
      await line.go('materials');
      await STEPS[2].fill(line);
      await STEPS[2].press(line);
      line.w.lose = {};
      line.w.refuse = { [EXTRA]: 'الصنف غير نشط.' };
      await STEPS[2].press(line);
      line.w.refuse = {};
      line.w.extras = [extra({ quantity: 4 })];
      await line.go('cost');
      await STEPS[3].fill(line);
      await STEPS[3].press(line);
      await line.go('materials');
      expect(line.inside('extra-add').field('الكمية').value).toBe('');
      await STEPS[2].fill(line);
      await STEPS[2].press(line);
      const [first, , third] = line.numbers(EXTRA);
      expect(third).not.toBe(first);
    });
  });

  /** «It was done» about something that was not would leave it undone. */
  describe('what someone else did meanwhile is not taken for it', () => {
    const OIL = { id: 'pl2', productId: 'i2', productNameAr: 'زيت' };

    it('a receipt of another item, or of less than was sent', async () => {
      const lines = (rice: number, oil: number) => ({ lines: [orderLine({ receivedQuantity: rice }), orderLine({ ...OIL, receivedQuantity: oil })] });
      const line = await open({ status: 'AwaitingMaterials', orders: [onTheWay], order: lines(0, 0), lose: { [RECEIPT]: 0 } });
      await line.type('المستلم', '', 'أرز');
      await line.type('المستلم', '2', 'زيت');
      for (const now of [lines(3, 0), lines(3, 1)]) {
        line.w.order = now;
        await line.click('line-main');
        expect([line.alerts(), line.field('المستلم', 'زيت')!.value]).toEqual([[SAFE_RECEIVE], '2']);
      }
      const [first, second] = line.numbers(RECEIPT);
      expect(second).toBe(first);
      // The second try was made from a read that showed 1: with 3 it is there.
      line.w.order = lines(3, 3);
      await line.click('line-main');
      expect(line.alerts()).toEqual([done('الاستلام سُجّل')]);
    });

    it.each([
      ['another quantity', [{ id: 'v1', qty: 0.3 }]],
      ['another item', [{ id: 'v1', itemId: 'i2', qty: 0.5 }]],
      ['more than what was sent', [{ id: 'v1', qty: 0.5 }, { id: 'v2', itemId: 'i2', qty: 1 }]],
      ['the same quantity in two returns', [{ id: 'v1', qty: 0.2 }, { id: 'v2', qty: 0.3, atUtc: '2026-12-25T11:00:00Z' }]],
    ])('a return of %s', async (_, returns) => {
      const line = await open({ ...STEPS[6].world, lose: { [RETURN]: 0 } });
      await STEPS[6].fill(line);
      [line.w.returns, line.w.retained] = [returns, 1.5];
      await line.click('line-main');
      expect([line.alerts(), line.field('يُرجع', 'أرز')!.value]).toEqual([[SAFE_RETURN], '0.5']);
      await line.click('line-main');
      const [first, second] = line.numbers(RETURN);
      expect(second).toBe(first);
    });

    it.each([
      ['another quantity', [{ purchaseQty: 1 }]],
      ['another item', [{ itemId: 'i2', purchaseQty: 2 }]],
      ['more than what was sent', [{ purchaseQty: 2 }, { itemId: 'i2', purchaseQty: 1 }]],
    ])('a purchase of %s', async (_, lines) => {
      const line = await open({ status: 'Ready', toBuy: 2, lose: { [BUY]: 0 } });
      await line.choose('purchase');
      line.w.orders = [{ ...onTheWay, lines }];
      await line.click('line-main');
      expect([line.main(), line.alerts()]).toEqual(['شراء المواد', [SAFE_BUY]]);
      await line.click('line-main');
      const [first, second] = line.numbers(BUY);
      expect(second).toBe(first);
    });

    it.each([
      [1, SAFE_BUY],
      [25, done('أمر الشراء أُنشئ')],
    ])('a purchase in another unit is compared in the stock unit: %i', async (purchaseQty, says) => {
      const line = await open({ status: 'Ready', toBuy: 25, lose: { [BUY]: 0 } });
      await line.choose('purchase');
      await line.page.type(line.page.field('الوحدة'), 'bag');
      line.w.orders = [{ ...onTheWay, lines: [{ purchaseQty }] }];
      await line.click('line-main');
      expect(writes(line.w)[0].body).toMatchObject({ items: [{ quantity: 1, uomId: 'bag' }] });
      expect(line.alerts()).toEqual([says]);
    });
  });

  it('showing a run of the same line keeps the number', async () => {
    const line = await open({ status: 'AwaitingMaterials', toBuy: 3, lose: { [BUY]: 0 } });
    await line.click('line-main');
    await line.set('run', 'r1');
    line.w.lose = {};
    await line.click('line-main');
    const [first, second] = line.numbers(BUY);
    expect(second).toBe(first);
  });

  it('a section for moving meals that was closed and opened again starts with a new number', async () => {
    const line = await open({ status: 'Produced', runCount: 1, batch: { remaining: 7, inWarehouse: 0 }, read: WAREHOUSE, lose: { [OUT]: 0 } });
    await move('meals-out')(line);
    await line.click('line-move-save');
    // Asked for again while it is open, it is the same section.
    await line.choose('meals-out');
    await line.click('line-move-save');
    await line.inside('line-move').press('رجوع');
    await move('meals-out')(line);
    await line.click('line-move-save');
    const [first, second, third] = line.numbers(OUT);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it('a move that was done although its answer was lost can still be pressed again: the same request goes', async () => {
    const line = await open({ status: 'Produced', runCount: 1, batch: { remaining: 7, inWarehouse: 0 }, read: WAREHOUSE, lose: { [OUT]: 0 } });
    await line.choose('meals-out');
    // The quantity is the one filled in: all there is.
    await line.inside('line-move').type(line.inside('line-move').field('المخزن'), 'wh1');
    line.w.batch = { remaining: 0, inWarehouse: 7 };
    await line.click('line-move-save');
    line.w.lose = {};
    await line.click('line-move-save');
    const sent = writes(line.w);
    expect(sent.map((c) => c.body)).toEqual([{ quantity: 7, warehouseId: 'wh1', notes: null }, { quantity: 7, warehouseId: 'wh1', notes: null }]);
    const [first, second] = line.numbers(OUT);
    expect(second).toBe(first);
    expect(line.byId('line-move')).toBeNull();
  });

  /** Without this a second step made on purpose would be taken for a repeat, and silently not made. */
  it('a return whose answer was lost goes again as it was, although less is left by now', async () => {
    const line = await open({ ...STEPS[6].world, lose: { [RETURN]: 0 } });
    await line.type('يُرجع', '1.5', 'أرز');
    [line.w.returns, line.w.retained] = [[{ id: 'v1', qty: 1 }], 1];
    await line.click('line-main');
    line.w.lose = {};
    await line.click('line-main');
    const [sent, again] = writes(line.w);
    expect(again.body).toEqual(sent.body);
    // Another quantity is another request: it is checked as ever.
    await line.type('يُرجع', '1.4', 'أرز');
    await line.click('line-main');
    expect(line.refusal('يُرجع', 'أرز')).toBe('كمية «أرز» بين صفر و1.');
  });

  describe('once the step is seen to be done, the next press is a request of its own', () => {
    it('returning a part, then the same quantity again', async () => {
      const line = await open({ ...STEPS[6].world, lose: { [RETURN]: 0 } });
      await STEPS[6].fill(line);
      [line.w.returns, line.w.retained] = [[{ id: 'v1', qty: 0.5 }], 1.5];
      await line.click('line-main');
      expect([line.alerts(), line.field('يُرجع', 'أرز')!.value]).toEqual([[done('الإرجاع تم')], '1.5']);
      line.w.lose = {};
      await STEPS[6].fill(line);
      await line.click('line-main');
      const [first, second] = line.numbers(RETURN);
      expect(second).not.toBe(first);
    });

    it('returning everything: its step is over, and nothing asks to press again', async () => {
      const line = await open({ ...STEPS[6].world, lose: { [RETURN]: 0 } });
      [line.w.returns, line.w.retained] = [[{ id: 'v1', qty: 2 }], 0];
      await line.click('line-main');
      expect([line.step(), line.alerts()]).toEqual(['done', [done('الإرجاع تم')]]);
    });

    it('buying more', async () => {
      const line = await open({ status: 'AwaitingMaterials', toBuy: 2, orders: [onTheWay], lose: { [BUY]: 0 } });
      await line.click('line-buy-rest');
      line.w.orders = [{ id: 'po2', number: 'PO_2', status: 'InProgress', submittedAtUtc: '2026-12-25T10:00:00Z', lines: [{ purchaseQty: 2 }] }, onTheWay];
      await line.click('line-main');
      expect(line.alerts()).toEqual([done('أمر الشراء أُنشئ')]);
      line.w.lose = {};
      await line.click('line-buy-rest');
      await line.click('line-main');
      const [first, second] = line.numbers(BUY);
      expect(second).not.toBe(first);
    });

    it('buying, when a later read is the first to show it', async () => {
      const line = await open({ status: 'Ready', toBuy: 2, lose: { [BUY]: 0 } });
      await line.choose('purchase');
      await line.click('line-main');
      expect(line.alerts()).toEqual([SAFE_BUY]);
      // Something else in the window reads the line again.
      line.w.orders = [{ ...onTheWay, lines: [{ purchaseQty: 2 }] }];
      await line.go('cost');
      await STEPS[3].fill(line);
      await STEPS[3].press(line);
      await line.go('now');
      expect(line.main()).toBe('بدء الإنتاج');
      await line.choose('purchase');
      line.w.lose = {};
      await line.click('line-main');
      const [first, second] = line.numbers(BUY);
      expect(second).not.toBe(first);
    });

    it('a receipt of a part, then the same quantity again', async () => {
      const line = await open({ status: 'AwaitingMaterials', orders: [onTheWay], lose: { [RECEIPT]: 0 } });
      await line.type('المستلم', '2', 'أرز');
      line.w.order = { lines: [orderLine({ receivedQuantity: 2 })] };
      await line.click('line-main');
      expect([line.alerts(), line.field('المستلم', 'أرز')!.value]).toEqual([[done('الاستلام سُجّل')], '3']);
      line.w.lose = {};
      await line.type('المستلم', '2', 'أرز');
      await line.click('line-main');
      const [first, second] = line.numbers(RECEIPT);
      expect(second).not.toBe(first);
    });

    it('a receipt of the whole order: its step is over, and nothing asks to press again', async () => {
      const line = await open({ status: 'AwaitingMaterials', orders: [onTheWay], lose: { [RECEIPT]: 0 } });
      line.w.orders = [{ ...onTheWay, status: 'Received', requestStatus: 'Fulfilled' }];
      line.w.status = 'Ready';
      await line.click('line-main');
      expect([line.step(), line.alerts()]).toEqual(['start', [done('الاستلام سُجّل')]]);
    });

    it.each<[string, Step, (w: LineWorld) => void, string, string]>([
      ['an added material', STEPS[2], (w) => (w.extras = [extra({ quantity: 4 })]), 'extra-add', 'الصنف أُضيف إلى البند'],
      ['another cost', STEPS[3], (w) => (w.costs = [cost()]), 'other-cost-add', 'المبلغ أُضيف إلى البند'],
    ])('%s: its row is empty again, and the same one can be added on purpose', async (_, step, made, row, what) => {
      const line = await open({ lose: { [step.call]: 0 } });
      await line.go(step.tab);
      await step.fill(line);
      made(line.w);
      await step.press(line);
      expect(words(line.byId(row)!.querySelector('[role="alert"]'))).toBe(done(what));
      expect(line.inside(row).field(step.tab === 'cost' ? 'المبلغ' : 'الكمية').value).toBe('');
      line.w.lose = {};
      await step.fill(line);
      await step.press(line);
      const [first, second] = line.numbers(step.call);
      expect(second).not.toBe(first);
    });

    it('an added material that shows only after the line could not be read', async () => {
      const line = await open({});
      await line.go('materials');
      await STEPS[2].fill(line);
      line.w.lose = { [EXTRA]: 0, [`GET ${L1}`]: 0 };
      line.w.extras = [extra({ quantity: 4 })];
      await STEPS[2].press(line);
      line.w.lose = {};
      await line.click('load-retry');
      await STEPS[2].fill(line);
      await STEPS[2].press(line);
      const [first, second] = line.numbers(EXTRA);
      expect(second).not.toBe(first);
    });

    it('an equal row that was there before is not taken for it', async () => {
      const line = await open({ extras: [extra({ id: 'x1', quantity: 4 })], lose: { [EXTRA]: 0 } });
      await line.go('materials');
      await STEPS[2].fill(line);
      await STEPS[2].press(line);
      expect(line.alerts()).toEqual([SAFE]);
      line.w.lose = {};
      await STEPS[2].press(line);
      const [first, second] = line.numbers(EXTRA);
      expect(second).toBe(first);
    });
  });
});
