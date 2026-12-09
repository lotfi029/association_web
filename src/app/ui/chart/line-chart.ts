import { Component, computed, input } from '@angular/core';
import { ChartFormat, ChartTone, defaultChartFormat, toneVar } from './chart';
import { AmsScrollEnd } from './scroll-end';

export interface LinePoint {
  readonly key: string;
  readonly label: string;
  readonly value: number | null;
}

interface Plotted {
  readonly key: string;
  readonly x: number;
  readonly y: number | null;
}

/**
 * KH: a line over time with an optional dashed target (e.g. cost per serving per week against the target). The line
 * is an SVG stretched to the width (`vector-effect` keeps its stroke even); dots and labels are HTML so they never
 * distort. A missing value breaks the line. Points run right to left (RTL: the oldest at the right).
 */
@Component({
  selector: 'ams-line-chart',
  template: `
    <figure class="ams-line">
      <figcaption class="sr-only">{{ caption() }}</figcaption>
      <div class="ams-line__scroll" [amsScrollEnd]="points().length" tabindex="-1">
      <div class="ams-line__inner" [style.min-width.px]="points().length * 44">
      <div class="ams-line__plot" aria-hidden="true">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="ams-line__svg" focusable="false">
          @if (targetY() !== null) {
            <line x1="0" x2="100" [attr.y1]="targetY()" [attr.y2]="targetY()" class="ams-line__target" vector-effect="non-scaling-stroke"></line>
          }
          @for (d of paths(); track $index) {
            <path [attr.d]="d" class="ams-line__path" [attr.stroke]="tone(lineTone())" vector-effect="non-scaling-stroke"></path>
          }
        </svg>
        @for (p of plotted(); track p.key) {
          @if (p.y !== null) {
            <i class="ams-line__dot" [style.right.%]="p.x" [style.top.%]="p.y" [style.background]="tone(lineTone())"></i>
          }
        }
        @if (targetY() !== null) {
          <span class="ams-line__target-label" [style.top.%]="targetY()">{{ targetLabel() }} {{ format()(target()) }}</span>
        }
      </div>
      <div class="ams-line__labels" aria-hidden="true">
        @for (p of points(); track p.key; let i = $index) {
          <span [style.right.%]="plotted()[i].x">{{ p.label }}</span>
        }
      </div>
      </div>
      </div>
      <table class="sr-only">
        <caption>{{ caption() }}</caption>
        <tbody>
          @for (p of points(); track p.key) {
            <tr>
              <th scope="row">{{ p.label }}</th>
              <td>{{ format()(p.value) }}</td>
            </tr>
          }
          @if (target() !== null) {
            <tr>
              <th scope="row">{{ targetLabel() }}</th>
              <td>{{ format()(target()) }}</td>
            </tr>
          }
        </tbody>
      </table>
    </figure>
  `,
  imports: [AmsScrollEnd],
  styleUrl: './line-chart.scss',
})
export class AmsLineChart {
  readonly points = input.required<readonly LinePoint[]>();
  readonly target = input<number | null>(null);
  readonly targetLabel = input('الهدف');
  readonly lineTone = input<ChartTone>('produced');
  readonly caption = input('');
  readonly format = input<ChartFormat>(defaultChartFormat);

  protected readonly tone = toneVar;

  /** The value range, padded 10 % so the line never touches the frame; the target counts. */
  private readonly range = computed(() => {
    const values = this.points()
      .map((p) => p.value)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const t = this.target();
    if (t !== null && Number.isFinite(t)) values.push(t);
    if (values.length === 0) return null;
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (hi === lo) {
      lo = lo - Math.max(1, Math.abs(lo) * 0.1);
      hi = hi + Math.max(1, Math.abs(hi) * 0.1);
    }
    const pad = (hi - lo) * 0.1;
    return { lo: lo - pad, hi: hi + pad };
  });

  private y(v: number | null): number | null {
    const r = this.range();
    if (r === null || v === null || !Number.isFinite(v)) return null;
    return ((r.hi - v) / (r.hi - r.lo)) * 100;
  }

  /** x as a percent from the RIGHT edge (RTL): the first point at the right. */
  protected readonly plotted = computed<readonly Plotted[]>(() => {
    const pts = this.points();
    const n = pts.length;
    return pts.map((p, i) => ({ key: p.key, x: n <= 1 ? 50 : 4 + (i / (n - 1)) * 92, y: this.y(p.value) }));
  });

  protected readonly targetY = computed(() => this.y(this.target()));

  /** One SVG path per unbroken run (svg x runs left to right, so x = 100 - right%). */
  protected readonly paths = computed(() => {
    const out: string[] = [];
    let run: string[] = [];
    for (const p of this.plotted()) {
      if (p.y === null) {
        if (run.length > 1) out.push(run.join(' '));
        run = [];
        continue;
      }
      run.push(`${run.length === 0 ? 'M' : 'L'}${(100 - p.x).toFixed(2)} ${p.y.toFixed(2)}`);
    }
    if (run.length > 1) out.push(run.join(' '));
    return out;
  });
}
