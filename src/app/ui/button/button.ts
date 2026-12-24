import { Component, input } from '@angular/core';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'sm';

/**
 * Design v2 (DesignSystem artboard): primary (accent + glow), secondary (outline), ghost, danger-outline.
 * 38px default height (32px for `size="sm"`), radius 10; only the primary carries a shadow (the accent glow).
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
      [attr.aria-label]="ariaLabel()"
      [attr.aria-haspopup]="popup()"
      [attr.aria-expanded]="expanded()"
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
  /** D0 (axe button-name): the host is `display: contents`, so an `aria-label` written on `<ams-button>` is forwarded
   * to the real <button> — an icon-only button must carry one. */
  readonly ariaLabel = input<string | null>(null, { alias: 'aria-label' });
  /** A button that opens a panel: what it opens, and whether that is open now. */
  readonly popup = input<'dialog' | 'menu' | null>(null);
  readonly expanded = input<boolean | null>(null);
}
