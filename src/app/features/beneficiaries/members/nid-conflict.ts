import type { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { ExistingMemberRef } from '@data/beneficiaries/models/family-member.model';
import { normalizeNationalId } from '@util/national-id';
import { firstValueFrom } from 'rxjs';

/**
 * FAM-W1: 409 `FamilyMember.NationalIdTaken` names the registered member (`existingMember`) but not which of the typed
 * ids hit it. To place the sentence under the right field (and link its family) the screen asks the server's own
 * member search for each typed id until one returns that member — the same rule the server applied, never a client
 * re-check. Returns the index into `nationalIds` (−1 when none matched) and the other family's id.
 */
export async function locateNationalIdConflict(
  api: BeneficiariesApiService,
  nationalIds: readonly string[],
  existing: ExistingMemberRef,
): Promise<{ readonly index: number; readonly familyId: string | null }> {
  for (let index = 0; index < nationalIds.length; index++) {
    const id = normalizeNationalId(nationalIds[index]);
    if (!id) continue;
    try {
      const { items } = await firstValueFrom(api.page({ includeInactive: true, searchText: id, page: 0, pageSize: 10 }));
      const hit = items.find((f) => f.familyNumber === existing.familyNumber && f.matchedBeneficiary?.number === existing.beneficiaryNumber);
      if (hit) return { index, familyId: hit.id };
    } catch {
      // A failed lookup only loses the placement; the sentence is still shown.
    }
  }
  return { index: -1, familyId: null };
}
