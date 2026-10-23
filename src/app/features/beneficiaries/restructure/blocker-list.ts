import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import type { RestructureBlocker } from '@data/beneficiaries/models/family-restructure.model';
import { blockerPage } from './blocker-routes';

/**
 * FAM-W2: what stops a merge (`GET /restructure-blockers`, or the 409's `blockers[]`) — each row the API's own module and
 * kind words with its count, linked to the page that resolves it only when the caller may open that page (V3).
 */
@Component({
  selector: 'app-blocker-list',
  imports: [RouterLink],
  template: `
    <ul class="blockers" data-testid="merge-blockers">
      @for (b of rows(); track b.code) {
        <li [attr.data-code]="b.code">
          <b>{{ b.moduleAr }}</b> — {{ b.kindAr }}: {{ b.count }}
          @if (b.link; as l) {
            <a class="chip-link" [routerLink]="l.path" [queryParams]="{ tab: l.tab }">فتح</a>
          }
        </li>
      }
    </ul>
  `,
  styleUrl: '../family-shared.scss',
})
export class BlockerList {
  private readonly permissions = inject(PermissionService);
  readonly blockers = input.required<readonly RestructureBlocker[]>();

  protected readonly rows = computed(() =>
    this.blockers().map((b) => {
      const page = blockerPage(b.code);
      const link =
        page && canOpen(page.path, (p) => this.permissions.has(p), page.tab) ? page : null;
      return { ...b, link };
    }),
  );
}
