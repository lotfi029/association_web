import { KitchenPermissions, type Permission } from '@core/permissions/permissions';
import type { LineMovementItem, MaterialRequestSummary } from '@data/kitchen/models/kv2.model';
import { ORDER_STARTERS } from '@data/kitchen/purchase-order-start';
import { mayHandOut } from '../shared/kitchen-doors';

/** What a line waits for. Each is one section of «الآن» (`window/steps/`). */
export type LineStepId = 'activate' | 'buy' | 'ordering' | 'start-order' | 'receive' | 'start' | 'finish' | 'return' | 'done' | 'cancelled';

export type LineActionId = 'approve' | 'purchase' | 'start-order' | 'receive' | 'start' | 'finish' | 'return-leftover' | 'hand-out';

export interface LineAction {
  readonly id: LineActionId;
  readonly label: string;
  /** Any of these may make the call behind the button. */
  readonly anyOf: readonly Permission[];
}

/** `pending`: asked for, but the store has not made the order yet. `arrived`: received, but the line has not got it yet. */
export interface LineOrder {
  readonly id: string;
  readonly number: string | null;
  readonly state: 'pending' | 'draft' | 'open' | 'arrived';
}

export interface LineNowFacts {
  readonly status: string;
  readonly orders: readonly LineOrder[];
  /** The line still holds materials. */
  readonly leftovers: boolean;
  /** Its ready meals still in the kitchen. */
  readonly mealsLeft: number;
}

export interface LineNow {
  readonly step: LineStepId;
  readonly action: LineAction | null;
  /** The order the step is about. */
  readonly order: LineOrder | null;
}

const { Production, MaterialRequests, Purchases, MealDistributions } = KitchenPermissions;

const ACTIONS: Readonly<Record<LineActionId, LineAction>> = {
  approve: { id: 'approve', label: 'تفعيل', anyOf: [Production.Create] },
  purchase: { id: 'purchase', label: 'شراء المواد', anyOf: [MaterialRequests.Submit] },
  'start-order': { id: 'start-order', label: 'بدء التنفيذ', anyOf: ORDER_STARTERS },
  receive: { id: 'receive', label: 'استلام', anyOf: [Purchases.Receive] },
  start: { id: 'start', label: 'بدء الإنتاج', anyOf: [Production.Produce] },
  finish: { id: 'finish', label: 'إنهاء الإنتاج', anyOf: [Production.Produce] },
  'return-leftover': { id: 'return-leftover', label: 'إرجاع للمخزن', anyOf: [Production.Produce] },
  'hand-out': { id: 'hand-out', label: 'صرف', anyOf: [MealDistributions.Create] },
};

/** Whether this person may take the action. «صرف» leads to a screen of its own, which they must be able to open too. */
export const mayTake = (action: LineAction, has: (permission: string) => boolean): boolean =>
  action.id === 'hand-out' ? mayHandOut(has) : action.anyOf.some(has);

/** The API's own mapping (`LineStatusView.Display`): the line's history still carries the stored names. */
const SHOWN_AS: Readonly<Record<string, string>> = {
  AwaitingPurchase: 'AwaitingMaterials',
  MaterialsRejected: 'AwaitingMaterials',
  PartiallyProduced: 'InProduction',
  ToClose: 'InProduction',
  ClosedShort: 'Produced',
};

/** One of the five statuses, or `Cancelled`. */
export function lineStatus(stored: string): string {
  return SHOWN_AS[stored] ?? stored;
}

/** «شراء المواد»: a short line's own action, and what the main button does while buying takes another step's place. */
export const BUY_ACTION: LineAction = ACTIONS.purchase;

const ORDER_STATE: Readonly<Record<string, LineOrder['state']>> = { Pending: 'pending', Draft: 'draft', InProgress: 'open', PartiallyReceived: 'open' };

/** The API gives a receipt to its line a moment after it is made (`PurchaseOrderReceivedHandler`), and closes the line's
 * request then. Until that, the line still looks short of what has just arrived. */
function orderState(r: MaterialRequestSummary): LineOrder['state'] | undefined {
  if (r.purchaseOrderStatus !== 'Received') return ORDER_STATE[r.purchaseOrderStatus ?? ''];
  return !r.transferDocumentId && ['Submitted', 'PartiallyFulfilled'].includes(r.status) ? 'arrived' : undefined;
}

/** The one asked for first comes first (the API lists the newest first), so an order that starts later never takes the place
 * of the one being received. */
export function lineOrders(requests: readonly MaterialRequestSummary[]): readonly LineOrder[] {
  const orders = new Map<string, LineOrder>();
  for (const r of [...requests].sort((a, b) => (a.submittedAtUtc ?? '').localeCompare(b.submittedAtUtc ?? ''))) {
    const state = orderState(r);
    if (r.purchaseOrderId && state) orders.set(r.purchaseOrderId, { id: r.purchaseOrderId, number: r.purchaseOrderNumber, state });
  }
  return [...orders.values()];
}

/** What the line holds of each item now, summed as the API does (`LineMaterialMovement.SignOf`). The card of a produced line
 * is frozen as it finished, so it never shows a return. */
export function heldNow(movements: readonly LineMovementItem[]): ReadonlyMap<string, number> {
  const held = new Map<string, number>();
  for (const { itemId, kind, qty } of movements) {
    const cameIn = kind === 'Received' || kind === 'FromShared';
    held.set(itemId, Math.round(((held.get(itemId) ?? 0) + (cameIn ? qty : -qty)) * 1000) / 1000);
  }
  return held;
}

/** The spec's table (association_docs#109, «The line's «الآن»»): the one place that says what a line needs next. */
export function lineNow(facts: LineNowFacts): LineNow {
  const now = (step: LineStepId, action: LineActionId | null, order: LineOrder | null = null): LineNow => ({ step, action: action && ACTIONS[action], order });
  switch (lineStatus(facts.status)) {
    case 'Draft':
      return now('activate', 'approve');
    case 'AwaitingMaterials': {
      const first = (state: LineOrder['state']) => facts.orders.find((o) => o.state === state);
      const open = first('open');
      if (open) return now('receive', 'receive', open);
      const draft = first('draft');
      if (draft) return now('start-order', 'start-order', draft);
      const unfinished = first('pending') ?? first('arrived');
      return unfinished ? now('ordering', null, unfinished) : now('buy', 'purchase');
    }
    case 'Ready':
      return now('start', 'start');
    case 'InProduction':
      return now('finish', 'finish');
    case 'Produced':
      return facts.leftovers ? now('return', 'return-leftover') : now('done', facts.mealsLeft > 0 ? 'hand-out' : null);
    default:
      return now('cancelled', null);
  }
}
