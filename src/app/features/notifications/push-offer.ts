import { Component, inject, output, signal } from '@angular/core';
import { PushDevice } from '@core/notifications/push-device';
import { AmsButton } from '@ui/button/button';
import { readJson, writeJson } from '@util/safe-storage';
import { IphoneGuide } from './iphone-guide';
import { pushProblemText } from './push-words';

/** «ليس الآن» was pressed in this browser, by whoever uses it: the line does not come back, and the switch in the settings stays. */
const LATER_KEY = 'ams.push.later';

/** The line in the list that offers the notifications on this device (association_docs#307). */
@Component({
  selector: 'app-push-offer',
  imports: [AmsButton, IphoneGuide],
  template: `
    @if (device.available() && device.isOn() === false && !later()) {
      <section class="po" data-testid="push-offer">
        <p class="po__text" role="status">
          @if (device.problem(); as problem) {
            {{ problemText(problem) }}
          } @else {
            فعّل الإشعارات على هذا الجهاز لتصلك حتى والنظام مغلق.
          }
        </p>
        <div class="po__buttons">
          @if (device.canTurnOn()) {
            <ams-button [busy]="device.busy()" (click)="turnOn()">تفعيل</ams-button>
          } @else if (device.problem() === 'not-on-home-screen') {
            <app-iphone-guide />
          }
          <ams-button (click)="notNow()">ليس الآن</ams-button>
        </div>
      </section>
    }
  `,
  styles: `
    .po {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s2) var(--s4);
      margin-block-end: var(--s2);
      padding: var(--s3) var(--s4);
      border: 1px solid var(--accent-bd);
      border-radius: var(--r-btn);
      background: var(--accent-bg);
    }

    .po__text { flex: 1 1 240px; margin: 0; color: var(--text); font-size: var(--fs-body); }
    .po__buttons { display: flex; gap: var(--s2); }
  `,
})
export class PushOffer {
  protected readonly device = inject(PushDevice);
  /** The person's press took the line away, and with it the button that had the focus. */
  readonly gone = output<void>();

  protected readonly problemText = pushProblemText;
  protected readonly later = signal(readJson<unknown>(LATER_KEY, false) === true);

  protected notNow(): void {
    writeJson(LATER_KEY, true);
    this.later.set(true);
    this.gone.emit();
  }

  protected async turnOn(): Promise<void> {
    await this.device.turnOn();
    if (this.device.isOn() !== false) this.gone.emit();
  }
}
