import { CdkTrapFocus } from '@angular/cdk/a11y';
import { Component, ElementRef, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import {
  dateInputText,
  formatDateOnly,
  formatMonth,
  isolate,
  maskDateDigits,
  monthInputText,
  parseDateText,
  parseMonthText,
  todayCairo,
} from '@util/date';
import { AmsIcon } from '@ui/icon/icon';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useFixedPopup } from '@ui/overlay/fixed-popup';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { tellChosen } from '@ui/overlay/typed-work';
import { AmsCalendar } from './calendar';

let dateInputIds = 0;

/**
 * BS-W0: the one date field (`ams-field kind="date"` / `kind="month"`), replacing the browser's native date input.
 * - a text input in `dir="ltr"` with a `dd/mm/yyyy` mask (`mm/yyyy` for a month), Latin digits; it accepts a paste of
 *   `dd/mm/yyyy`, `yyyy-mm-dd` or Arabic-Indic digits; a month reads «أكتوبر 2026» while the field is not being edited;
 * - the calendar button (inline start) opens the shared `ams-calendar` (design د) in a dialog (named, focus trapped and
 *   returned, Escape only on top); `startView="year"` opens an empty birth date on the years;
 * - `externalPicker`: the button emits `openRequest` instead, so `ams-date-range` can open its one range calendar;
 * - the model is ISO (`YYYY-MM-DD` / `YYYY-MM`), or `''` while the text is empty, incomplete or not a real date — the
 *   caller's required check then catches it. `minDate`/`maxDate` (ISO) disable days outside and refuse a typed one.
 * The box itself is the global `.ams-field` (src/styles/_field.scss).
 */
@Component({
  selector: 'ams-date-input',
  imports: [CdkTrapFocus, AmsIcon, AmsCalendar],
  template: `
    <div class="ams-date" (focusout)="onFocusOut($event)">
      <input
        #text
        class="ams-field ams-date__text"
        dir="ltr"
        [attr.inputmode]="showMonthName() ? null : 'numeric'"
        autocomplete="off"
        [attr.data-date]="mode()"
        [id]="inputId()"
        [attr.aria-label]="ariaLabel()"
        [attr.aria-invalid]="invalid() ? 'true' : null"
        [placeholder]="mode() === 'date' ? 'يوم/شهر/سنة' : 'شهر/سنة'"
        [disabled]="disabled()"
        [value]="shownText()"
        (focus)="editing.set(true)"
        (blur)="editing.set(false)"
        (input)="onType($event)"
        (paste)="onPaste($event)"
        (keydown)="onTextKey($event)"
      />
      <button
        type="button"
        class="ams-date__btn"
        [disabled]="disabled()"
        [attr.aria-label]="mode() === 'date' ? 'اختر التاريخ' : 'اختر الشهر'"
        [attr.aria-expanded]="externalPicker() ? null : open()"
        (click)="toggleOpen()"
      >
        <ams-icon name="calendar" [size]="16" />
      </button>

      @if (open()) {
        <div
          class="ams-date__pop"
          role="dialog"
          aria-modal="true"
          [attr.aria-labelledby]="titleId"
          cdkTrapFocus
          [cdkTrapFocusAutoCapture]="true"
          (keydown.escape)="onEscape($event)"
        >
          <ams-calendar
            [mode]="mode()"
            [value]="value()"
            [minDate]="minDate()"
            [maxDate]="maxDate()"
            [startView]="startView()"
            [titleId]="titleId"
            (picked)="pick($event)"
          />
          <div class="ams-date__foot">
            <button type="button" class="ams-date__link" [disabled]="todayDisabled()" (click)="pick(mode() === 'date' ? today : today.slice(0, 7))">
              {{ mode() === 'date' ? 'اليوم' : 'هذا الشهر' }}
            </button>
            <button type="button" class="ams-date__link" (click)="close()">إغلاق</button>
          </div>
        </div>
      }
    </div>
    @if (invalid()) {
      <span class="ams-fgroup__error">{{ invalidText() }}</span>
    }
  `,
  styleUrl: './date-input.scss',
  host: { style: 'display: block' },
})
export class AmsDateInput {
  readonly mode = input<'date' | 'month'>('date');
  readonly inputId = input<string>(`ams-date-${++dateInputIds}`);
  readonly ariaLabel = input<string | null>(null);
  readonly disabled = input(false);
  /** ISO bounds (`YYYY-MM-DD`, or `YYYY-MM` for a month); a day outside is disabled and a typed one refused. */
  readonly minDate = input<string | null>(null);
  readonly maxDate = input<string | null>(null);
  /** `'year'`: an empty field's calendar opens on the years (a birth date). */
  readonly startView = input<'day' | 'year'>('day');
  /** The calendar button emits `openRequest` instead of opening this field's own calendar (`ams-date-range`). */
  readonly externalPicker = input(false);
  readonly value = model<string>('');
  readonly blurred = output<void>();
  readonly openRequest = output<void>();
  /** The user removed the last of the text. `value` is '' from the first missing digit, so it cannot tell the two apart. */
  readonly textCleared = output<void>();

  protected readonly titleId = `ams-date-title-${++dateInputIds}`;
  protected readonly today = todayCairo();

