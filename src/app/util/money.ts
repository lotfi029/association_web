/** A money input: a non-negative number with at most 2 decimals. CR-WEB (WEBF-4): compared with a tolerance, never
 * `Math.round(x * 100) !== x * 100` — that rejects 19.99, 4.35 and 1.15, whose ×100 is not an exact float. */
export function isMoney(value: number | null | undefined, allowZero = true): value is number {
  if (value === null || value === undefined || Number.isNaN(value)) return false;
  if (value < 0 || (!allowZero && value === 0)) return false;
  return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}
