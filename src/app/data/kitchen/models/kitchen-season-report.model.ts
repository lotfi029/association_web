/**
 * W6 (SE-W W4/W5): the Kitchen R1 production report, the R2 season sponsor report and the «الوجبات حسب الراعي»
 * report — read verbatim from the API repo's
 * `src/Modules/Kitchen/Kitchen.Contracts/Reports/ProductionReportContracts.cs`,
 * `.../Reports/SeasonReportContracts.cs`, `.../Reports/ReportContracts.cs` (`MealsBySponsor*`) and
 * `.../Costing/*` (`MealCost`, `MealCostLine`, `MealCostOverride`).
 *
 * FIX-2 (D2) / FIX-5: every money field is nullable — `null` unless the caller holds `Kitchen.Costing.View` (the Cook
 * gets `null`). A screen hides a null money field or column; it never shows «0» for it.
 * `DateOnly` → `YYYY-MM-DD` string, `DateTime` → ISO instant string, `Guid` → string, `decimal` → number.
 */

// ─── R1: GET /api/kitchen/reports/production/{orderId} ─────────────────────────────────────────────

export interface ProductionReportHeader {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly planId: string | null;
  readonly planNumber: string | null;
  readonly mealId: string;
  readonly mealNameAr: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string;
  readonly seasonId: string | null;
  readonly seasonNameAr: string | null;
  readonly sponsorSupplierId: string | null;
  readonly sponsorNameAr: string | null;
  readonly plannedDate: string | null;
  readonly productionDate: string | null;
  readonly status: string;
  /** Produced or Cancelled. */
  readonly isFinal: boolean;
}

/** `Reason`: the meal waste reason's enum name (`Expired` | `Spoiled` | `Leftover` | `Other`). */
export interface WasteByReason {
  readonly reason: string;
  readonly quantity: number;
}

/** §2: servings requested → whole batches (ceil) → servings produced; then distributed / wasted / remaining. */
export interface ProductionReportQuantities {
  readonly servingsRequested: number;
  readonly yieldServings: number;
  readonly batches: number;
  readonly servingsProduced: number | null;
  readonly distributed: number;
  readonly wasted: number;
  readonly wastedByReason: readonly WasteByReason[];
  readonly remaining: number | null;
}

export interface ConsumedBatch {
  readonly batchId: string;
  /** `(none)` for stock held without a batch number. */
  readonly batchNumber: string;
  readonly supplierId: string | null;
  readonly supplierNameAr: string | null;
  readonly expiryDate: string | null;
  readonly quantity: number;
  readonly unitValue: number | null;
}

/** §3: variance = actual − planned; the batches consumed (FEFO) with their supplier or donor. */
export interface ProductionReportIngredient {
  readonly productId: string;
  readonly productNameAr: string;
  readonly unitNameAr: string | null;
  readonly recipeQtyPerYield: number;
  readonly planned: number;
  readonly actual: number;
  readonly variance: number;
  readonly variancePercent: number | null;
  readonly batches: readonly ConsumedBatch[];
}

/** §4 per product. `estimateSource`: `Catalogue` | `LastReceipt` | `None` («بلا سعر»). `isFrozen`: the estimate was
 * frozen on the consumption rows at produce (FIX-2 B3). */
export interface ProductionReportCostLine {
  readonly productId: string;
  readonly productNameAr: string;
  readonly valuedQty: number;
  readonly valuedCost: number | null;
  readonly unvaluedQty: number;
  readonly estimatedUnitCost: number | null;
  readonly estimateSource: string;
  readonly estimatedValue: number | null;
  readonly isFrozen: boolean;
}

/** §4. `isSnapshot`: the totals are the values taken at produce; otherwise computed now. */
export interface ProductionReportCost {
  readonly lines: readonly ProductionReportCostLine[];
  readonly valuedCost: number | null;
  readonly unvaluedQty: number;
  readonly estimatedUnvaluedValue: number | null;
  readonly estimatedFullCost: number | null;
  readonly costPerServingActual: number | null;
  readonly costPerServingFull: number | null;
  readonly noPriceCount: number;
  readonly isSnapshot: boolean;
  /** KXW-0 (FR-017.10): the split, absent (WhenWritingNull) on an order with no extras — a missing field means 0 (W-D5,
   * `costSplit()` in `production-extra.model.ts`). Recipe + charged = the batch money; overhead is outside it. */
  readonly recipeMaterialsCost?: number;
  readonly extrasChargedCost?: number;
  readonly extrasOverheadCost?: number;
}

/** §5: one purchase-order line, for this order's share (`shareQuantity` of `quantity`). `quantity` / `received` are
 * the whole line's. `estimatedValue` = `budgeted`, `difference` = `variance` (kept names). */
