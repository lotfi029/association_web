import { Component, inject } from '@angular/core';
import { ToastBus } from '@util/toast-bus';

/**
 * Ported from the prototype's #toast/.toast — fixed to the bottom center, dark background. One
 * instance lives in the app shell (layout/); every screen calls `ToastBus.show()`. Each message
 * is a `<button>` (dismiss on click) rather than a `<div>` with a click handler, so it is
 * keyboard-operable without extra ARIA wiring.
 */
@Component({
  selector: 'ams-toast',
  template: `
    <div class="ams-toast-stack">
      @for (message of bus.messages(); track message.id) {
        @if (message.action; as a) {
          <div class="ams-toast" [class]="'ams-toast--' + message.kind" role="status">
            <span>{{ message.text }}</span>
            <button type="button" class="ams-toast__action" (click)="a.run(); bus.dismiss(message.id)">{{ a.label }}</button>
            <button type="button" class="ams-toast__close" aria-label="إغلاق" (click)="bus.dismiss(message.id)">×</button>
          </div>
        } @else {
        <button
          type="button"
          class="ams-toast"
          [class]="'ams-toast--' + message.kind"
          (click)="bus.dismiss(message.id)"
        >
          {{ message.text }}
        </button>
        }
      }
    </div>
  `,
  styleUrl: './toast.scss',
  host: { style: 'display: contents' },
})
export class AmsToast {
  protected readonly bus = inject(ToastBus);
}
