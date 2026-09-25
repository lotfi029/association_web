/**
 * M6. Wire shapes for `/api/kitchen-deliveries`, read verbatim from
 * `Kitchen.Contracts/Deliveries/KitchenDeliveryContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/KitchenDeliveryEndpoints.cs`. K6 — deliveries created by K5's
 * own `MaterialsIssuedToKitchen` event handler when Inventory confirms a kitchen issue (M5) — the
 * Kitchen side's own confirmation that raw materials physically arrived. No create here.
 */
export type KitchenDeliveryStatus = 'Pending' | 'Received';

export interface KitchenDeliveryLineDetail {
  readonly id: string;
  readonly productId: string;
  readonly sourceBatchId: string;
  readonly batchNumber: string | null;
  readonly expiryDate: string | null;
  readonly unitValue: number | null;
  readonly issuedQty: number;
  readonly receivedQty: number | null;
}

export interface KitchenDeliverySummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly warehouseId: string;
  readonly sourceIssueNumber: string;
  readonly requestId: string | null;
  readonly status: KitchenDeliveryStatus;
}

export interface KitchenDeliveryDetail extends KitchenDeliverySummary {
  readonly discrepancyReason: string | null;
  readonly handlerNote: string | null;
  readonly lines: readonly KitchenDeliveryLineDetail[];
}

export interface ReceiveKitchenDeliveryLineInput {
  readonly lineId: string;
  readonly receivedQty: number;
}

export interface ReceiveKitchenDeliveryRequest {
  readonly lines?: readonly ReceiveKitchenDeliveryLineInput[] | null;
  readonly discrepancyReason?: string | null;
}