export interface ProductionReportMoneyLine {
  readonly purchaseOrderId: string;
  readonly purchaseOrderNumber: string;
  readonly productId: string;
  readonly productNameAr: string;
  readonly quantity: number;
  readonly received: number;
  readonly estimatedUnitCost: number | null;
  readonly estimatedValue: number | null;
  readonly actualUnitValue: number | null;
  readonly actualValue: number | null;
  readonly difference: number | null;
  readonly shareQuantity: number | null;
  readonly valuedQuantity: number | null;
  readonly budgeted: number | null;
  readonly variance: number | null;
}

/** §5. `wholePurchaseOrder`: the PO has no share rows at all (pre-FIX-2 data), so the whole PO is shown. */
export interface ProductionReportMoney {
  readonly lines: readonly ProductionReportMoneyLine[];
  readonly estimatedTotal: number | null;
  readonly actualTotal: number | null;
  readonly difference: number | null;
  readonly moneyStillNeeded: number | null;
  readonly wholePurchaseOrder: boolean;
}

/** §6 one step. `kind`: `Status` | `RequestSubmitted` | `DeliveryIssued` | `DeliveryReceived` | `PurchaseSent` |
 * `PurchaseReceived`. For `RequestSubmitted`, `toStatus` carries the request's purpose (`Initial`, `TopUp`…). */
export interface ProductionTimelineEvent {
  readonly atUtc: string;
  readonly kind: string;
  readonly reference: string | null;
  readonly fromStatus: string | null;
  readonly toStatus: string | null;
  readonly employeeId: string | null;
  readonly employeeNameAr: string | null;
  readonly note: string | null;
}

/** §6: durations in hours (2 dp); null when a step hasn't happened. `timelineIncomplete`: only the migrated history
 * row exists, so the durations are null. */
export interface ProductionReportTime {
  readonly events: readonly ProductionTimelineEvent[];
  readonly materialsLeadTimeHours: number | null;
  readonly purchaseLeadTimeHours: number | null;
  readonly waitToCookHours: number | null;
  readonly totalHours: number | null;
  readonly shelfLifeHours: number | null;
  readonly producedAtUtc: string | null;
  readonly useByUtc: string | null;
  readonly timelineIncomplete: boolean;
}

export interface PersonRef {
  readonly id: string;
  readonly nameAr: string;
}

/** §7: who released, received, produced; the kitchen staff on the season. */
export interface ProductionReportPeople {
  readonly releasedBy: PersonRef | null;
  readonly receivedBy: readonly PersonRef[];
  readonly producedBy: PersonRef | null;
  readonly cancelledBy: PersonRef | null;
  readonly seasonStaff: readonly PersonRef[];
}

/** `kind`: `MaterialRequest:{Purpose}` | `KitchenDelivery` | `PurchaseOrder` | `StockReceipt` | `MealBatch` |
 * `MealDistribution`. */
export interface DocumentRef {
  readonly id: string;
  readonly number: string;
  readonly kind: string;
  readonly status: string | null;
}

/** §8: every document the order touched. */
export interface ProductionReportDocuments {
  readonly requests: readonly DocumentRef[];
  readonly deliveries: readonly DocumentRef[];
  readonly purchaseOrders: readonly DocumentRef[];
  readonly receipts: readonly DocumentRef[];
  readonly mealBatch: DocumentRef | null;
  readonly distributions: readonly DocumentRef[];
}

/** `Kitchen.Contracts/Costing` `MealCostLine`. `valueSource`: `Actual` | `Estimate` | `None`. */
export interface ProductionReportMealCostLine {
  readonly productId: string;
  readonly productNameAr: string;
  readonly unitNameAr: string | null;
  readonly batchQuantity: number;
  readonly quantityPerMeal: number;
  readonly unitValue: number | null;
  readonly valueSource: string;
  readonly batchMoney: number;
  readonly moneyPerMeal: number;
}

/** `Kitchen.Contracts/Costing` `MealCostOverride`. */
export interface ProductionReportMealCostOverride {
  readonly amount: number;
  readonly note: string;
  readonly byId: string | null;
  readonly byNameAr: string | null;
  readonly atUtc: string;
}

/** `Kitchen.Contracts/Costing` `MealCost` (FIX-5). `basis`: `Planned` | `Produced`. Null on the report without
 * `Kitchen.Costing.View`. */
