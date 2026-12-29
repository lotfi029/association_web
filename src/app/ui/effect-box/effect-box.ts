import { Component, input } from '@angular/core';

/** One figure of the «ماذا بعد؟» box: a label and an amount already formatted by the caller. */
export interface EffectFigure {
  readonly label: string;
  readonly value: string;
  /** `in` / `out` colour the figure (money in green, money out red); none = plain. */
  readonly tone?: 'in' | 'out' | null;
}

/**
 * FRD «ماذا بعد؟»: the tinted box a Finance form shows before a post - a title, one sentence and up to two figures
 * («الرصيد بعدها …»). Data-free: the caller writes the sentence and formats the money (`ui` never imports the formatters
 * of `core`), so a hidden amount arrives as «—». Figures are Latin digits, isolated `dir="ltr"`.
 */
@Component({
  selector: 'ams-effect-box',
  template: `
    <aside class="ams-effect" data-testid="effect-box" [attr.aria-label]="title()">
      <strong class="ams-effect__title">{{ title() }}</strong>
      @if (sentence()) {
        <p class="ams-effect__line" data-testid="effect-sentence">{{ sentence() }}</p>
      }
      @if (figures().length) {
        <dl class="ams-effect__figures">
          @for (f of figures().slice(0, 2); track $index) {
            <div class="ams-effect__fig">
              <dt>{{ f.label }}</dt>
              <dd dir="ltr" [class]="f.tone ? 'ams-effect__num ams-effect__num--' + f.tone : 'ams-effect__num'" data-testid="effect-figure">{{ f.value }}</dd>
            </div>
          }
        </dl>
      }
    </aside>
  `,
  styles: `
    :host {
      display: block;
    }
    .ams-effect {
      display: grid;
      gap: var(--s2);
      padding: var(--s3) var(--s4);
      border-radius: var(--r-card);
      background: var(--band-bg);
      border: 1px solid var(--accent-bd);
    }
    .ams-effect__title {
      color: var(--heading);
      font-size: var(--fs-body);
    }
    .ams-effect__line {
      margin: 0;
      color: var(--text-2);
    }
    .ams-effect__figures {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s3) var(--s5);
      margin: 0;
    }
    .ams-effect__fig {
      display: grid;
      gap: var(--s1);
    }
    .ams-effect__fig dt {
      font-size: var(--fs-label);
      color: var(--text-2);
    }
    .ams-effect__fig dd {
      margin: 0;
    }
    .ams-effect__num {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      unicode-bidi: isolate;
      text-align: end;
    }
    .ams-effect__num--in {
      color: var(--tone-in);
    }
    .ams-effect__num--out {
      color: var(--tone-out);
    }
  `,
})
export class AmsEffectBox {
  readonly title = input('ماذا بعد؟');
  readonly sentence = input<string | null>(null);
  readonly figures = input<readonly EffectFigure[]>([]);
}
