/**
 * M6. Wire shapes for `/api/kitchens`, read verbatim from `Kitchen.Contracts/Kitchens/KitchenContracts.cs`
 * and `Kitchen.Infrastructure/Endpoints/KitchenEndpoints.cs`. Kitchen CRUD (KST: no staff - every
 * holder of a kitchen permission works in every kitchen).
 */
export interface KitchenSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly location: string | null;
  readonly isActive: boolean;
}

export interface CreateKitchenCommand {
  readonly nameAr: string;
  readonly location?: string | null;
}

export type UpdateKitchenRequest = CreateKitchenCommand;
