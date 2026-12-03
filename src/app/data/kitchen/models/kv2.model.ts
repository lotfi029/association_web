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
}

/** Deletion/DeleteContracts.cs */
export interface DeletePreview {
  readonly entity: string;
  readonly id: string;
  readonly number: string | null;
  readonly token: string;
  readonly cascades: boolean;
  readonly withEffects: boolean;
  readonly closedSeason: boolean;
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
  readonly cascade: boolean;
  readonly token: string | null;
}

/** Deletion/DeleteContracts.cs */
export interface DeleteRequest {
  readonly reason: string;
  readonly cascade: boolean;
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
  readonly kitchenId: string;
  readonly seasonId: string | null;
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
  readonly kitchenId: string;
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
  readonly seasonId: string;
  readonly mealId: string;
  readonly lineId: string | null;
  readonly servings: number;
  readonly plannedDate: string | null;
}

/** Dev/KitchenDevContracts.cs */
export interface KitchenDevProductionResult {
  readonly requestId: string;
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

/** IKitchenDirectory.cs */
export interface KitchenRef {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

/** IKitchenSeasonReader.cs */
export interface SeasonRef {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly kitchenId: string;
  readonly status: string;
}

/** Kitchens/KitchenContracts.cs */
export interface KitchenSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly location: string | null;
  readonly isActive: boolean;
}

/** Kitchens/KitchenContracts.cs */
export interface ScopeItem {
  readonly id: string;
  readonly code: string | null;
  readonly nameAr: string;
  readonly isActive: boolean;
  readonly canOperate: boolean;
}

/** Kitchens/KitchenContracts.cs */
export interface MyKitchenScope {
  readonly hasAll: boolean;
  readonly canOperateAll: boolean;
  readonly kitchens: readonly ScopeItem[];
}

/** Kitchens/KitchenContracts.cs */
export interface CreateKitchenCommand {
  readonly nameAr: string;
  readonly location: string | null;
}

/** Kitchens/KitchenContracts.cs */
export interface UpdateKitchenCommand {
  readonly id: string;
  readonly nameAr: string;
  readonly location: string | null;
}

/** Kitchens/KitchenContracts.cs */
export interface SetKitchenActiveCommand {
  readonly id: string;
  readonly isActive: boolean;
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
export interface WarehouseLookupItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
  readonly kitchenId: string | null;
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
}

/** Masters/MasterContracts.cs */
export interface RecipeVersionDetail {
  readonly version: RecipeVersionSummary;
  readonly mealId: string;
  readonly mealNameAr: string;
  readonly ingredients: readonly RecipeIngredientItem[];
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

/** Masters/MasterContracts.cs */
export interface DestinationItem {
  readonly id: string;
  readonly type: string;
  readonly nameAr: string;
  readonly address: string | null;
  readonly contact: string | null;
  readonly isActive: boolean;
}

/** Masters/MasterContracts.cs */
export interface CreateDestinationCommand {
  readonly type: string;
  readonly nameAr: string;
  readonly address: string | null;
  readonly contact: string | null;
}

/** Masters/MasterContracts.cs */
export interface UpdateDestinationCommand {
  readonly id: string;
  readonly type: string;
  readonly nameAr: string;
  readonly address: string | null;
  readonly contact: string | null;
}

/** Masters/MasterContracts.cs */
export interface UpdateDestinationRequest {
  readonly type: string;
  readonly nameAr: string;
  readonly address: string | null;
  readonly contact: string | null;
}

/** Masters/MasterContracts.cs */
export interface SetDestinationActiveCommand {
  readonly id: string;
  readonly isActive: boolean;
}

/** Masters/MasterContracts.cs */
export interface KitchenStoreLink {
  readonly kitchenId: string;
  readonly storeWarehouseId: string | null;
  readonly storeCode: string | null;
  readonly storeNameAr: string | null;
  readonly storeIsActive: boolean | null;
  readonly requireReceiving: boolean | null;
}

/** MealsOut/MealOutContracts.cs */
export interface MealBatchSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly seasonId: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly lineId: string;
  readonly lineNumber: string | null;
  readonly requestId: string;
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
}

/** MealsOut/MealOutContracts.cs */
export interface NewMealDistributionLine {
  readonly mealId: string;
  readonly familyId: string | null;
  readonly quantity: number;
  readonly overrideBatchId: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface CreateMealDistributionCommand {
  readonly kitchenId: string;
  readonly seasonId: string | null;
  readonly mode: string;
  readonly method: string;
  readonly destinationId: string | null;
  readonly recipientNote: string | null;
  readonly plannedDate: string;
  readonly lines: readonly NewMealDistributionLine[];
}

/** MealsOut/MealOutContracts.cs */
export interface ApproveMealDistributionCommand {
  readonly id: string;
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
  readonly kitchenId: string;
  readonly seasonId: string;
  readonly mode: string;
  readonly method: string;
  readonly destinationId: string | null;
  readonly destinationNameAr: string | null;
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
  readonly mealBatchId: string;
  readonly quantity: number;
  readonly reason: string;
  readonly notes: string | null;
}

/** MealsOut/MealOutContracts.cs */
export interface MealWasteSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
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

/** Planning/PlanningContracts.cs */
export interface OperationalPlanFigures {
  readonly planned: number;
  readonly actual: number;
  readonly open: number;
  readonly missed: number;
  readonly overPlan: number;
  readonly executionPercent: number;
}

/** Planning/PlanningContracts.cs */
export interface MealPlanFigures {
  readonly target: number | null;
  readonly plannedTotal: number;
  readonly actual: number;
  readonly unplanned: number;
  readonly open: number;
  readonly missed: number;
  readonly committed: number;
  readonly remainingTarget: number | null;
  readonly remainingUnplanned: number | null;
  readonly overTarget: number;
  readonly achievementPercent: number | null;
  readonly targetBelowActual: boolean;
  readonly missedByReason: readonly MissedByReason[];
}

/** Planning/PlanningContracts.cs */
export interface MissedByReason {
  readonly reason: string;
  readonly missed: number;
}

/** Planning/PlanningContracts.cs */
export interface PlanLineItem {
  readonly lineId: string;
  readonly number: string;
  readonly requestId: string;
  readonly plannedDate: string;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly status: string;
  readonly operationalPlanId: string | null;
}

/** Planning/PlanningContracts.cs */
export interface OperationalPlanSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly seasonId: string;
  readonly mealPlanId: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly nameAr: string;
  readonly fromDate: string;
  readonly toDate: string;
  readonly description: string | null;
  readonly status: string;
  readonly endedOn: string | null;
  readonly missedReason: string | null;
  readonly missedReasonText: string | null;
  readonly cancelReason: string | null;
  readonly figures: OperationalPlanFigures;
  readonly lineCount: number;
}

/** Planning/PlanningContracts.cs */
export interface OperationalPlanDetail {
  readonly plan: OperationalPlanSummary;
  readonly lines: readonly PlanLineItem[];
}

/** Planning/PlanningContracts.cs */
export interface MealPlanSummary {
  readonly id: string;
  readonly kitchenId: string;
  readonly seasonId: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly target: number | null;
  readonly isAuto: boolean;
  readonly notes: string | null;
  readonly figures: MealPlanFigures;
}

/** Planning/PlanningContracts.cs */
export interface MealPlanRow {
  readonly mealPlan: MealPlanSummary;
  readonly plans: readonly OperationalPlanDetail[];
  readonly unplannedLines: readonly PlanLineItem[];
}

/** Planning/PlanningContracts.cs */
export interface SeasonPlanning {
  readonly seasonId: string;
  readonly seasonStatus: string;
  readonly totals: SeasonPlanTotals;
  readonly mealPlans: readonly MealPlanRow[];
}

/** Planning/PlanningContracts.cs */
export interface SeasonPlanTotals {
  readonly target: number | null;
  readonly plannedTotal: number;
  readonly actual: number;
  readonly unplanned: number;
  readonly open: number;
  readonly missed: number;
  readonly committed: number;
}

/** Planning/PlanningContracts.cs */
export interface PlanHistoryItem {
  readonly atUtc: string;
  readonly employeeId: string | null;
  readonly action: string;
  readonly fromStatus: string | null;
  readonly toStatus: string | null;
  readonly oldTarget: number | null;
  readonly newTarget: number | null;
  readonly note: string | null;
}

/** Planning/PlanningContracts.cs */
export interface CreateMealPlanCommand {
  readonly seasonId: string;
  readonly mealId: string;
  readonly target: number | null;
  readonly notes: string | null;
}

/** Planning/PlanningContracts.cs */
export interface SetMealPlanTargetCommand {
  readonly id: string;
  readonly target: number | null;
  readonly reason: string;
}

/** Planning/PlanningContracts.cs */
export interface SetMealPlanTargetRequest {
  readonly target: number | null;
  readonly reason: string;
}

/** Planning/PlanningContracts.cs */
export interface CreateOperationalPlanCommand {
  readonly seasonId: string;
  readonly mealId: string;
  readonly nameAr: string;
  readonly plannedQty: number;
  readonly fromDate: string;
  readonly toDate: string;
  readonly description: string | null;
}

/** Planning/PlanningContracts.cs */
export interface UpdateOperationalPlanCommand {
  readonly id: string;
  readonly nameAr: string;
  readonly plannedQty: number;
  readonly fromDate: string;
  readonly toDate: string;
  readonly description: string | null;
}

/** Planning/PlanningContracts.cs */
export interface UpdateOperationalPlanRequest {
  readonly nameAr: string;
  readonly plannedQty: number;
  readonly fromDate: string;
  readonly toDate: string;
  readonly description: string | null;
}

/** Planning/PlanningContracts.cs */
export interface ApproveOperationalPlanCommand {
  readonly id: string;
}

/** Planning/PlanningContracts.cs */
export interface CancelOperationalPlanCommand {
  readonly id: string;
  readonly reason: string;
}

/** Planning/PlanningContracts.cs */
export interface ReasonRequest {
  readonly reason: string;
}

/** Planning/PlanningContracts.cs */
export interface SetMissedReasonCommand {
  readonly id: string;
  readonly reason: string;
  readonly text: string | null;
}

/** Planning/PlanningContracts.cs */
export interface SetMissedReasonRequest {
  readonly reason: string;
  readonly text: string | null;
}

/** Planning/PlanningContracts.cs */
export interface ScheduleItem {
  readonly lineId: string;
  readonly number: string;
  readonly requestId: string;
  readonly requestNumber: string;
  readonly plannedDate: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly status: string;
  readonly operationalPlanId: string | null;
  readonly operationalPlanNumber: string | null;
}

/** Planning/PlanningContracts.cs */
export interface RunPlanEndCommand {
  readonly asOf: string;
}

/** Production/ProductionContracts.cs */
export interface NewProductionLine {
  readonly mealId: string;
  readonly servings: number;
  readonly plannedDate: string;
  readonly sponsorSupplierId: string | null;
  readonly recipeVersionId: string | null;
  readonly nameAr: string | null;
}

/** Production/ProductionContracts.cs */
export interface CreateProductionRequestCommand {
  readonly kitchenId: string;
  readonly seasonId: string | null;
  readonly sponsorSupplierId: string | null;
  readonly requestedOn: string | null;
  readonly periodFrom: string | null;
  readonly periodTo: string | null;
  readonly responsibleEmployeeId: string | null;
  readonly notes: string | null;
  readonly lines: readonly NewProductionLine[] | null;
  readonly nameAr: string | null;
  readonly supplierId: string | null;
}

/** Production/ProductionContracts.cs */
export interface UpdateProductionRequestCommand {
  readonly id: string;
  readonly sponsorSupplierId: string | null;
  readonly requestedOn: string;
  readonly periodFrom: string | null;
  readonly periodTo: string | null;
  readonly responsibleEmployeeId: string | null;
  readonly notes: string | null;
  readonly nameAr: string | null;
  readonly supplierId: string | null;
}

/** Production/ProductionContracts.cs */
export interface UpdateProductionRequestRequest {
  readonly sponsorSupplierId: string | null;
  readonly requestedOn: string;
  readonly periodFrom: string | null;
  readonly periodTo: string | null;
  readonly responsibleEmployeeId: string | null;
  readonly notes: string | null;
  readonly nameAr: string | null;
  readonly supplierId: string | null;
}

/** Production/ProductionContracts.cs */
export interface AddProductionLineCommand {
  readonly requestId: string;
  readonly line: NewProductionLine;
}

/** Production/ProductionContracts.cs */
export interface UpdateProductionLineCommand {
  readonly id: string;
  readonly servings: number;
  readonly plannedDate: string;
  readonly recipeVersionId: string | null;
}

/** Production/ProductionContracts.cs */
export interface UpdateProductionLineRequest {
  readonly servings: number;
  readonly plannedDate: string;
  readonly recipeVersionId: string | null;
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
export interface ApproveProductionRequestCommand {
  readonly id: string;
}

/** Production/ProductionContracts.cs */
export interface ProductionRequestSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
  readonly seasonId: string;
  readonly seasonNameAr: string | null;
  readonly sponsorSupplierId: string | null;
  readonly requestedOn: string;
  readonly periodFrom: string | null;
  readonly periodTo: string | null;
  readonly status: string;
  readonly lineCount: number;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly createdAtUtc: string;
  readonly nameAr: string;
  readonly supplierId: string | null;
}

/** Production/ProductionContracts.cs */
export interface ProductionLineSummary {
  readonly id: string;
  readonly number: string;
  readonly requestId: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly mealPlanId: string | null;
  readonly operationalPlanId: string | null;
  readonly operationalPlanNumber: string | null;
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
  readonly requestNameAr: string | null;
  readonly storedStatus: string | null;
  readonly isShort: boolean;
  readonly displayNameAr: string | null;
}

/** Production/ProductionContracts.cs */
export interface ProductionRequestDetail {
  readonly request: ProductionRequestSummary;
  readonly responsibleEmployeeId: string | null;
  readonly notes: string | null;
  readonly lines: readonly ProductionLineSummary[];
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
  readonly requestNumber: string;
  readonly kitchenId: string;
  readonly seasonId: string;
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
  readonly kitchenId: string | null;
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
export interface RequestLineMaterialsCommand {
  readonly lineId: string;
  readonly sourceWarehouseId: string | null;
  readonly purchase: boolean;
  readonly requestedDeliveryDate: string | null;
  readonly notes: string | null;
}

/** Production/ProductionContracts.cs */
export interface RequestLineMaterialsRequest {
  readonly sourceWarehouseId: string | null;
  readonly purchase: boolean;
  readonly requestedDeliveryDate: string | null;
  readonly notes: string | null;
}

/** Production/ProductionContracts.cs */
export interface RequestRequestMaterialsCommand {
  readonly requestId: string;
  readonly sourceWarehouseId: string | null;
  readonly purchase: boolean;
  readonly requestedDeliveryDate: string | null;
  readonly notes: string | null;
}

/** Production/ProductionContracts.cs */
export interface CreateRequestPurchaseOrderCommand {
  readonly requestId: string;
  readonly lineIds: readonly string[] | null;
  readonly supplierId: string | null;
  readonly purchaseOrderId: string | null;
}

/** Production/ProductionContracts.cs */
export interface CreateRequestPurchaseOrderRequest {
  readonly lineIds: readonly string[] | null;
  readonly supplierId: string | null;
  readonly purchaseOrderId: string | null;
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
}

/** Production/ProductionContracts.cs */
export interface MaterialRequestLineItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly transferQty: number;
  readonly receivedQty: number;
  readonly purchaseQty: number;
  readonly purchaseReceivedQty: number;
}

/** Production/ProductionContracts.cs */
export interface MaterialRequestSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly seasonId: string;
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
  readonly kitchenId: string;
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
  readonly kitchenId: string;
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
  readonly approvalRequired: boolean;
  readonly approvalLimit: number;
  readonly approvalPercent: number;
}

