import { Component, DOCUMENT, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import type { ValidationError } from '@angular/forms/signals';
import { AmsIcon, IconName } from '../icon/icon';
import { AmsDateInput } from './date-input';

/** `tel`: a phone number, typed with the keys of a phone and read left to right. */
export type FieldKind = 'text' | 'email' | 'tel' | 'password' | 'number' | 'date' | 'month' | 'time' | 'textarea' | 'select';

export interface FieldOption {
  /** `''` is the one reserved sentinel — selecting it emits `null` to the model, not the empty
   * string, so a nullable picker (a "بدون مدير" / "بدون قسم" option) has a real value to send. */
  readonly value: string;
  readonly label: string;
}

/**
 * Label-above-input, per the prototype's .fgroup. Implements Signal Forms' `FormValueControl<T>`
 * contract (a `value` model signal, plus `errors`/`disabled`) so it binds directly with
 * `[formField]` — see G2's note that this has to be built in from the start, not retrofitted.
 *
 * `kind="date"`/`"month"`/`"time"` keep the model as a plain string (`YYYY-MM-DD` / `YYYY-MM` / `HH:mm:ss`) — per
 * G3's date rule, DateOnly/TimeOnly never round-trip through a JS `Date`. BS-W0: `date` and `month` render the one
 * date field (`ams-date-input`: a `dd/mm/yyyy` mask plus a calendar, Latin digits); never the browser's date input.
 * `minDate`/`maxDate` (ISO) bound it. `time` stays native, in `dir="ltr"`.
 *
 * `kind="password"` has an eye button that shows what was typed, and a note while Caps Lock is on.
 */
@Component({
  selector: 'ams-field',
  imports: [AmsDateInput, AmsIcon],
  template: `
    <div class="ams-fgroup" [class.ams-fgroup--invalid]="!!shownError()">
      @if (label()) {
        <label [for]="inputId">{{ label() }}</label>
      }
      @if (hint()) {
        <span class="ams-fgroup__hint" [id]="inputId + '-hint'">{{ hint() }}</span>
      }

      @if (kind() === 'textarea') {
        <textarea
          class="ams-field"
          [attr.aria-invalid]="shownError() || invalidBy() ? 'true' : null"
          [attr.aria-describedby]="describedBy()"
          [id]="inputId"
          [attr.aria-label]="label() ? null : ariaLabel() || placeholder() || null"
          [placeholder]="placeholder()"
          [attr.maxlength]="maxChars()"
          [disabled]="disabled()"
          [value]="value() ?? ''"
          (input)="onInput($event)"
          (blur)="touched.set(true)"
        ></textarea>
      } @else if (kind() === 'select') {
        <!--
          [selected] on each option, not just [value] on the select — confirmed live (H2): a
          plain [value] binding on a select is set as part of the select element's own creation
          instructions, which Ivy runs before its @for-generated option children exist yet; the
          browser finds no matching option at that point and silently falls back to the first
          one, and nothing re-applies .value afterward since the bound expression itself never
          changes. Marking the correct option [selected] directly does not depend on that order.
        -->
        <select
          class="ams-field"
          [attr.aria-invalid]="shownError() || invalidBy() ? 'true' : null"
          [attr.aria-describedby]="describedBy()"
          [id]="inputId"
          [attr.aria-label]="label() ? null : ariaLabel() || placeholder() || null"
          [disabled]="disabled()"
          [value]="value() ?? ''"
          (change)="onSelectChange($event)"
          (blur)="touched.set(true)"
        >
          <!-- W1 (M9.5 G6): nothing chosen → a disabled «— اختر —» (or a real «بدون» for an optional select). -->
          @if (placeholderOption(); as ph) {
            <option value="" [disabled]="!optional()" [selected]="(value() ?? '') === ''">{{ ph }}</option>
          }
          @for (opt of options(); track opt.value) {
            <option [value]="opt.value" [selected]="opt.value === (value() ?? '')">{{ opt.label }}</option>
          }
        </select>
      } @else if (kind() === 'date' || kind() === 'month') {
        <ams-date-input
          [mode]="kind() === 'month' ? 'month' : 'date'"
          [inputId]="inputId"
          [ariaLabel]="label() ? null : ariaLabel() || placeholder() || null"
          [disabled]="disabled()"
          [minDate]="minDate()"
          [maxDate]="maxDate()"
          [startView]="startView()"
          [value]="dateValue()"
          (valueChange)="onDateChange($event)"
          (blurred)="touched.set(true)"
          (textCleared)="textCleared.emit()"
        />
      } @else {
        <span class="ams-fgroup__box" [class.ams-fgroup__box--start]="icon()" [class.ams-fgroup__box--end]="kind() === 'password'">
          @if (icon(); as name) {
            <ams-icon class="ams-fgroup__icon" [name]="name" />
          }
          <input
            class="ams-field"
            [attr.autocomplete]="autocomplete()"
            [attr.aria-invalid]="shownError() || invalidBy() ? 'true' : null"
            [attr.aria-describedby]="describedBy()"
            [attr.dir]="kind() === 'time' || kind() === 'tel' || ltr() ? 'ltr' : null"
            [id]="inputId"
            [attr.aria-label]="label() ? null : ariaLabel() || placeholder() || null"
            [type]="kind() === 'password' && shown() ? 'text' : kind()"
            [placeholder]="placeholder()"
            [disabled]="disabled()"
            [value]="value() ?? ''"
            [attr.inputmode]="kind() === 'number' && (minValue() ?? -1) >= 0 ? 'decimal' : null"
            [attr.maxlength]="maxChars()"
            [attr.step]="step()"
            [attr.min]="minValue()"
            [attr.max]="maxValue()"
            (input)="onInput($event)"
            (blur)="touched.set(true)"
          />
          @if (kind() === 'password') {
            <!-- mousedown is held back, so the text keeps the focus and its caret. -->
            <button
              type="button"
              class="ams-fgroup__eye"
              [disabled]="disabled()"
              [attr.aria-label]="eyeLabel()"
              [title]="eyeLabel()"
              (mousedown)="$event.preventDefault()"
              (click)="shown.set(!shown())"
            >
              <ams-icon [name]="shown() ? 'eye' : 'eyeOff'" />
            </button>
          }
        </span>
        @if (kind() === 'password') {
          <span class="ams-fgroup__caps" role="status">
            @if (capsLock()) {
              زر الحروف الكبيرة <bdi dir="ltr">Caps Lock</bdi> مفعّل.
            }
          </span>
        }
      }

      @if (errorText(); as msg) {
        <span class="ams-fgroup__error" [id]="inputId + '-err'" [attr.data-field-error]="shownError() ? '' : null">{{ msg }}</span>
      }
    </div>
  `,
  styleUrl: './field.scss',
  host: { style: 'display: block' },
})
export class AmsField<TValue extends string | number | null = string> {
  private static nextId = 0;
  protected readonly inputId = `ams-field-${AmsField.nextId++}`;

  readonly label = input<string>('');
  /** D0 (axe label): a field with no visible label (a toolbar search) is named by this, else by its placeholder. */
  readonly ariaLabel = input<string | null>(null, { alias: 'aria-label' });
  readonly hint = input<string>('');
  readonly kind = input<FieldKind>('text');
  readonly placeholder = input<string>('');
  /** Text stored in Latin letters (an English name): typed and read left to right, under its Arabic label. */
  readonly ltr = input(false);
  /** A one-line text field only: what the browser may fill in (`username`, `current-password`, `new-password`). */
  readonly autocomplete = input<string | null>(null);
  /** A one-line text field only: a picture at the start of the box. It says nothing the label does not. */
  readonly icon = input<IconName | null>(null);
  /** `kind="select"` only. */
  readonly options = input<readonly FieldOption[]>([]);
  /** M9 F14: `kind="number"` only — sets the native `<input>`'s own `step`/`min`/`max` attributes
   * (spinner granularity + browser-level validation UI), e.g. `step="0.001"` for a
   * fractional-quantity field or `step="1"` for a whole-number one. `null`/unset omits the
   * attribute entirely rather than writing a literal `"null"`. Named `minValue`/`maxValue`, not
   * the bare `min`/`max` a first attempt used — Angular Signal Forms' `[formField]` directive
   * auto-binds schema-derived constraint metadata onto any `min`/`max`/`minlength`/`maxlength`
   * input it finds on a `FormValueControl`, which broke type inference on every *other* `AmsField`
   * usage in the app the moment those two names existed here (confirmed live: `ng build` failed
   * on unrelated string fields like the login form's password input). */
  readonly step = input<number | null>(null);
  /** W1 (M9.5 G6): `kind="select"` only. An optional select offers a selectable «بدون» (→ null); a required one shows a
   * disabled «— اختر —» until something is picked, and auto-picks the only option when there is just one. */
  readonly optional = input(false);
  readonly emptyLabel = input<string | null>(null);
  /** From zero up, a phone shows the keyboard of digits only (it has no minus sign). */
  readonly minValue = input<number | null>(null);
  readonly maxValue = input<number | null>(null);
  /** BS-W0: `kind="date"`/`"month"` only — ISO bounds (not `min`/`max`: see `minValue`'s note on Signal Forms). */
  readonly minDate = input<string | null>(null);
  readonly maxDate = input<string | null>(null);
  /** `kind="date"` only: `'year'` opens an empty field's calendar on the years (a birth date). */
  readonly startView = input<'day' | 'year'>('day');
  /** A text field, of one line or more: the most characters it takes (not `maxLength`: see `step`'s note on Signal Forms). */
  readonly maxChars = input<number | null>(null);

  // FormValueControl<TValue> contract — Signal Forms' [formField] binds directly to these.
  readonly value = model<TValue>('' as TValue);
  /** `kind="date"`/`"month"` only: the user removed all the text (an unfinished date also has the value ''). */
  readonly textCleared = output<void>();
  readonly errors = input<readonly ValidationError.WithOptionalFieldTree[]>([]);
  readonly disabled = input(false);
  /** RD2 (redesign v2, plan §5b.1): an error message from the host (a wizard step's check, a server 400/409) - shown at
   * once (no blur needed) with a red border and `aria-invalid`, and hidden again as soon as the user edits the field. */
  readonly error = input<string | null>(null);
  /** The id of a message elsewhere on the page that refuses this field (one sentence about two fields: a sign-in): the
   * field is marked wrong and the message is read with it. The host clears it. */
  readonly invalidBy = input<string | null>(null);
  private readonly editedSinceError = signal(false);
  protected readonly shownError = computed(() => (this.editedSinceError() ? null : this.error()));

  /** The `Field` directive auto-binds `errors` the instant a required-but-empty field is
   * created — before the user has touched it. Signal Forms has no `touched` input on the
   * `FormValueControl` contract to receive that state automatically, so this is tracked locally
   * from `(blur)` and gates display: a pristine field shouldn't greet the user with "required"
   * before they've had a chance to type anything. */
  protected readonly touched = signal(false);

  /** `kind="password"` only: the typed text is readable. */
  protected readonly shown = signal(false);
  protected readonly eyeLabel = computed(() => `${this.shown() ? 'إخفاء' : 'إظهار'} ${this.label() || 'كلمة المرور'}`);

  /** `kind="password"` only: Caps Lock was on at the last key pressed in this field. A key pressed anywhere else clears it. */
  protected readonly capsLock = signal(false);

  /** W1 (G6): the placeholder text, or null when the caller already supplies its own `''` option. */
  protected readonly placeholderOption = computed(() => {
    if (this.kind() !== 'select' || this.options().some((o) => o.value === '')) return null;
    if (this.optional()) return this.emptyLabel() ?? 'بدون';
    return (this.value() ?? '') === '' ? (this.emptyLabel() ?? '— اختر —') : null;
  });

  /** The model as `ams-date-input` takes it. */
  protected readonly dateValue = computed(() => String(this.value() ?? ''));

  constructor() {
    const document = inject(DOCUMENT);
    effect((onCleanup) => {
      if (this.kind() !== 'password') return;
      const read = (event: Event): void => {
        const here = (event.target as Element | null)?.id === this.inputId;
        // A browser filling a saved password sends a plain `Event` here, with no modifiers.
        this.capsLock.set(here && event instanceof KeyboardEvent && event.getModifierState('CapsLock'));
      };
      const listening = new AbortController();
      document.addEventListener('keydown', read, { signal: listening.signal });
      document.addEventListener('keyup', read, { signal: listening.signal });
      onCleanup(() => listening.abort());
    });
    // W1 (G6): a required select with exactly one option picks it (the model gets the id, not only the view).
    // RD2: a new host error shows again even if the user edited after the previous one.
    effect(() => {
      this.error();
      untracked(() => this.editedSinceError.set(false));
    });
    effect(() => {
      if (this.kind() !== 'select' || this.optional() || this.disabled()) return;
      const options = this.options();
      if (options.length === 1 && options[0].value !== '' && (this.value() ?? '') === '') {
        this.value.set(options[0].value as TValue);
      }
    });
  }

  protected get errorText(): () => string | null {
    return () => {
      const own = this.shownError();
      if (own) return own;
      if (!this.touched()) return null;
      const list = this.errors();
      if (list.length === 0) return null;
      // The Field directive already resolves server + client validators onto this list; the
      // Arabic text itself comes from ar.json via the message shown at the call site (G3) — this
      // component only renders whatever string it is handed.
      const first = list[0] as unknown as { message?: string };
      return typeof first?.message === 'string' ? first.message : null;
    };
  }

  /** Everything written about this field, by id, so that it is read with it. */
  protected describedBy(): string | null {
    const ids = [this.hint() && `${this.inputId}-hint`, this.invalidBy(), this.errorText() && `${this.inputId}-err`];
    return ids.filter(Boolean).join(' ') || null;
  }

  protected onInput(event: Event): void {
    if (this.error()) this.editedSinceError.set(true);
    const target = event.target as HTMLInputElement | HTMLTextAreaElement;
    if (this.kind() === 'number') {
      // M9 F14/C5: clearing the field must produce a real `null`, not `numeric ?? ''` collapsing
      // it back to the empty string (which then serializes as `"null"`/`NaN` wherever a caller
      // sends it straight through as a number) — a caller checking for a falsy required field
      // already treats `null` as "not filled in" the same way.
      const numeric = target.value === '' ? null : Number(target.value);
      this.value.set(numeric as TValue);
    } else {
      this.value.set(target.value as TValue);
    }
  }

  /** `''` (the reserved sentinel — see `FieldOption.value`'s own doc) becomes `null`, not the
   * empty string, so a "بدون مدير"-style option round-trips to a real `null` in the write body. */
  protected onDateChange(value: string): void {
    if (this.error()) this.editedSinceError.set(true);
    this.value.set(value as unknown as TValue);
  }

  protected onSelectChange(event: Event): void {
    if (this.error()) this.editedSinceError.set(true);
    const target = event.target as HTMLSelectElement;
    this.value.set((target.value === '' ? null : target.value) as TValue);
  }
}
