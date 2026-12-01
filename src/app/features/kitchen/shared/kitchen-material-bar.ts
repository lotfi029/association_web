import { Component, computed, input } from '@angular/core';
import { number } from '@core/format/format';

/**
 * K-R3 (store A): one store item's split as a bar - reserved for lines (attributed), free (shared) and on its way.
 * The widths are shares of their sum; the figures are written under the bar so the colours are never the only signal.
 */
@Component({
  selector: 'app-kitchen-material-bar',
  template: `
    <div class="bar" role="img" [attr.aria-label]="label()">
      @if (total() > 0) {
        <span class="bar__part bar__part--reserved" [style.width.%]="pct(reserved())"></span>
        <span class="bar__part bar__part--free" [style.width.%]="pct(free())"></span>
        <span class="bar__part bar__part--way" [style.width.%]="pct(onWay())"></span>
      }
    </div>
    <div class="legend" aria-hidden="true">
      <span><i class="dot dot--reserved"></i>محجوز <b dir="ltr">{{ fmt(reserved()) }}</b></span>
      <span><i class="dot dot--free"></i>حر <b dir="ltr">{{ fmt(free()) }}</b></span>
      @if (onWay() > 0) {
        <span><i class="dot dot--way"></i>في الطريق <b dir="ltr">{{ fmt(onWay()) }}</b></span>
      }
    </div>
  `,
  styles: `
    :host { display: grid; gap: 4px; min-width: 160px; }
    .bar { display: flex; height: 8px; border-radius: 999px; overflow: hidden; background: var(--muted); }
    .bar__part { display: block; height: 100%; }
    .bar__part--reserved, .dot--reserved { background: var(--accent); }
    .bar__part--free, .dot--free { background: var(--accent-bd); }
    .bar__part--way, .dot--way { background: var(--gold); }
    .legend { display: flex; flex-wrap: wrap; gap: var(--s2); font-size: var(--fs-xs, 12px); color: var(--text-2); }
    .legend b { font-weight: 600; color: var(--text); }
    .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-inline-end: 4px; vertical-align: middle; }
  `,
})
export class KitchenMaterialBar {
  readonly reserved = input(0);
  readonly free = input(0);
  readonly onWay = input(0);

  protected readonly total = computed(() => this.reserved() + this.free() + this.onWay());
  protected readonly label = computed(
    () => `محجوز ${number(this.reserved())}، حر ${number(this.free())}، في الطريق ${number(this.onWay())}`,
  );
  protected readonly fmt = number;

  protected pct(v: number): number {
    const t = this.total();
    return t > 0 ? (v / t) * 100 : 0;
  }
}
