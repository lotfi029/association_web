/**
 * R2W1 (plan §4 rule 1): the only loan math the client does — the live preview of a funding type's terms while it is
 * typed. The API's `LoanMath` stores the same values on save and its values win (they are shown after save).
 * Rounding = the API's `Math.Round(x, 2, MidpointRounding.AwayFromZero)` (half away from zero, 2 decimals):
 * net = round(amount × (1 − rate)); discount = amount − net; installment = round(net ÷ months); last = net − installment × (months − 1).
 */
export function round2(x: number): number {
  // half away from zero on the decimal value (the 1e-9 nudge keeps 0.005-style binary representations on the right side)
  return (Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-9)) / 100;
}

export interface ProductTerms {
  readonly discountAmount: number;
  readonly netDue: number;
  readonly installment: number;
  readonly lastInstallment: number;
}

/** `rate` is a fraction (0.1 = 10 %), `months` 1–120. `null` while the inputs aren't a valid type. */
export function productTerms(amount: number | null, rate: number | null, months: number | null): ProductTerms | null {
  if (amount === null || rate === null || months === null) return null;
  if (!(amount > 0) || rate < 0 || rate > 1 || !Number.isInteger(months) || months < 1 || months > 120) return null;
  const netDue = round2(amount * (1 - rate));
  const discountAmount = round2(amount - netDue);
  const installment = round2(netDue / months);
  const lastInstallment = round2(netDue - installment * (months - 1));
  return { discountAmount, netDue, installment, lastInstallment };
}
