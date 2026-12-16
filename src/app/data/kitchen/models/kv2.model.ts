/** Deletion/DeleteContracts.cs */
export interface DeleteRowGroup {
  readonly table: string;
  readonly count: number;
}

/** Deletion/DeleteContracts.cs */
export interface DeleteInvDoc {
  readonly id: string;
  readonly number: string;
  readonly docType: string;
  readonly status: string;
}

/** Deletion/DeleteContracts.cs */
export interface DeleteBlocker {
  readonly code: string;
  readonly documentNumber: string | null;
  readonly itemId: string | null;
  readonly itemNameAr: string | null;
  readonly needed: number | null;
  readonly available: number | null;
  readonly lineNumber: string | null;
  readonly entity: string | null;
  readonly entityId: string | null;
  readonly order: number;
}

/** Deletion/DeleteContracts.cs */
export interface DeletePreview {
  readonly entity: string;
  readonly id: string;
  readonly number: string | null;
  readonly token: string;
  readonly rowCount: number;
  readonly rows: readonly DeleteRowGroup[];
  readonly invDocs: readonly DeleteInvDoc[];
  readonly servingsRestored: number;
  readonly recalculated: readonly string[];
  readonly blockers: readonly DeleteBlocker[];
  readonly notes: readonly string[];
}

/** Deletion/DeleteContracts.cs */
export interface DeleteKitchenRecordCommand {
  readonly entity: string;
  readonly id: string;
  readonly reason: string;
  readonly token: string | null;
}

/** Deletion/DeleteContracts.cs */
export interface DeleteRequest {
  readonly reason: string;
  readonly token: string | null;
}

/** Deletion/DeleteContracts.cs */
export interface DeletionResult {
  readonly logId: string;
  readonly entity: string;
  readonly number: string | null;
  readonly rowCount: number;
  readonly cancelledDocuments: readonly string[];
}

/** Deletion/DeleteContracts.cs */
export interface DeletionLogItem {
  readonly id: string;
  readonly entity: string;
  readonly entityId: string;
  readonly number: string | null;
  readonly reason: string;
  readonly cancelledInvDocs: string | null;
  readonly rowCount: number;
  readonly employeeId: string | null;
  readonly atUtc: string;
}

/** Deletion/DeleteContracts.cs */
export interface DeletionLogEntry {
  readonly item: DeletionLogItem;
  readonly snapshotJson: string | null;
}

/** Dev/KitchenDevContracts.cs */
export interface KitchenDevStockCommand {
  readonly op: string;
  readonly warehouseId: string | null;
  readonly documentId: string | null;
  readonly lines: readonly KitchenDevLine[] | null;
  readonly reason: string | null;
}

/** Dev/KitchenDevContracts.cs */
export interface KitchenDevLine {
  readonly id: string;
  readonly qty: number;
}

/** Dev/KitchenDevContracts.cs */
export interface KitchenDevStockResult {
  readonly documentId: string | null;
  readonly number: string | null;
  readonly status: string | null;
  readonly lines: readonly KitchenDevPostedLine[];
}

/** Dev/KitchenDevContracts.cs */
export interface KitchenDevPostedLine {
  readonly documentLineId: string;
  readonly itemId: string;
  readonly qty: number;
  readonly rate: number;
  readonly value: number;
  readonly sentQty: number | null;
}

/** Dev/KitchenDevContracts.cs */
export interface KitchenDevProductionCommand {
  readonly mealId: string;
  readonly lineId: string | null;
  readonly servings: number;
  readonly plannedDate: string | null;
}

/** Dev/KitchenDevContracts.cs */
export interface KitchenDevProductionResult {
  readonly lineId: string;
  readonly lineNumber: string;
  readonly producedServings: number;
}

/** Dev/KitchenDevContracts.cs */
export interface KitchenDevLineTransferCommand {
  readonly lineId: string;
  readonly sourceWarehouseId: string;
}

/** Events/KitchenIntegrationEvents.cs */
export interface MaterialsIssuedToKitchen {
  readonly eventId: string;
  readonly occurredAtUtc: string;
  readonly issueId: string;
  readonly issueNumber: string;
  readonly kitchenId: string;
  readonly warehouseId: string;
  readonly requestId: string | null;
  readonly lines: readonly MaterialsIssuedToKitchenLine[];
}

/** Events/KitchenIntegrationEvents.cs */
export interface MaterialsIssuedToKitchenLine {
  readonly productId: string;
  readonly batchId: string;
  readonly batchNumber: string | null;
  readonly expiryDate: string | null;
  readonly unitValue: number | null;
  readonly quantity: number;
}

/** Events/KitchenIntegrationEvents.cs */
export interface MaterialsReturnedFromKitchen {
  readonly eventId: string;
  readonly occurredAtUtc: string;
  readonly returnId: string;
  readonly returnNumber: string;
  readonly kitchenId: string;
  readonly lines: readonly MaterialsReturnedFromKitchenLine[];
}

/** Events/KitchenIntegrationEvents.cs */
export interface MaterialsReturnedFromKitchenLine {
  readonly warehouseId: string;
  readonly productId: string;
  readonly batchId: string;
  readonly quantity: number;
}

/** Events/KitchenIntegrationEvents.cs */
export interface KitchenPurchaseRequested {
  readonly eventId: string;
  readonly occurredAtUtc: string;
  readonly purchaseOrderId: string;
  readonly kitchenId: string;
  readonly storeWarehouseId: string;
  readonly source: string;
  readonly productionOrderId: string | null;
  readonly planId: string | null;
  readonly mealId: string | null;
  readonly servings: number | null;
  readonly lines: readonly KitchenPurchaseRequestedLine[];
  readonly productionLineId: string | null;
  readonly productionLineNumber: string | null;
  readonly seasonId: string | null;
  readonly requestedDeliveryDate: string | null;
  readonly productionRequestId: string | null;
  readonly productionRequestNumber: string | null;
  readonly supplierId: string | null;
  readonly appendToExisting: boolean | null;
  readonly requestedByEmployeeId: string | null;
  readonly fundId: string | null;
  readonly notes: string | null;
  readonly sendForApproval: boolean | null;
}

/** Events/KitchenIntegrationEvents.cs */
export interface KitchenPurchaseRequestedLine {
  readonly productId: string;
  readonly quantity: number;
  readonly estimatedUnitCost: number | null;
}

/** Events/KitchenIntegrationEvents.cs */
export interface KitchenSeasonClosed {
  readonly eventId: string;
  readonly occurredAtUtc: string;
  readonly kitchenId: string;
  readonly seasonId: string;
}

/** Events/KitchenIntegrationEvents.cs */
export interface KitchenSeasonActivated {
  readonly eventId: string;
  readonly occurredAtUtc: string;
  readonly kitchenId: string;
  readonly seasonId: string;
}

/** Events/KitchenIntegrationEvents.cs */
export interface KitchenPurchaseLinesNotOrdered {
  readonly eventId: string;
  readonly occurredAtUtc: string;
  readonly purchaseOrderId: string;
  readonly lines: readonly KitchenPurchaseLineNotOrdered[];
}

/** Events/KitchenIntegrationEvents.cs */
export interface KitchenPurchaseLineNotOrdered {
  readonly productId: string;
  readonly quantity: number;
  readonly reason: string;
}

/** Lookups/EmployeeLookupContracts.cs */
export interface EmployeeLookupItem {
  readonly id: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
}