export interface ProductionReportMealCost {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly mealNameAr: string;
  readonly status: string;
  readonly basis: string;
  readonly estimatesLive: boolean;
  readonly servings: number;
  readonly lines: readonly ProductionReportMealCostLine[];
  readonly computedBatchMoney: number;
  readonly override: ProductionReportMealCostOverride | null;
  readonly overrideSetBeforeProduce: boolean;
  readonly batchMoney: number;
  readonly moneyPerMeal: number;
  readonly computedMoneyPerMeal: number;
  readonly unpricedLines: number;
  readonly requestedServings: number;
  /** KXW-0 (FR-017.10): the split, absent (WhenWritingNull) on an order with no extras — a missing field means 0 (W-D5,
   * `costSplit()` in `production-extra.model.ts`). Recipe + charged = the batch money; overhead is outside it. */
  readonly recipeMaterialsCost?: number;
  readonly extrasChargedCost?: number;
  readonly extrasOverheadCost?: number;
}

export interface ProductionReport {
  readonly header: ProductionReportHeader;
  readonly quantities: ProductionReportQuantities;
  readonly ingredients: readonly ProductionReportIngredient[];
  readonly cost: ProductionReportCost;
  readonly money: ProductionReportMoney;
  readonly time: ProductionReportTime;
  readonly people: ProductionReportPeople;
  readonly documents: ProductionReportDocuments;
  readonly mealCost: ProductionReportMealCost | null;
  /** KXW-0 (FR-017.15): every extra on the order, any status, by number; absent when the order has none. */
  readonly extras?: readonly ProductionReportExtra[];
}

/** `Kitchen.Contracts/Reports/ProductionReportContracts.cs` `ProductionReportExtra`. Enum values travel as names;
 * `estimatedValue` is null without `Kitchen.Costing.View`. */
export interface ProductionReportExtra {
  readonly id: string;
  readonly number: string;
  readonly productId: string;
  readonly productNameAr: string;
  readonly unitNameAr: string | null;
  readonly kind: string;
  readonly quantity: number;
  readonly reason: string;
  readonly reasonText: string;
  readonly charge: string;
  readonly fromKitchenQty: number;
  readonly fromStoreQty: number;
  readonly toPurchaseQty: number;
  readonly estimatedValue: number | null;
  readonly status: string;
  readonly sourceStatus: string | null;
  readonly purchaseOrderNumber: string | null;
}

/** `GET …/production/{orderId}/csv?section=` — the F8 sections. */
export type ProductionReportCsvSection =
  'quantities' | 'ingredients' | 'cost' | 'money' | 'timeline' | 'people' | 'documents';

// ─── R1 plan-level: GET /api/kitchen/reports/production-plan/{planId} ─────────────────────────────

/** One row per order; `batchMoney` / `moneyPerMeal` = the order's meal cost (the override if set),
 * `batchMoneyEdited` = an override is set. */
export interface ProductionPlanReportRow {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly mealNameAr: string;
  readonly status: string;
  readonly servingsRequested: number;
  readonly servingsProduced: number | null;
  readonly valuedCost: number | null;
  readonly estimatedFullCost: number | null;
  readonly moneyEstimated: number | null;
  readonly moneyActual: number | null;
  readonly moneyStillNeeded: number | null;
  readonly wholePurchaseOrder: boolean;
  readonly batchMoney: number | null;
  readonly moneyPerMeal: number | null;
  readonly batchMoneyEdited: boolean;
}

export interface ProductionPlanReport {
  readonly planId: string;
  readonly planNumber: string;
  readonly kitchenNameAr: string;
  readonly seasonNameAr: string | null;
  readonly planDate: string;
  readonly status: string;
  readonly isFinal: boolean;
  readonly orders: readonly ProductionPlanReportRow[];
  readonly servingsRequested: number;
  readonly servingsProduced: number;
  readonly distributed: number;
  readonly wasted: number;
  readonly valuedCost: number | null;
  readonly estimatedFullCost: number | null;
  readonly moneyEstimated: number | null;
  readonly moneyActual: number | null;
  readonly moneyStillNeeded: number | null;
}

// ─── R2: GET /api/kitchen/reports/season/{seasonId}[?live=true] ───────────────────────────────────

export interface SeasonMealCooked {
  readonly mealId: string;
  readonly mealNameAr: string;
  readonly orders: number;
  readonly servings: number;
}

export interface SeasonDailyServings {
  readonly date: string;
  readonly produced: number;
  readonly distributed: number;
}

