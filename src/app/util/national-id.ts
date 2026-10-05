/** R2W1: an Egyptian national ID as the loan screens accept it — exactly 14 digits (the API's validator; the API
 * refuses a duplicate with `409 Loan.NationalIdTaken`). */
export function isNationalId(value: string | null | undefined): boolean {
  return /^\d{14}$/.test((value ?? '').trim());
}

/** The live message under the field: «» while empty, else what is wrong. */
export function nationalIdMessage(value: string | null | undefined): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  if (!/^\d+$/.test(v)) return 'الرقم القومي أرقام فقط';
  return v.length === 14 ? '' : `الرقم القومي 14 رقمًا (الآن ${v.length})`;
}
