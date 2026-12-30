import { Component, input, output } from '@angular/core';

/** On or off, and it counts at once: there is no «حفظ» after it. `on` is what is true now, so the caller moves it when the change is in.
 * A choice that waits for a save is a check box or `ams-segmented`. */
@Component({
  selector: 'ams-switch',
  template: `
    <button
      type="button"
      role="switch"
      class="ams-switch"
      [class.is-on]="on()"
      [attr.aria-checked]="on()"
      [attr.aria-label]="ariaLabel()"
      [attr.aria-disabled]="busy() ? 'true' : null"
      [attr.aria-busy]="busy() ? 'true' : null"
      (click)="press()"
    >
      <span class="ams-switch__track"><span class="ams-switch__knob"></span></span>
    </button>
  `,
  styleUrl: './switch.scss',
  host: { style: 'display: contents' },
})
export class AmsSwitch {
  readonly on = input.required<boolean>();
  /** The change is being saved: a second press does nothing, and the focus stays. */
  readonly busy = input(false);
  /** What it turns on and off. */
  readonly ariaLabel = input.required<string>({ alias: 'aria-label' });
  /** Pressed: what the person asks for. */
  readonly turned = output<boolean>();

  protected press(): void {
    if (!this.busy()) this.turned.emit(!this.on());
  }
}
