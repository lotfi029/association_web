import { Component, computed, input } from '@angular/core';
import { BRAND_MARK_PATH } from './brand-mark-path';

const BOX = { width: 280, height: 510 };

/**
 * The association's logo as one drawing: sharp at any size, in the colour of the text around it (dark teal in the menu,
 * white on a dark ground). Decorative: the association's name is written beside it, so a screen reader hears the name only.
 */
@Component({
  selector: 'ams-brand-mark',
  template: `
    <svg [attr.width]="width()" [attr.height]="height()" [attr.viewBox]="viewBox" aria-hidden="true" focusable="false">
      <path fill="currentColor" fill-rule="evenodd" [attr.d]="path" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      line-height: 0;
    }
  `,
})
export class AmsBrandMark {
  /** Drawn height in px; the width follows the drawing's own proportions. */
  readonly height = input(50);

  protected readonly path = BRAND_MARK_PATH;
  protected readonly viewBox = `0 0 ${BOX.width} ${BOX.height}`;
  protected readonly width = computed(() => Math.round((this.height() * BOX.width) / BOX.height));
}
