import { Component, input, model } from '@angular/core';

export interface ChoiceCard<T extends string = string> {
  readonly value: T;
  readonly label: string;
  /** What choosing it means, in a line. */
  readonly description?: string;
}

let groups = 0;

/** One choice out of a few that each need a line of explanation (association_docs#175): a card for each, the whole card
 * presses. Real radio buttons, so the keyboard and a screen reader need nothing more. For short names use `ams-segmented`. */
@Component({
  selector: 'ams-choice-cards',
  template: `
    <div class="ams-choices" role="radiogroup" [attr.aria-label]="label()">
      @for (o of options(); track o.value) {
        <label class="ams-choice" [class.is-on]="o.value === value()">
          <input type="radio" [name]="name" [value]="o.value" [checked]="o.value === value()" [disabled]="disabled()" (change)="value.set(o.value)" [attr.aria-describedby]="o.description ? name + '-' + $index : null" />
          <span class="ams-choice__text">
            <strong>{{ o.label }}</strong>
            @if (o.description) {
              <span [id]="name + '-' + $index">{{ o.description }}</span>
            }
          </span>
        </label>
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .ams-choices { display: grid; gap: var(--s3); }
    .ams-choice {
      display: flex; align-items: flex-start; gap: var(--s3); min-height: var(--ctl-h-touch); padding: var(--s3) var(--s4);
      border: 1px solid var(--border-2); border-radius: var(--r-card); background: var(--surface); cursor: pointer;
    }
    .ams-choice:hover { border-color: var(--accent-bd); }
    .ams-choice.is-on { border-color: var(--accent); background: var(--accent-bg); }
    .ams-choice:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
    .ams-choice:has(input:disabled) { cursor: default; opacity: 0.6; }
    .ams-choice input { flex: none; width: 18px; height: 18px; margin: var(--s1) 0 0; accent-color: var(--accent); outline: none; }
    .ams-choice__text { display: grid; gap: var(--s1); min-width: 0; color: var(--text-2); font-size: var(--fs-sm); }
    .ams-choice__text strong { color: var(--heading); font-size: var(--fs-body); }
  `,
})
export class AmsChoiceCards<T extends string = string> {
  readonly options = input.required<readonly ChoiceCard<T>[]>();
  /** `''`: nothing chosen yet. */
  readonly value = model<T | ''>('');
  readonly label = input.required<string>();
  readonly disabled = input(false);
  protected readonly name = `ams-choice-${++groups}`;
}
