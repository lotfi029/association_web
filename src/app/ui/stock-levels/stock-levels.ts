import { Component, input } from '@angular/core';

export interface StockLevelRow {
  readonly warehouseNameAr: string;
  readonly onHand: number;
  readonly reserved: number;
  readonly inTransit: number;
  readonly onOrder: number;
  readonly minimum: number | null;
  readonly projected: number;
  readonly belowMinimum: boolean;
  /** INV3-UA (U11): a template whose variants differ in unit has one row per (warehouse, unit). */
  readonly uomNameAr?: string | null;
}

/** J (J3, W2 `ams-stock-levels`): per warehouse a stacked bar - available / reserved / in transit / on order - with a
 * minimum marker and the projected figure. Widths are relative to the largest bar of the same unit (INV3-UA: rows of
 * different units are never compared - each row names its unit). */
@Component({
  selector: 'ams-stock-levels',
  template: `
    <div class="ams-sl" data-testid="stock-levels">
      <div class="ams-sl__legend">
        <span><i class="k k--a"></i>متاح</span><span><i class="k k--r"></i>محجوز</span>
        <span><i class="k k--t"></i>في الطريق</span><span><i class="k k--o"></i>مطلوب شراؤه</span>
      </div>
      @for (r of rows(); track r.warehouseNameAr + '|' + (r.uomNameAr ?? '')) {
        <div class="ams-sl__row">
          <span class="ams-sl__wh">{{ r.warehouseNameAr }}@if (r.uomNameAr) { <span class="ams-sl__uom" data-testid="stock-level-unit">({{ r.uomNameAr }})</span> }</span>
          <span class="ams-sl__bar">
            <i class="k--a" [style.width.%]="pct(r, available(r))"></i>
            <i class="k--r" [style.width.%]="pct(r, r.reserved)"></i>
            <i class="k--t" [style.width.%]="pct(r, r.inTransit)"></i>
            <i class="k--o" [style.width.%]="pct(r, r.onOrder)"></i>
            @if (r.minimum !== null) {
              <b class="ams-sl__min" [style.inset-inline-start.%]="pct(r, r.minimum)"></b>
            }
          </span>
          <span class="ams-sl__nums num" [class.ams-sl__nums--low]="r.belowMinimum">
            {{ fmt(r.onHand) }}@if (r.uomNameAr) { {{ r.uomNameAr }} } · المتوقع {{ fmt(r.projected) }}@if (r.minimum !== null) { · الحد {{ fmt(r.minimum) }} }
          </span>
        </div>
      } @empty {
        <p class="ams-sl__empty">لا رصيد لهذا الصنف في مخازنك.</p>
      }
    </div>
  `,
  styles: `
    :host { display: block; container-type: inline-size; }
    .ams-sl { display: flex; flex-direction: column; gap: var(--s2); padding: var(--s3) var(--s4); }
    .ams-sl__legend { display: flex; flex-wrap: wrap; gap: 12px; font-size: var(--fs-label); color: var(--text-2); }
    .k { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-inline-end: 4px; vertical-align: middle; }
    .k--a { background: var(--accent); } .k--r { background: var(--warning); } .k--t { background: var(--info); } .k--o { background: var(--gold); }
    .ams-sl__row { display: grid; grid-template-columns: minmax(90px, 160px) minmax(0, 1fr) auto; gap: var(--s2); align-items: center; font-size: var(--fs-sm); }
    .ams-sl__bar { position: relative; display: flex; height: 12px; border-radius: 6px; background: var(--muted); overflow: visible; }
    .ams-sl__bar i { display: block; height: 100%; }
    .ams-sl__bar i:first-child { border-start-start-radius: 6px; border-end-start-radius: 6px; }
    .ams-sl__min { position: absolute; top: -3px; width: 2px; height: 18px; background: var(--danger); }
    .ams-sl__nums { font-family: var(--font-num); font-size: var(--fs-label); color: var(--text-strong); white-space: nowrap; }
    .ams-sl__nums--low { color: var(--danger); }
    .ams-sl__empty { margin: 0; color: var(--text-3); }
    .ams-sl__uom { color: var(--text-2); font-size: var(--fs-label); }
    /* A phone or a narrow window: the three parts under each other, and a long name goes on to another line. */
    @container (max-width: 480px) {
      .ams-sl__row { grid-template-columns: minmax(0, 1fr); }
      .ams-sl__wh, .ams-sl__nums.ams-sl__nums { white-space: normal; overflow-wrap: anywhere; }
    }
  `,
})
export class AmsStockLevels {
  readonly rows = input.required<readonly StockLevelRow[]>();
  /** The host's number formatter (ui can't reach core/format). */
  readonly format = input<(n: number) => string>((n) => String(n));
  protected fmt(n: number): string {
    return this.format()(n);
  }
  protected available(r: StockLevelRow): number {
    return Math.max(0, r.onHand - r.reserved);
  }
  private max(unit: string | null | undefined): number {
    const same = this.rows().filter((r) => (r.uomNameAr ?? null) === (unit ?? null));
    return Math.max(1, ...same.map((r) => Math.max(r.onHand + r.inTransit + r.onOrder, r.minimum ?? 0)));
  }
  protected pct(row: StockLevelRow, n: number): number {
    return Math.max(0, Math.min(100, (n / this.max(row.uomNameAr)) * 100));
  }
}
