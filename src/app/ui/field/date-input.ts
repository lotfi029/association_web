import { CdkTrapFocus } from '@angular/cdk/a11y';
import { Component, ElementRef, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import {
  MONTHS_AR,
  addDays,
  addMonths,
  dateInputText,
  formatDateOnly,
  isolate,
  maskDateDigits,
  monthInputText,
  parseDateText,
  parseMonthText,
  todayCairo,
  weekdayOf,
} from '@util/date';
import { AmsIcon } from '@ui/icon/icon';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';

/** Saturday first (the Egyptian week), right to left. */
const WEEKDAYS_AR = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'] as const;

interface DayCell {
  readonly iso: string;
  readonly day: number;
  readonly inMonth: boolean;
  readonly disabled: boolean;
}

let dateInputIds = 0;

/**
 * BS-W0: the one date field (`ams-field kind="date"` / `kind="month"`), replacing the browser's native date input.
 * - a text input in `dir="ltr"` with a `dd/mm/yyyy` mask (`mm/yyyy` for a month), Latin digits; it accepts a paste of
 *   `dd/mm/yyyy`, `yyyy-mm-dd` or Arabic-Indic digits;
 * - a calendar button opens an in-house picker (a dialog per CR-WEB: named, focus trapped and returned, Escape only on
 *   top), Saturday first, keyboard: arrows (RTL: ← next day), PageUp/PageDown a month, Home/End the week, Enter picks;
 * - the model is ISO (`YYYY-MM-DD` / `YYYY-MM`), or `''` while the text is empty, incomplete or not a real date — the
 *   caller's required check then catches it. `minDate`/`maxDate` (ISO) disable days outside and refuse a typed one.
 */
@Component({
  selector: 'ams-date-input',
  imports: [CdkTrapFocus, AmsIcon],
  template: `
    <div class="ams-date" (focusout)="onFocusOut($event)">
      <input
        #text
        class="ams-field ams-date__text"
        dir="ltr"
        inputmode="numeric"
        autocomplete="off"
        [attr.data-date]="mode()"
        [id]="inputId()"
        [attr.aria-label]="ariaLabel()"
        [attr.aria-invalid]="invalid() ? 'true' : null"
        [placeholder]="mode() === 'date' ? 'يوم/شهر/سنة' : 'شهر/سنة'"
        [disabled]="disabled()"
        [value]="textValue()"
        (input)="onType($event)"
        (paste)="onPaste($event)"
        (keydown)="onTextKey($event)"
      />
      <button
        type="button"
        class="ams-date__btn"
        [disabled]="disabled()"
        [attr.aria-label]="mode() === 'date' ? 'اختر التاريخ' : 'اختر الشهر'"
        [attr.aria-expanded]="open()"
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
          <div class="ams-date__head">
            <button type="button" class="ams-date__nav" aria-label="السابق" (click)="shiftView(-1)">
              <ams-icon name="chevronR" [size]="16" />
            </button>
            <span class="ams-date__title" [id]="titleId">{{ title() }}</span>
            <button type="button" class="ams-date__nav" aria-label="التالي" (click)="shiftView(1)">
              <ams-icon name="chevronL" [size]="16" />
            </button>
          </div>

          @if (mode() === 'date') {
            <div class="ams-date__grid" role="grid" [attr.aria-labelledby]="titleId">
              <div class="ams-date__row" role="row">
                @for (w of weekdays; track w) {
                  <span class="ams-date__wd" role="columnheader" [attr.aria-label]="w">{{ w.slice(0, 2) }}</span>
                }
              </div>
              @for (week of weeks(); track $index) {
                <div class="ams-date__row" role="row">
                  @for (c of week; track c.iso) {
                    <button
                      type="button"
                      role="gridcell"
                      class="ams-date__day"
                      [class.ams-date__day--out]="!c.inMonth"
                      [class.ams-date__day--today]="c.iso === today"
                      [class.ams-date__day--sel]="c.iso === value()"
                      [attr.data-iso]="c.iso"
                      [attr.aria-selected]="c.iso === value()"
                      [attr.aria-label]="dayLabel(c.iso)"
                      [disabled]="c.disabled"
                      [tabindex]="c.iso === focusIso() ? 0 : -1"
                      (click)="pick(c.iso)"
                      (keydown)="onGridKey($event)"
                    >
                      {{ c.day }}
                    </button>
                  }
                </div>
              }
            </div>
          } @else {
            <div class="ams-date__months">
              @for (name of monthNames; track $index) {
                <button
                  type="button"
                  class="ams-date__month"
                  [class.ams-date__day--sel]="monthIso($index) === value()"
                  [class.ams-date__day--today]="monthIso($index) === today.slice(0, 7)"
                  [attr.data-iso]="monthIso($index)"
                  [disabled]="monthDisabled($index)"
                  [tabindex]="monthIso($index) === focusIso().slice(0, 7) ? 0 : -1"
                  (click)="pick(monthIso($index))"
                  (keydown)="onMonthKey($event)"
                >
                  {{ name }}
                </button>
              }
            </div>
          }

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
  readonly value = model<string>('');
  readonly blurred = output<void>();

  protected readonly titleId = `ams-date-title-${dateInputIds}`;
  protected readonly weekdays = WEEKDAYS_AR;
  protected readonly monthNames = MONTHS_AR;
  protected readonly today = todayCairo();

  protected readonly open = signal(false);
  protected readonly textValue = signal('');
  /** The month (date mode) or year (month mode) shown: any day in it, ISO. */
  protected readonly view = signal(this.today);
  protected readonly focusIso = signal(this.today);
  /** Set when the typed text is complete but not a real date / outside the bounds. */
  protected readonly invalid = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly textEl = viewChild<ElementRef<HTMLInputElement>>('text');
  private readonly overlay = useOverlay(() => this.open(), 'date-input');

  constructor() {
    useFocusReturn(() => this.open());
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

  protected readonly title = computed(() => {
    const v = this.view();
    const year = v.slice(0, 4);
    return this.mode() === 'date' ? `${MONTHS_AR[Number(v.slice(5, 7)) - 1]} ${year}` : year;
  });

  protected readonly invalidText = computed(() => {
    const min = this.minDate();
    const max = this.maxDate();
    if (min && max) return `اختر تاريخًا بين ${this.show(min)} و${this.show(max)}.`;
    if (max) return `التاريخ لا يتجاوز ${this.show(max)}.`;
    if (min) return `التاريخ لا يسبق ${this.show(min)}.`;
    return this.mode() === 'date' ? 'اكتب التاريخ بالصيغة يوم/شهر/سنة.' : 'اكتب الشهر بالصيغة شهر/سنة.';
  });

  /** Six weeks, Saturday first, around the viewed month. */
  protected readonly weeks = computed<DayCell[][]>(() => {
    const v = this.view();
    const first = `${v.slice(0, 7)}-01`;
    const offset = (weekdayOf(first) + 1) % 7; // Saturday = 0
    const start = addDays(first, -offset);
    const month = v.slice(0, 7);
    const weeks: DayCell[][] = [];
    for (let w = 0; w < 6; w++) {
      const row: DayCell[] = [];
      for (let d = 0; d < 7; d++) {
        const iso = addDays(start, w * 7 + d);
        row.push({ iso, day: Number(iso.slice(8, 10)), inMonth: iso.startsWith(month), disabled: !this.inBounds(iso) });
      }
      weeks.push(row);
    }
    return weeks;
  });

  protected readonly todayDisabled = computed(() => !this.inBounds(this.mode() === 'date' ? this.today : this.today.slice(0, 7)));

  protected monthIso(index: number): string {
    return `${this.view().slice(0, 4)}-${String(index + 1).padStart(2, '0')}`;
  }

  protected monthDisabled(index: number): boolean {
    return !this.inBounds(this.monthIso(index));
  }

  protected dayLabel(iso: string): string {
    return `${Number(iso.slice(8, 10))} ${MONTHS_AR[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
  }

  protected toggleOpen(): void {
    if (this.open()) {
      this.close();
      return;
    }
    const current = this.value() || this.today;
    const anchor = this.mode() === 'date' ? current : `${current.slice(0, 7)}-01`;
    this.view.set(anchor.length === 7 ? `${anchor}-01` : anchor);
    this.focusIso.set(anchor.length === 7 ? `${anchor}-01` : anchor);
    this.open.set(true);
    // After the dialog renders and the focus trap's own initial focus: the current day takes focus.
    setTimeout(() => this.focusCurrent());
  }

  close(): void {
    this.open.set(false);
  }

  protected shiftView(step: number): void {
    const next = this.mode() === 'date' ? addMonths(this.view(), step) : addMonths(this.view(), step * 12);
    this.view.set(next);
    this.focusIso.set(next);
  }

  protected pick(iso: string): void {
    if (!this.inBounds(iso)) return;
    this.value.set(iso);
    this.textValue.set(this.mode() === 'date' ? dateInputText(iso) : monthInputText(iso));
    this.invalid.set(false);
    this.close();
    queueMicrotask(() => this.textEl()?.nativeElement.focus());
  }

  protected onType(event: Event): void {
    const el = event.target as HTMLInputElement;
    // A whole value in one event (autofill, a programmatic fill, a dropped ISO date) is read as is, like a paste.
    const whole = el.value.length >= 7 ? this.parse(el.value) : null;
    const masked = whole ? (this.mode() === 'date' ? dateInputText(whole) : monthInputText(whole)) : maskDateDigits(el.value, this.mode());
    el.value = masked;
    this.textValue.set(masked);
    this.commit(masked, false);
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

  protected onGridKey(event: KeyboardEvent): void {
    const steps: Record<string, number> = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 7, ArrowUp: -7 };
    const f = this.focusIso();
    let next: string | null = null;
    if (event.key in steps) next = addDays(f, steps[event.key]);
    else if (event.key === 'PageDown') next = addMonths(f, 1);
    else if (event.key === 'PageUp') next = addMonths(f, -1);
    else if (event.key === 'Home') next = addDays(f, -((weekdayOf(f) + 1) % 7));
    else if (event.key === 'End') next = addDays(f, 6 - ((weekdayOf(f) + 1) % 7));
    if (!next) return;
    event.preventDefault();
    this.focusIso.set(next);
    if (next.slice(0, 7) !== this.view().slice(0, 7)) this.view.set(next);
    setTimeout(() => this.focusCurrent());
  }

  protected onMonthKey(event: KeyboardEvent): void {
    const steps: Record<string, number> = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 3, ArrowUp: -3 };
    if (!(event.key in steps)) return;
    event.preventDefault();
    const next = addMonths(`${this.focusIso().slice(0, 7)}-01`, steps[event.key]);
    this.focusIso.set(next);
    if (next.slice(0, 4) !== this.view().slice(0, 4)) this.view.set(next);
    setTimeout(() => this.focusCurrent());
  }

  private focusCurrent(): void {
    const iso = this.mode() === 'date' ? this.focusIso() : this.focusIso().slice(0, 7);
    const btn = this.host.nativeElement.querySelector<HTMLButtonElement>(`.ams-date__pop [data-iso="${iso}"]`);
    btn?.focus();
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
