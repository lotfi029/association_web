import { Component, computed, input, linkedSignal, model, signal } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsPill } from '@ui/pill/pill';

export interface CheckListOption {
  readonly value: string;
  readonly label: string;
  /** Shown but not checkable unless already checked (an inactive case type a beneficiary still holds). */
  readonly disabled?: boolean;
  /** A second line under the label. With one, the options are full rows under each other, not chips. */
  readonly note?: string;
  /** Numbers in Latin letters at the start of that line, each read left to right and never broken in two. */
  readonly codes?: readonly string[];
  /** A word of warning at the end of the option. */
  readonly mark?: string;
  /** Held for good: it is not taken off here (the `note` says why). */
  readonly locked?: boolean;
}

let checkListIds = 0;

/**
 * BS-W2: a multi-select as a group of native checkboxes — keyboard-operable as is (Tab to each box, Space toggles), named
 * by its legend. `min`/`max` bound the choice: at `max` the unchecked boxes are disabled; the Arabic error shows once the
 * group was touched and the count is below `min`. A search box filters the options when there are more than `searchAt`.
 * The model is the ids in the options' order.
 */
@Component({
  selector: 'ams-check-list',
  imports: [AmsButton, AmsPill],
  template: `
    <fieldset
      class="ams-checks"
      [class.ams-checks--rows]="rows()"
      [class.ams-checks--open]="whole() || first() !== null || atOnce() !== null"
      [class.ams-checks--whole]="whole()"
      [attr.aria-describedby]="errorText() ? hintId + ' ' + hintId + '-err' : hintId"
      [disabled]="disabled()"
    >
      <legend>{{ label() }}</legend>
      @if (options().length > searchAt() || options().length > (atOnce() ?? searchAt())) {
        <input
          #box
          class="ams-field"
          type="search"
          [attr.aria-label]="'بحث في ' + label()"
          placeholder="بحث…"
          [value]="query()"
          (input)="query.set(box.value)"
        />
      }
      <div class="ams-checks__list">
        @for (o of visible(); track o.value) {
          <label class="ams-checks__row" [class.ams-checks__row--off]="isDisabled(o)">
            <input
              #tick
              type="checkbox"
              [checked]="isChecked(o.value)"
              [disabled]="isDisabled(o)"
              (change)="toggle(o.value, tick.checked)"
              (blur)="touched.set(true)"
            />
            @if (o.note) {
              <span class="ams-checks__text"><strong>{{ o.label }}</strong><span>@for (code of o.codes; track $index) {<bdi class="ams-checks__code" dir="ltr">{{ code }}</bdi> · }{{ o.note }}</span></span>
            } @else {
              <span>{{ o.label }}</span>
            }
            @if (o.mark) {
              <ams-pill variant="warning">{{ o.mark }}</ams-pill>
            }
          </label>
        } @empty {
          <span class="ams-checks__empty">{{ emptyText() }}</span>
        }
      </div>
      @if (atOnce() !== null && hidden() > 0) {
        <span class="ams-checks__hint">يظهر {{ visible().length }} من {{ matching().length }}. ابحث لترى الباقي.</span>
      } @else if (hidden() > 0) {
        <ams-button (click)="shown.update(showMore)">عرض المزيد ({{ hidden() }})</ams-button>
      }
      <span class="ams-checks__hint ams-checks__chosen" [id]="hintId" [attr.role]="summary() ? 'status' : null">{{ summary() ?? hint() }}</span>
      @if (errorText(); as msg) {
        <span class="ams-fgroup__error" [id]="hintId + '-err'" role="alert">{{ msg }}</span>
      }
    </fieldset>
  `,
  styleUrl: './check-list.scss',
  host: { style: 'display: block' },
})
export class AmsCheckList {
  readonly label = input.required<string>();
  readonly options = input<readonly CheckListOption[]>([]);
  readonly min = input(0);
  readonly max = input(Number.POSITIVE_INFINITY);
  readonly searchAt = input(8);
  /** The most rows shown at once, besides the chosen ones; the search finds the rest. The list then has no scrolling of its own: for a
   * long one inside a window, which scrolls itself. `null` = every option, in a box that scrolls. */
  readonly atOnce = input<number | null>(null);
  readonly disabled = input(false);
  /** Show the error before any interaction (a submit was tried). */
  readonly showErrors = input(false);
  /** An error of the page (what its own check or the server refused): shown at once, in place of the list's own. The page clears it. */
  readonly error = input<string | null>(null);
  /** Every option is in sight, for a long list in a window: the window scrolls and the list in it does not. What is chosen stays at the
   * window's end while the options pass. */
  readonly whole = input(false);
  readonly emptyText = input('لا خيارات.');
  /** What is chosen, in place of the count: for a caller that narrows `options` itself, so a choice out of sight is named. */
  readonly summary = input<string | null>(null);
  /** In a window that scrolls: this many options, the rest with «عرض المزيد», and no scrolling area of the list's own. For a
   * list that may hold hundreds, `atOnce` instead. */
  readonly first = input<number | null>(null);
  readonly value = model<readonly string[]>([]);
  protected readonly rows = computed(() => this.options().some((o) => o.note));

  protected readonly hintId = `ams-checks-hint-${++checkListIds}`;
  protected readonly query = signal('');
  protected readonly touched = signal(false);

  /** What the search finds, by both lines of an option; the chosen ones stay in sight, but for a list that shows a few at once. */
  protected readonly matching = computed(() => {
    const q = this.query().trim();
    if (!q) return this.options();
    const keep = this.atOnce() === null;
    return this.options().filter((o) => o.label.includes(q) || o.note?.includes(q) || o.codes?.some((code) => code.includes(q)) || (keep && this.isChecked(o.value)));
  });
  /** How many are on screen; other options start again. */
  protected readonly shown = linkedSignal<number>(() => {
    this.options();
    return this.first() ?? Number.POSITIVE_INFINITY;
  });
  protected readonly showMore = (n: number): number => n + 20;
  protected readonly visible = computed(() => {
    const most = this.atOnce();
    return most === null ? this.matching().slice(0, this.shown()) : this.matching().filter((o, i) => i < most || this.isChecked(o.value));
  });
  protected readonly hidden = computed(() => this.matching().length - this.visible().length);

  protected readonly hint = computed(() => {
    const n = this.value().length;
    const max = this.max();
    return Number.isFinite(max) ? `المختار ${n} من ${max} كحد أقصى` : `المختار ${n}`;
  });

  readonly errorText = computed(() => {
    const said = this.error();
    if (said) return said;
    if (!this.touched() && !this.showErrors()) return null;
    const n = this.value().length;
    if (n < this.min()) return this.min() === 1 ? 'اختر خيارًا واحدًا على الأقل.' : `اختر ${this.min()} على الأقل.`;
    if (n > this.max()) return `الحد الأقصى ${this.max()}.`;
    return null;
  });

  protected isChecked(value: string): boolean {
    return this.value().includes(value);
  }

  protected isDisabled(o: CheckListOption): boolean {
    if (this.isChecked(o.value)) return !!o.locked;
    return !!o.disabled || this.value().length >= this.max();
  }

  protected toggle(value: string, checked: boolean): void {
    this.touched.set(true);
    const set = new Set(this.value());
    if (checked) set.add(value);
    else set.delete(value);
    const order = this.options().map((o) => o.value);
    this.value.set([...set].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  }
}
