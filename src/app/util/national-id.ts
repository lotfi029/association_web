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
 * `identityComplete` is the final word after saving.
 */
export function memberNationalIdWarning(value: string | null | undefined): string {
  const id = normalizeNationalId(value);
  if (!id) return '';
  const month = Number(id.slice(3, 5));
  const day = Number(id.slice(5, 7));
  const ok = /^[23]\d{13}$/.test(id) && month >= 1 && month <= 12 && day >= 1 && day <= 31;
  return ok ? '' : 'الرقم القومي غير مطابق للصيغة — سيُحفظ كما هو';
}

/** FC A1 (ERD rule 3): what a valid Egyptian national id derives - the same rule as the API's `IdentityRules`. */
export interface NationalIdParts {
  readonly dateOfBirth: string;
  readonly gender: 'Male' | 'Female';
  readonly ageYears: number;
}

const GOVERNORATE_CODES = new Set([1, 2, 3, 4, 11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 32, 33, 34, 35, 88]);

/**
 * FC A1: the live check of the national-id field - `{ parts }` when valid (the date of birth, gender and age to show), or
 * `{ error }` naming the failing part with the API's own words. `today` is the ISO date (Cairo). Empty → `{}`.
 */
export function parseNationalId(value: string | null | undefined, today: string): { parts?: NationalIdParts; error?: string } {
  const id = normalizeNationalId(value);
  if (!id) return {};
  if (id.length !== 14) return { error: 'يجب أن يتكون من 14 رقمًا' };
  if (id[0] !== '2' && id[0] !== '3') return { error: 'الرقم الأول (القرن) يجب أن يكون 2 أو 3' };
  const year = (id[0] === '2' ? 1900 : 2000) + Number(id.slice(1, 3));
  const month = Number(id.slice(3, 5));
  const day = Number(id.slice(5, 7));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth) return { error: 'تاريخ الميلاد داخل الرقم غير صحيح' };
  const dob = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (dob > today) return { error: 'تاريخ الميلاد داخل الرقم في المستقبل' };
  if (!GOVERNORATE_CODES.has(Number(id.slice(7, 9)))) return { error: 'كود المحافظة داخل الرقم غير صحيح' };
  const gender = Number(id[12]) % 2 === 0 ? 'Female' : 'Male';
  return { parts: { dateOfBirth: dob, gender, ageYears: ageOn(dob, today) } };
}

/** Whole years from an ISO date of birth to an ISO date. */
export function ageOn(dateOfBirth: string, today: string): number {
  const [y, m, d] = dateOfBirth.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}
