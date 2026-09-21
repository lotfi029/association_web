/** `JobTitleSummary`/`ContractTypeSummary` (`Hr.Contracts/Lookups/LookupContracts.cs:5,7`) — the
 * one place in this API that uses `int` ids, not `Guid`, hence `id: number` below and the
 * `{id:int}` route constraint on every by-id route. Both resources share this exact shape. */
export interface LookupItem {
  readonly id: number;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly isActive: boolean;
}

/** `/api/job-titles` and `/api/contract-types` are structurally identical CRUD surfaces —
 * `LookupApiService`/`LookupPanel` are parameterised over this rather than duplicated. */
export type LookupResource = 'job-titles' | 'contract-types';

export interface CreateLookupBody {
  readonly nameAr: string;
  readonly nameEn: string | null;
}

/** `UpdateJobTitleCommand`/`UpdateContractTypeCommand` both carry `IsActive` — there is no
 * separate activate/deactivate route; every save, including a pure status flip, is a full
 * `PUT` resending `nameAr`/`nameEn` alongside it. */
export interface UpdateLookupBody {
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly isActive: boolean;
}
