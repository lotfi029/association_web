import { Component, input, model } from '@angular/core';
import { AmsRovingRadio } from '@ui/roving/roving-radio';

export interface SegmentOption {
  readonly value: string;
  readonly label: string;
  readonly count?: number | null;
}

/** RD2 (redesign v2, plan §5b.1 helpers): a segmented control - a radiogroup of buttons (status picks, waiting kinds). */
@Component({
  selector: 'ams-segmented',
  imports: [AmsRovingRadio],
  template: `
    <div class="ams-seg" role="radiogroup" amsRovingRadio [attr.aria-label]="label()">
      @for (o of options(); track o.value) {
        <button
          type="button"
          role="radio"
          class="ams-seg__btn"
          [class.is-on]="o.value === value()"
          [attr.aria-checked]="o.value === value()"
          [attr.data-segment]="o.value"
          [disabled]="disabled()"
          (click)="value.set(o.value)"
        >
          {{ o.label }}
          @if (o.count !== null && o.count !== undefined) {
            <span class="ams-seg__n" dir="ltr">{{ o.count }}</span>
          }
        </button>
      }
    </div>
  `,
  styles: `
    .ams-seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px; border-radius: var(--r-btn); background: var(--muted); max-width: 100%; overflow-x: auto; }
    .ams-seg__btn {
      display: inline-flex; align-items: center; gap: 6px; min-height: var(--ctl-h-row); padding: 0 var(--s3); border: 0; border-radius: calc(var(--r-btn) - 2px);
      background: transparent; font: inherit; font-size: var(--fs-sm); color: var(--text-2); cursor: pointer; white-space: nowrap;
    }
    .ams-seg__btn.is-on { background: var(--surface); color: var(--heading); font-weight: 700; box-shadow: var(--shadow-seg); }
    .ams-seg__n { font-size: var(--fs-label); color: var(--text-3); }
  `,
})
export class AmsSegmented {
  readonly options = input.required<readonly SegmentOption[]>();
  readonly value = model<string>('');
  readonly label = input('اختيار');
  readonly disabled = input(false);
}
