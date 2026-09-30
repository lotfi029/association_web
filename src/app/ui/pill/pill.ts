import { Component, input } from '@angular/core';

export type PillVariant = 'success' | 'accent' | 'warning' | 'danger' | 'info' | 'archived' | 'neutral';

/** Design v2 status pill — leading 6px dot, the six tone triples (`neutral` = `archived`). */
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
