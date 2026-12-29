import { Component, input } from '@angular/core';

export type MetricTrend = 'neutral' | 'up' | 'warn';

/** Ported from the prototype's .metric — stat tile used on the dashboard and leave summary. */
@Component({
  selector: 'ams-metric',
  template: `
    <div class="ams-metric">
      <div class="ams-metric__label">{{ label() }}</div>
      <div class="ams-metric__value num" [style.--letters]="('' + value()).length">{{ value() }}</div>
      @if (detail()) {
        <div class="ams-metric__detail" [class]="'ams-metric__detail--' + trend()">
          <ng-content select="[amsMetricIcon]" />
          {{ detail() }}
        </div>
      }
    </div>
  `,
  styleUrl: './metric.scss',
  host: { style: 'display: block' },
})
export class AmsMetric {
  readonly label = input.required<string>();
  readonly value = input.required<string | number>();
  readonly detail = input<string>('');
  readonly trend = input<MetricTrend>('neutral');
}