/** §5.1. Days active = start → close date (or today while Active), inclusive. */
export interface SeasonReportSummary {
  readonly seasonId: string;
  readonly code: string;
  readonly nameAr: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly closedOn: string | null;
  readonly daysActive: number;
  readonly status: string;
  readonly staffCount: number;
  readonly servingsProduced: number;
  readonly servingsDistributedToBeneficiaries: number;
  readonly servingsDistributedBulk: number;
  readonly servingsWasted: number;
  readonly wastedByReason: readonly WasteByReason[];
  readonly servingsRemaining: number;
  readonly uniqueBeneficiaries: number;
  readonly bulkEvents: number;
  readonly meals: readonly SeasonMealCooked[];
  readonly receiptCount: number;
  readonly receivedQuantity: number;
  readonly receivedValue: number | null;
  readonly donatedReceipts: number;
  readonly purchasedReceipts: number;
  readonly purchaseOrderCount: number;
  readonly purchaseEstimated: number | null;
  readonly purchaseActual: number | null;
  readonly actualCost: number | null;
  readonly estimatedFullCost: number | null;
  readonly costPerServingActual: number | null;
  readonly costPerServingFull: number | null;
  readonly daily: readonly SeasonDailyServings[];
  readonly purchaseVariance: number | null;
  readonly editedBatches: number;
}

/** `role`: `SeasonSponsorRole` (`Main` | `Meals` | `InKind` | `Cash` | `Other`). */
export interface SeasonDeclaredRole {
  readonly id: string;
  readonly role: string;
  readonly contributionAr: string | null;
  readonly pledgedAmount: number | null;
  readonly notes: string | null;
}

/** E5a: meals cooked under this sponsor. */
export interface SeasonSponsorMeals {
  readonly orders: number;
  readonly servingsProduced: number;
  readonly servingsDistributed: number;
  readonly beneficiariesReached: number;
  readonly actualCost: number | null;
  readonly estimatedFullCost: number | null;
  readonly perMeal: readonly SeasonMealCooked[];
  readonly editedBatches: number;
}

export interface SeasonInKindLine {
  readonly productId: string;
  readonly productNameAr: string;
  readonly received: number;
  readonly value: number | null;
  readonly isEstimated: boolean;
  readonly consumed: number;
  readonly leftOver: number;
}

/** E5b: receipts into the kitchen store from this donor during the season. */
export interface SeasonSponsorInKind {
  readonly receipts: number;
  readonly lines: readonly SeasonInKindLine[];
  readonly totalValue: number | null;
}

export interface SeasonPurchaseLine {
  readonly purchaseOrderNumber: string;
  readonly productId: string;
  readonly productNameAr: string;
  readonly quantity: number;
  readonly estimatedValue: number | null;
  readonly actualValue: number | null;
  readonly valuedQuantity: number | null;
  readonly variance: number | null;
}

/** Vendor purchases: purchase orders of the season supplied by this vendor. */
export interface SeasonSponsorPurchases {
  readonly purchaseOrders: number;
  readonly lines: readonly SeasonPurchaseLine[];
  readonly estimatedTotal: number | null;
  readonly actualTotal: number | null;
  readonly variance: number | null;
}

/** The printable thank-you letter's text; the web adds the association header and the signature line. */
export interface SeasonSponsorLetter {
  readonly titleAr: string;
  readonly paragraphsAr: readonly string[];
  readonly date: string;
}

/** §5.2 one sponsor. The «بدون راعٍ» block has a null `supplierId` and only `meals`. */
export interface SeasonSponsorBlock {
  readonly supplierId: string | null;
  readonly nameAr: string;
  readonly supplierType: string | null;
  readonly declared: readonly SeasonDeclaredRole[];
  readonly meals: SeasonSponsorMeals;
  readonly inKind: SeasonSponsorInKind;
  readonly purchases: SeasonSponsorPurchases;
  readonly pledgedAmount: number | null;
  readonly letter: SeasonSponsorLetter | null;
}

/** `isFrozen`: read from the close-time snapshot; `?live=true` (Admin) recomputes. */
export interface SeasonReport {
  readonly isFrozen: boolean;
  readonly frozenAtUtc: string | null;
  readonly summary: SeasonReportSummary;
  readonly sponsors: readonly SeasonSponsorBlock[];
}

/** `GET …/season/{seasonId}/sponsor/{supplierId}` — one sponsor's letter. */
export interface SeasonSponsorReport {
  readonly isFrozen: boolean;
  readonly seasonId: string;
  readonly seasonNameAr: string;
  readonly kitchenNameAr: string;
  readonly sponsor: SeasonSponsorBlock;
}

// ─── GET /api/kitchen/reports/meals-by-sponsor (ProductionRequestEndpoints.cs, KS-A2 P3) ───────────

/** The «بدون راعٍ» row has a null `sponsorSupplierId`. */
export interface MealsBySponsorReportRow {
  readonly sponsorSupplierId: string | null;
  readonly sponsorNameAr: string;
  readonly ordersProduced: number;
  readonly servingsProduced: number;
  readonly servingsDistributed: number;
  readonly servingsWasted: number;
}

export interface MealsBySponsorReportPage {
  readonly items: readonly MealsBySponsorReportRow[];
  readonly totalCount: number;
}
