import { enumLabel } from './enum-labels';

/** KXF-4 (N2): `extra { number, mealNameAr, reasonCategory, reasonText }` — set only on an Extra request. */
export interface ExtraPurposeInfo {
  readonly number: string;
  readonly mealNameAr: string;
  readonly reasonCategory: string;
  readonly reasonText?: string | null;
}

/**
 * KXW-4 (W8): the one «إضافي» pill text for a material request that comes from an extra — «إضافي · KXR_… · meal ·
 * reason» — used by Inventory's «طلبات المطابخ» and issue drawer and by Kitchen's requests list and drawer. Null for any
 * other request (the API sends `extra` only on purpose Extra).
 */
export function extraPurposeText(purpose: string | null | undefined, extra: ExtraPurposeInfo | null | undefined): string | null {
  if (purpose !== 'Extra' || !extra) return null;
  return ['إضافي', extra.number, extra.mealNameAr, enumLabel('extraReason', extra.reasonCategory)].join(' · ');
}
