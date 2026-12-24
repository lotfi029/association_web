import { Component, computed, input, output } from '@angular/core';
import { AmsIcon } from '@ui/icon/icon';

/**
 * Pins the thing beside it, or unpins it. It shows always; a list that wants it quiet with a mouse sets `--pin-rest: 0`
 * on its row and `1` on the row's hover. A pinned one, a focused one and any one on a touch screen (44px) stay visible.
 */
@Component({
  selector: 'ams-pin-button',
  imports: [AmsIcon],
  template: `
    <button type="button" class="ams-pin" [class.ams-pin--on]="on()" [attr.aria-pressed]="on()" [attr.aria-label]="label()" [title]="label()" (click)="toggled.emit()">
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
  readonly toggled = output<void>();

  protected readonly label = computed(() => `${this.on() ? 'إلغاء تثبيت' : 'تثبيت'} ${this.name()}`);
}
