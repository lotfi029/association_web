/**
 * KXW-0 (FR-017). Wire shapes for `/api/kitchen/extras`, `/api/kitchen/lookups/production-meals` and
 * `/api/kitchen-reports/extras`, read verbatim from association_api `Kitchen.Contracts/Production/ProductionExtraContracts.cs`
 * and `Kitchen.Contracts/Reports/ExtrasReportContracts.cs` at `f646be4` (KXF-5). Enum values travel as names — label them
 * through `util/enum-labels.ts` (`extraKind`, `extraReason`, `extraCharge`, `extraStatus`, `extraSourceStatus`). Money is
 * null when the caller may not see it (W-D4: never decide that on the client).
 */
export type ExtraStatus = 'PendingApproval' | 'Approved' | 'Rejected' | 'Cancelled';
export type ExtraKind = 'OutsideRecipe' | 'RecipeIncrease';
export type ExtraReason = 'SponsorTaste' | 'MoreBeneficiaries' | 'RecipeShortfall' | 'Packaging' | 'Other';
export type ExtraCharge = 'Production' | 'KitchenOverhead';
export type ExtraSourceStatus = 'PurchaseCancelled' | 'ClosedShort' | 'ReceivedAfterClose';
export type ExtraApprovalReason = 'WithinLimit' | 'OverLimit' | 'OverPercent' | 'UnknownValue';
export type ExtraWarning = 'DuplicateExtra' | 'OpenPurchaseOrder' | 'InRecipe' | 'UnknownValue';

/** The list's `status`: one status, `open` (PendingApproval + Approved — the API default), `all`, or `needsAction`
 * (KXF-5: approved, purchase cancelled, not resolved by a reduce; kitchen-scoped — its total equals `badge.needsAction`). */
export type ExtraListStatus = ExtraStatus | 'open' | 'all' | 'needsAction';

export interface ExtraMealRef {
  readonly productionOrderId: string;
  readonly mealId: string;
  readonly mealNameAr: string;
  readonly servings: number;
}

export interface PreviewProductionExtraRequest {
  readonly productionOrderId: string;
  readonly productId: string;
  readonly quantity: number;
  readonly charge: ExtraCharge | null;
  readonly planId?: string | null;
}

/** `approvalReason`: `WithinLimit` | `OverLimit` | `OverPercent` | `UnknownValue` (no known value needs approval). `warnings`:
 * `DuplicateExtra` | `OpenPurchaseOrder` | `InRecipe` | `UnknownValue` (`ExtraCalculator.cs`). */
export interface ProductionExtraPreview {
  readonly meal: ExtraMealRef;
  readonly kind: ExtraKind;
  readonly unitNameAr: string | null;
  readonly allowsFractions: boolean;
  readonly fromKitchen: number;
  readonly fromStore: number;
  readonly toPurchase: number;
  readonly estimatedUnitValue: number | null;
  readonly estimatedValue: number | null;
  readonly perMealImpact: number | null;
  readonly approvalRequired: boolean;
  readonly approvalReason: ExtraApprovalReason;
  readonly approvalLimit: number;
  readonly approvalPercent: number;
  readonly plannedMaterialCost: number | null;
  readonly warnings: readonly ExtraWarning[];
}

export interface CreateProductionExtraCommand {
  readonly productionOrderId: string;
  readonly productId: string;
  readonly quantity: number;
  readonly reasonCategory: ExtraReason | null;
  readonly reasonText: string | null;
  readonly charge: ExtraCharge | null;
  readonly planId?: string | null;
  readonly storeWarehouseId?: string | null;
}

/** Create and approve answer the number and the resulting status. */
export interface ProductionExtraCreated {
  readonly id: string;
  readonly number: string;
  readonly status: ExtraStatus;
}

export interface ProductionExtraSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string;
  readonly planId: string | null;
  readonly productionOrderId: string;
  readonly productionOrderNumber: string;
  readonly mealId: string;
  readonly mealNameAr: string;
  readonly productId: string;
  readonly productNameAr: string;
  readonly unitNameAr: string | null;
  readonly kind: ExtraKind;
  readonly quantity: number;
  readonly reasonCategory: ExtraReason;
  readonly reasonText: string;
  readonly charge: ExtraCharge;
  readonly fromKitchenQty: number;
  readonly fromStoreQty: number;
  readonly toPurchaseQty: number;
  readonly estimatedValue: number | null;
  readonly approvalRequired: boolean;
  readonly status: ExtraStatus;
  readonly sourceStatus: ExtraSourceStatus | null;
  readonly requestedByEmployeeId: string;
  readonly requestedAtUtc: string;
  /** SoD: false on the caller's own request — «طلبتها أنت — يعتمدها شخص آخر», no buttons. */
  readonly canApprove: boolean;
  /** KXF-5 (W9). */
  readonly requestedByNameAr?: string | null;
  /** KXF-5 (W1): set once a reduce dealt with a cancelled purchase («تمت المعالجة»). */
  readonly sourceResolvedAtUtc?: string | null;
}

