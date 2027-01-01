import { Component, ElementRef, inject, input, model } from '@angular/core';
import { tellChosen } from '@ui/overlay/typed-work';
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
          (click)="choose(o.value)"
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
    /* As high as the button or the field beside it. Each choice takes that whole height for a finger; the white behind the chosen one stands 4px inside it. */
    .ams-seg { display: inline-flex; flex-wrap: wrap; border-radius: var(--r-btn); background: var(--muted); max-width: 100%; overflow-x: auto; }
    .ams-seg__btn {
      position: relative; z-index: 0; display: inline-flex; align-items: center; gap: var(--s2); height: var(--ctl-h-auto); padding: 0 var(--s4); border: 0;
      background: transparent; font: inherit; font-size: var(--fs-sm); color: var(--text-2); cursor: pointer; white-space: nowrap;
    }
    .ams-seg__btn.is-on { color: var(--heading); font-weight: 700; }
    .ams-seg__btn.is-on::before { content: ''; position: absolute; z-index: -1; inset: var(--s1); border-radius: calc(var(--r-btn) - 2px); background: var(--surface); box-shadow: var(--shadow-seg); }
    .ams-seg__n { font-size: var(--fs-label); color: var(--text-3); }
  `,
})
export class AmsSegmented {
  readonly options = input.required<readonly SegmentOption[]>();
  readonly value = model<string>('');
  readonly label = input('اختيار');
  readonly disabled = input(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected choose(value: string): void {
    if (value === this.value()) return;
    this.value.set(value);
    tellChosen(this.host);
  }
}
