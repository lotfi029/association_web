import { Component, computed, input } from '@angular/core';
import { ChartFormat, ChartSeries, defaultChartFormat, percentOf, toneVar } from './chart';
import { AmsScrollEnd } from './scroll-end';

/** One category (a day) with one value per series, in the series order. */
export interface BarPairPoint {
  readonly key: string;
  readonly label: string;
  readonly values: readonly (number | null)[];
}

/**
 * KH: grouped vertical bars - one group per category, one bar per series (2 or 3), scaled to the largest value. HTML,
 * not SVG, so labels stay crisp and the chart stretches to any width. The `.sr-only` table carries every figure.
 */
@Component({
  selector: 'ams-bar-pair',
  template: `
    <figure class="ams-bars">
      <figcaption class="sr-only">{{ caption() }}</figcaption>
      <ul class="ams-chart-legend" aria-hidden="true">
        @for (s of series(); track s.key) {
          <li><i [style.background]="tone(s.tone)"></i>{{ s.label }}</li>
        }
      </ul>
      <div class="ams-bars__scroll" [amsScrollEnd]="points().length" tabindex="-1">
      <div class="ams-bars__plot" aria-hidden="true">
        @for (p of points(); track p.key) {
          <div class="ams-bars__group" [attr.data-point]="p.key">
            <div class="ams-bars__cols">
              @for (s of series(); track s.key; let i = $index) {
                <span
                  class="ams-bars__bar"
                  [style.height.%]="pct(p.values[i] ?? null)"
                  [style.background]="tone(s.tone)"
                  [attr.title]="s.label + ': ' + format()(p.values[i] ?? null)"
                ></span>
              }
            </div>
            <span class="ams-bars__label">{{ p.label }}</span>
          </div>
        }
      </div>
      </div>
      <table class="sr-only">
        <caption>{{ caption() }}</caption>
        <thead>
          <tr>
            <th scope="col">{{ categoryLabel() }}</th>
            @for (s of series(); track s.key) {
              <th scope="col">{{ s.label }}</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (p of points(); track p.key) {
            <tr>
              <th scope="row">{{ p.label }}</th>
              @for (s of series(); track s.key; let i = $index) {
                <td>{{ format()(p.values[i] ?? null) }}</td>
              }
            </tr>
          }
        </tbody>
      </table>
    </figure>
  `,
  imports: [AmsScrollEnd],
  styleUrl: './bar-pair.scss',
})
export class AmsBarPair {
  readonly series = input.required<readonly ChartSeries[]>();
  readonly points = input.required<readonly BarPairPoint[]>();
  readonly caption = input('');
  readonly categoryLabel = input('اليوم');
  readonly format = input<ChartFormat>(defaultChartFormat);

  protected readonly max = computed(() =>
    Math.max(0, ...this.points().flatMap((p) => p.values.map((v) => (v === null || !Number.isFinite(v) ? 0 : v)))),
  );
  protected pct(v: number | null): number {
    return percentOf(v, this.max());
  }
  protected readonly tone = toneVar;
}
