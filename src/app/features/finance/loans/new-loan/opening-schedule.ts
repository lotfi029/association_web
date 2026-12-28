/** One row of an existing loan's preview (amounts only — the due dates are the server's, after saving). */
export interface OpeningScheduleRow {
  readonly seqNo: number;
  readonly amount: number;
  readonly paid: number;
}

/**
 * «قرض قائم»: `months` installments of `installment` (the last one `lastInstallment`), and what was collected before the
 * system laid on them in order — the sheet's rule (installments are counted by amount, «Q by amount»).
 */
export function openingSchedule(months: number, installment: number, lastInstallment: number, collected: number): readonly OpeningScheduleRow[] {
  let left = Math.max(0, collected);
  return Array.from({ length: months }, (_, i) => {
    const amount = i === months - 1 ? lastInstallment : installment;
    const paid = Math.min(amount, left);
    left = Math.round((left - paid) * 100) / 100;
    return { seqNo: i + 1, amount, paid };
  });
}
