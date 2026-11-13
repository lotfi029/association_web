import { computed, inject } from '@angular/core';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { FamilyLookupsApiService } from '@data/beneficiaries/family-lookups-api.service';
import type { FamilyInfoLookupRows } from './family-info-model';
import { safeRxResource } from '@util/safe-resource';

/**
 * FAM-W3a (E1): the four pickers of the family-level fields (`Inventory.Beneficiaries.View`, inactive rows included and
 * flagged) — one reader for `FamilyInfoForm` and the split's «بيانات الأسرة الجديدة» step, so both judge "active" from
 * the same rows. Call in an injection context.
 */
export function useFamilyInfoLookups() {
  const lookupsApi = inject(BeneficiaryLookupsApiService);
  const familyLookups = inject(FamilyLookupsApiService);
  const socialStatuses = safeRxResource({ stream: () => lookupsApi.socialStatusLookups(true) });
  const caseTypes = safeRxResource({ stream: () => lookupsApi.caseTypeLookups(true) });
  const priorities = safeRxResource({ stream: () => lookupsApi.priorityLookups(true) });
  const incomes = safeRxResource({ stream: () => familyLookups.picker('income', true) });
  const ready = computed(() => socialStatuses.hasValue() && caseTypes.hasValue() && priorities.hasValue() && incomes.hasValue());
  /** The rows `dropInactive` reads — null until every picker is in. */
  const rows = computed<FamilyInfoLookupRows | null>(() =>
    ready() ? { caseTypes: caseTypes.value() ?? [], priorities: priorities.value() ?? [], incomes: incomes.value() ?? [] } : null,
  );
  return { socialStatuses, caseTypes, priorities, incomes, ready, rows };
}