export interface ProductionExtraHistoryItem {
  readonly fromStatus: string | null;
  readonly toStatus: string;
  readonly atUtc: string;
  readonly employeeId: string | null;
  readonly employeeNameAr: string | null;
  readonly note: string | null;
}

/** `materialRequest*` is the request raised at approval (shown only, never read for logic — KXF-1). `reduceMinimum` =
 * issued + the kitchen part; `receivedSurplusQty` = «مستلم غير محجوز للطلب» (N4). */
export interface ProductionExtraDetail {
  readonly extra: ProductionExtraSummary;
  readonly estimatedUnitValue: number | null;
  readonly decidedByEmployeeId: string | null;
  readonly decidedByNameAr: string | null;
  readonly decidedAtUtc: string | null;
  readonly decisionNote: string | null;
  readonly requestedByNameAr: string | null;
  readonly materialRequestId: string | null;
  readonly materialRequestNumber: string | null;
  readonly materialRequestStatus: string | null;
  readonly purchaseOrderId: string | null;
  readonly purchaseOrderNumber: string | null;
  readonly purchaseOrderStatus: string | null;
  readonly productionOrderLineId: string | null;
  readonly issuedQty: number;
  readonly receivedQty: number;
  readonly consumedQty: number;
  readonly reduceMinimum: number;
  readonly history: readonly ProductionExtraHistoryItem[];
  readonly receivedSurplusQty: number;
}

export interface ExtrasBadge {
  readonly pendingApproval: number;
  readonly needsAction: number;
}

export interface ExtraListFilters {
  readonly status?: ExtraListStatus | null;
  readonly kitchenId?: string | null;
  readonly planId?: string | null;
  readonly productionOrderId?: string | null;
  readonly mealId?: string | null;
  readonly from?: string | null;
  readonly to?: string | null;
}

/** `GET /api/kitchen/lookups/production-meals`: the open orders of a plan (or the one order) — the meals. */
export interface ProductionMealItem {
  readonly productionOrderId: string;
  readonly orderNumber: string;
  readonly mealId: string;
  readonly mealNameAr: string;
  readonly servings: number;
  readonly status: string;
}

export interface ExtrasReportFilters {
  readonly kitchenId?: string | null;
  readonly mealId?: string | null;
  readonly sponsorId?: string | null;
  readonly reason?: ExtraReason | null;
  readonly charge?: ExtraCharge | null;
  readonly fromDate?: string | null;
  readonly toDate?: string | null;
}

export interface ExtrasReportRow {
  readonly mealId: string;
  readonly mealNameAr: string;
  readonly productId: string;
  readonly productNameAr: string;
  readonly unitNameAr: string | null;
  readonly reason: ExtraReason;
  readonly charge: ExtraCharge;
  readonly extras: number;
  readonly quantity: number;
  readonly value: number | null;
  readonly receivedAfterClose: number;
  readonly closedShort: number;
  readonly purchaseCancelled: number;
  readonly suggestRecipeUpdate: boolean;
}

export interface ExtrasReportPage {
  readonly items: readonly ExtrasReportRow[];
  readonly totalCount: number;
  readonly totalExtras: number;
  readonly totalQuantity: number;
  readonly totalValue: number | null;
}

/** The three cost fields an order or a meal cost carries once it has extras. */
export interface ExtraCostFields {
  readonly recipeMaterialsCost?: number | null;
  readonly extrasChargedCost?: number | null;
  readonly extrasOverheadCost?: number | null;
}

export interface CostSplit {
  readonly recipe: number;
  readonly charged: number;
  readonly overhead: number;
}

/**
 * W-D5: the API omits the split on an order with no extras, so a missing field means 0 — but when all three are missing
 * there is nothing to show (null hides the block).
 */
export function costSplit(fields: ExtraCostFields | null | undefined): CostSplit | null {
  if (!fields) return null;
  const { recipeMaterialsCost, extrasChargedCost, extrasOverheadCost } = fields;
  if (recipeMaterialsCost == null && extrasChargedCost == null && extrasOverheadCost == null) return null;
  return { recipe: recipeMaterialsCost ?? 0, charged: extrasChargedCost ?? 0, overhead: extrasOverheadCost ?? 0 };
}

/** The statuses in which an extra can still be cancelled (W7). */
export const CANCELLABLE_EXTRA_STATUSES: readonly ExtraStatus[] = ['PendingApproval', 'Approved'];

/** K9 (W-D4): a money field is shown when the API sent it — 0 included; null/missing means "not for you" or "no value". */
export function hasMoney(value: number | null | undefined): value is number {
  return value !== null && value !== undefined;
}

/** The extra's status pill tone (labels: `enumLabel('extraStatus', …)`, KitchenCsvLabels). Plain strings so `data/`
 * stays free of `ui/` imports; they are `PillVariant` values. */
export const EXTRA_STATUS_TONE: Readonly<Record<ExtraStatus, 'warning' | 'success' | 'danger' | 'archived'>> = {
  PendingApproval: 'warning',
  Approved: 'success',
  Rejected: 'danger',
  Cancelled: 'archived',
};
