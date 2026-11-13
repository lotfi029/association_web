import { computed, inject, type Signal } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { FamilyLookupsApiService } from '@data/beneficiaries/family-lookups-api.service';
import { of } from 'rxjs';
import type { MemberLookups } from './member-form/member-form';
import { safeRxResource } from '@util/safe-resource';

/**
 * FAM-W1: the member form's pickers (education, work, health — `Inventory.Beneficiaries.View`), inactive rows
 * included so a value a member already holds still shows. The health list is read only with
 * `Inventory.Beneficiaries.Members.Health` — never requested without it. Call from an injection context.
 */
export function useMemberLookups(): { readonly lookups: Signal<MemberLookups>; readonly canHealth: Signal<boolean> } {
  const api = inject(FamilyLookupsApiService);
  const benLookups = inject(BeneficiaryLookupsApiService);
  const permissions = inject(PermissionService);
  const canHealth = computed(() => permissions.has(BeneficiariesPermissions.Members.Health));
  const education = safeRxResource({ stream: () => api.picker('education', true) });
  const work = safeRxResource({ stream: () => api.picker('work', true) });
  // FC A1 (S1): the social status is personal - the person form picks it.
  const social = safeRxResource({ stream: () => benLookups.socialStatusLookups(true) });
  const health = safeRxResource({ params: () => canHealth(), stream: ({ params }) => (params ? api.picker('health', true) : of([])) });
  const lookups = computed<MemberLookups>(() => ({
    education: education.value() ?? [],
    work: work.value() ?? [],
    social: social.value() ?? [],
    health: canHealth() ? (health.value() ?? []) : [],
  }));
  return { lookups, canHealth };
}
