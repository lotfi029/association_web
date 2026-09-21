import { Component, computed, input } from '@angular/core';

/**
 * Ported from the prototype's .prog/.bar — used for leave-balance and permission-hours usage
 * (e.g. "7 / 21 يوم"). Colour shifts to warning/danger as usage approaches or exceeds the cap;
 * thresholds are cosmetic only, the actual over-cap decision is always the server's.
 */
@Component({
  selector: 'ams-meter',
  template: `
    <div class="ams-meter">
      <div class="ams-meter__top">
        <b class="num">{{ used() }} / {{ total() }}</b>
        @if (unit()) {
          <span>{{ unit() }}</span>
        }
      </div>
      <div class="ams-meter__bar">
        <i [class]="'ams-meter__fill--' + level()" [style.width.%]="percent()"></i>
      </div>
    </div>
  `,
  styleUrl: './meter.scss',
  host: { style: 'display: block' },
})
export class AmsMeter {
  readonly used = input.required<number>();
  readonly total = input.required<number>();
  readonly unit = input<string>('');

  protected readonly percent = computed(() => {
    const total = this.total();
    if (total <= 0) return 0;
    return Math.min(100, Math.max(0, (this.used() / total) * 100));
  });

  protected readonly level = computed<'ok' | 'warn' | 'danger'>(() => {
    const pct = this.percent();
    if (pct >= 100) return 'danger';
    if (pct >= 80) return 'warn';
    return 'ok';
  });
}
