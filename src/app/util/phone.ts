/**
 * The phone links — a borrower's (R2W1, plan §4 rule 4, C8: nothing is sent by the system) and a sponsor's «اتصال» /
 * «واتساب» (BS-W5b). BS-W5b (W-R6) made the normalisation strict: a phone is stored as typed («010 1234-5678», «+20 10…»),
 * so both helpers strip spaces, dashes, dots and parentheses first and return null for anything they can't dial — the
 * screen then shows «—» with no link (never a broken one). Every R2W1 case still holds (`phone.spec.ts`).
 */
const SEPARATORS = /[\s\-.()\u00a0]/g;

/** `tel:` with the dialable form (digits, an optional leading +), or null. */
export function telHref(phone: string | null | undefined): string | null {
  const cleaned = (phone ?? '').replace(SEPARATORS, '');
  return /^\+?\d{6,15}$/.test(cleaned) ? `tel:${cleaned}` : null;
}

/**
 * `https://wa.me/<number>` for an Egyptian mobile, or null: `01X…` → `201X…`, `+20…` / `0020…` → `20…`; the result must be
 * `20` + a mobile `1[0125]` + 8 digits (WhatsApp needs the international form without + or 00).
 */
export function waHref(phone: string | null | undefined): string | null {
  let digits = (phone ?? '').replace(SEPARATORS, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  else if (/^01\d{9}$/.test(digits)) digits = `2${digits}`;
  return /^201[0125]\d{8}$/.test(digits) ? `https://wa.me/${digits}` : null;
}
