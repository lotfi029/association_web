import { Component, input, output } from '@angular/core';

export interface FilterChip {
  readonly id: string;
  readonly label: string;
  readonly on: boolean;
}

/** The filters of a list in one line that scrolls sideways, some of which go together: the page says which are on, and what a press
 * does. One choice of a few, each always in sight, is `ams-segmented`. */
@Component({
  selector: 'ams-filter-chips',
  template: `
    <div class="ams-chips" role="group" [attr.aria-label]="label()">
      @for (c of chips(); track c.id) {
        <button type="button" class="ams-chips__chip" [attr.aria-pressed]="c.on" [attr.data-chip]="c.id" (click)="pressed.emit(c.id)">{{ c.label }}</button>
      }
    </div>
  `,
  styles: `
    .ams-chips { display: flex; gap: var(--s2); max-width: 100%; overflow-x: auto; }
    .ams-chips__chip {
      flex: none; height: var(--ctl-h-auto); padding: 0 var(--s4); border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--surface);
      color: var(--text-2); font: inherit; font-size: var(--fs-sm); white-space: nowrap; cursor: pointer;
    }
    .ams-chips__chip[aria-pressed='true'] { border-color: var(--accent); background: var(--accent-bg); color: var(--accent-fg); font-weight: 700; }
    .ams-chips__chip:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  `,
  host: { style: 'display: block; min-width: 0; max-width: 100%' },
})
export class AmsFilterChips {
  readonly chips = input.required<readonly FilterChip[]>();
  readonly label = input.required<string>();
  readonly pressed = output<string>();
}
