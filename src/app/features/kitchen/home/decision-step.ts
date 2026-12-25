import { canOpen } from '@core/nav/ia';
import { recordAnyOf } from '@core/nav/record-window';
import { KitchenPermissions } from '@core/permissions/permissions';
import type { KitchenDecision } from '@data/kitchen/models/kv2.model';
import type { LineActionId } from '../lines/line-now';

/** What the one button of a decision does. */
export type DecisionStep =
  /** Opens the line's window, at a step or as it is. */
  | { readonly do: 'line'; readonly label: string; readonly id: string; readonly action: LineActionId | null }
  /** Opens the order's window, which shows the rows to receive by itself. */
  | { readonly do: 'order'; readonly label: string; readonly id: string }
  /** Starts the order from the row. */
  | { readonly do: 'start'; readonly label: string; readonly id: string }
  /** Goes to a window that has its own address. */
  | { readonly do: 'go'; readonly label: string; readonly path: string; readonly query: Readonly<Record<string, string>> };

/** May this person start the decision's draft order? `unknown` until the orders are read. */
export type DraftOrder = 'startable' | 'other' | 'unknown';

type Has = (permission: string) => boolean;

const { Production, MaterialRequests, Purchases, MealDistributions, MealWaste, Stock } = KitchenPermissions;

/** The read of the order itself, narrower than the tab that lists it. */
export const mayReadOrder = (has: Has): boolean => recordAnyOf({ kind: 'kitchenPurchaseOrder', id: '' }).some(has);
export const mayOpenLine = (has: Has): boolean => canOpen('/kitchen/production', has, 'lines');

/** The API's action codes (`GetKitchenDecisions`), each to its step, or null when this person may not take it. */
const STEPS: Readonly<Record<string, (id: string, has: Has) => DecisionStep | null>> = {
  distribute: (id, has) =>
    has(MealDistributions.Create) && canOpen('/kitchen/meals', has, 'distributions')
      ? { do: 'go', label: 'صرف', path: '/kitchen/meals', query: { tab: 'distributions', new: '1', batch: id } }
      : null,
  waste: (id, has) =>
    // The waste window picks from the batches, which are a read of their own.
    has(MealWaste.Create) && has(Stock.View) && canOpen('/kitchen/meals', has, 'waste')
      ? { do: 'go', label: 'هدر', path: '/kitchen/meals', query: { tab: 'waste', new: '1', batch: id } }
      : null,
  buy: (id, has) => (has(MaterialRequests.Submit) ? line('شراء المواد', id, 'purchase', has) : null),
  finish: (id, has) => (has(Production.Produce) ? line('إنهاء الإنتاج', id, 'finish', has) : null),
  returnLeftover: (id, has) => (has(Production.Produce) ? line('إرجاع للمخزن', id, 'return-leftover', has) : null),
  openLine: (id, has) => line('فتح البند', id, null, has),
  receive: (id, has) => (has(Purchases.Receive) ? { do: 'order', label: 'استلام', id } : null),
  openPurchaseOrder: (id, has) => (mayReadOrder(has) ? { do: 'order', label: 'فتح أمر الشراء', id } : null),
};

function line(label: string, id: string, action: LineActionId | null, has: Has): DecisionStep | null {
  return mayOpenLine(has) ? { do: 'line', label, id, action } : null;
}

/**
 * The one button of a decision: the first of its actions this person may take. The API names only «open» for a draft order
 * (`PoAwaitingSend`); who may start it does so from the row. A kind added later keeps the actions known here.
 */
export function decisionStep(d: KitchenDecision, has: Has, draft: DraftOrder): DecisionStep | null {
  if (!d.entityId) return null;
  if (d.kind === 'PoAwaitingSend') {
    if (draft === 'unknown') return null;
    if (draft === 'startable') return { do: 'start', label: 'بدء التنفيذ', id: d.entityId };
  }
  for (const action of d.actions) {
    const step = Object.hasOwn(STEPS, action) ? STEPS[action](d.entityId, has) : null;
    if (step) return step;
  }
  return null;
}
