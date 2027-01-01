import { Component, inject } from '@angular/core';
import { PushDevice } from '@core/notifications/push-device';
import { AmsSwitch } from '@ui/switch/switch';
import { IphoneGuide } from '../iphone-guide';
import { pushProblemText } from '../push-words';

/** «الإشعارات على هذا الجهاز» (association_docs#307): web push on this device, on or off for the person. */
@Component({
  selector: 'app-push-this-device',
  imports: [AmsSwitch, IphoneGuide],
  template: `
    @if (device.available()) {
      <div class="ns__row ns__row--device" data-testid="push-device">
        <span class="ns__words">
          <span class="ns__name">الإشعارات على هذا الجهاز</span>
          <span class="ns__when" role="status">
            @if (device.problem(); as problem) {
              <span [class.ns__error]="problem !== 'not-on-home-screen'">{{ problemText(problem) }}</span>
            } @else if (device.isOn() === null) {
              لم تُعرف حالته بعد.
            } @else {
              تظهر الإشعارات على شاشة هذا الجهاز حتى بعد خروجك التلقائي.
            }
          </span>
        </span>
        @if (device.canTurnOn() && device.isOn() !== null) {
          <ams-switch [on]="device.isOn() === true" [busy]="device.busy()" aria-label="الإشعارات على هذا الجهاز" (turned)="turn($event)" />
        } @else if (device.problem() === 'not-on-home-screen') {
          <app-iphone-guide />
        }
      </div>
    }
  `,
  styleUrl: './settings-rows.scss',
})
export class PushThisDevice {
  protected readonly device = inject(PushDevice);

  protected readonly problemText = pushProblemText;

  protected turn(isOn: boolean): void {
    void (isOn ? this.device.turnOn() : this.device.turnOff());
  }
}
