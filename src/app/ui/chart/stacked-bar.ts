import { Component, computed, input } from '@angular/core';
import { ChartFormat, ChartTone, defaultChartFormat, toneVar } from './chart';

export interface StackedSegment {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly tone: ChartTone;
}

/**
 * KH: one horizontal bar split by share (e.g. lines by status), with the legend naming each part and its figure.
 * A zero segment is left out of the bar but kept in the legend and the table.
 */
@Component({
  selector: 'ams-stacked-bar',
  template: `
    <figure class="ams-stack">
      <figcaption class="sr-only">{{ caption() }}</figcaption>
      <div class="ams-stack__bar" aria-hidden="true">
        @if (total() > 0) {
          @for (s of segments(); track s.key) {
            @if (s.value > 0) {
              <span [style.flex-grow]="s.value" [style.background]="tone(s.tone)" [attr.title]="s.label + ': ' + format()(s.value)"></span>
            }
          }
        }
      </div>
      <ul class="ams-chart-legend ams-stack__legend" aria-hidden="true">
        @for (s of segments(); track s.key) {
          <li [attr.data-segment]="s.key"><i [style.background]="tone(s.tone)"></i>{{ s.label }} <b class="num">{{ format()(s.value) }}</b></li>
        }
      </ul>
      <table class="sr-only">
        <caption>{{ caption() }}</caption>
        <tbody>
          @for (s of segments(); track s.key) {
            <tr>
              <th scope="row">{{ s.label }}</th>
              <td>{{ format()(s.value) }}</td>
            </tr>
          }
        </tbody>
      </table>
    </figure>
  `,
  styleUrl: './stacked-bar.scss',
})
export class AmsStackedBar {
  readonly segments = input.required<readonly StackedSegment[]>();
  readonly caption = input('');
  readonly format = input<ChartFormat>(defaultChartFormat);

  protected readonly total = computed(() => this.segments().reduce((t, s) => t + Math.max(0, s.value), 0));
  protected readonly tone = toneVar;
}
