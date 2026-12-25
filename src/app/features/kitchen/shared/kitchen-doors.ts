import { canOpen } from '@core/nav/ia';
import { KitchenPermissions } from '@core/permissions/permissions';

/**
 * The ways from one kitchen screen into another: the page table (`core/nav/ia.ts`) says who may open each tab, never a list of
 * permissions here. Without it a number stays as text, and a button is not there.
 */
type Has = (permission: string) => boolean;

const { MealDistributions, MealWaste, Stock } = KitchenPermissions;

export const mayOpenBatches = (has: Has): boolean => canOpen('/kitchen/meals', has, 'batches');
export const mayOpenHandOuts = (has: Has): boolean => canOpen('/kitchen/meals', has, 'distributions');
export const mayOpenMaterialRequests = (has: Has): boolean => canOpen('/kitchen/supply', has, 'material-requests');
/** «صرف»: the new hand-out opens on the tab of the hand-outs. */
export const mayHandOut = (has: Has): boolean => has(MealDistributions.Create) && mayOpenHandOuts(has);
/** «هدر»: the waste window picks from the batches, which are a read of their own. */
export const mayWaste = (has: Has): boolean => has(MealWaste.Create) && has(Stock.View) && canOpen('/kitchen/meals', has, 'waste');