/** Lookups/KitchenLookupContracts.cs */
export interface ProductLookupItem {
  readonly id: string;
  readonly sku: string;
  readonly nameAr: string;
  readonly unitNameAr: string;
  readonly allowsFractions: boolean;
  readonly isActive: boolean;
  readonly stockUomId: string | null;
  readonly isTemplate: boolean;
}

/** Lookups/KitchenLookupContracts.cs */
export interface FundLookupItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

/** Lookups/KitchenLookupContracts.cs */
export interface WarehouseLookupItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
  readonly fundId: string | null;
}

/** Lookups/KitchenLookupContracts.cs */
export interface BeneficiaryLookupItem {
  readonly id: string;
  readonly number: string;
  readonly fullNameAr: string;
  readonly isActive: boolean;
  readonly isSuspended: boolean;
}

/** Masters/MasterContracts.cs */
export interface MealCategoryItem {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

/** Masters/MasterContracts.cs */
export interface CreateMealCategoryCommand {
  readonly nameAr: string;
}

/** Masters/MasterContracts.cs */
export interface UpdateMealCategoryCommand {
  readonly id: string;
  readonly nameAr: string;
}

/** Masters/MasterContracts.cs */
export interface SetMealCategoryActiveCommand {
  readonly id: string;
  readonly isActive: boolean;
}

/** Masters/MasterContracts.cs */
export interface UpdateMealCategoryRequest {
  readonly nameAr: string;
}

/** Masters/MasterContracts.cs */
export interface SetActiveRequest {
  readonly isActive: boolean;
}

/** Masters/MasterContracts.cs */
export interface MealSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly categoryId: string | null;
  readonly categoryNameAr: string | null;
  readonly unitLabel: string;
  readonly shelfLife: number;
  readonly shelfLifeUnit: string;
  readonly shelfLifeHours: number;
  readonly description: string | null;
  readonly isActive: boolean;
  readonly currentVersionId: string | null;
  readonly currentVersionCode: string | null;
  readonly versionCount: number;
}

/** Masters/MasterContracts.cs */
export interface RecipeVersionSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly version: number;
  readonly mode: string;
  readonly yieldServings: number;
  readonly isCurrent: boolean;
  readonly isFrozen: boolean;
  readonly frozenAtUtc: string | null;
  readonly ingredientCount: number;
}

/** Masters/MasterContracts.cs */
export interface MealDetail {
  readonly meal: MealSummary;
  readonly versions: readonly RecipeVersionSummary[];
}

/** Masters/MasterContracts.cs */
export interface CreateMealCommand {
  readonly nameAr: string;
  readonly categoryId: string | null;
  readonly unitLabel: string | null;
  readonly shelfLife: number;
  readonly shelfLifeUnit: string;
  readonly description: string | null;
}

/** Masters/MasterContracts.cs */
export interface UpdateMealCommand {
  readonly id: string;
  readonly nameAr: string;
  readonly categoryId: string | null;
  readonly unitLabel: string | null;
  readonly shelfLife: number;
  readonly shelfLifeUnit: string;
  readonly description: string | null;
}

/** Masters/MasterContracts.cs */
export interface UpdateMealRequest {
  readonly nameAr: string;
  readonly categoryId: string | null;
  readonly unitLabel: string | null;
  readonly shelfLife: number;
  readonly shelfLifeUnit: string;
  readonly description: string | null;
}

/** Masters/MasterContracts.cs */
export interface SetMealActiveCommand {
  readonly id: string;
  readonly isActive: boolean;
}

/** Masters/MasterContracts.cs */
export interface RecipeIngredientItem {
  readonly id: string;
  readonly itemId: string;
  readonly itemCode: string | null;
  readonly itemNameAr: string | null;
  readonly isTemplate: boolean;
  readonly uomId: string;
  readonly qty: number;
  readonly conversionFactor: number;
  readonly stockQty: number;
  readonly perServingStockQty: number;
  readonly notes: string | null;
  readonly unitPrice: number | null;
  readonly priceSource: string;
  readonly costPerServing: number | null;
}

/** Masters/MasterContracts.cs */
export interface RecipeVersionDetail {
  readonly version: RecipeVersionSummary;
  readonly mealId: string;
  readonly mealNameAr: string;
  readonly ingredients: readonly RecipeIngredientItem[];
  readonly costPerServing: number | null;
  readonly costPerBatch: number | null;
  readonly unpricedCount: number;
}

/** Masters/MasterContracts.cs */
export interface CreateRecipeVersionCommand {
  readonly mealId: string;
  readonly nameAr: string;
  readonly mode: string;
  readonly yieldServings: number;
  readonly copyFromVersionId: string | null;
}

/** Masters/MasterContracts.cs */
export interface CreateRecipeVersionRequest {
  readonly nameAr: string;
  readonly mode: string;
  readonly yieldServings: number;
  readonly copyFromVersionId: string | null;
}

/** Masters/MasterContracts.cs */
export interface UpdateRecipeVersionCommand {
  readonly id: string;
  readonly nameAr: string;
  readonly mode: string;
  readonly yieldServings: number;
}

/** Masters/MasterContracts.cs */
export interface UpdateRecipeVersionRequest {
  readonly nameAr: string;
  readonly mode: string;
  readonly yieldServings: number;
}

/** Masters/MasterContracts.cs */
export interface AddRecipeIngredientCommand {
  readonly versionId: string;
  readonly itemId: string;
  readonly uomId: string | null;
  readonly qty: number;
  readonly notes: string | null;
}

/** Masters/MasterContracts.cs */
export interface AddRecipeIngredientRequest {
  readonly itemId: string;
  readonly uomId: string | null;
  readonly qty: number;
  readonly notes: string | null;
}

/** Masters/MasterContracts.cs */
export interface UpdateRecipeIngredientCommand {
  readonly versionId: string;
  readonly ingredientId: string;
  readonly uomId: string | null;
  readonly qty: number;
  readonly notes: string | null;
}

/** Masters/MasterContracts.cs */
export interface UpdateRecipeIngredientRequest {
  readonly uomId: string | null;
  readonly qty: number;
  readonly notes: string | null;
}

/** Masters/MasterContracts.cs */
export interface RemoveRecipeIngredientCommand {
  readonly versionId: string;
  readonly ingredientId: string;
}

/** Masters/MasterContracts.cs */
export interface ActivateRecipeVersionCommand {
  readonly id: string;
}

/** Masters/MasterContracts.cs */
export interface FreezeRecipeVersionCommand {
  readonly id: string;
}

/** MealsOut/MealOutContracts.cs */
export interface MealBatchSummary {
  readonly id: string;
  readonly number: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly lineId: string;
  readonly lineNumber: string | null;
  readonly sponsorSupplierId: string | null;
  readonly producedAtUtc: string;
  readonly useByUtc: string;
  readonly produced: number;
  readonly distributed: number;
  readonly wasted: number;
  readonly remaining: number;
  readonly unitCost: number | null;
  readonly status: string;
  readonly hoursLeft: number;
  readonly materialsUnitCost: number | null;
  readonly otherUnitCost: number | null;
  readonly lineNameAr: string | null;
  readonly inWarehouse: number;
}

