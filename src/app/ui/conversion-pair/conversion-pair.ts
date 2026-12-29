import { Component, computed, input } from '@angular/core';

/**
 * One unit conversion as an Arabic sentence: «كل 1 [شوال - 50] يساوي 50 [كيلو]», with an optional reverse line
 * «والعكس: 1 كيلو = 0.02 شوال - 50» (design G). Each unit name is its own pill and bidi island (`bdi`), so a name with
 * digits or Latin («شوال - 50», «KG 5») never mixes with the quantities around it - the bug of the old one-line
 * «1 X = n Y». The «إلى» pill carries the accent border. `ui/` can't reach core/format, so the host passes its number
 * formatter in.
 */
@Component({
  selector: 'ams-conversion-pair',
  template: `
    <div class="cp" data-testid="conversion-pair">
      <span class="cp__main">
        <span class="cp__w">كل</span>&ngsp;
        <bdi dir="rtl" class="cp__unit" data-testid="conversion-from"
          ><span class="num" dir="ltr">{{ fmt(fromQty()) }}</span> &ngsp;<span class="cp__pill">{{
            fromName()
          }}</span></bdi
        >
        &ngsp;<span class="cp__w">يساوي</span>&ngsp;
        <bdi dir="rtl" class="cp__unit" data-testid="conversion-to"
          ><span class="num cp__qty" dir="ltr">{{ fmt(toQty()) }}</span> &ngsp;<span
            class="cp__pill cp__pill--to"
            >{{ toName() }}</span
          ></bdi
        >
      </span>
      @if (reverse() && reverseQty(); as r) {
        <span class="cp__rev" data-testid="conversion-reverse"
          >والعكس:
          <bdi dir="rtl"
            ><span class="num" dir="ltr">1</span>&ngsp;<bdi dir="rtl">{{ toName() }}</bdi></bdi
          >
          =
          <bdi dir="rtl"
            ><span class="num" dir="ltr">{{ fmt(r) }}</span
            >&ngsp;<bdi dir="rtl">{{ fromName() }}</bdi></bdi
          ></span
        >
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .cp {
      display: flex;
      flex-direction: column;
      gap: var(--s1);
    }
    .cp__main {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 4px var(--s2);
    }
    .cp__w {
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    /* A quantity and its unit go to the next line together; only a unit longer than the line itself is broken. */
    .cp__unit {
      unicode-bidi: isolate;
      max-width: 100%;
      overflow-wrap: anywhere;
    }
    .cp__qty {
      font-weight: 700;
    }
    .cp__pill {
      display: inline-block;
      padding: 0 var(--s2);
      border-radius: 999px;
      background: var(--accent-bg);
      font-weight: 500;
    }
    .cp__pill--to {
      background: var(--surface);
      box-shadow: inset 0 0 0 1px var(--accent);
    }
    .cp__rev {
      font-size: var(--fs-label);
      color: var(--text-3);
    }
    .cp__rev bdi {
      unicode-bidi: isolate;
      white-space: nowrap;
    }
  `,
})
export class AmsConversionPair {
  readonly fromQty = input<number>(1);
  readonly fromName = input.required<string>();
  readonly toQty = input.required<number>();
  readonly toName = input.required<string>();
  /** Adds «والعكس: 1 إلى = n من» under the sentence. */
  readonly reverse = input(false);
  readonly format = input<(n: number) => string>((n) => String(n));

  protected fmt(n: number): string {
    return this.format()(n);
  }

  /** How many «من» one «إلى» is; null when it can't be computed (a zero quantity). */
  protected readonly reverseQty = computed(() => {
    const to = this.toQty();
    return to ? Math.round((this.fromQty() / to) * 10000) / 10000 : null;
  });
}
