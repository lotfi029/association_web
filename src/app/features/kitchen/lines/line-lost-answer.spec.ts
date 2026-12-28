import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastBus } from '@util/toast-bus';
import { type LineWorld, openLine, orderLine, writes } from './line.fixture';

const L1 = '/api/kitchen/production-lines/l1';
const BUY = `POST ${L1}/purchase-order`;
const RECEIPT = 'POST /api/kitchen/purchase-orders/po1/receive';
const maybe = (done: string) => `انقطع الاتصال قبل وصول الرد، وقد يكون ${done}. راجع حالته قبل المحاولة مرة أخرى.`;
/** Buying, receiving and returning carry a one-time number: pressing again is safe, until the line shows that it was done. */
const SAFE = 'انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.';
const wasDone = (done: string) => `انقطع الاتصال قبل وصول الرد، ثم تبيّن أن ${done}. لا حاجة إلى إعادة المحاولة.`;
const ORDERED = wasDone('أمر الشراء أُنشئ');
const JOINED = wasDone('طلب المواد أُضيف إلى أمر الشراء');
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? null;

/** The API may have done what was asked although its answer never came: the line says so and is read again, so nobody does it twice. */
describe('a step whose answer is lost', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  async function open(world: Partial<LineWorld>, inputs: Record<string, unknown> = {}) {
    const line = await openLine(world, inputs);
    const shown = (node: Element) => !node.closest('[hidden]');
    const alerts = () => [...line.el.querySelectorAll('[role="alert"]')].filter(shown).map(text);
    const rows = () => [...line.el.querySelectorAll('app-kitchen-purchase-rows')].find(shown) ?? null;
    /** A field on screen, by its label. */
    const input = (label: string) => {
      const named = [...line.el.querySelectorAll('label')].find((l) => shown(l) && text(l) === label);
      return named ? line.el.querySelector<HTMLInputElement>(`#${named.getAttribute('for')}`) : null;
    };
    const fill = async (label: string, value: string) => {
      const field = input(label)!;
      field.value = value;
      field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
      await line.settle();
    };
    const choose = async (action: string) => {
      line.byId('line-more')!.click();
      await line.settle();
      line.el.querySelector<HTMLElement>(`[data-action-id="${action}"]`)!.click();
      await line.settle();
    };
    const mainButton = () => line.byId('line-main')!.querySelector('button')!;
    const toasts = () => TestBed.inject(ToastBus).messages().map((m) => [m.kind, m.text]);
    return { ...line, alerts, rows, input, fill, choose, mainButton, toasts };
  }

  describe.each([0, 504])('buying, with status %i', (status) => {
    it('a new order that was made: the sentence stays beside the step the read shows', async () => {
      const line = await open({ status: 'AwaitingMaterials', toBuy: 3, lose: { [BUY]: status } });
      line.w.orders = [{ id: 'po1', number: 'PO_1', status: 'Draft', lines: [{ purchaseQty: 3 }] }];
      await line.click('line-main');
      expect([line.step(), line.main()]).toEqual(['start-order', 'بدء التنفيذ']);
      expect(line.alerts()).toEqual([ORDERED]);
      expect(writes(line.w).length).toBe(1);
      // The next action takes the sentence away.
      line.w.orders = [{ id: 'po1', number: 'PO_1', status: 'InProgress' }];
      await line.click('line-main');
      expect(line.step()).toBe('receive');
      expect(line.alerts()).toEqual([]);
    });

    it('a new order that was not made: what was typed stays under the sentence, to be sent by another press', async () => {
      const line = await open({ status: 'AwaitingMaterials', toBuy: 3, lose: { [BUY]: status } });
      await line.fill('الكمية', '4');
      await line.click('line-main');
      expect([line.step(), line.alerts(), line.input('الكمية')!.value]).toEqual(['buy', [SAFE], '4']);
      expect(writes(line.w).length).toBe(1);
      line.w.lose = {};
      line.w.orders = [{ id: 'po1', number: null, status: 'Pending' }];
      await line.click('line-main');
      expect([line.step(), line.alerts()]).toEqual(['ordering', []]);
      expect(writes(line.w).length).toBe(2);
    });

    it('adding to a draft: it cannot be started before the items are in it', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const draft = { id: 'po7', number: 'PO_7', status: 'Draft', supplierId: 's2', supplierNameAr: 'شركة الوادي', orderedQuantity: 10 };
      const line = await open({ status: 'AwaitingMaterials', toBuy: 3, drafts: [draft], lose: { [BUY]: status } });
      await line.click('purchase-more');
      await line.fill('أمر الشراء', 'po7');
      line.w.orders = [{ id: 'po7', number: 'PO_7', status: 'Draft', lines: [{ purchaseQty: 3 }] }];
      line.w.order = { lines: [orderLine({ quantity: 10 })] };
      await line.click('line-main');
      expect([line.step(), line.main(), line.alerts()]).toEqual(['start-order', null, [JOINED]]);
      line.w.order = { lines: [orderLine({ quantity: 13 })] };
      vi.advanceTimersByTime(2000);
      await line.settle();
      expect([line.main(), line.alerts()]).toEqual(['بدء التنفيذ', [JOINED]]);
      expect(writes(line.w)).toMatchObject([{ body: { purchaseOrderId: 'po7' } }]);
    });

    it('buying more that was made: its rows close, so the same press cannot send them again', async () => {
      const first = { id: 'po1', number: 'PO_1', status: 'InProgress', submittedAtUtc: '2026-12-25T09:00:00Z' };
      const line = await open({ status: 'AwaitingMaterials', toBuy: 2, orders: [first], lose: { [BUY]: status } });
      await line.click('line-buy-rest');
      line.w.orders = [{ id: 'po2', number: null, status: 'Pending', submittedAtUtc: '2026-12-25T10:00:00Z', lines: [{ purchaseQty: 2 }] }, first];
      await line.click('line-main');
      expect(line.rows()).toBeNull();
      expect([line.step(), line.main(), line.alerts()]).toEqual(['receive', 'استلام', [ORDERED]]);
      expect(writes(line.w).length).toBe(1);
    });

    it('buying more that was not made: its rows stay, under the sentence', async () => {
      const line = await open({ status: 'AwaitingMaterials', toBuy: 2, orders: [{ id: 'po1', number: 'PO_1', status: 'InProgress' }], lose: { [BUY]: status } });
      await line.click('line-buy-rest');
      await line.fill('الكمية', '1');
      await line.click('line-main');
      expect([line.main(), line.input('الكمية')!.value, line.alerts()]).toEqual(['شراء المواد', '1', [SAFE]]);
      expect(writes(line.w).length).toBe(1);
    });
  });

  it('nothing can be sent while the line is read again', async () => {
    const reading = new Subject<void>();
    const line = await open({ status: 'AwaitingMaterials', toBuy: 3, lose: { [BUY]: 0 } });
    line.w.hold = { [`GET ${L1}`]: reading };
    await line.click('line-main');
    expect([line.alerts(), line.mainButton().disabled]).toEqual([[SAFE], true]);
    line.mainButton().click();
    await line.settle();
    expect(writes(line.w).length).toBe(1);
    reading.next();
    await line.settle();
    expect([line.alerts(), line.mainButton().disabled]).toEqual([[SAFE], false]);
  });

  it('is said also when the line cannot be read, and the purchase is recognised once it can', async () => {
    const line = await open({ status: 'Ready', toBuy: 2, lose: { [BUY]: 0 } });
    await line.choose('purchase');
    line.w.lose = { [BUY]: 0, [`GET ${L1}`]: 0 };
    await line.click('line-main');
    expect(line.byId('line-step')).toBeNull();
    expect(line.alerts()).toContain(SAFE);
    line.w.lose = {};
    line.w.orders = [{ id: 'po1', number: 'PO_1', status: 'InProgress', lines: [{ purchaseQty: 2 }] }];
    await line.click('load-retry');
    expect([line.rows(), line.main(), line.alerts()]).toEqual([null, 'بدء الإنتاج', [ORDERED]]);
  });

  it.each<[string, string, Partial<LineWorld>, string]>([
    ['activating', `POST ${L1}/activate`, { status: 'Draft' }, 'البند فُعّل'],
    ['starting an order', 'PUT /api/inventory/purchase-orders/po1/send', { status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'Draft' }] }, 'تنفيذ أمر الشراء بدأ'],
    ['starting production', `POST ${L1}/start`, { status: 'Ready' }, 'إنتاج البند بدأ'],
  ])('%s names what may have happened, and reads the line again', async (_, call, world, done) => {
    const line = await open({ ...world, lose: { [call]: 504 } });
    const reads = () => line.w.calls.filter((c) => c.method === 'GET' && c.url === L1).length;
    const before = reads();
    await line.click('line-main');
    expect(writes(line.w).map((c) => `${c.method} ${c.url}`)).toEqual([call]);
    expect(line.alerts()).toEqual([maybe(done)]);
    expect(reads()).toBe(before + 1);
  });

  it.each<[string, string, Partial<LineWorld>]>([
    ['receiving', RECEIPT, { status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'InProgress' }] }],
    ['returning', `POST ${L1}/return-leftover`, { status: 'Produced', runCount: 1, retained: 2 }],
  ])('%s says that pressing again is safe, and reads the line again', async (_, call, world) => {
    const line = await open({ ...world, lose: { [call]: 504 } });
    const reads = () => line.w.calls.filter((c) => c.method === 'GET' && c.url === L1).length;
    const before = reads();
    await line.click('line-main');
    expect(writes(line.w).map((c) => `${c.method} ${c.url}`)).toEqual([call]);
    expect(line.alerts()).toEqual([SAFE]);
    expect(reads()).toBe(before + 1);
  });

  it('finishing takes its confirmation back, and says it', async () => {
    const line = await open({ status: 'InProduction', lose: { [`POST ${L1}/finish`]: 0 } });
    await line.click('line-main');
    await line.click('line-main');
    expect(line.alerts()).toEqual([maybe('الإنتاج سُجّل')]);
    expect(line.main()).not.toContain('تأكيد');
    // Asking again is the next action.
    await line.click('line-main');
    expect([line.main()!.includes('تأكيد'), line.alerts()]).toEqual([true, []]);
  });

  it('cancelling says it on the line', async () => {
    const line = await open({ lose: { [`POST ${L1}/cancel`]: 0 } });
    await line.choose('cancel');
    const dialog = [...line.el.querySelectorAll('[role="dialog"]')].at(-1)!;
    const reason = dialog.querySelector('textarea')!;
    reason.value = 'KPROOF';
    reason.dispatchEvent(new Event('input'));
    await line.settle();
    [...dialog.querySelectorAll('button')].find((b) => text(b) === 'إلغاء البند')!.click();
    await line.settle();
    expect(writes(line.w).length).toBe(1);
    expect(line.alerts()).toContain(maybe('البند أُلغي'));
  });

  it('a receipt that was made empties what was typed; one that was not keeps it', async () => {
    for (const [received, shows, says] of [[2, '3', wasDone('الاستلام سُجّل')], [0, '2', SAFE]] as const) {
      const line = await open({ status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'InProgress' }], lose: { [RECEIPT]: 0 } });
      await line.type('المستلم', '2', 'أرز');
      line.w.order = { lines: [orderLine({ receivedQuantity: received })] };
      await line.click('line-main');
      expect(line.field('المستلم', 'أرز')!.value).toBe(shows);
      expect(line.alerts()).toEqual([says]);
      TestBed.resetTestingModule();
    }
  });

  it('a return that was made empties what was typed; one that was not keeps it', async () => {
    for (const [left, shows, says] of [[1.5, '1.5', wasDone('الإرجاع تم')], [2, '0.5', SAFE]] as const) {
      const line = await open({ status: 'Produced', runCount: 1, retained: 2, lose: { [`POST ${L1}/return-leftover`]: 0 } });
      await line.type('يُرجع', '0.5', 'أرز');
      line.w.retained = left;
      if (left < 2) line.w.returns = [{ id: 'v1', qty: 0.5 }];
      await line.click('line-main');
      expect(line.field('يُرجع', 'أرز')!.value).toBe(shows);
      expect(line.alerts()).toEqual([says]);
      TestBed.resetTestingModule();
    }
  });

  it('a refusal by the API is said in its own words, and the line is not read again', async () => {
    const line = await open({ status: 'AwaitingMaterials', toBuy: 3, refuse: { [BUY]: 'المورد موقوف.' } });
    await line.fill('الكمية', '4');
    const before = line.w.calls.length;
    await line.click('line-main');
    expect(line.alerts()).toEqual(['المورد موقوف.']);
    expect(line.input('الكمية')!.value).toBe('4');
    expect(line.w.calls.slice(before).map((c) => `${c.method} ${c.url}`)).toEqual([BUY]);
  });

  it.each([400, 500])('a %i without words is not taken for a lost answer', async (status) => {
    const line = await open({ status: 'AwaitingMaterials', toBuy: 3, lose: { [BUY]: status } });
    await line.click('line-main');
    expect(line.alerts().length).toBe(1);
    expect(line.alerts()[0]).not.toContain('انقطع الاتصال');
  });

  it.each(['l2', null])('after the line was left (%s), a toast says it and nothing is written there', async (next) => {
    const late = new Subject<void>();
    const line = await open({ status: 'AwaitingMaterials', toBuy: 3, hold: { [BUY]: late }, lose: { [BUY]: 0 } });
    await line.click('line-main');
    await line.show(next);
    const before = line.w.calls.length;
    late.next();
    await line.settle();
    expect(line.toasts()).toEqual([['danger', maybe('أمر الشراء أُنشئ')]]);
    expect(line.alerts()).toEqual([]);
    expect(line.w.calls.length).toBe(before);
    if (next) expect([line.step(), line.mainButton().disabled]).toEqual(['buy', false]);
  });

  it('is not said on another line opened after it', async () => {
    const line = await open({ status: 'AwaitingMaterials', toBuy: 3, lose: { [BUY]: 0 } });
    await line.click('line-main');
    expect(line.alerts()).toEqual([SAFE]);
    await line.show('l2');
    expect(line.alerts()).toEqual([]);
  });

  it('is a toast when the page itself is gone', async () => {
    const late = new Subject<void>();
    const line = await open({ hold: { [`POST ${L1}/start`]: late }, lose: { [`POST ${L1}/start`]: 0 } });
    const bus = TestBed.inject(ToastBus);
    await line.click('line-main');
    line.destroy();
    late.next();
    await new Promise((r) => setTimeout(r));
    expect(bus.messages().map((m) => m.text)).toEqual([maybe('إنتاج البند بدأ')]);
  });
});
