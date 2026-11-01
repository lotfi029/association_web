import { HttpErrorResponse } from '@angular/common/http';
import type { BeneficiaryUsage } from '@data/beneficiaries/models/beneficiary.model';
import type { ExistingMemberRef, LiveMemberUsage } from '@data/beneficiaries/models/family-member.model';
import type { RestructureBlocker } from '@data/beneficiaries/models/family-restructure.model';

/**
 * FAM-W. The extensions the family error codes carry (the API merges `Error.Extensions` into the ProblemDetails, BS-A4
 * shape). The sentence itself is always the server's Arabic `detail`; these helpers only read the structured values the
 * screens place (a link, a list) — never parse the text.
 */
function body(error: unknown): Record<string, unknown> | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const b = error.error as Record<string, unknown> | null;
  return b && typeof b === 'object' ? b : null;
}

/** The error code (`title`), or null. */
export function familyErrorCode(error: unknown): string | null {
  const title = body(error)?.['title'];
  return typeof title === 'string' ? title : null;
}

/** 409 `FamilyMember.NationalIdTaken`'s `existingMember`. */
export function existingMember(error: unknown): ExistingMemberRef | null {
  const b = body(error);
  if (b?.['title'] !== 'FamilyMember.NationalIdTaken') return null;
  const m = b['existingMember'] as Record<string, unknown> | undefined;
  if (!m || typeof m !== 'object') return null;
  const s = (k: string) => (typeof m[k] === 'string' ? (m[k] as string) : '');
  return {
    beneficiaryNumber: s('beneficiaryNumber'),
    memberName: s('memberName'),
    relationAr: s('relationAr'),
    familyNumber: s('familyNumber'),
    familyName: s('familyName'),
    headName: s('headName'),
  };
}

/** 409 `FamilyMember.HasLiveSponsorship`'s `liveUsages` (each kind with its `SPN_` numbers). */
export function liveUsages(error: unknown): readonly LiveMemberUsage[] {
  const b = body(error);
  if (b?.['title'] !== 'FamilyMember.HasLiveSponsorship' || !Array.isArray(b['liveUsages'])) return [];
  return (b['liveUsages'] as unknown[])
    .filter((u): u is Record<string, unknown> => !!u && typeof u === 'object')
    .map((u) => ({
      moduleAr: String(u['moduleAr'] ?? ''),
      kindAr: String(u['kindAr'] ?? ''),
      count: Number(u['count']) || 0,
      numbers: Array.isArray(u['numbers']) ? (u['numbers'] as unknown[]).map(String) : [],
    }));
}

/** 409 `FamilyMember.InUse`'s `usages` (the `Beneficiary.InUse` shape). */
export function memberUsages(error: unknown): readonly BeneficiaryUsage[] {
  const b = body(error);
  if (b?.['title'] !== 'FamilyMember.InUse' || !Array.isArray(b['usages'])) return [];
  return (b['usages'] as unknown[])
    .filter((u): u is Record<string, unknown> => !!u && typeof u === 'object')
    .map((u) => ({ moduleAr: String(u['moduleAr'] ?? ''), kindAr: String(u['kindAr'] ?? ''), count: Number(u['count']) || 0, cancelled: Number(u['cancelled']) || 0 }))
    .filter((u) => u.count > 0);
}

/** 409 `Family.MergeOpenLoan` / `Family.MergePendingDocuments`' `blockers[]` (a race after the blocker check). */
export function restructureBlockers(error: unknown): readonly RestructureBlocker[] {
  const b = body(error);
  if (!Array.isArray(b?.['blockers'])) return [];
  return (b['blockers'] as unknown[])
    .filter((u): u is Record<string, unknown> => !!u && typeof u === 'object')
    .map((u) => ({ code: String(u['code'] ?? ''), moduleAr: String(u['moduleAr'] ?? ''), kindAr: String(u['kindAr'] ?? ''), count: Number(u['count']) || 0 }))
    .filter((u) => u.count > 0);
}

/** A 400's validation messages (FluentValidation's Arabic `.WithMessage` texts), flattened, or []. */
export function validationMessages(error: unknown): readonly string[] {
  const errors = body(error)?.['errors'];
  if (!errors || typeof errors !== 'object') return [];
  return Object.values(errors as Record<string, unknown>).flatMap((v) => (Array.isArray(v) ? v.map(String) : []));
}
