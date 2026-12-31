import { FinancePermissions } from '@core/permissions/permissions';

/** Who may do a step of the finance, apart from what the steps are (`next-step.ts`): the notifications ask it before any finance page is loaded. */

type Has = (permission: string) => boolean;

/** Who may count a cash box or check a bank account: it holds every fund's money, so all of them must be open to the caller
 * (403 `Reconciliation.NeedsAllFunds`). */
export function mayCheckAccounts(has: Has): boolean {
  return has(FinancePermissions.Reconciliation.Prepare) && has(FinancePermissions.Funds.AllFunds);
}

/** Who may start one: the window reads the check it makes. */
export function mayStartCheck(has: Has): boolean {
  return mayCheckAccounts(has) && has(FinancePermissions.Reconciliation.View);
}

/** «تحويل بين الصناديق»: its form reads the accounts, which takes the documents' view. */
export function mayMoveBetweenFunds(has: Has): boolean {
  return has(FinancePermissions.Transactions.Create) && has(FinancePermissions.Transactions.View);
}
