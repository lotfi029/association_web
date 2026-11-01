import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';

/** BS-W2: a family's case type names, «، »-joined (they come with the row — never an id). */
export function caseTypeNames(b: Pick<BeneficiarySummary, 'caseTypes'>): string {
  return b.caseTypes?.length ? b.caseTypes.map((c) => c.nameAr).join('، ') : '—';
}
