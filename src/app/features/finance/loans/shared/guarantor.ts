import type { GuarantorInput } from '@data/finance/models/loan.model';

/** The guarantor's three fields as typed. `nameless`: a national ID or a phone with no name, which the API cannot keep, so
 * the form refuses it instead of dropping it. */
export function readGuarantor(name: string, nationalId: string, phone: string): { readonly guarantor: GuarantorInput | null; readonly nameless: boolean } {
  const [n, id, tel] = [name.trim(), nationalId.trim(), phone.trim()];
  return n ? { guarantor: { name: n, nationalId: id || null, phone: tel || null }, nameless: false } : { guarantor: null, nameless: !!(id || tel) };
}
