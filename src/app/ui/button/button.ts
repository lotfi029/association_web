import { Component, input } from '@angular/core';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'sm';

/**
 * Ported from the prototype's .btn/.btn-primary/.btn-ghost/.btn-danger/.btn-sm/.btn-icon rules.
 * 38px default height (32px for `size="sm"`), border by default — no shadow, per G2's rule that
 * only the drawer and the column popover float.
 */
@Component({
  selector: 'ams-button',
  template: `
    <button
      class="ams-btn"
      [class]="'ams-btn--' + variant() + ' ams-btn--' + size()"
      [class.ams-btn--icon]="icon()"
      [type]="type()"
      [disabled]="disabled()"
    >
      <ng-content />
    </button>
  `,
  styleUrl: './button.scss',
  host: { style: 'display: contents' },
})
export class AmsButton {
  readonly variant = input<ButtonVariant>('secondary');
  readonly size = input<ButtonSize>('md');
  readonly type = input<'button' | 'submit'>('button');
  readonly disabled = input(false);
  /** Square button (no horizontal padding) for an icon-only control. */
  readonly icon = input(false);
}
