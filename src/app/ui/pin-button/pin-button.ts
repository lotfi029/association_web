import { Component, computed, input, output } from '@angular/core';
import { AmsIcon } from '@ui/icon/icon';

/**
 * Pins the thing beside it, or unpins it. It shows always; a list that wants it quiet with a mouse sets `--pin-rest: 0`
 * on its row and `1` on the row's hover. A pinned one, a focused one and any one on a touch screen (44px) stay visible.
 * A list at its limit disables it and says why in `note`. Inside a `role="menu"` (`inMenu`) it is an item of the menu.
 */
@Component({
  selector: 'ams-pin-button',
  imports: [AmsIcon],
  template: `
    <button
      type="button"
      class="ams-pin"
      [class.ams-pin--on]="on()"
      [attr.role]="inMenu() ? 'menuitemcheckbox' : null"
      [attr.aria-checked]="inMenu() ? on() : null"
      [attr.aria-pressed]="inMenu() ? null : on()"
      [attr.aria-label]="label()"
      [title]="label()"
      [disabled]="disabled()"
      (click)="toggled.emit()"
    >
      <ams-icon [name]="on() ? 'pinOff' : 'pin'" [size]="16" />
    </button>
  `,
  styleUrl: './pin-button.scss',
  host: { style: 'display: contents' },
})
export class AmsPinButton {
  /** What is pinned, as the person reads it. */
  readonly name = input.required<string>();
  readonly on = input.required<boolean>();
  readonly disabled = input(false);
  /** Why it is disabled, said after the name: «الحد 5 صفحات». */
  readonly note = input('');
  readonly inMenu = input(false);
  readonly toggled = output<void>();

  protected readonly label = computed(() => `${this.on() ? 'إلغاء تثبيت' : 'تثبيت'} ${this.name()}${this.note() ? ` (${this.note()})` : ''}`);
}
