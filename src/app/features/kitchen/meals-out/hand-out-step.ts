/** What a hand-out waits for: «صرف» while it is a draft (one approved before approvals went away is a draft too), then
 * «تسليم». Both are the same permission (`Kitchen.MealDistributions.Confirm`); null = nothing to do, or not by this person. */
export type HandOutStep = 'handOut' | 'deliver';

export function handOutStep(status: string | undefined, canConfirm: boolean): HandOutStep | null {
  if (!canConfirm) return null;
  if (status === 'Draft' || status === 'Approved') return 'handOut';
  return status === 'Dispatched' ? 'deliver' : null;
}
