import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { FamilyEvent } from '@data/beneficiaries/models/family-restructure.model';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { eventSummary } from './event-summary';
import { FamilyAuditTrail } from './family-audit-trail';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';

/** «أسر مدمجة» shows up to this many; more reads «و N أخرى» (a merge target rarely has more). */
export const MERGED_SHOWN = 50;

/**
 * FAM-W2 (plan §4.6) «سجل الأسرة»: every structural change, newest first (`GET /events`, `View`) — the API's kind and
 * reason words, the reason text, who and when, and a short summary built ONLY from the payload keys `event-summary.ts`
 * knows (never raw). The other family of a move / split / merge is a link only when the caller may open a family (V3).
 * Below, «أسر مدمجة في هذه الأسرة» (`?mergedIntoId=&includeInactive=true`).
 */
@Component({
  selector: 'app-family-history',
  imports: [AmsDate, AmsEmpty, AmsLoadError, AmsLoading, AmsSegmented, FamilyAuditTrail, RouterLink],
  templateUrl: './family-history.html',
  styleUrls: ['../family-shared.scss', './family-history.scss'],
})
export class FamilyHistory {
  private readonly permissions = inject(PermissionService);
  private readonly familiesApi = inject(BeneficiariesApiService);
  readonly familyId = input.required<string>();

  protected readonly events = safeHttpResource<readonly FamilyEvent[]>(
    () => `/api/families/${this.familyId()}/events`,
  );
  /** LR W4: «الكل» · «التكوين» · «الإعارة» (the event's `category`). */
  protected readonly category = signal('all');
  protected readonly categories: readonly SegmentOption[] = [
    { value: 'all', label: 'الكل' },
    { value: 'structure', label: 'التكوين' },
    { value: 'lending', label: 'الإعارة' },
  ];
  protected readonly hasLending = computed(() => (this.events.value() ?? []).some((e) => e.category === 'lending'));
  protected readonly rows = computed(() =>
    (this.events.value() ?? [])
      .filter((e) => this.category() === 'all' || (e.category ?? 'structure') === this.category())
      .map((e) => ({ event: e, lines: eventSummary(e) })),
  );
  protected readonly canOpenFamily = computed(() =>
    canOpen('/beneficiaries', (p) => this.permissions.has(p)),
  );

  protected readonly merged = safeRxResource({
    params: () => this.familyId(),
    stream: ({ params }) =>
      this.familiesApi.page({
        mergedIntoId: params,
        includeInactive: true,
        page: 0,
        pageSize: MERGED_SHOWN,
      }),
  });
}
