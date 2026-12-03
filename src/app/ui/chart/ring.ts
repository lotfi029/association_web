import { Component, computed, input } from '@angular/core';
import { ChartTone, toneVar } from './chart';

/**
 * KH: a progress ring - the outer ring is `value` (0..100), the optional inner ring `secondary` (e.g. how much of
 * the season's time has passed), so "ahead / behind" reads at a glance. A null value draws an empty track and «—».
 */
@Component({
  selector: 'ams-ring',
  template: `
    <figure class="ams-ring">
      <svg viewBox="0 0 120 120" class="ams-ring__svg" aria-hidden="true" focusable="false">
        <circle cx="60" cy="60" [attr.r]="outerR" class="ams-ring__track" stroke-width="10"></circle>
        <circle
          cx="60"
          cy="60"
          [attr.r]="outerR"
          class="ams-ring__arc"
          stroke-width="10"
          [attr.stroke]="tone(valueTone())"
          [attr.stroke-dasharray]="dash(value(), outerR)"
        ></circle>
        @if (secondary() !== null) {
          <circle cx="60" cy="60" [attr.r]="innerR" class="ams-ring__track" stroke-width="5"></circle>
          <circle
            cx="60"
            cy="60"
            [attr.r]="innerR"
            class="ams-ring__arc"
            stroke-width="5"
            [attr.stroke]="tone(secondaryTone())"
            [attr.stroke-dasharray]="dash(secondary(), innerR)"
          ></circle>
        }
      </svg>
      <div class="ams-ring__center">
        <b class="num" dir="ltr">{{ centerText() }}</b>
        @if (centerLabel()) {
          <small>{{ centerLabel() }}</small>
        }
      </div>
      <figcaption class="sr-only">{{ caption() }}</figcaption>
    </figure>
  `,
  styleUrl: './ring.scss',
})
export class AmsRing {
  /** 0..100, or null when unknown. */
  readonly value = input<number | null>(null);
  readonly secondary = input<number | null>(null);
  readonly valueTone = input<ChartTone>('produced');
  readonly secondaryTone = input<ChartTone>('planned');
  readonly centerLabel = input('');
  readonly caption = input('');

  protected readonly outerR = 50;
  protected readonly innerR = 38;
  protected readonly tone = toneVar;
  protected readonly centerText = computed(() => {
    const v = this.value();
    return v === null || !Number.isFinite(v) ? '—' : `${Math.round(v)}%`;
  });

  protected dash(v: number | null, r: number): string {
    const c = 2 * Math.PI * r;
    const p = v === null || !Number.isFinite(v) ? 0 : Math.min(100, Math.max(0, v));
    return `${((p / 100) * c).toFixed(2)} ${c.toFixed(2)}`;
  }
}
