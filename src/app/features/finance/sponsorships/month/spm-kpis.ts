import { Component, input } from '@angular/core';

/** One SPM KPI tile: `tone` colours the tile (`danger` / `warn`) or its value (`ok` / `accent`). */
export interface SpmKpi {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly unit?: string | null;
  readonly detail?: string | null;
  readonly tone?: 'ok' | 'danger' | 'warn' | 'accent' | null;
}

/**
 * SPM (UI spec §1-§2): the dashboard's and the details' KPI grid - 5 columns on desktop, 3 at tablet, 2 below; on a
 * phone 2 columns with an odd last tile spanning both (never a sideways strip: every figure stays readable at once).
 */
@Component({
  selector: 'app-spm-kpis',
  template: `
    <div class="spm-kpis" role="list" [attr.aria-label]="label()">
      @for (k of items(); track k.key) {
        <div class="spm-kpi" role="listitem" [class]="'spm-kpi' + (k.tone ? ' spm-kpi--' + k.tone : '')" [attr.data-kpi]="k.key">
          <span class="spm-kpi__label">{{ k.label }}</span>
          <span class="spm-kpi__value">
            <span class="spm-kpi__num">{{ k.value }}</span>
            @if (k.unit) {
              <small>{{ k.unit }}</small>
            }
          </span>
          @if (k.detail) {
            <small class="spm-kpi__detail">{{ k.detail }}</small>
          }
        </div>
      }
    </div>
  `,
  styleUrl: './spm-kpis.scss',
})
export class SpmKpis {
  readonly items = input.required<readonly SpmKpi[]>();
  readonly label = input('مؤشرات');
}
