import { Component, input, output } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';

/** DS: the one loading look - the words, then quiet bars where the rows will be. */
@Component({
  selector: 'ams-loading',
  template: `
    <p class="ams-load__text" role="status">جارٍ التحميل…</p>
    <div aria-hidden="true">
      @for (b of bars; track $index) {
        <div class="ams-load__row"><span [style.width.%]="b"></span><span [style.width.%]="b / 2"></span></div>
      }
    </div>
  `,
  styleUrl: './load-state.scss',
  host: { class: 'ams-load', 'data-testid': 'loading' },
})
export class AmsLoading {
  protected readonly bars = [38, 30, 44];
}

/** DS: the one failure look - what failed, and always «إعادة المحاولة». */
@Component({
  selector: 'ams-load-error',
  imports: [AmsButton, AmsIcon],
  template: `
    <ams-icon class="ams-load__icon" name="alert" [size]="28" />
    <strong>{{ message() }}</strong>
    @if (hint()) {
      <p>{{ hint() }}</p>
    }
    <ams-button variant="secondary" (click)="retried.emit()" data-testid="load-retry">إعادة المحاولة</ams-button>
  `,
  styleUrl: './load-state.scss',
  host: { class: 'ams-load ams-load--center', role: 'alert' },
})
export class AmsLoadError {
  readonly message = input.required<string>();
  /** What to do about it, under the message; empty when the message is the server's own sentence. */
  readonly hint = input('تحقق من الاتصال، ثم حاول مرة أخرى.');
  readonly retried = output<void>();
}
