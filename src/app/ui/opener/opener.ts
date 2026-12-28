import { Component, input } from '@angular/core';

/** `name`: the record's name in a list row (cut on one line). `text`: a short text in a row or a sentence. `card`: a whole card. */
export type OpenerLook = 'name' | 'text' | 'card';

/**
 * What opens something without looking like a button: a record's name in its row, a short text in a line, or the card of a
 * record on a phone. A page uses it instead of a `<button>` of its own. It takes the room of its text; up to 900px wide a
 * finger finds 44px, and the row stays as high as it was.
 */
@Component({
  selector: 'ams-opener',
  template: `
    <button
      type="button"
      class="ams-opener"
      [class.ams-opener--inline]="look() !== 'card'"
      [class.ams-opener--text]="look() === 'text'"
      [class.ams-row__name]="look() === 'name'"
      [disabled]="disabled()"
      [attr.dir]="ltr() ? 'ltr' : null"
      [attr.title]="hover() || null"
      [attr.aria-label]="ariaLabel()"
      [attr.aria-expanded]="expanded()"
      [attr.data-testid]="testId()"
    ><ng-content /></button>
  `,
  styleUrl: './opener.scss',
  host: { style: 'display: contents' },
})
export class AmsOpener {
  readonly look = input<OpenerLook>('text');
  readonly disabled = input(false);
  /** A code or a number: read left to right. */
  readonly ltr = input(false);
  /** The whole name, shown when the mouse rests on one that is cut. */
  readonly hover = input<string | null>(null);
  readonly ariaLabel = input<string | null>(null, { alias: 'aria-label' });
  /** It opens a part under itself: whether that is open now. */
  readonly expanded = input<boolean | null>(null);
  /** On the button itself: the host has no box to press. */
  readonly testId = input<string | null>(null);
}
