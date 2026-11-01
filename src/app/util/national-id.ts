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

/**
 * FAM-W1: the API's one normalisation rule (`EgyptianNationalId.Normalize`) — Arabic-Indic and Persian digits mapped
 * to 0-9, every other character removed, empty → null. Used to find which typed field a server error is about and to
 * compare ids; never to decide uniqueness (the server's job).
 */
export function normalizeNationalId(value: string | null | undefined): string | null {
  if (value == null) return null;
  let digits = '';
  for (const ch of value.trim()) {
    const c = ch.charCodeAt(0);
    if (c >= 0x30 && c <= 0x39) digits += ch;
    else if (c >= 0x0660 && c <= 0x0669) digits += String(c - 0x0660);
    else if (c >= 0x06f0 && c <= 0x06f9) digits += String(c - 0x06f0);
  }
  return digits === '' ? null : digits;
}

/**
 * FAM-W1: a family member's national id is never refused for its shape (FR-BEN-005: a warning, saved as typed). The
 * warning shows while the normalised value is not 14 digits of century 2/3 with a real month and day — the server's
 * `nationalIdValid` is the final word after saving.
 */
export function memberNationalIdWarning(value: string | null | undefined): string {
  const id = normalizeNationalId(value);
  if (!id) return '';
  const month = Number(id.slice(3, 5));
  const day = Number(id.slice(5, 7));
  const ok = /^[23]\d{13}$/.test(id) && month >= 1 && month <= 12 && day >= 1 && day <= 31;
  return ok ? '' : 'الرقم القومي غير مطابق للصيغة — سيُحفظ كما هو';
}
