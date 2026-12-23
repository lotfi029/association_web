import { inject } from '@angular/core';
import { type Observable, catchError, forkJoin, map, of } from 'rxjs';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { FamilyLookupsApiService } from '@data/beneficiaries/family-lookups-api.service';
import type { NeedCategoryNode } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { SETTINGS_SECTIONS, type SettingsSource } from './settings-sections';

/** The section of «فترات الكفالة» (`ia.ts` page `bset`); its body is the sponsorship engine's own list. */
export const PERIODS_SECTION = 'periods';

/** Every name in the needs tree, parents included. */
export function treeNames(nodes: readonly NeedCategoryNode[]): readonly string[] {
  return nodes.flatMap((n) => [n.nameAr, ...treeNames(n.children)]);
}

/**
 * The values inside each settings list, so the page's search finds «أنواع المصروفات» by typing «إيجار». Reads only the
 * sections it is given (the ones the caller may open), with the same calls the sections make themselves; a list that
 * fails to load is simply not searched. Called in an injection context (the hub page's).
 */
export function settingsKeywords(sectionIds: readonly string[]): Observable<Readonly<Record<string, readonly string[]>>> {
  const caseApi = inject(CaseDataApiService);
  const familyApi = inject(FamilyLookupsApiService);
  const benApi = inject(BeneficiaryLookupsApiService);
  const needsApi = inject(NeedsApiService);
  const spnApi = inject(SpnApiService);
  const named = (rows: Observable<readonly { readonly nameAr: string }[]>) => rows.pipe(map((list) => list.map((r) => r.nameAr)));

  const read = (source: SettingsSource): Observable<readonly string[]> => {
    switch (source.kind) {
      case 'case':
        return named(caseApi.adminList(source.lookup));
      case 'family':
        return named(familyApi.list(source.lookup));
      case 'social':
        return named(benApi.socialStatuses(true));
      case 'caseType':
        return named(benApi.caseTypes(true));
      case 'priority':
        return named(benApi.priorities(true));
      case 'tree':
        return needsApi.tree().pipe(map(treeNames));
    }
  };

  const reads: Record<string, Observable<readonly string[]>> = {};
  for (const id of sectionIds) {
    const section = SETTINGS_SECTIONS.find((s) => s.id === id);
    const words = section ? read(section.source) : id === PERIODS_SECTION ? named(spnApi.durationTypes(true)) : null;
    if (words) reads[id] = words.pipe(catchError(() => of([] as readonly string[])));
  }
  return Object.keys(reads).length ? forkJoin(reads) : of({});
}
