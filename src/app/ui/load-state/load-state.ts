import { Component, computed, input, output } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';

const WIDTHS = [38, 30, 44];

/** DS: the one loading look - the words, then quiet bars where the rows will be. With `rows` it takes the room of that many rows of
 * `rowHeight` under titles of `head`, so nothing moves when the data comes. */
@Component({
  selector: 'ams-loading',
  template: `
    <p class="ams-load__text" role="status" [style.height.px]="rows() === null ? null : head() || rowHeight()">جارٍ التحميل…</p>
    @if (!compact()) {
      <ul aria-hidden="true">
        @for (width of bars(); track $index) {
          <li class="ams-load__row" [style.height.px]="rows() === null ? null : rowHeight()"><span [style.width.%]="width"></span><span [style.width.%]="width / 2"></span></li>
        }
      </ul>
    }
  `,
  styleUrl: './load-state.scss',
  host: { class: 'ams-load', '[class.ams-load--compact]': 'compact()', '[class.ams-load--rows]': 'rows() !== null', 'data-testid': 'loading' },
})
export class AmsLoading {
  /** The words alone, for one part of a card. */
  readonly compact = input(false);
  /** How many rows will be there; without it, a few bars. */
  readonly rows = input<number | null>(null);
  readonly rowHeight = input(76);
  /** The height of what stands over the rows (the column titles), where the words are; 0 = the words take the first row's place. */
  readonly head = input(0);
  protected readonly bars = computed(() => {
    const rows = this.rows();
    return rows === null ? WIDTHS : Array.from({ length: this.head() ? rows : rows - 1 }, (_, i) => WIDTHS[i % WIDTHS.length]);
  });
}

/** DS: the one failure look - what failed, and always «إعادة المحاولة». */
@Component({
  selector: 'ams-load-error',
  imports: [AmsButton, AmsIcon],
  template: `
    <ams-icon class="ams-load__icon" name="alert" [size]="compact() ? 20 : 28" />
    <strong>{{ message() }}</strong>
    @if (hint() && !compact()) {
      <p>{{ hint() }}</p>
    }
    <ams-button variant="secondary" (click)="retried.emit()" data-testid="load-retry">إعادة المحاولة</ams-button>
  `,
  styleUrl: './load-state.scss',
  host: { class: 'ams-load ams-load--center', '[class.ams-load--compact]': 'compact()', role: 'alert' },
})
export class AmsLoadError {
  readonly message = input.required<string>();
  /** What to do about it, under the message; empty when the message is the server's own sentence. */
  readonly hint = input('تحقق من الاتصال، ثم حاول مرة أخرى.');
  /** One line with no hint, for one part of a card. */
  readonly compact = input(false);
  readonly retried = output<void>();
}
