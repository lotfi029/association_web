import { Component, input } from '@angular/core';

export type PillVariant = 'success' | 'accent' | 'warning' | 'danger' | 'info' | 'archived' | 'neutral';

/** Design v2 status pill — leading 6px dot, the six tone triples (`neutral` = `archived`). */
@Component({
  selector: 'ams-pill',
  template: `
    <span class="ams-pill" [class]="'ams-pill--' + variant()">
      <span class="ams-pill__text"><ng-content /></span>
    </span>
  `,
  styleUrl: './pill.scss',
  host: { style: 'display: contents' },
})
export class AmsPill {
  readonly variant = input<PillVariant>('accent');
}

const PRIORITY_TONES: readonly PillVariant[] = ['danger', 'warning', 'success', 'info', 'accent', 'archived', 'neutral'];

/** BS-W2: a beneficiary priority's `colorToken` (a design-token tone name the API stores) → the pill variant. A token the
 * web doesn't know (an admin typed another name) shows the neutral pill, never a raw colour. */
export function priorityVariant(colorToken: string | null | undefined): PillVariant {
  const token = (colorToken ?? '').trim().toLowerCase();
  return (PRIORITY_TONES as readonly string[]).includes(token) ? (token as PillVariant) : 'neutral';
}

/** BS-W2: the tones a priority may take, with their Arabic names (the settings card's colour select). */
export const PRIORITY_TONE_OPTIONS: readonly { readonly value: PillVariant; readonly label: string }[] = [
  { value: 'danger', label: 'أحمر' },
  { value: 'warning', label: 'برتقالي' },
  { value: 'success', label: 'أخضر' },
  { value: 'info', label: 'أزرق' },
  { value: 'accent', label: 'فيروزي' },
  { value: 'archived', label: 'رمادي' },
];
