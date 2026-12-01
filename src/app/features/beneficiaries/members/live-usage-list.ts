import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import type { LiveMemberUsage } from '@data/beneficiaries/models/family-member.model';
import { SpnApiService } from '@data/sponsors/spn-api.service';

/**
 * FAM-W1/W2: the `liveUsages` of a 409 `FamilyMember.HasLiveSponsorship` (a member's death/leaving, or an old head's in a
 * head change). Each sponsorship number is a link to its sponsorship ONLY for a holder of
 * `Beneficiaries.Sponsorships.View` (SPN) — the ids come from the family's own sponsorship read, made only then. Otherwise the numbers are plain text. The server's sentence (with its hint) is shown by the host.
 */
@Component({
  selector: 'app-live-usage-list',
  imports: [RouterLink],
  template: `
    @for (u of usages(); track u.kindAr) {
      <p data-testid="live-usage">
        {{ u.moduleAr }} — {{ u.kindAr }}:
        @for (n of u.numbers; track n) {
          @if (links().get(n); as id) {
            <a
              class="chip-link"
              [routerLink]="['/sponsorships']"
              [queryParams]="{ tab: 'sponsorships', open: id }"
              dir="ltr"
              >{{ n }}</a
            >
          } @else {
            <span class="chip-text" dir="ltr">{{ n }}</span>
          }
        }
      </p>
    }
  `,
  styleUrl: '../family-shared.scss',
})
export class LiveUsageList {
  private readonly permissions = inject(PermissionService);
  private readonly spn = inject(SpnApiService);

  readonly usages = input.required<readonly LiveMemberUsage[]>();
  readonly familyId = input.required<string>();

  protected readonly links = signal<ReadonlyMap<string, string>>(new Map());
  private readonly canLink = computed(
    () =>
      this.permissions.has(BeneficiariesPermissions.Sponsorships.View) &&
      canOpen('/sponsorships', (p) => this.permissions.has(p), 'sponsorships'),
  );

  constructor() {
    effect(() => {
      const usages = this.usages();
      const familyId = this.familyId();
      this.links.set(new Map());
      if (!usages.length || !this.canLink()) return;
      void this.resolve(familyId, new Set(usages.flatMap((u) => u.numbers)));
    });
  }

  private async resolve(familyId: string, wanted: ReadonlySet<string>): Promise<void> {
    try {
      const page = await firstValueFrom(this.spn.sponsorships({ familyId }));
      this.links.set(new Map(page.items.filter((s) => wanted.has(s.number)).map((s) => [s.number, s.id])));
    } catch {
      // Unresolved numbers stay plain text.
    }
  }
}
