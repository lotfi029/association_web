import { Component, input } from '@angular/core';

export type PillVariant = 'success' | 'accent' | 'warning' | 'danger' | 'info' | 'archived';

/** Ported from the prototype's .pill/.p-*  — leading 6px dot, 6 status variants. */
@Component({
  selector: 'ams-pill',
  template: `
    <span class="ams-pill" [class]="'ams-pill--' + variant()">
      <ng-content />
    </span>
  `,
  styleUrl: './pill.scss',
  host: { style: 'display: contents' },
})
export class AmsPill {
  readonly variant = input<PillVariant>('accent');
}
