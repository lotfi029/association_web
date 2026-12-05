import { Component, computed, input } from '@angular/core';
import { ChartFormat, ChartTone, defaultChartFormat, toneVar } from './chart';

/** One slice of a donut. */
export interface DonutSlice {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly tone: ChartTone;
}

/**
 * KL (kitchen home, owner answer 8): a donut with its legend - each slice's share of the total, the total in the centre.
 * Tokens only; the caller passes its formatter (`ui` can't import `core`). A screen reader reads the `.sr-only` table.
 */
@Component({
  selector: 'ams-donut',
  template: `
    <figure class="ams-donut">
      <div class="ams-donut__chart">
        <svg viewBox="0 0 120 120" class="ams-donut__svg" aria-hidden="true" focusable="false">
          <circle cx="60" cy="60" [attr.r]="r" class="ams-donut__track" stroke-width="16"></circle>
          @for (s of arcs(); track s.key) {
            <circle
              cx="60"
              cy="60"
              [attr.r]="r"
              class="ams-donut__arc"
              stroke-width="16"
              [attr.stroke]="tone(s.tone)"
              [attr.stroke-dasharray]="s.dash"
              [attr.stroke-dashoffset]="s.offset"
            ></circle>
          }
        </svg>
        <div class="ams-donut__center">
          <b class="num" dir="ltr">{{ format()(total()) }}</b>
          @if (centerLabel()) {
            <small>{{ centerLabel() }}</small>
          }
        </div>
      </div>
      <ul class="ams-donut__legend">
        @for (s of arcs(); track s.key) {
          <li>
            <i class="ams-donut__dot" [style.background]="tone(s.tone)"></i>
            <span class="ams-donut__label">{{ s.label }}</span>
            <b class="num" dir="ltr">{{ format()(s.value) }}</b>
            <small class="num" dir="ltr">{{ s.percent }}%</small>
          </li>
        }
      </ul>
      <table class="sr-only">
        <caption>{{ caption() }}</caption>
        <tbody>
          @for (s of arcs(); track s.key) {
            <tr><th scope="row">{{ s.label }}</th><td>{{ format()(s.value) }}</td><td>{{ s.percent }}%</td></tr>
          }
        </tbody>
      </table>
    </figure>
  `,
  styleUrl: './donut.scss',
})
export class AmsDonut {
  readonly slices = input.required<readonly DonutSlice[]>();
  readonly centerLabel = input('');
  readonly caption = input('');
  readonly format = input<ChartFormat>(defaultChartFormat);

  protected readonly r = 46;
  protected readonly tone = toneVar;
  protected readonly total = computed(() => this.slices().reduce((sum, s) => sum + Math.max(0, s.value), 0));

  protected readonly arcs = computed(() => {
    const total = this.total();
    const c = 2 * Math.PI * this.r;
    let done = 0;
    return this.slices()
      .filter((s) => s.value > 0)
      .map((s) => {
        const share = total > 0 ? s.value / total : 0;
        const len = share * c;
        const arc = { ...s, dash: `${len.toFixed(2)} ${c.toFixed(2)}`, offset: (-done).toFixed(2), percent: Math.round(share * 100) };
        done += len;
        return arc;
      });
  });
}
