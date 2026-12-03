import { Component, computed, input } from '@angular/core';

/**
 * KH: the change against a comparison as a small arrow and percent (▲ 12% / ▼ 8%). `goodWhen` says which way is good,
 * so a rise in cost reads as bad. Null (no comparison, or the earlier figure was 0) shows nothing.
 */
@Component({
  selector: 'ams-trend',
  template: `
    @if (change() !== null) {
      <span class="ams-trend" [class]="'ams-trend ams-trend--' + tone()" [attr.title]="title()">
        <span aria-hidden="true">{{ arrow() }}</span>
        <bdi dir="ltr" class="num">{{ text() }}</bdi>
        <span class="sr-only">{{ title() }}</span>
      </span>
    }
  `,
  styleUrl: './trend.scss',
})
export class AmsTrend {
  /** Percent change; null = nothing to compare. */
  readonly change = input<number | null>(null);
  readonly goodWhen = input<'up' | 'down'>('up');
  /** What the change compares with, e.g. «عن الأسبوع الماضي». */
  readonly against = input('');

  protected readonly arrow = computed(() => {
    const c = this.change() ?? 0;
    return c > 0 ? '▲' : c < 0 ? '▼' : '■';
  });
  protected readonly text = computed(() => `${Math.abs(Math.round(this.change() ?? 0))}%`);
  protected readonly tone = computed<'good' | 'bad' | 'flat'>(() => {
    const c = Math.round(this.change() ?? 0);
    if (c === 0) return 'flat';
    return (c > 0) === (this.goodWhen() === 'up') ? 'good' : 'bad';
  });
  protected readonly title = computed(() => {
    const c = Math.round(this.change() ?? 0);
    const word = c > 0 ? 'زيادة' : c < 0 ? 'نقص' : 'بلا تغيير';
    const body = c === 0 ? word : `${word} ${Math.abs(c)}%`;
    return this.against() ? `${body} ${this.against()}` : body;
  });
}