  protected readonly open = signal(false);
  protected readonly textValue = signal('');
  /** The text input has focus: a month shows its `mm/yyyy` text, otherwise its name. */
  protected readonly editing = signal(false);
  /** Set when the typed text is complete but not a real date / outside the bounds. */
  protected readonly invalid = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly textEl = viewChild<ElementRef<HTMLInputElement>>('text');
  private readonly overlay = useOverlay(() => this.open(), 'date-input');

  constructor() {
    useFocusReturn(() => this.open());
    useFixedPopup(() => this.open(), '.ams-date', '.ams-date__pop', 320);
    // The model → the text, unless the text already means this value (mid-typing keeps the user's own text).
    effect(() => {
      const iso = this.value() ?? '';
      untracked(() => {
        if (this.parse(this.textValue()) === iso && iso !== '') return;
        if (iso === '' && this.textValue() !== '' && this.parse(this.textValue()) === null) return;
        this.textValue.set(this.mode() === 'date' ? dateInputText(iso) : monthInputText(iso));
        this.invalid.set(false);
      });
    });
  }

  protected readonly invalidText = computed(() => {
    const min = this.minDate();
    const max = this.maxDate();
    if (min && max) return `اختر تاريخًا بين ${this.show(min)} و${this.show(max)}.`;
    if (max) return `التاريخ لا يتجاوز ${this.show(max)}.`;
    if (min) return `التاريخ لا يسبق ${this.show(min)}.`;
    return this.mode() === 'date' ? 'اكتب التاريخ بالصيغة يوم/شهر/سنة.' : 'اكتب الشهر بالصيغة شهر/سنة.';
  });

  protected readonly todayDisabled = computed(() => !this.inBounds(this.mode() === 'date' ? this.today : this.today.slice(0, 7)));

  /** A month field not being edited shows «أكتوبر 2026»; the input keeps `mm/yyyy` while focused. */
  protected readonly showMonthName = computed(() => this.mode() === 'month' && !this.editing() && !this.invalid() && !!this.value());
  protected readonly shownText = computed(() => (this.showMonthName() ? formatMonth(this.value()) : this.textValue()));

  protected toggleOpen(): void {
    if (this.externalPicker()) {
      this.openRequest.emit();
      return;
    }
    if (this.open()) {
      this.close();
      return;
    }
    // The calendar focuses its current cell once it renders.
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
  }

  protected pick(iso: string): void {
    if (!this.inBounds(iso)) return;
    this.value.set(iso);
    this.textValue.set(this.mode() === 'date' ? dateInputText(iso) : monthInputText(iso));
    this.invalid.set(false);
    tellChosen(this.host);
    this.close();
    queueMicrotask(() => this.textEl()?.nativeElement.focus());
  }

  protected onType(event: Event): void {
    const el = event.target as HTMLInputElement;
    // A whole value in one event (autofill, a programmatic fill, a dropped ISO date) is read as is, like a paste.
    const whole = el.value.length >= 7 ? this.parse(el.value) : null;
    const masked = whole ? (this.mode() === 'date' ? dateInputText(whole) : monthInputText(whole)) : maskDateDigits(el.value, this.mode());
    const hadText = this.textValue() !== '';
    el.value = masked;
    this.textValue.set(masked);
    this.commit(masked, false);
    if (hadText && masked === '') this.textCleared.emit();
  }

  protected onPaste(event: ClipboardEvent): void {
    const raw = event.clipboardData?.getData('text') ?? '';
    const iso = this.parse(raw);
    if (iso === null) return; // let the mask handle it
    event.preventDefault();
    const text = this.mode() === 'date' ? dateInputText(iso) : monthInputText(iso);
    (event.target as HTMLInputElement).value = text;
    this.textValue.set(text);
    this.commit(text, true);
  }

  protected onTextKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' && event.altKey) {
      event.preventDefault();
      this.toggleOpen();
    }
  }

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && this.host.nativeElement.contains(next)) return;
    this.commit(this.textValue(), true);
    if (this.open()) this.close();
    this.blurred.emit();
  }

  protected onEscape(event: Event): void {
    event.stopPropagation();
    event.preventDefault();
    if (this.overlay.isTop()) this.close();
  }

  private commit(text: string, final: boolean): void {
    if (text === '') {
      this.invalid.set(false);
      if (this.value() !== '') this.value.set('');
      return;
    }
    const iso = this.parse(text);
    const complete = text.length === (this.mode() === 'date' ? 10 : 7);
    if (iso !== null && this.inBounds(iso)) {
      this.invalid.set(false);
      if (this.value() !== iso) this.value.set(iso);
      return;
    }
    this.invalid.set(complete || final);
    if (this.value() !== '') this.value.set('');
  }

  private parse(text: string): string | null {
    return this.mode() === 'date' ? parseDateText(text) : parseMonthText(text);
  }

  private inBounds(iso: string): boolean {
    const key = this.mode() === 'date' ? iso : iso.slice(0, 7);
    const min = this.minDate();
    const max = this.maxDate();
    if (min && key < min.slice(0, key.length)) return false;
    if (max && key > max.slice(0, key.length)) return false;
    return true;
  }

  private show(iso: string): string {
    return iso.length === 7 ? isolate(monthInputText(iso)) : formatDateOnly(iso);
  }
}
