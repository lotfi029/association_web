import { describe, expect, it } from 'vitest';
import type { KitchenDecision } from '@data/kitchen/models/kv2.model';
import { decisionStep, type DraftOrder } from './decision-step';

const VIEW = 'Kitchen.Production.View';
const PRODUCE = 'Kitchen.Production.Produce';
const SUBMIT = 'Kitchen.MaterialRequests.Submit';
const RECEIVE = 'Kitchen.Purchases.Receive';
const GIVE = ['Kitchen.MealDistributions.View', 'Kitchen.MealDistributions.Create'];
const WASTE = ['Kitchen.MealWaste.View', 'Kitchen.MealWaste.Create', 'Kitchen.Stock.View'];

/** Every kind `GetKitchenDecisions` sends, with its actions as it sends them. */
const SENT = {
  MealsExpiring: ['distribute', 'waste'],
  LineMissingMaterials: ['buy', 'openLine'],
  PoAwaitingSend: ['openPurchaseOrder'],
  PoReadyToReceive: ['receive', 'openPurchaseOrder'],
  LineToFinish: ['finish', 'openLine'],
  LineLeftovers: ['returnLeftover', 'openLine'],
} as const;

const decision = (kind: string, actions: readonly string[] = SENT[kind as keyof typeof SENT] ?? [], over: Partial<KitchenDecision> = {}): KitchenDecision => ({
  kind, severity: 'Info', titleAr: 't', detailAr: 'd', key: `${kind}:x1`, entityId: 'x1', entityNumber: 'N_1', actions, ...over,
});
const step = (d: KitchenDecision, held: readonly string[], draft: DraftOrder = 'other') => decisionStep(d, (p) => held.includes(p), draft);

describe('decisionStep: the one button of a decision', () => {
  it('meals about to expire are handed out, with their batch chosen', () => {
    expect(step(decision('MealsExpiring'), [...GIVE, ...WASTE])).toEqual({
      do: 'go', label: 'صرف', path: '/kitchen/meals', query: { tab: 'distributions', new: '1', batch: 'x1' },
    });
  });

  it('who may only write waste records it instead; who may do neither has no button', () => {
    expect(step(decision('MealsExpiring'), WASTE)).toEqual({ do: 'go', label: 'هدر', path: '/kitchen/meals', query: { tab: 'waste', new: '1', batch: 'x1' } });
    expect(step(decision('MealsExpiring'), ['Kitchen.MealDistributions.View', 'Kitchen.MealDistributions.Confirm'])).toBeNull();
    // The waste window picks from the batches, a read of its own.
    expect(step(decision('MealsExpiring'), WASTE.slice(0, 2))).toBeNull();
  });

  it.each([
    ['LineMissingMaterials', SUBMIT, 'شراء المواد', 'purchase'],
    ['LineToFinish', PRODUCE, 'إنهاء الإنتاج', 'finish'],
    ['LineLeftovers', PRODUCE, 'إرجاع للمخزن', 'return-leftover'],
  ])('%s opens its line at the step', (kind, permission, label, action) => {
    expect(step(decision(kind), [VIEW, permission])).toEqual({ do: 'line', label, id: 'x1', action });
    // The line can be read but not worked on: it only opens.
    expect(step(decision(kind), [VIEW])).toEqual({ do: 'line', label: 'فتح البند', id: 'x1', action: null });
    // The line's window reads the line: without that read there is nothing to open.
    expect(step(decision(kind), [permission])).toBeNull();
  });

  it('an order on its way is received; who may only read it opens it', () => {
    expect(step(decision('PoReadyToReceive'), [RECEIVE])).toEqual({ do: 'order', label: 'استلام', id: 'x1' });
    expect(step(decision('PoReadyToReceive'), [SUBMIT])).toEqual({ do: 'order', label: 'فتح أمر الشراء', id: 'x1' });
    // `Kitchen.Store.View` lists the orders, and the API refuses it the order itself.
    expect(step(decision('PoReadyToReceive'), [VIEW, 'Kitchen.Store.View'])).toBeNull();
  });

  it('a draft order starts from its row when the person may start it, and opens when not', () => {
    const draft = decision('PoAwaitingSend');
    expect(step(draft, [VIEW, SUBMIT], 'startable')).toEqual({ do: 'start', label: 'بدء التنفيذ', id: 'x1' });
    expect(step(draft, [VIEW, SUBMIT], 'other')).toEqual({ do: 'order', label: 'فتح أمر الشراء', id: 'x1' });
    // Not known yet: no button that could change under the finger.
    expect(step(draft, [VIEW, SUBMIT], 'unknown')).toBeNull();
    expect(step(draft, [VIEW], 'other')).toBeNull();
  });

  it('a kind it does not know has the first button it understands, or none', () => {
    expect(step(decision('Something', ['dance', 'openLine']), [VIEW])).toEqual({ do: 'line', label: 'فتح البند', id: 'x1', action: null });
    expect(step(decision('Something', ['dance']), [VIEW])).toBeNull();
    expect(step(decision('Something'), [VIEW])).toBeNull();
    expect(step(decision('LineToFinish', undefined, { entityId: null }), [VIEW, PRODUCE])).toBeNull();
  });
});
