/**
 * R2W1 (plan §4 rule 4, corrected by C8): phone links of a borrower — nothing is sent by the system (C-3).
 * `tel:` uses the number as stored; WhatsApp is `https://wa.me/20` + the Egyptian digits without the leading 0
 * (01012345678 → 201012345678 = the prototype's `wa.me/2` + `01…`). `null` when there is no usable number.
 */
export function telHref(phone: string | null | undefined): string | null {
  const p = (phone ?? '').trim();
  return p ? `tel:${p}` : null;
}

export function waHref(phone: string | null | undefined): string | null {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0020')) digits = digits.slice(4);
  else if (digits.startsWith('20') && digits.length === 12) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return digits.length >= 9 ? `https://wa.me/20${digits}` : null;
}