/** Production/ProductionContracts.cs */
export interface CreateProductionExtraCommand {
  readonly lineId: string;
  readonly itemId: string;
  readonly quantity: number;
  readonly kind: string;
  readonly reasonCategory: string;
  readonly reasonText: string;
  readonly charge: string;
}

/** Production/ProductionContracts.cs */
export interface ProductionExtraCreated {
  readonly id: string;
  readonly number: string;
  readonly status: string;
}

/** Production/ProductionContracts.cs */
export interface ApproveProductionExtraCommand {
  readonly id: string;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface RejectProductionExtraCommand {
  readonly id: string;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface CancelProductionExtraCommand {
  readonly id: string;
  readonly reason: string | null;
}

/** Production/ProductionContracts.cs */
export interface ExtraNoteRequest {
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface ProductionExtraSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly lineId: string;
  readonly lineNumber: string | null;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly kind: string;
  readonly quantity: number;
  readonly reasonCategory: string;
  readonly reasonText: string;
  readonly charge: string;
  readonly estimatedValue: number | null;
  readonly approvalRequired: boolean;
  readonly status: string;
  readonly requestedByEmployeeId: string;
  readonly requestedAtUtc: string;
  readonly decidedByEmployeeId: string | null;
  readonly decidedAtUtc: string | null;
  readonly decisionNote: string | null;
  readonly canApprove: boolean;
  readonly suggestRecipeUpdate: boolean;
  readonly cancellable: boolean;
}

/** Production/ProductionContracts.cs */
export interface ProductionExtraBadge {
  readonly pendingApproval: number;
  readonly pendingMine: number;
}

/** Production/ProductionContracts.cs */
export interface RequestMaterialWarehouse {
  readonly warehouseId: string;
  readonly warehouseNameAr: string;
  readonly available: number;
  readonly take: number;
}

/** Production/ProductionContracts.cs */
export interface RequestMaterialItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly needed: number;
  readonly covered: number;
  readonly fromStore: number;
  readonly inWarehouses: number;
  readonly fromWarehouses: number;
  readonly toBuy: number;
  readonly unitPrice: number | null;
  readonly priceSource: string;
  readonly value: number | null;
  readonly toBuyValue: number | null;
  readonly warehouses: readonly RequestMaterialWarehouse[];
  readonly available: number;
  readonly onOrder: number;
}

/** Production/ProductionContracts.cs */
export interface RequestMaterialLineItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly needed: number;
  readonly available: number;
  readonly onOrder: number;
  readonly toBuy: number;
}

