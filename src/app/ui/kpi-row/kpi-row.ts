import { Component, input } from '@angular/core';

/** One KPI: `tone` colours the value (warn / danger / accent); `link` optional. */
export interface KpiItem {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly detail?: string | null;
  readonly tone?: 'warn' | 'danger' | 'accent' | null;
}

/**
 * RD2 (redesign v2, v1 U5/D12): a row of KPI cards - a grid down to tablet, a horizontal snap-scroll strip below
 * `bp-phone` (an allowed scroller, so the page itself never scrolls sideways).
 */
@Component({
  selector: 'ams-kpi-row',
  template: `
    <!-- J sweep (axe scrollable-region-focusable): the row scrolls on a phone, so it takes focus. -->
    <div class="ams-kpis" role="list" tabindex="0" [attr.aria-label]="label()">
      @for (k of items(); track k.key) {
        <div class="ams-kpi" role="listitem" [class]="k.tone ? 'ams-kpi ams-kpi--' + k.tone : 'ams-kpi'" [attr.data-kpi]="k.key">
          <span class="ams-kpi__value" dir="auto" [style.--letters]="k.value.length">{{ k.value }}</span>
          <span class="ams-kpi__label">{{ k.label }}</span>
          @if (k.detail) {
            <small class="ams-kpi__detail">{{ k.detail }}</small>
          }
        </div>
      }
    </div>
  `,
  styleUrl: './kpi-row.scss',
})
export class AmsKpiRow {
  readonly items = input.required<readonly KpiItem[]>();
  readonly label = input('مؤشرات');
}