/** MealsOut/MealOutContracts.cs */
export interface NewMealDistributionLine {
  readonly mealId: string;
  readonly familyId: string | null;
  readonly quantity: number;
  readonly overrideBatchId: string | null;
  readonly supplierId: string | null;
  readonly lineId: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface CreateMealDistributionCommand {
  readonly mode: string;
  readonly recipientNote: string | null;
  readonly plannedDate: string;
  readonly lines: readonly NewMealDistributionLine[];
}

/** MealsOut/MealOutContracts.cs */
export interface DispatchMealDistributionCommand {
  readonly id: string;
}

/** MealsOut/MealOutContracts.cs */
export interface DeliverMealDistributionCommand {
  readonly id: string;
  readonly actualDate: string | null;
  readonly receiverName: string | null;
  readonly lines: readonly DeliveredLine[] | null;
  readonly shortfallReason: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface DeliveredLine {
  readonly lineId: string;
  readonly delivered: number;
}

/** MealsOut/MealOutContracts.cs */
export interface DeliverRequest {
  readonly actualDate: string | null;
  readonly receiverName: string | null;
  readonly lines: readonly DeliveredLine[] | null;
  readonly shortfallReason: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface CancelMealDistributionCommand {
  readonly id: string;
  readonly reason: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface MealDistributionReason {
  readonly reason: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface MealDistributionLineItem {
  readonly id: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly familyId: string | null;
  readonly requested: number;
  readonly dispatched: number;
  readonly delivered: number | null;
  readonly overrideBatchId: string | null;
  readonly allocations: readonly MealAllocationItem[];
  readonly supplierId: string | null;
  readonly supplierNameAr: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface MealAllocationItem {
  readonly batchId: string;
  readonly batchNumber: string | null;
  readonly qty: number;
}

/** MealsOut/MealOutContracts.cs */
export interface MealDistributionSummary {
  readonly id: string;
  readonly number: string;
  readonly mode: string;
  readonly recipientNote: string | null;
  readonly plannedDate: string;
  readonly actualDate: string | null;
  readonly status: string;
  readonly receiverName: string | null;
  readonly shortfallReason: string | null;
  readonly cancelReason: string | null;
  readonly dispatchedAtUtc: string | null;
  readonly requested: number;
  readonly dispatched: number;
  readonly delivered: number | null;
  readonly lines: readonly MealDistributionLineItem[];
  readonly proofFileName: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface CreateMealWasteCommand {
  readonly mealBatchId: string | null;
  readonly quantity: number;
  readonly reason: string;
  readonly notes: string | null;
  readonly lineId: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface MoveMealsToWarehouseCommand {
  readonly lineId: string;
  readonly quantity: number;
  readonly warehouseId: string;
  readonly notes: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface MoveMealsToWarehouseRequest {
  readonly quantity: number;
  readonly warehouseId: string;
  readonly notes: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface ReturnMealsToKitchenCommand {
  readonly lineId: string;
  readonly quantity: number;
  readonly warehouseId: string;
  readonly notes: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface MealStockMove {
  readonly lineId: string;
  readonly itemId: string;
  readonly warehouseId: string;
  readonly quantity: number;
  readonly documentId: string;
  readonly documentNumber: string;
  readonly unitCost: number | null;
}

/** MealsOut/MealOutContracts.cs */
export interface MealWasteSummary {
  readonly id: string;
  readonly number: string;
  readonly mealBatchId: string;
  readonly batchNumber: string | null;
  readonly lineId: string | null;
  readonly quantity: number;
  readonly reason: string;
  readonly notes: string | null;
  readonly employeeId: string | null;
  readonly sourceDistributionId: string | null;
  readonly createdAtUtc: string;
}

/** MealsOut/MealOutContracts.cs */
export interface RunMealExpiryCommand {
  readonly asOfUtc: string;
}

/** Production/ProductionContracts.cs */
export interface CreateProductionLineCommand {
  readonly mealId: string;
  readonly servings: number;
  readonly plannedDate: string;
  readonly recipeVersionId: string | null;
  readonly sponsorSupplierId: string | null;
  readonly fundId: string | null;
  readonly warehouseId: string | null;
  readonly nameAr: string | null;
  readonly notes: string | null;
}

/** Production/ProductionContracts.cs */
export interface UpdateProductionLineCommand {
  readonly id: string;
  readonly servings: number;
  readonly plannedDate: string;
  readonly recipeVersionId: string | null;
  readonly fundId: string | null;
  readonly warehouseId: string | null;
  readonly setSources: boolean;
  readonly notes: string | null;
  readonly setNotes: boolean;
}

/** Production/ProductionContracts.cs */
export interface UpdateProductionLineRequest {
  readonly servings: number;
  readonly plannedDate: string;
  readonly recipeVersionId: string | null;
  readonly fundId: string | null;
  readonly warehouseId: string | null;
  readonly setSources: boolean;
  readonly notes: string | null;
  readonly setNotes: boolean;
}

/** Production/ProductionContracts.cs */
export interface RenameProductionLineCommand {
  readonly id: string;
  readonly nameAr: string | null;
}

/** Production/ProductionContracts.cs */
export interface RenameProductionLineRequest {
  readonly nameAr: string | null;
}

/** Production/ProductionContracts.cs */
export interface SetLineSponsorCommand {
  readonly id: string;
  readonly sponsorSupplierId: string | null;
}

/** Production/ProductionContracts.cs */
export interface SetLineSponsorRequest {
  readonly sponsorSupplierId: string | null;
}

/** Production/ProductionContracts.cs */
export interface CancelProductionLineCommand {
  readonly id: string;
  readonly reason: string | null;
}

/** Production/ProductionContracts.cs */
export interface LineReasonRequest {
  readonly reason: string | null;
}

/** Production/ProductionContracts.cs */
export interface ApproveProductionLineCommand {
  readonly id: string;
}

/** Production/ProductionContracts.cs */
export interface ProductionLineSummary {
  readonly id: string;
  readonly number: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly sponsorSupplierId: string | null;
  readonly recipeVersionId: string;
  readonly recipeVersionCode: string | null;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly openServings: number;
  readonly plannedDate: string;
  readonly status: string;
  readonly closedReason: string | null;
  readonly estCost: number | null;
  readonly estPerServing: number | null;
  readonly estReadyDate: string | null;
  readonly approvedAtUtc: string | null;
  readonly runCount: number;
  readonly nameAr: string | null;
  readonly storedStatus: string | null;
  readonly isShort: boolean;
  readonly fundId: string | null;
  readonly fundNameAr: string | null;
  readonly warehouseId: string | null;
  readonly warehouseNameAr: string | null;
  readonly createdByEmployeeId: string | null;
  readonly notes: string | null;
  readonly displayNameAr: string | null;
}

/** Production/ProductionContracts.cs */
export interface LineIngredientItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly plannedPerServing: number;
  readonly plannedTotal: number;
  readonly isExtra: boolean;
  readonly extraId: string | null;
  readonly chargeToOverhead: boolean;
  readonly received: number;
  readonly fromShared: number;
  readonly returned: number;
  readonly consumed: number;
  readonly wasted: number;
  readonly released: number;
  readonly receiptCancelled: number;
  readonly retained: number;
  readonly pending: number;
}

/** Production/ProductionContracts.cs */
export interface LineMovementItem {
  readonly id: string;
  readonly itemId: string;
  readonly kind: string;
  readonly qty: number;
  readonly value: number | null;
  readonly invDocumentId: string | null;
  readonly invDocumentNumber: string | null;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  readonly atUtc: string;
}

/** Production/ProductionContracts.cs */
export interface LineStatusItem {
  readonly fromStatus: string | null;
  readonly toStatus: string;
  readonly note: string | null;
  readonly employeeId: string | null;
  readonly atUtc: string;
}

/** Production/ProductionContracts.cs */
export interface ProductionLineDetail {
  readonly line: ProductionLineSummary;
  readonly ingredients: readonly LineIngredientItem[];
  readonly materialRequests: readonly MaterialRequestSummary[];
  readonly movements: readonly LineMovementItem[];
  readonly history: readonly LineStatusItem[];
}

/** Production/ProductionContracts.cs */
export interface ProductionLineFacets {
  readonly total: number;
  readonly facets: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

/** Production/ProductionContracts.cs */
export interface KitchenBoardCard {
  readonly line: ProductionLineSummary;
  readonly lane: string;
  readonly coveragePercent: number | null;
  readonly missingItems: number;
  readonly status: string;
}

/** Production/ProductionContracts.cs */
export interface KitchenBoardBatch {
  readonly id: string;
  readonly number: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly remaining: number;
  readonly useByUtc: string;
  readonly hoursLeft: number;
}

/** Production/ProductionContracts.cs */
export interface KitchenBoard {
  readonly date: string;
  readonly cards: readonly KitchenBoardCard[];
  readonly expiringBatches: readonly KitchenBoardBatch[];
  readonly plannedServings: number;
  readonly producedServings: number;
}

/** Production/ProductionContracts.cs */
export interface SupplyWarehouse {
  readonly warehouseId: string;
  readonly warehouseNameAr: string;
  readonly available: number;
}

/** Production/ProductionContracts.cs */
export interface SupplyPlanItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly required: number;
  readonly consumed: number;
  readonly retained: number;
  readonly pending: number;
  readonly fromStore: number;
  readonly fromMain: number;
  readonly purchase: number;
  readonly rate: number | null;
  readonly warehouses: readonly SupplyWarehouse[];
}

/** Production/ProductionContracts.cs */
export interface LineSupplyPlan {
  readonly lineId: string;
  readonly lineNumber: string;
  readonly sourceWarehouseId: string | null;
  readonly items: readonly SupplyPlanItem[];
}

/** Production/ProductionContracts.cs */
export interface CreateLinePurchaseOrderCommand {
  readonly lineIds: readonly string[];
  readonly destinationWarehouseId: string | null;
  readonly fundId: string | null;
  readonly supplierId: string | null;
  readonly purchaseOrderId: string | null;
  readonly requestedDeliveryDate: string | null;
  readonly items: readonly LinePurchaseItem[] | null;
  readonly notes: string | null;
  readonly sendForApproval: boolean;
}

/** Production/ProductionContracts.cs */
export interface LinePurchaseItem {
  readonly itemId: string;
  readonly quantity: number;
  readonly uomId: string | null;
  readonly unitPrice: number | null;
  readonly lineId: string | null;
}

/** Production/ProductionContracts.cs */
export interface CreateLinePurchaseOrderRequest {
  readonly lineIds: readonly string[] | null;
  readonly destinationWarehouseId: string | null;
  readonly fundId: string | null;
  readonly supplierId: string | null;
  readonly purchaseOrderId: string | null;
  readonly requestedDeliveryDate: string | null;
  readonly items: readonly LinePurchaseItem[] | null;
  readonly notes: string | null;
  readonly sendForApproval: boolean;
}

/** Production/ProductionContracts.cs */
export interface RequestPurchaseLine {
  readonly lineId: string;
  readonly lineNumber: string;
  readonly itemId: string;
  readonly quantity: number;
}

/** Production/ProductionContracts.cs */
export interface RequestPurchaseResult {
  readonly purchaseOrderId: string;
  readonly appended: boolean;
  readonly requestedDeliveryDate: string | null;
  readonly lines: readonly RequestPurchaseLine[];
  readonly destinationWarehouseId: string | null;
  readonly fundId: string | null;
}

/** Production/ProductionContracts.cs */
export interface MaterialRequestLineItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly transferQty: number;
  readonly receivedQty: number;
  readonly purchaseQty: number;
  readonly purchaseReceivedQty: number;
  readonly purchaseNotOrderedQty: number;
  readonly purchaseNotOrderedReason: string | null;
}

/** Production/ProductionContracts.cs */
export interface MaterialRequestSummary {
  readonly id: string;
  readonly number: string;
  readonly lineId: string | null;
  readonly lineNumber: string | null;
  readonly sourceWarehouseId: string;
  readonly neededBy: string;
  readonly status: string;
  readonly transferDocumentId: string | null;
  readonly transferDocumentNumber: string | null;
  readonly transferStatus: string | null;
  readonly purchaseOrderId: string | null;
  readonly purchaseOrderNumber: string | null;
  readonly purchaseOrderStatus: string | null;
  readonly requestedDeliveryDate: string | null;
  readonly rejectReason: string | null;
  readonly submittedAtUtc: string | null;
  readonly lines: readonly MaterialRequestLineItem[];
}

/** Production/ProductionContracts.cs */
export interface CancelMaterialRequestCommand {
  readonly id: string;
  readonly reason: string | null;
}

/** Production/ProductionContracts.cs */
export interface ReceiveKitchenTransferCommand {
  readonly documentId: string;
  readonly lines: readonly ReceiveTransferLine[] | null;
  readonly shortfallReason: string | null;
}

/** Production/ProductionContracts.cs */
export interface ReceiveTransferLine {
  readonly documentLineId: string;
  readonly receivedQty: number;
}

/** Production/ProductionContracts.cs */
export interface ReceivePurchaseLine {
  readonly purchaseOrderLineId: string;
  readonly qty: number;
  readonly rate: number;
  readonly updatePrice: boolean;
}

/** Production/ProductionContracts.cs */
export interface ReceivePurchaseRequest {
  readonly lines: readonly ReceivePurchaseLine[];
  readonly notes: string | null;
}

/** Production/ProductionContracts.cs */
export interface ReceiveTransferRequest {
  readonly lines: readonly ReceiveTransferLine[] | null;
  readonly shortfallReason: string | null;
}

/** Production/ProductionContracts.cs */
export interface ReceiveTransferResult {
  readonly documentId: string;
  readonly number: string;
  readonly lines: readonly ReceivedTransferItem[];
}

/** Production/ProductionContracts.cs */
export interface ReceivedTransferItem {
  readonly documentLineId: string;
  readonly itemId: string;
  readonly sentQty: number;
  readonly receivedQty: number;
  readonly rate: number | null;
  readonly transitLossQty: number;
  readonly transitLossValue: number | null;
}

/** Production/ProductionContracts.cs */
export interface KitchenTransferItem {
  readonly documentId: string;
  readonly number: string;
  readonly status: string;
  readonly sourceWarehouseId: string | null;
  readonly materialRequestId: string;
  readonly materialRequestNumber: string;
  readonly lineId: string | null;
  readonly lineNumber: string | null;
  readonly dispatchedAtUtc: string | null;
  readonly receivedAtUtc: string | null;
  readonly shortfallReason: string | null;
  readonly lines: readonly ReceivedTransferItem[];
}

/** Production/ProductionContracts.cs */
export interface KitchenStoreItemMovements {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly movements: readonly KitchenStoreItemMovement[];
}

/** Production/ProductionContracts.cs */
export interface KitchenStoreItemMovement {
  readonly atUtc: string;
  readonly lineId: string;
  readonly lineNumber: string | null;
  readonly kind: string;
  readonly qty: number;
  readonly value: number | null;
  readonly documentNumber: string | null;
}

/** Production/ProductionContracts.cs */
export interface KitchenStoreView {
  readonly storeWarehouseId: string | null;
  readonly storeNameAr: string | null;
  readonly items: readonly KitchenStoreItem[];
}

/** Production/ProductionContracts.cs */
export interface KitchenStoreItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly qty: number;
  readonly rate: number | null;
  readonly value: number | null;
  readonly attributed: number;
  readonly shared: number;
  readonly inTransit: number;
}

/** Production/ProductionContracts.cs */
export interface ProductionExtraPreview {
  readonly lineId: string;
  readonly itemId: string;
  readonly quantity: number;
  readonly unitValue: number | null;
  readonly value: number | null;
  readonly estCost: number | null;
  readonly estPerServing: number | null;
  readonly newPerServing: number | null;
}

/** Production/ProductionContracts.cs */
export interface CreateProductionExtraCommand {
  readonly lineId: string;
  readonly itemId: string;
  readonly quantity: number;
  readonly kind: string | null;
  readonly reasonCategory: string | null;
  readonly reasonText: string | null;
  readonly charge: string | null;
}

/** Production/ProductionContracts.cs */
export interface ProductionExtraCreated {
  readonly id: string;
  readonly number: string;
  readonly status: string;
}

/** Production/ProductionContracts.cs */
export interface EditProductionExtraCommand {
  readonly id: string;
  readonly quantity: number;
  readonly kind: string | null;
  readonly reasonCategory: string | null;
  readonly reasonText: string | null;
  readonly charge: string | null;
}

/** Production/ProductionContracts.cs */
export interface EditProductionExtraRequest {
  readonly quantity: number;
  readonly kind: string | null;
  readonly reasonCategory: string | null;
  readonly reasonText: string | null;
  readonly charge: string | null;
}

/** Production/ProductionContracts.cs */
export interface CancelProductionExtraCommand {
  readonly id: string;
  readonly reason: string | null;
}

/** Production/ProductionContracts.cs */
export interface ProductionExtraSummary {
  readonly id: string;
  readonly number: string;
  readonly lineId: string;
  readonly lineNumber: string | null;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly kind: string;
  readonly quantity: number;
  readonly reasonCategory: string;
  readonly reasonText: string | null;
  readonly charge: string;
  readonly estimatedValue: number | null;
  readonly status: string;
  readonly requestedByEmployeeId: string;
  readonly requestedAtUtc: string;
  readonly suggestRecipeUpdate: boolean;
  readonly cancellable: boolean;
  readonly editable: boolean;
}

/** Production/ProductionContracts.cs */
export interface ProductionSettings {
  readonly defaultFundId: string | null;
  readonly defaultFundNameAr: string | null;
  readonly defaultWarehouseId: string | null;
  readonly defaultWarehouseNameAr: string | null;
}

/** Production/ProductionContracts.cs */
export interface UpdateProductionSettingsCommand {
  readonly defaultFundId: string | null;
  readonly defaultWarehouseId: string | null;
}

/** Production/ProductionContracts.cs */
export interface UpdateProductionSettingsRequest {
  readonly defaultFundId: string | null;
  readonly defaultWarehouseId: string | null;
}

/** Production/ProductionContracts.cs */
export interface KitchenWarehouseItem {
  readonly id: string;
  readonly warehouseId: string;
  readonly warehouseCode: string | null;
  readonly warehouseNameAr: string | null;
  readonly warehouseIsActive: boolean;
  readonly isDefault: boolean;
  readonly sortOrder: number;
  readonly openLines: number;
}

/** Production/ProductionContracts.cs */
export interface AddKitchenWarehouseCommand {
  readonly warehouseId: string;
  readonly makeDefault: boolean;
}

/** Production/ProductionContracts.cs */
export interface AddKitchenWarehouseRequest {
  readonly warehouseId: string;
  readonly makeDefault: boolean;
}

/** Production/ProductionContracts.cs */
export interface RemoveKitchenWarehouseCommand {
  readonly id: string;
}

/** Production/ProductionContracts.cs */
export interface SetDefaultKitchenWarehouseCommand {
  readonly id: string;
}

/** Production/ProductionContracts.cs */
export interface LineMaterialItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly needed: number;
  readonly fromStore: number;
  readonly fromWarehouse: number;
  readonly consumed: number;
  readonly onOrder: number;
  readonly toBuy: number;
  readonly unitPrice: number | null;
  readonly value: number | null;
}

/** Production/ProductionContracts.cs */
export interface LineMaterialsView {
  readonly lineId: string;
  readonly number: string;
  readonly approved: boolean;
  readonly items: readonly LineMaterialItem[];
  readonly totalValue: number | null;
}

/** Production/ProductionContracts.cs */
export interface LineOtherCost {
  readonly id: string;
  readonly lineId: string;
  readonly lineNumber: string | null;
  readonly lineNameAr: string | null;
  readonly nameAr: string;
  readonly unitAmount: number | null;
  readonly quantity: number;
  readonly total: number | null;
  readonly note: string | null;
  readonly expenseId: string;
  readonly expenseNumber: string | null;
  readonly paymentStatus: string;
  readonly paymentNeedsReview: boolean;
  readonly byEmployeeId: string | null;
  readonly atUtc: string;
}

/** Production/ProductionContracts.cs */
export interface AddLineOtherCostCommand {
  readonly lineId: string;
  readonly nameAr: string;
  readonly unitAmount: number;
  readonly quantity: number;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface UpdateLineOtherCostCommand {
  readonly lineId: string;
  readonly costId: string;
  readonly nameAr: string;
  readonly unitAmount: number;
  readonly quantity: number;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface RemoveLineOtherCostCommand {
  readonly lineId: string;
  readonly costId: string;
  readonly reason: string | null;
}

/** Production/ProductionContracts.cs */
export interface LineOtherCostRequest {
  readonly nameAr: string;
  readonly unitAmount: number;
  readonly quantity: number;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface ProductionLineName {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string | null;
}

/** Production/ProductionContracts.cs */
export interface ProductionLinePreviewItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly unitNameAr: string | null;
  readonly needed: number;
  readonly inStore: number;
  readonly inWarehouse: number;
  readonly enough: boolean;
  readonly unitPrice: number | null;
  readonly priceSource: string;
  readonly value: number | null;
}

/** Production/ProductionContracts.cs */
export interface ProductionLinePreview {
  readonly recipeVersionId: string;
  readonly servings: number;
  readonly items: readonly ProductionLinePreviewItem[];
  readonly allEnough: boolean;
  readonly estimatedTotal: number | null;
  readonly estimatedPerServing: number | null;
}

/** Production/ProductionContracts.cs */
export interface LineLeftover {
  readonly lineId: string;
  readonly number: string;
  readonly nameAr: string | null;
  readonly warehouseId: string | null;
  readonly warehouseNameAr: string | null;
  readonly plannedDate: string;
  readonly closedAtUtc: string | null;
  readonly items: readonly LineLeftoverItem[];
}

/** Production/ProductionContracts.cs */
export interface LineLeftoverItem {
  readonly itemId: string;
  readonly itemNameAr: string;
  readonly stockUomNameAr: string | null;
  readonly qty: number;
}

/** Production/ProductionContracts.cs */
export interface StoreRetirementStatus {
  readonly status: string;
  readonly code: string | null;
  readonly message: string | null;
  readonly atUtc: string | null;
}

/** Production/RunContracts.cs */
export interface RunPreview {
  readonly lineId: string;
  readonly servings: number;
  readonly openServings: number;
  readonly maxProducible: number;
  readonly items: readonly RunPreviewItem[];
}

/** Production/RunContracts.cs */
export interface RunPreviewItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly perServing: number;
  readonly planned: number;
  readonly retained: number;
  readonly shared: number;
  readonly available: number;
  readonly rate: number;
  readonly isExtra: boolean;
}

/** Production/RunContracts.cs */
export interface RunIngredientInput {
  readonly itemId: string;
  readonly consumed: number;
  readonly wasted: number;
  readonly varianceReason: string | null;
}

/** Production/RunContracts.cs */
export interface ProductionRunSummary {
  readonly id: string;
  readonly number: string;
  readonly lineId: string;
  readonly lineNumber: string | null;
  readonly runDate: string;
  readonly startAtUtc: string;
  readonly endAtUtc: string;
  readonly hours: number;
  readonly servings: number;
  readonly cost: number | null;
  readonly costPerServing: number | null;
  readonly wasteCost: number | null;
  readonly employeeId: string | null;
  readonly siDocumentId: string | null;
  readonly siDocumentNumber: string | null;
  readonly saDocumentId: string | null;
  readonly saDocumentNumber: string | null;
  readonly batchId: string | null;
  readonly batchNumber: string | null;
  readonly notes: string | null;
  readonly lines: readonly ProductionRunLineItem[];
}

/** Production/RunContracts.cs */
export interface ProductionRunLineItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly planned: number;
  readonly consumed: number;
  readonly wasted: number;
  readonly rate: number | null;
  readonly fromShared: number;
  readonly varianceReason: string | null;
}

/** Production/RunContracts.cs */
export interface MaterialQtyInput {
  readonly itemId: string;
  readonly qty: number;
}

/** Production/RunContracts.cs */
export interface CreateKitchenReturnCommand {
  readonly lineId: string | null;
  readonly targetWarehouseId: string;
  readonly reason: string | null;
  readonly lines: readonly MaterialQtyInput[];
}

/** Production/RunContracts.cs */
export interface KitchenReturnSummary {
  readonly id: string;
  readonly number: string;
  readonly lineId: string | null;
  readonly lineNumber: string | null;
  readonly targetWarehouseId: string;
  readonly reason: string | null;
  readonly status: string;
  readonly transferDocumentId: string | null;
  readonly transferDocumentNumber: string | null;
  readonly confirmedAtUtc: string | null;
  readonly lines: readonly MaterialQtyValue[];
}

/** Production/RunContracts.cs */
export interface MaterialQtyValue {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly qty: number;
  readonly value: number | null;
}

/** Production/RunContracts.cs */
export interface CreateMaterialWriteOffCommand {
  readonly lineId: string | null;
  readonly reason: string;
  readonly notes: string | null;
  readonly lines: readonly MaterialQtyInput[];
}

/** Production/RunContracts.cs */
export interface ConfirmMaterialWriteOffCommand {
  readonly id: string;
}

/** Production/RunContracts.cs */
export interface CancelMaterialWriteOffCommand {
  readonly id: string;
}

/** Production/RunContracts.cs */
export interface MaterialWriteOffSummary {
  readonly id: string;
  readonly number: string;
  readonly lineId: string | null;
  readonly lineNumber: string | null;
  readonly reason: string;
  readonly notes: string | null;
  readonly status: string;
  readonly saDocumentId: string | null;
  readonly saDocumentNumber: string | null;
  readonly confirmedAtUtc: string | null;
  readonly lines: readonly MaterialQtyValue[];
}

/** Production/RunContracts.cs */
export interface StartProductionLineCommand {
  readonly lineId: string;
}

/** Production/RunContracts.cs */
export interface FinishProductionLineCommand {
  readonly lineId: string;
  readonly servings: number;
  readonly ingredients: readonly RunIngredientInput[] | null;
  readonly notes: string | null;
}

/** Production/RunContracts.cs */
export interface FinishProductionLineRequest {
  readonly servings: number;
  readonly ingredients: readonly RunIngredientInput[] | null;
  readonly notes: string | null;
}

/** Production/RunContracts.cs */
export interface ReturnLineLeftoverCommand {
  readonly lineId: string;
  readonly items: readonly MaterialQtyInput[];
}

/** Production/RunContracts.cs */
export interface ReturnLineLeftoverRequest {
  readonly items: readonly MaterialQtyInput[];
}

/** Production/RunContracts.cs */
export interface LineCardMaterial {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly plannedPerServing: number;
  readonly plannedTotal: number;
  readonly received: number;
  readonly fromShared: number;
  readonly returned: number;
  readonly netIssued: number;
  readonly consumed: number;
  readonly wasted: number;
  readonly released: number;
  readonly retained: number;
  readonly actualPerServing: number;
  readonly consumedValue: number | null;
  readonly wastedValue: number | null;
  readonly isExtra: boolean;
  readonly unitNameAr: string | null;
  readonly status: string | null;
}

/** Production/RunContracts.cs */
export interface LineCardCostPart {
  readonly part: string;
  readonly estimated: number | null;
  readonly current: number | null;
  readonly actual: number | null;
}

/** Production/RunContracts.cs */
export interface LineCardCost {
  readonly estCost: number | null;
  readonly estPerServing: number | null;
  readonly actualCost: number | null;
  readonly actualPerServing: number | null;
  readonly wasteCost: number | null;
  readonly extrasCost: number | null;
  readonly overheadExtras: number | null;
  readonly transitLossValue: number | null;
  readonly variance: number | null;
  readonly otherCost: number | null;
  readonly totalCost: number | null;
  readonly totalPerServing: number | null;
  readonly perServingEstimated: boolean;
  readonly estTotalCost: number | null;
  readonly estTotalPerServing: number | null;
  readonly actualTotalPerServing: number | null;
  readonly currentCost: number | null;
  readonly currentPerServing: number | null;
  readonly parts: readonly LineCardCostPart[] | null;
}

/** Production/RunContracts.cs */
export interface LineCardRun {
  readonly id: string;
  readonly number: string;
  readonly runDate: string;
  readonly startAtUtc: string;
  readonly endAtUtc: string;
  readonly servings: number;
  readonly cost: number | null;
  readonly wasteCost: number | null;
  readonly employeeId: string | null;
}

/** Production/RunContracts.cs */
export interface LineCardBatch {
  readonly id: string;
  readonly number: string;
  readonly produced: number;
  readonly remaining: number;
  readonly useByUtc: string;
  readonly inWarehouse: number;
}

/** Production/RunContracts.cs */
export interface LineCardSupply {
  readonly kind: string;
  readonly number: string;
  readonly status: string | null;
  readonly sent: number;
  readonly received: number;
  readonly transitLoss: number;
  readonly transitLossValue: number | null;
  readonly notOrdered: number;
  readonly notOrderedReason: string | null;
}

/** Production/RunContracts.cs */
export interface ProductionLineCard {
  readonly line: ProductionLineSummary;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly openServings: number;
  readonly overPlan: number;
  readonly runCount: number;
  readonly firstRunAtUtc: string | null;
  readonly lastRunAtUtc: string | null;
  readonly productionHours: number;
  readonly materials: readonly LineCardMaterial[];
  readonly oneServing: readonly LineCardMaterial[];
  readonly cost: LineCardCost;
  readonly supply: readonly LineCardSupply[];
  readonly runs: readonly LineCardRun[];
  readonly batches: readonly LineCardBatch[];
  readonly timeline: readonly LineStatusItem[];
  readonly frozen: boolean;
  readonly frozenAtUtc: string | null;
}

/** Reports/HomeContracts.cs */
export interface KitchenHome {
  readonly from: string;
  readonly to: string;
  readonly groupBy: string;
  readonly kpis: KitchenHomeKpis;
  readonly linesByStatus: readonly KitchenDashboardLineCount[];
  readonly series: readonly KitchenHomeBucket[];
  readonly mealCostTarget: number | null;
  readonly lineCosts: KitchenHomeLineCosts | null;
  readonly readyMeals: KitchenHomeReadyMeals;
  readonly distributedByRecipient: readonly KitchenHomeRecipient[];
  readonly insights: readonly KitchenHomeInsight[];
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeKpi {
  readonly value: number;
  readonly previous: number | null;
  readonly changePercent: number | null;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeKpis {
  readonly plannedToday: KitchenHomeKpi;
  readonly producedToday: KitchenHomeKpi;
  readonly distributedToday: KitchenHomeKpi;
  readonly plannedInPeriod: KitchenHomeKpi;
  readonly producedInPeriod: KitchenHomeKpi;
  readonly distributedInPeriod: KitchenHomeKpi;
  readonly costPerServing: KitchenHomeKpi | null;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeBucket {
  readonly from: string;
  readonly to: string;
  readonly planned: number;
  readonly produced: number;
  readonly distributed: number;
  readonly costPerServing: number | null;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeLineCosts {
  readonly lines: readonly KitchenHomeLineCost[];
  readonly lineCount: number;
  readonly total: number;
  readonly servings: number;
  readonly perServing: number | null;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeLineCost {
  readonly lineId: string;
  readonly number: string;
  readonly displayNameAr: string | null;
  readonly plannedDate: string;
  readonly status: string;
  readonly servings: number;
  readonly materials: number;
  readonly other: number;
  readonly total: number;
  readonly perServing: number | null;
  readonly estimated: boolean;
  readonly partial: boolean;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeReadyMeals {
  readonly servingsOnHand: number;
  readonly batchesExpiring: number;
  readonly servingsExpiring: number;
  readonly expiredServings: number;
  readonly openDistributions: number;
  readonly warnings: readonly KitchenHomeExpiryWarning[];
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeExpiryWarning {
  readonly batchId: string;
  readonly number: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly remaining: number;
  readonly useByUtc: string;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeRecipient {
  readonly mode: string;
  readonly labelAr: string;
  readonly servings: number;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeInsight {
  readonly kind: string;
  readonly severity: string;
  readonly textAr: string;
  readonly action: string | null;
}

/** Reports/HomeContracts.cs */
export interface KitchenDecisions {
  readonly total: number;
  readonly items: readonly KitchenDecision[];
}

/** Reports/HomeContracts.cs */
export interface KitchenDecision {
  readonly kind: string;
  readonly severity: string;
  readonly titleAr: string;
  readonly detailAr: string;
  readonly key: string;
  readonly entityId: string | null;
  readonly entityNumber: string | null;
  readonly actions: readonly string[];
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportsOverview {
  readonly from: string;
  readonly to: string;
  readonly groupBy: string;
  readonly previousFrom: string;
  readonly previousTo: string;
  readonly home: KitchenHome;
  readonly notes: readonly KitchenReportNote[];
  readonly periods: readonly KitchenReportPeriod[];
  readonly production: KitchenReportProduction;
  readonly cost: KitchenReportCost | null;
  readonly materials: KitchenReportMaterials;
  readonly purchases: KitchenReportPurchases;
  readonly meals: KitchenReportMeals;
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportNote {
  readonly kind: string;
  readonly severity: string;
  readonly textAr: string;
  readonly section: string;
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportPeriod {
  readonly from: string;
  readonly to: string;
  readonly partial: boolean;
  readonly planned: number;
  readonly produced: number;
  readonly distributed: number;
  readonly costPerServing: number | null;
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportProduction {
  readonly planned: number;
  readonly produced: number;
  readonly planPercent: number | null;
  readonly distributed: number;
  readonly distributedPercent: number | null;
  readonly lateCount: number;
  readonly late: readonly KitchenReportLateLine[];
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportLateLine {
  readonly lineId: string;
  readonly number: string;
  readonly displayNameAr: string | null;
  readonly plannedDate: string;
  readonly status: string;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly daysLate: number;
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportCost {
  readonly perMeal: number | null;
  readonly previousPerMeal: number | null;
  readonly changePercent: number | null;
  readonly target: number | null;
  readonly total: number;
  readonly parts: readonly KitchenReportCostPart[];
  readonly overEstimate: readonly KitchenReportOverEstimate[];
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportCostPart {
  readonly part: string;
  readonly labelAr: string;
  readonly value: number;
  readonly percent: number | null;
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportOverEstimate {
  readonly lineId: string;
  readonly number: string;
  readonly displayNameAr: string | null;
  readonly estimated: number;
  readonly actual: number;
  readonly overPercent: number;
  readonly partial: boolean;
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportMaterials {
  readonly topConsumed: readonly KitchenReportItem[];
  readonly consumedValue: number | null;
  readonly wastedQty: number;
  readonly wastedValue: number | null;
  readonly writeOffs: number;
  readonly writeOffValue: number | null;
  readonly returns: number;
  readonly returnValue: number | null;
  readonly leftoverLines: number;
  readonly leftovers: readonly KitchenReportLeftover[];
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportItem {
  readonly itemId: string;
  readonly nameAr: string | null;
  readonly unitNameAr: string | null;
  readonly qty: number;
  readonly value: number | null;
  readonly lines: number;
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportLeftover {
  readonly lineId: string;
  readonly number: string;
  readonly itemId: string;
  readonly nameAr: string | null;
  readonly unitNameAr: string | null;
  readonly qty: number;
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportPurchases {
  readonly open: number;
  readonly drafts: number;
  readonly orders: readonly KitchenReportPurchaseOrder[];
  readonly receivedValue: number | null;
  readonly receivedOrders: number;
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportPurchaseOrder {
  readonly id: string;
  readonly number: string;
  readonly status: string;
  readonly statusAr: string;
  readonly daysOpen: number;
  readonly lineNumber: string | null;
  readonly remainingValue: number | null;
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportMeals {
  readonly delivered: number;
  readonly openDistributions: number;
  readonly wasted: number;
  readonly movedToWarehouse: number;
  readonly onHand: number;
  readonly expiring: number;
  readonly expiredNotWrittenOff: number;
  readonly batches: readonly KitchenReportBatch[];
}

/** Reports/KitchenReportsContracts.cs */
export interface KitchenReportBatch {
  readonly batchId: string;
  readonly number: string;
  readonly mealNameAr: string | null;
  readonly remaining: number;
  readonly useByUtc: string;
  readonly expired: boolean;
}

/** Reports/ReportContracts.cs */
export interface ProductionCostRow {
  readonly lineId: string;
  readonly number: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly status: string;
  readonly plannedDate: string;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly estCost: number | null;
  readonly estPerServing: number | null;
  readonly actualCost: number | null;
  readonly actualPerServing: number | null;
  readonly wasteCost: number | null;
  readonly extrasCost: number | null;
  readonly overheadExtras: number | null;
  readonly variance: number | null;
  readonly materialsCost: number | null;
  readonly otherCost: number | null;
}

/** Reports/ReportContracts.cs */
export interface MaterialsReconciliationRow {
  readonly lineId: string;
  readonly lineNumber: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly planned: number;
  readonly received: number;
  readonly fromShared: number;
  readonly returned: number;
  readonly netIssued: number;
  readonly consumed: number;
  readonly wasted: number;
  readonly released: number;
  readonly retained: number;
}

/** Reports/ReportContracts.cs */
export interface ProductionTimeRow {
  readonly lineId: string;
  readonly number: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly status: string;
  readonly plannedDate: string;
  readonly estReadyDate: string | null;
  readonly firstRunAtUtc: string | null;
  readonly lastRunAtUtc: string | null;
  readonly runCount: number;
  readonly hours: number;
  readonly producedServings: number;
  readonly servingsPerHour: number | null;
  readonly delayDays: number | null;
}

/** Reports/ReportContracts.cs */
export interface DistributionMealRow {
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly produced: number;
  readonly distributed: number;
  readonly wasted: number;
  readonly remaining: number;
}

/** Reports/ReportContracts.cs */
export interface DistributionModeRow {
  readonly mode: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly distributions: number;
  readonly dispatched: number;
  readonly delivered: number;
  readonly families: number;
}

/** Reports/ReportContracts.cs */
export interface DistributionSponsorRow {
  readonly sponsorSupplierId: string | null;
  readonly sponsorNameAr: string | null;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly produced: number;
  readonly distributed: number;
  readonly wasted: number;
}

/** Reports/ReportContracts.cs */
export interface DistributionReport {
  readonly byMeal: readonly DistributionMealRow[];
  readonly byMode: readonly DistributionModeRow[];
  readonly bySponsor: readonly DistributionSponsorRow[];
}

/** Reports/ReportContracts.cs */
export interface ExpiryBatchRow {
  readonly batchId: string;
  readonly number: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly productionLineId: string;
  readonly produced: number;
  readonly remaining: number;
  readonly useByUtc: string;
  readonly isExpired: boolean;
  readonly value: number | null;
}

/** Reports/ReportContracts.cs */
export interface ExpiryLossRow {
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly servings: number;
  readonly value: number | null;
}

/** Reports/ReportContracts.cs */
export interface ExpiryReport {
  readonly withinHours: number;
  readonly batches: readonly ExpiryBatchRow[];
  readonly losses: readonly ExpiryLossRow[];
}

/** Reports/ReportContracts.cs */
export interface CostPerServingRow {
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly lines: number;
  readonly servings: number;
  readonly min: number | null;
  readonly average: number | null;
  readonly max: number | null;
  readonly estimate: number | null;
  readonly variance: number | null;
}

/** Reports/ReportContracts.cs */
export interface TransferReportRow {
  readonly documentId: string;
  readonly number: string;
  readonly status: string;
  readonly lineId: string | null;
  readonly lineNumber: string | null;
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly sent: number;
  readonly received: number;
  readonly transitLoss: number;
  readonly transitLossValue: number | null;
  readonly shortfallReason: string | null;
  readonly receivedAtUtc: string | null;
}

/** Reports/ReportContracts.cs */
export interface ProductionPeriodProduction {
  readonly lines: number;
  readonly runs: number;
  readonly planned: number;
  readonly produced: number;
  readonly cost: number | null;
  readonly costPerServing: number | null;
  readonly wasteCost: number | null;
  readonly transitLossValue: number | null;
  readonly materialsCost: number | null;
  readonly otherCost: number | null;
}

/** Reports/ReportContracts.cs */
export interface ProductionPeriodMeals {
  readonly produced: number;
  readonly distributed: number;
  readonly wasted: number;
  readonly remaining: number;
  readonly expiredWaste: number;
}

/** Reports/ReportContracts.cs */
export interface ProductionPeriodMaterial {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly received: number;
  readonly fromShared: number;
  readonly returned: number;
  readonly netIssued: number;
  readonly consumed: number;
  readonly wasted: number;
  readonly released: number;
  readonly retained: number;
  readonly consumedValue: number | null;
}

/** Reports/ReportContracts.cs */
export interface ProductionPeriodSponsor {
  readonly supplierId: string;
  readonly supplierNameAr: string | null;
  readonly lines: number;
  readonly planned: number;
  readonly produced: number;
  readonly distributed: number;
  readonly cost: number | null;
}

/** Reports/ReportContracts.cs */
export interface ProductionPeriodReport {
  readonly from: string;
  readonly to: string;
  readonly fundId: string | null;
  readonly warehouseId: string | null;
  readonly production: ProductionPeriodProduction;
  readonly meals: ProductionPeriodMeals;
  readonly materials: readonly ProductionPeriodMaterial[];
  readonly sponsors: readonly ProductionPeriodSponsor[];
}

/** Reports/ReportContracts.cs */
export interface KitchenDashboardLineCount {
  readonly status: string;
  readonly count: number;
}

/** Reports/ReportContracts.cs */
export interface KitchenDashboard {
  readonly linesByStatus: readonly KitchenDashboardLineCount[];
  readonly producedToday: number;
  readonly producedLast30Days: number;
  readonly plannedLast30Days: number;
  readonly servingsOnHand: number;
  readonly batchesExpiringIn24h: number;
  readonly expiredServingsOnHand: number;
  readonly openMaterialRequests: number;
  readonly distributionsOpen: number;
  readonly costLast30Days: number | null;
  readonly costPerServingLast30Days: number | null;
  readonly plannedServingsToday: number;
  readonly distributedServingsToday: number;
}

/** Reports/ReportContracts.cs */
export interface SponsorKitchenLine {
  readonly lineId: string;
  readonly number: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly status: string;
  readonly plannedDate: string;
}

/** Reports/ReportContracts.cs */
export interface SponsorKitchenTotals {
  readonly lineCount: number;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly servingsDistributed: number;
}

/** Reports/ReportContracts.cs */
export interface SponsorKitchenSummary {
  readonly supplierId: string;
  readonly totals: SponsorKitchenTotals | null;
  readonly lines: readonly SponsorKitchenLine[] | null;
  readonly received: SponsorMealsReceived | null;
}

/** Reports/ReportContracts.cs */
export interface SponsorMealsReceived {
  readonly distributionCount: number;
  readonly servingsDelivered: number;
  readonly servingsOpen: number;
  readonly latest: readonly SponsorReceivedDistribution[];
}

/** Reports/ReportContracts.cs */
export interface SponsorReceivedDistribution {
  readonly id: string;
  readonly number: string;
  readonly status: string;
  readonly plannedDate: string;
  readonly actualDate: string | null;
  readonly servings: number;
}

/** Reports/RowReportContracts.cs */
export interface MealWasteReportRow {
  readonly wasteId: string;
  readonly number: string;
  readonly date: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly batchNumber: string;
  readonly lineNumber: string | null;
  readonly quantity: number;
  readonly reason: string;
  readonly value: number | null;
  readonly notes: string | null;
}

/** Reports/RowReportContracts.cs */
export interface WriteOffReportRow {
  readonly writeOffId: string;
  readonly number: string;
  readonly date: string;
  readonly lineNumber: string | null;
  readonly reason: string;
  readonly status: string;
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly qty: number;
  readonly value: number | null;
  readonly documentNumber: string | null;
}

/** Reports/RowReportContracts.cs */
export interface ReturnReportRow {
  readonly returnId: string;
  readonly number: string;
  readonly date: string;
  readonly lineNumber: string | null;
  readonly status: string;
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly qty: number;
  readonly value: number | null;
  readonly reason: string | null;
  readonly documentNumber: string | null;
}

/** Reports/RowReportContracts.cs */
export interface StoreStockReportRow {
  readonly storeNameAr: string | null;
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly qty: number;
  readonly rate: number | null;
  readonly value: number | null;
  readonly attributed: number;
  readonly shared: number;
}

/** Reports/RowReportContracts.cs */
export interface ExtraReportRow {
  readonly extraId: string;
  readonly number: string;
  readonly date: string;
  readonly lineNumber: string | null;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly kind: string;
  readonly quantity: number;
  readonly reason: string;
  readonly charge: string;
  readonly status: string;
  readonly estimatedValue: number | null;
}