/** Production/ProductionContracts.cs */
export interface RequestMaterialLine {
  readonly lineId: string;
  readonly number: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly displayNameAr: string | null;
  readonly status: string;
  readonly plannedServings: number;
  readonly items: readonly RequestMaterialLineItem[];
}

/** Production/ProductionContracts.cs */
export interface RequestMaterials {
  readonly requestId: string;
  readonly number: string;
  readonly storeWarehouseId: string | null;
  readonly hasDraftLines: boolean;
  readonly items: readonly RequestMaterialItem[];
  readonly totalValue: number | null;
  readonly toBuyValue: number | null;
  readonly lines: readonly RequestMaterialLine[] | null;
}

/** Production/ProductionContracts.cs */
export interface SetRequestPriceRequest {
  readonly price: number;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface OtherCostRequest {
  readonly lineId: string | null;
  readonly nameAr: string;
  readonly unitAmount: number;
  readonly quantity: number;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface SetRequestPriceCommand {
  readonly requestId: string;
  readonly itemId: string;
  readonly price: number;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface RemoveRequestPriceCommand {
  readonly requestId: string;
  readonly itemId: string;
}

/** Production/ProductionContracts.cs */
export interface CostSheetItem {
  readonly itemId: string;
  readonly itemNameAr: string | null;
  readonly qtyUsed: number;
  readonly unitPrice: number | null;
  readonly priceSource: string;
  readonly value: number | null;
  readonly stockValue: number | null;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface CostSheetMeal {
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly servings: number;
  readonly cost: number | null;
  readonly costPerServing: number | null;
  readonly materialsCost: number | null;
  readonly otherCost: number | null;
}

/** Production/ProductionContracts.cs */
export interface CostSheetOtherCost {
  readonly id: string;
  readonly nameAr: string;
  readonly lineId: string | null;
  readonly mealId: string | null;
  readonly total: number | null;
}

/** Production/ProductionContracts.cs */
export interface RequestCostSheet {
  readonly requestId: string;
  readonly number: string;
  readonly isFrozen: boolean;
  readonly frozenAtUtc: string | null;
  readonly items: readonly CostSheetItem[];
  readonly meals: readonly CostSheetMeal[];
  readonly totalCost: number | null;
  readonly totalServings: number;
  readonly costPerServing: number | null;
  readonly materialsCost: number | null;
  readonly otherCostsTotal: number | null;
  readonly otherCosts: readonly CostSheetOtherCost[] | null;
}

/** Production/ProductionContracts.cs */
export interface RequestOtherCost {
  readonly id: string;
  readonly lineId: string | null;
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
export interface AddRequestOtherCostCommand {
  readonly requestId: string;
  readonly lineId: string | null;
  readonly nameAr: string;
  readonly unitAmount: number;
  readonly quantity: number;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface UpdateRequestOtherCostCommand {
  readonly requestId: string;
  readonly costId: string;
  readonly lineId: string | null;
  readonly nameAr: string;
  readonly unitAmount: number;
  readonly quantity: number;
  readonly note: string | null;
}

/** Production/ProductionContracts.cs */
export interface RemoveRequestOtherCostCommand {
  readonly requestId: string;
  readonly costId: string;
  readonly reason: string | null;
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
export interface KitchenFundSummary {
  readonly configured: boolean;
  readonly fundId: string | null;
  readonly fundNameAr: string | null;
  readonly isActive: boolean;
  readonly accountCount: number;
  readonly balance: number;
  readonly pendingExpenses: number;
  readonly pendingCount: number;
  readonly needsReviewCount: number;
  readonly seasonId: string | null;
  readonly spentInSeason: number;
  readonly spentCount: number;
}

/** Production/ProductionContracts.cs */
export interface RequestTimelineEvent {
  readonly atUtc: string;
  readonly kind: string;
  readonly titleAr: string;
  readonly number: string | null;
  readonly documentId: string | null;
  readonly lineNumber: string | null;
  readonly amount: number | null;
  readonly note: string | null;
  readonly lineNameAr: string | null;
}

/** Production/ProductionContracts.cs */
export interface RequestTimeline {
  readonly requestId: string;
  readonly number: string;
  readonly events: readonly RequestTimelineEvent[];
  readonly nameAr: string;
}

/** Production/ProductionContracts.cs */
export interface ProductionLineName {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string | null;
  readonly requestId: string;
  readonly requestNameAr: string | null;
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
  readonly kitchenId: string;
  readonly lineId: string | null;
  readonly targetWarehouseId: string;
  readonly reason: string | null;
  readonly lines: readonly MaterialQtyInput[];
}

/** Production/RunContracts.cs */
export interface KitchenReturnSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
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
  readonly kitchenId: string;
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
  readonly kitchenId: string;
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
export interface StartProductionRequestCommand {
  readonly requestId: string;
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
}

/** Production/RunContracts.cs */
export interface ProductionLineCard {
  readonly line: ProductionLineSummary;
  readonly requestNumber: string;
  readonly operationalPlanNumber: string | null;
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
  readonly kitchenId: string | null;
  readonly date: string;
  readonly dashboard: KitchenDashboard;
  readonly kpis: KitchenHomeKpis;
  readonly daily: readonly KitchenHomeDay[];
  readonly season: KitchenHomeSeason | null;
  readonly mealCost: KitchenHomeMealCost | null;
  readonly fund: KitchenHomeFund | null;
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
  readonly seasonProduced: KitchenHomeKpi;
  readonly costPerServing: KitchenHomeKpi | null;
  readonly servingsOnHand: number;
  readonly batchesExpiringIn24h: number;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeDay {
  readonly date: string;
  readonly planned: number;
  readonly produced: number;
  readonly distributed: number;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeSeason {
  readonly seasonId: string;
  readonly nameAr: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly planned: number;
  readonly produced: number;
  readonly progressPercent: number | null;
  readonly daysElapsed: number;
  readonly daysTotal: number;
  readonly timePercent: number | null;
  readonly pledged: number | null;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeMealCost {
  readonly weeks: readonly KitchenHomeCostWeek[];
  readonly target: number | null;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeCostWeek {
  readonly from: string;
  readonly to: string;
  readonly servings: number;
  readonly costPerServing: number | null;
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeFund {
  readonly fundId: string;
  readonly nameAr: string;
  readonly balance: number;
  readonly pending: number;
  readonly pendingCount: number;
  readonly averageDailySpend: number;
  readonly daysOfCover: number | null;
  readonly warnDays: number;
  readonly low: boolean;
  readonly spendFrom: string;
  readonly spend: readonly KitchenHomeSpendPart[];
}

/** Reports/HomeContracts.cs */
export interface KitchenHomeSpendPart {
  readonly kind: string;
  readonly labelAr: string;
  readonly amount: number;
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
  readonly kitchenId: string;
  readonly entityId: string | null;
  readonly entityNumber: string | null;
  readonly actions: readonly string[];
}

/** Reports/ReportContracts.cs */
export interface MissedReportRow {
  readonly planId: string;
  readonly planNumber: string;
  readonly planNameAr: string;
  readonly seasonId: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly fromDate: string;
  readonly toDate: string;
  readonly endedOn: string | null;
  readonly planned: number;
  readonly actual: number;
  readonly missed: number;
  readonly reason: string;
  readonly reasonText: string | null;
}

/** Reports/ReportContracts.cs */
export interface PlanningHistoryRow {
  readonly kind: string;
  readonly refId: string;
  readonly number: string | null;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly atUtc: string;
  readonly employeeId: string | null;
  readonly action: string;
  readonly fromStatus: string | null;
  readonly toStatus: string | null;
  readonly oldTarget: number | null;
  readonly newTarget: number | null;
  readonly note: string | null;
}

/** Reports/ReportContracts.cs */
export interface ProductionCostRow {
  readonly lineId: string;
  readonly number: string;
  readonly seasonId: string;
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
  readonly seasonId: string;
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
export interface DistributionDestinationRow {
  readonly mode: string;
  readonly destinationId: string | null;
  readonly destinationNameAr: string | null;
  readonly destinationType: string | null;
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
  readonly byDestination: readonly DistributionDestinationRow[];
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
export interface RequestReportLine {
  readonly lineId: string;
  readonly number: string;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly status: string;
  readonly plannedDate: string;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly overUnder: number;
  readonly firstRunAtUtc: string | null;
  readonly lastRunAtUtc: string | null;
  readonly actualPerServing: number | null;
  readonly wasteCost: number | null;
}

/** Reports/ReportContracts.cs */
export interface RequestReportRow {
  readonly requestId: string;
  readonly number: string;
  readonly seasonId: string;
  readonly requestedOn: string;
  readonly status: string;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly overUnder: number;
  readonly actualCost: number | null;
  readonly actualPerServing: number | null;
  readonly wasteCost: number | null;
  readonly lines: readonly RequestReportLine[];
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
export interface SeasonReportProduction {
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
export interface SeasonReportMeals {
  readonly produced: number;
  readonly distributed: number;
  readonly wasted: number;
  readonly remaining: number;
  readonly expiredWaste: number;
}

/** Reports/ReportContracts.cs */
export interface SeasonReportMaterial {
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
export interface SeasonReport {
  readonly seasonId: string;
  readonly seasonCode: string;
  readonly seasonNameAr: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
  readonly status: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly closedAtUtc: string | null;
  readonly carryOverToSeasonId: string | null;
  readonly planning: SeasonPlanTotals;
  readonly mealPlans: readonly MealPlanSummary[];
  readonly missedByReason: readonly MissedByReason[];
  readonly production: SeasonReportProduction;
  readonly meals: SeasonReportMeals;
  readonly materials: readonly SeasonReportMaterial[];
  readonly sponsors: readonly SeasonSponsorItem[];
  readonly frozen: boolean;
  readonly frozenAtUtc: string | null;
  readonly stale: boolean;
}

/** Reports/ReportContracts.cs */
export interface KitchenDashboardLineCount {
  readonly status: string;
  readonly count: number;
}

/** Reports/ReportContracts.cs */
export interface KitchenDashboard {
  readonly kitchenId: string | null;
  readonly activeSeasons: number;
  readonly linesByStatus: readonly KitchenDashboardLineCount[];
  readonly producedToday: number;
  readonly producedThisSeason: number;
  readonly plannedThisSeason: number;
  readonly missedThisSeason: number;
  readonly servingsOnHand: number;
  readonly batchesExpiringIn24h: number;
  readonly expiredServingsOnHand: number;
  readonly openMaterialRequests: number;
  readonly transfersToReceive: number;
  readonly distributionsOpen: number;
  readonly pendingExtras: number;
  readonly plansEndingIn3Days: number;
  readonly costThisSeason: number | null;
  readonly costPerServingThisSeason: number | null;
  readonly plannedServingsToday: number;
  readonly distributedServingsToday: number;
}

/** Reports/ReportContracts.cs */
export interface SponsorKitchenLine {
  readonly lineId: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
  readonly mealId: string;
  readonly mealNameAr: string | null;
  readonly plannedServings: number;
  readonly producedServings: number;
  readonly status: string;
  readonly plannedDate: string;
}

/** Reports/ReportContracts.cs */
export interface SponsorKitchenSeason {
  readonly sponsorId: string;
  readonly seasonId: string;
  readonly seasonCode: string;
  readonly seasonNameAr: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
  readonly seasonStatus: string;
  readonly role: string;
  readonly contributionAr: string | null;
  readonly pledgedAmount: number | null;
  readonly isActive: boolean;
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
  readonly seasons: readonly SponsorKitchenSeason[] | null;
}

/** Reports/RowReportContracts.cs */
export interface MealWasteReportRow {
  readonly wasteId: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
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
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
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
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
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
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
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
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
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

/** Seasons/SeasonContracts.cs */
export interface SeasonSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
  readonly startDate: string;
  readonly endDate: string;
  readonly status: string;
  readonly closedAtUtc: string | null;
}

/** Seasons/SeasonContracts.cs */
export interface SeasonDetail {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
  readonly startDate: string;
  readonly endDate: string;
  readonly status: string;
  readonly closedAtUtc: string | null;
  readonly closedByEmployeeId: string | null;
  readonly closeNotes: string | null;
  readonly kitchenIsActive: boolean;
  readonly description: string | null;
  readonly carryOverToSeasonId: string | null;
  readonly cancelReason: string | null;
}

/** Seasons/SeasonContracts.cs */
export interface CreateSeasonCommand {
  readonly kitchenId: string;
  readonly nameAr: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly description: string | null;
}

/** Seasons/SeasonContracts.cs */
export interface UpdateSeasonCommand {
  readonly id: string;
  readonly nameAr: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly description: string | null;
}

/** Seasons/SeasonContracts.cs */
export interface CancelSeasonCommand {
  readonly id: string;
  readonly reason: string;
}

/** Seasons/SeasonContracts.cs */
export interface CancelSeasonRequest {
  readonly reason: string;
}

/** Seasons/SeasonContracts.cs */
export interface ActivateSeasonCommand {
  readonly id: string;
}

/** Seasons/SeasonContracts.cs */
export interface CloseSeasonCommand {
  readonly id: string;
  readonly notes: string | null;
  readonly carryOverToSeasonId: string | null;
}

/** Seasons/SeasonContracts.cs */
export interface SeasonCloseBlocker {
  readonly kind: string;
  readonly action: string;
  readonly documentId: string | null;
  readonly number: string | null;
  readonly status: string | null;
  readonly productId: string | null;
  readonly productNameAr: string | null;
  readonly warehouseId: string | null;
  readonly quantity: number | null;
}

/** Seasons/SeasonContracts.cs */
export interface SeasonCloseCheck {
  readonly seasonId: string;
  readonly canClose: boolean;
  readonly blockers: readonly SeasonCloseBlocker[];
}

/** Seasons/SeasonContracts.cs */
export interface SeasonSponsorItem {
  readonly id: string;
  readonly seasonId: string;
  readonly supplierId: string;
  readonly supplierNameAr: string | null;
  readonly role: string;
  readonly contributionAr: string | null;
  readonly pledgedAmount: number | null;
  readonly notes: string | null;
  readonly isActive: boolean;
}

/** Seasons/SeasonContracts.cs */
export interface AddSeasonSponsorCommand {
  readonly seasonId: string;
  readonly supplierId: string;
  readonly role: string;
  readonly contributionAr: string | null;
  readonly pledgedAmount: number | null;
  readonly notes: string | null;
}

/** Seasons/SeasonContracts.cs */
export interface UpdateSeasonSponsorCommand {
  readonly id: string;
  readonly contributionAr: string | null;
  readonly pledgedAmount: number | null;
  readonly notes: string | null;
}

/** Seasons/SeasonContracts.cs */
export interface SetSeasonSponsorActiveCommand {
  readonly id: string;
  readonly isActive: boolean;
}

