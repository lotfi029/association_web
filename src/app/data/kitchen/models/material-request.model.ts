/**
 * M6. Wire shapes for `/api/material-requests`, read verbatim from
 * `Kitchen.Contracts/Requests/MaterialRequestContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/MaterialRequestEndpoints.cs`. K4 — the Kitchen side creates and manages these rows.
 * INV3: Inventory's read of them (the old kitchen-requests list) waits for the kitchen plan (C3).
 */
export type MaterialRequestStatus =
  'Draft' | 'Submitted' | 'PartiallyIssued' | 'Issued' | 'Rejected' | 'Cancelled' | 'Closed';

export interface MaterialRequestSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly neededBy: string;
  readonly status: MaterialRequestStatus;
  /** KXW-0 (KXF-4 N2): set only on an extra's request — `purpose` is then `Extra`. */
  readonly purpose?: string;
  readonly extra?: MaterialRequestExtraInfo;
}

/** `Kitchen.Contracts/Requests/MaterialRequestContracts.cs` `MaterialRequestExtraInfo`; `reasonCategory` is the
 * `extraReason` enum name. */
export interface MaterialRequestExtraInfo {
  readonly number: string;
  readonly mealNameAr: string;
  readonly reasonCategory: string;
  readonly reasonText: string;
}

export interface MaterialRequestLineItem {
  readonly id: string;
  readonly productId: string;
  readonly requestedQty: number;
  readonly issuedQty: number;
}

export interface MaterialRequestDetail extends MaterialRequestSummary {
  readonly rejectReason: string | null;
  readonly sourcePlanId: string | null;
  readonly lines: readonly MaterialRequestLineItem[];
}

export interface CreateMaterialRequestCommand {
  readonly kitchenId: string;
  readonly neededBy: string;
}

export interface AddMaterialRequestLineRequest {
  readonly productId: string;
  readonly requestedQty: number;
}
