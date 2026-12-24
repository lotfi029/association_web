import type { NeedDto } from './need.model';

export type FamilyAidKind = 'Need' | 'Sponsorship' | 'Distribution' | 'Lending';

/** `GET /api/families/{id}/aid`: one row of «المساعدات» → «الكل» (`Beneficiaries.Contracts/FamilyAidContracts.cs`). */
export interface FamilyAidItem {
  readonly kind: FamilyAidKind;
  /** The need, the sponsorship payment, the document or the lending line. */
  readonly id: string;
  /** The record the row opens: the need, the sponsorship, the document or the lending. */
  readonly openId: string;
  readonly number: string;
  readonly titleAr: string;
  readonly on: string;
  /** The need's status · Pending | Delivered | NotReceived · Submitted | Cancelled | Returned · Open | Overdue | Closed. */
  readonly state: string;
  /** How a closed lending ended. */
  readonly outcomeAr: string | null;
  /** The period a sponsorship payment is for. */
  readonly dueDate: string | null;
  /** A distribution's or a lending's warehouse: its page opens only inside the caller's warehouses. */
  readonly warehouseId: string | null;
  /** The whole need, for its live state. */
  readonly need: NeedDto | null;
}
