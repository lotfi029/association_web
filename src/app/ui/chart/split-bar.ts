import { Component, computed, input } from '@angular/core';
import { ChartFormat, ChartTone, defaultChartFormat, percentOf, toneVar } from './chart';

export interface SplitRow {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly tone: ChartTone;
}

/**
 * KH: a breakdown as rows - each row its label, figure, share of the total and a bar of that share (e.g. the fund's
 * spend by kind). Easier to read than a pie on a phone.
 */
@Component({
  selector: 'ams-split-bar',
  template: `
    <figure class="ams-split">
      <figcaption class="sr-only">{{ caption() }}</figcaption>
      <ul class="ams-split__rows" aria-hidden="true">
        @for (r of rows(); track r.key) {
          <li [attr.data-split]="r.key">
            <span class="ams-split__label">{{ r.label }}</span>
            <b class="ams-split__value num">{{ format()(r.value) }}</b>
            <span class="ams-split__share num" dir="ltr">{{ share(r.value) }}%</span>
            <span class="ams-split__track"><i [style.width.%]="share(r.value)" [style.background]="tone(r.tone)"></i></span>
          </li>
        }
      </ul>
      <table class="sr-only">
        <caption>{{ caption() }}</caption>
        <tbody>
          @for (r of rows(); track r.key) {
            <tr>
              <th scope="row">{{ r.label }}</th>
              <td>{{ format()(r.value) }}</td>
              <td dir="ltr">{{ share(r.value) }}%</td>
            </tr>
          }
        </tbody>
      </table>
    </figure>
  `,
  styleUrl: './split-bar.scss',
})
export class AmsSplitBar {
  readonly rows = input.required<readonly SplitRow[]>();
  readonly caption = input('');
  readonly format = input<ChartFormat>(defaultChartFormat);

  protected readonly total = computed(() => this.rows().reduce((t, r) => t + Math.max(0, r.value), 0));
  protected share(v: number): number {
    return Math.round(percentOf(v, this.total()));
  }
  protected readonly tone = toneVar;
}
