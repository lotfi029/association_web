import { Component, computed, input } from '@angular/core';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'sm';

let nextId = 0;

/**
 * Design v2 (DesignSystem artboard): primary (accent + glow), secondary (outline), ghost, danger-outline.
 * 38px high, 32px for `size="sm"` (inside a table row or a pager only), 44px up to 900px wide; radius 10. No state changes
 * its size (association_docs#251).
 */
@Component({
  selector: 'ams-button',
  template: `
    <button
      class="ams-btn"
      [class]="'ams-btn--' + variant() + ' ams-btn--' + size()"
      [class.ams-btn--icon]="icon()"
      [class.ams-btn--busy]="busy()"
      [type]="type()"
      [disabled]="disabled() && !said()"
      [attr.aria-disabled]="held() ? 'true' : null"
      [attr.aria-busy]="busy() ? 'true' : null"
      [attr.title]="said() || null"
      [attr.aria-describedby]="said() ? whyId : null"
      [attr.aria-label]="ariaLabel()"
      [attr.aria-haspopup]="popup()"
      [attr.aria-expanded]="expanded()"
      (click)="hold($event)"
    >
      <ng-content />
    </button>
    @if (said(); as why) {
      <span class="ams-btn__why" [id]="whyId">{{ why }}</span>
    }
  `,
  styleUrl: './button.scss',
  host: { style: 'display: contents' },
})
export class AmsButton {
  readonly variant = input<ButtonVariant>('secondary');
  readonly size = input<ButtonSize>('md');
  readonly type = input<'button' | 'submit'>('button');
  readonly disabled = input(false);
  /** Why it is disabled, in Arabic. The button then stays reachable by keyboard, says this on hover and to a screen reader,
   * and still does nothing when pressed. */
  readonly reason = input<string | null | undefined>(null);
  /** Its work is running: a ring turns over the label, the size stays, and a second press does nothing. */
  readonly busy = input(false);
  /** Square button (no horizontal padding) for an icon-only control. */
  readonly icon = input(false);
  /** D0 (axe button-name): the host is `display: contents`, so an `aria-label` written on `<ams-button>` is forwarded
   * to the real <button> — an icon-only button must carry one. */
  readonly ariaLabel = input<string | null>(null, { alias: 'aria-label' });
  /** A button that opens a panel: what it opens, and whether that is open now. */
  readonly popup = input<'dialog' | 'menu' | null>(null);
  readonly expanded = input<boolean | null>(null);

  protected readonly whyId = `ams-btn-why-${nextId++}`;
  protected readonly said = computed(() => (this.disabled() && this.reason()) || '');
  /** Off, but still in the tab order. */
  protected readonly held = computed(() => this.busy() || !!this.said());

  /** A held button is not `disabled` to the browser, so its press is stopped here, before the page or the form hears it. */
  protected hold(event: Event): void {
    if (!this.held()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}
