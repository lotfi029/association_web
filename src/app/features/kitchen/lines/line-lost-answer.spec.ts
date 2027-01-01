import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastBus } from '@util/toast-bus';
import { reader } from '../meals-out/hand-out.fixture';
import { type LineWorld, openLine, orderLine, writes } from './line.fixture';

const L1 = '/api/kitchen/production-lines/l1';
const BUY = `POST ${L1}/purchase-order`;
const RECEIPT = 'POST /api/kitchen/purchase-orders/po1/receive';
const maybe = (done: string) => `انقطع الاتصال قبل وصول الرد، وقد يكون ${done}. راجع حالته قبل المحاولة مرة أخرى.`;
/** Buying, receiving and returning carry a one-time number: pressing again is safe, until the line shows that it was done. */
const SAFE = 'انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.';
/** The line says it with the words of the step's button: it may stand beside the button of another step (association_docs#274). */
const SAFE_BUY = 'شراء المواد: انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.';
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
      expect([line.step(), line.main()]).toEqual(['start-order', 'تأكيد الأمر']);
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
      expect([line.step(), line.alerts(), line.input('الكمية')!.value]).toEqual(['buy', [SAFE_BUY], '4']);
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
      expect([line.main(), line.alerts()]).toEqual(['تأكيد الأمر', [JOINED]]);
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
      expect([line.main(), line.input('الكمية')!.value, line.alerts()]).toEqual(['شراء المواد', '1', [SAFE_BUY]]);
      expect(writes(line.w).length).toBe(1);
    });
  });

  it('nothing can be sent while the line is read again', async () => {
    const reading = new Subject<void>();
    const line = await open({ status: 'AwaitingMaterials', toBuy: 3, lose: { [BUY]: 0 } });
    line.w.hold = { [`GET ${L1}`]: reading };
    await line.click('line-main');
    expect([line.alerts(), line.mainButton().disabled]).toEqual([[SAFE_BUY], true]);
    line.mainButton().click();
    await line.settle();
    expect(writes(line.w).length).toBe(1);
    reading.next();
    await line.settle();
    expect([line.alerts(), line.mainButton().disabled]).toEqual([[SAFE_BUY], false]);
  });

  it('is said also when the line cannot be read, and the purchase is recognised once it can', async () => {
    const line = await open({ status: 'Ready', toBuy: 2, lose: { [BUY]: 0 } });
    await line.choose('purchase');
    line.w.lose = { [BUY]: 0, [`GET ${L1}`]: 0 };
    await line.click('line-main');
    expect(line.byId('line-step')).toBeNull();
    expect(line.alerts()).toContain(SAFE_BUY);
    line.w.lose = {};
    line.w.orders = [{ id: 'po1', number: 'PO_1', status: 'InProgress', lines: [{ purchaseQty: 2 }] }];
    await line.click('load-retry');
    expect([line.rows(), line.main(), line.alerts()]).toEqual([null, 'بدء الإنتاج', [ORDERED]]);
  });

  it.each<[string, string, Partial<LineWorld>, string]>([
    ['activating', `POST ${L1}/activate`, { status: 'Draft' }, 'البند فُعّل'],
    ['starting an order', 'PUT /api/inventory/purchase-orders/po1/send', { status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'Draft' }] }, 'أمر الشراء تأكَّد'],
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

  it.each<[string, string, Partial<LineWorld>, string]>([
    ['receiving', RECEIPT, { status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'InProgress' }] }, 'استلام'],
    ['returning', `POST ${L1}/return-leftover`, { status: 'Produced', runCount: 1, retained: 2 }, 'إرجاع للمخزن'],
  ])('%s says that pressing again is safe, and reads the line again', async (_, call, world, button) => {
    const line = await open({ ...world, lose: { [call]: 504 } });
    const reads = () => line.w.calls.filter((c) => c.method === 'GET' && c.url === L1).length;
    const before = reads();
    await line.click('line-main');
    expect(writes(line.w).map((c) => `${c.method} ${c.url}`)).toEqual([call]);
    expect(line.alerts()).toEqual([`${button}: ${SAFE}`]);
    expect(reads()).toBe(before + 1);
  });

  it('finishing takes its confirmation back, and says it', async () => {
    const line = await open({ status: 'InProduction', lose: { [`POST ${L1}/finish`]: 0 } });
    await line.click('line-main');
    await line.click('line-main');
    expect(line.alerts()).toEqual([maybe('الإنتاج سُجّل')]);
    expect(line.main()).not.toContain('تأكيد');
    // Asking again settles nothing yet: the sentence stays beside the confirmation, until the finish is answered.
    await line.click('line-main');
    expect([line.main()!.includes('تأكيد'), line.alerts()]).toEqual([true, [maybe('الإنتاج سُجّل')]]);
    line.w.lose = {};
    await line.click('line-main');
    expect(line.alerts()).toEqual([]);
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
    for (const [received, shows, says] of [[2, '3', wasDone('الاستلام سُجّل')], [0, '2', `استلام: ${SAFE}`]] as const) {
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
    for (const [left, shows, says] of [[1.5, '1.5', wasDone('الإرجاع تم')], [2, '0.5', `إرجاع للمخزن: ${SAFE}`]] as const) {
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
    expect(line.alerts()).toEqual([SAFE_BUY]);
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

  /** association_docs#274: another action says nothing about the lost step, and without the message nobody goes back to it. */
  describe('the message about it stays through other actions, until that step is settled', () => {
    const EXTRA = 'POST /api/kitchen/extras';
    const ORDER = { id: 'po1', number: 'PO_1', status: 'InProgress', lines: [{ purchaseQty: 2 }] };

    /** A ready line whose purchase was sent and not answered. */
    async function lostPurchase() {
      const line = await open({ status: 'Ready', toBuy: 2, lose: { [BUY]: 0 } });
      await line.choose('purchase');
      await line.click('line-main');
      expect(line.alerts()).toEqual([SAFE_BUY]);
      line.w.lose = {};
      const go = async (tab: string) => {
        line.el.querySelector<HTMLElement>(`[data-inner-tab-id="${tab}"]`)!.click();
        await line.settle();
      };
      const addMaterial = async () => {
        await go('materials');
        const add = reader(() => line.byId('extra-add')!, line.settle);
        await add.choose('الصنف', 0);
        await add.type(add.field('الكمية (كجم)'), '4');
        await add.press('إضافة');
      };
      return { ...line, go, addMaterial };
    }

    it('a lost purchase, then a material that is added', async () => {
      const line = await lostPurchase();
      await line.addMaterial();
      expect(writes(line.w).map((c) => `${c.method} ${c.url}`)).toEqual([BUY, EXTRA]);
      await line.go('now');
      expect(line.alerts()).toEqual([SAFE_BUY]);
    });

    it('goes when the same purchase is pressed again and answered', async () => {
      const line = await lostPurchase();
      await line.addMaterial();
      await line.go('now');
      expect(line.alerts()).toEqual([SAFE_BUY]);
      await line.click('line-main');
      expect(writes(line.w).map((c) => `${c.method} ${c.url}`)).toEqual([BUY, EXTRA, BUY]);
      expect(line.alerts()).toEqual([]);
    });

    it('says that the purchase was made once a read after another action shows it', async () => {
      const line = await lostPurchase();
      await line.click('line-buying-back');
      expect(line.alerts()).toEqual([SAFE_BUY]);
      line.w.orders = [ORDER];
      line.w.status = 'InProduction';
      await line.click('line-main');
      expect([line.step(), line.alerts()]).toEqual(['finish', [ORDERED]]);
      // Settled, it is a sentence like any other.
      await line.go('materials');
      await line.go('now');
      expect(line.alerts()).toEqual([]);
    });

    it('a read made from another tab shows the purchase: a toast says it, and «الآن» no longer asks to press again', async () => {
      const line = await lostPurchase();
      line.w.orders = [ORDER];
      await line.addMaterial();
      await line.go('now');
      expect([line.alerts(), line.main()]).toEqual([[], 'بدء الإنتاج']);
      expect(line.toasts()).toContainEqual(['info', ORDERED]);
    });

    it('the refusal of another action is said beside it, and goes with the next one', async () => {
      const line = await lostPurchase();
      await line.click('line-buying-back');
      line.w.refuse = { [`POST ${L1}/start`]: 'المواد لا تكفي.' };
      await line.click('line-main');
      expect(line.alerts()).toEqual(['المواد لا تكفي.', SAFE_BUY]);
      line.w.refuse = {};
      await line.click('line-main');
      expect(line.alerts()).toEqual([SAFE_BUY]);
    });

    it('a refusal of the same purchase takes its place', async () => {
      const line = await lostPurchase();
      line.w.refuse = { [BUY]: 'المورد موقوف.' };
      await line.click('line-main');
      expect(line.alerts()).toEqual(['المورد موقوف.']);
    });

    it('a lost material is said in its own row, and not again on «الآن»', async () => {
      const line = await lostPurchase();
      line.w.lose = { [EXTRA]: 0 };
      await line.addMaterial();
      expect(line.alerts()).toEqual([SAFE]);
      await line.go('now');
      expect(line.alerts()).toEqual([SAFE_BUY]);
      line.w.lose = {};
      await line.click('line-main');
      expect(line.alerts()).toEqual([]);
      await line.go('materials');
      expect(line.alerts()).toEqual([SAFE]);
    });

    it('a purchase that joins a draft is named by what its button says then, beside the button of another step', async () => {
      const draft = { id: 'po7', number: 'PO_7', status: 'Draft', supplierId: 's2', supplierNameAr: 'شركة الوادي', orderedQuantity: 10 };
      const line = await open({ status: 'Ready', toBuy: 2, drafts: [draft], lose: { [BUY]: 0 } });
      await line.choose('purchase');
      await line.click('purchase-more');
      await line.fill('أمر الشراء', 'po7');
      await line.click('line-main');
      await line.click('line-buying-back');
      expect([line.main(), line.alerts()]).toEqual(['بدء الإنتاج', ['إضافة إلى أمر الشراء: انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.']]);
    });

    it.each([
      ['a material', 'materials', EXTRA, 'مادة إضافية: انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.'],
      ['another cost', 'cost', `POST ${L1}/other-costs`, 'تكلفة أخرى: انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.'],
    ])('%s whose row is gone, for the line cannot be read, is named on the line', async (_, tab, call, says) => {
      const line = await open({});
      const go = line.el.querySelector<HTMLElement>(`[data-inner-tab-id="${tab}"]`)!;
      go.click();
      await line.settle();
      const add = reader(() => line.byId(tab === 'cost' ? 'other-cost-add' : 'extra-add')!, line.settle);
      if (tab === 'cost') {
        await add.type(add.field('البيان'), 'غاز');
        await add.type(add.field('المبلغ'), '20');
      } else {
        await add.choose('الصنف', 0);
        await add.type(add.field('الكمية (كجم)'), '4');
      }
      line.w.lose = { [call]: 0, [`GET ${L1}`]: 0 };
      await add.press('إضافة');
      expect(line.byId('line-step')).toBeNull();
      expect(line.alerts()).toContain(says);
    });

    it('lost after the window was closed and opened again, then seen: what is being bought now stays open', async () => {
      const late = new Subject<void>();
      const line = await open({ status: 'Ready', toBuy: 2, hold: { [BUY]: late }, lose: { [BUY]: 0 } });
      await line.choose('purchase');
      await line.click('line-main');
      await line.show(null);
      await line.show('l1');
      await line.choose('purchase');
      line.w.orders = [ORDER];
      late.next();
      await line.settle();
      expect([line.alerts(), line.main()]).toEqual([[ORDERED], 'شراء المواد']);
    });

    describe.each<[string, string, Partial<LineWorld>, Partial<LineWorld>, string]>([
      ['activating', `POST ${L1}/activate`, { status: 'Draft' }, { status: 'Ready' }, 'البند فُعّل'],
      ['starting an order', 'PUT /api/inventory/purchase-orders/po1/send', { status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'Draft' }] }, { orders: [{ id: 'po1', number: 'PO_1', status: 'InProgress' }] }, 'أمر الشراء تأكَّد'],
      ['starting production', `POST ${L1}/start`, { status: 'Ready' }, { status: 'InProduction' }, 'إنتاج البند بدأ'],
      ['finishing', `POST ${L1}/finish`, { status: 'InProduction' }, { status: 'Produced', runCount: 1 }, 'الإنتاج سُجّل'],
    ])('%s, which has no number', (name, call, world, after, done) => {
      const press = async (line: Awaited<ReturnType<typeof open>>) => {
        await line.click('line-main');
        if (name === 'finishing') await line.click('line-main');
      };

      it('stays through another tab, until it is pressed again and answered', async () => {
        const line = await open({ ...world, lose: { [call]: 0 } });
        await press(line);
        line.w.lose = {};
        for (const tab of ['materials', 'now']) {
          line.el.querySelector<HTMLElement>(`[data-inner-tab-id="${tab}"]`)!.click();
          await line.settle();
        }
        expect(line.alerts()).toEqual([maybe(done)]);
        await press(line);
        expect(line.alerts()).toEqual([]);
      });

      it('says that it was made once a read shows it', async () => {
        const line = await open({ ...world, lose: { [call]: 0 } });
        Object.assign(line.w, after);
        await press(line);
        expect(line.alerts()).toEqual([wasDone(done)]);
      });
    });
  });
});
