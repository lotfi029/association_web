import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { safeRxResource } from '@util/safe-resource';
import { KitchenLineWindow } from '../lines/line-window';

/**
 * KLF (H3): the closed lines that still hold materials, until someone returns them. The host shows it with
 * `Kitchen.Production.View` (the read's gate); returning needs `Kitchen.Production.Produce`.
 * It sits in the settings only until «المخزن» lists the leftovers (association_docs#52); then it is removed from here.
 */
@Component({
  selector: 'app-kitchen-closed-line-leftovers',
  imports: [AmsButton, AmsCard, AmsLoadError, AmsLoading, KitchenLineWindow, RouterLink],
  template: `
    <ams-card heading="مواد متبقية على بنود مغلقة" subheading="تبقى هذه المواد محجوزة لبندها حتى تُرجعها للمخزن." data-testid="kw-leftovers">
      @if (lines.value(); as rows) {
        <ul>
          @for (l of rows; track l.lineId) {
            <li>
              <div class="line">
                <a [routerLink]="['/kitchen/lines', l.lineId]">{{ l.nameAr ?? l.number }}</a>
                <span><bdi dir="ltr">{{ l.number }}</bdi> · {{ l.warehouseNameAr ?? '—' }}</span>
                <span>
                  @for (i of l.items; track i.itemId; let last = $last) {
                    {{ i.itemNameAr }} <bdi dir="ltr">{{ number(i.qty) }}</bdi> {{ i.stockUomNameAr ?? '' }}@if (!last) {، }
                  }
                </span>
              </div>
              @if (canReturn()) {
                <ams-button variant="secondary" size="sm" data-testid="kw-return" (click)="returning.set(l.lineId)">إرجاع للمخزن</ams-button>
              }
            </li>
          } @empty {
            <li>لا مواد متبقية على بنود مغلقة.</li>
          }
        </ul>
      } @else if (lines.error()) {
        <ams-load-error [compact]="true" message="تعذّر تحميل المواد المتبقية." (retried)="lines.reload()" />
      } @else {
        <ams-loading [compact]="true" />
      }
    </ams-card>

    <app-kitchen-line-window [lineId]="returning()" (closed)="closeReturn()" />
  `,
  styles: `
    :host { display: block; }
    ul { margin: 0; padding: 0; list-style: none; }
    li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s2) var(--s3); padding: var(--s3) 0; }
    li + li { border-top: 1px solid var(--border); }
    .line { display: grid; flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
    .line a { font-weight: 700; }
    .line span { color: var(--text-2); font-size: var(--fs-sm); }
  `,
})
export class ClosedLineLeftovers {
  private readonly api = inject(KitchenProductionApiService);
  private readonly permissions = inject(PermissionService);

  protected readonly number = number;
  protected readonly canReturn = computed(() => this.permissions.has(KitchenPermissions.Production.Produce));
  protected readonly lines = safeRxResource({ stream: () => this.api.lineLeftovers() });

  /** The line open in its window: «الآن» of a closed line returns what is left. */
  protected readonly returning = signal<string | null>(null);

  reload(): void {
    this.lines.reload();
  }

  protected closeReturn(): void {
    this.returning.set(null);
    this.reload();
  }
}
