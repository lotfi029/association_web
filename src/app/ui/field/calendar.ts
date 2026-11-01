import { Component, ElementRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { MONTHS_AR, addDays, addMonths, isolate, todayCairo, weekdayOf } from '@util/date';
import { AmsIcon } from '@ui/icon/icon';

/** Saturday first (the Egyptian week), right to left. */
const WEEKDAYS_AR = [
  { short: 'سبت', full: 'السبت' },
  { short: 'أحد', full: 'الأحد' },
  { short: 'اثنين', full: 'الاثنين' },
  { short: 'ثلاثاء', full: 'الثلاثاء' },
  { short: 'أربعاء', full: 'الأربعاء' },
  { short: 'خميس', full: 'الخميس' },
  { short: 'جمعة', full: 'الجمعة' },
] as const;

type Level = 'day' | 'month' | 'year';

interface DayCell {
  readonly iso: string;
  readonly day: number;
  readonly inMonth: boolean;
  readonly disabled: boolean;
  readonly selected: boolean;
  readonly between: boolean;
}

interface Cell {
  readonly iso: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly selected: boolean;
  readonly current: boolean;
}

/**
 * The one calendar grid (design د), shared by the single date field (`ams-date-input`) and the range field
 * (`ams-date-range`). It owns only the grid: the dialog, focus trap and Escape stay with its host.
 * - three levels: days (Saturday first), months, a page of 12 years; the title button goes up a level, a pick goes down;
 * - `startView="year"` opens an empty field on the year page around today − 30 years (a birth date);
 * - single (`value`) or range (`rangeFrom`/`rangeTo`: ends filled, the days between shaded);
 * - keyboard: arrows (RTL: ← next), PageUp/PageDown a month, Home/End the week; Enter/Space picks (native buttons).
 * Emits the ISO `YYYY-MM-DD` (or `YYYY-MM` in month mode); every cell keeps `data-iso` for the e2e proofs.
 */
@Component({
  selector: 'ams-calendar',
  imports: [AmsIcon],
  template: `
    <div class="ams-date__head">
      <button type="button" class="ams-date__nav" [attr.aria-label]="prevLabel()" (click)="shiftView(-1)">
        <ams-icon name="chevronR" [size]="16" />
      </button>
      <button
        type="button"
        class="ams-date__title"
        [id]="titleId()"
        [disabled]="level() === 'year'"
        [attr.aria-label]="level() === 'year' ? null : title() + ' — ' + upLabel()"
        (click)="levelUp()"
      >{{ title() }}</button>
      <button type="button" class="ams-date__nav" [attr.aria-label]="nextLabel()" (click)="shiftView(1)">
        <ams-icon name="chevronL" [size]="16" />
      </button>
    </div>

    @switch (level()) {
      @case ('day') {
        <div class="ams-date__grid" role="grid" [attr.aria-labelledby]="titleId()">
          <div class="ams-date__row" role="row">
            @for (w of weekdays; track w.full) {
              <span class="ams-date__wd" role="columnheader" [attr.aria-label]="w.full">{{ w.short }}</span>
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
                  [class.ams-date__day--sel]="c.selected"
                  [class.ams-date__day--in]="c.between"
                  [attr.data-iso]="c.iso"
                  [attr.aria-selected]="c.selected"
                  [attr.aria-label]="dayLabel(c.iso)"
                  [disabled]="c.disabled"
                  [tabindex]="c.iso === focusIso() ? 0 : -1"
                  (click)="pickDay(c.iso)"
                  (keydown)="onDayKey($event)"
                >
                  {{ c.day }}
                </button>
              }
            </div>
          }
        </div>
      }
      @case ('month') {
        <div class="ams-date__months">
          @for (c of months(); track c.iso) {
            <button
              type="button"
              class="ams-date__month"
              [class.ams-date__day--sel]="c.selected"
              [class.ams-date__day--today]="c.current"
              [attr.data-iso]="c.iso"
              [attr.aria-pressed]="c.selected"
              [disabled]="c.disabled"
              [tabindex]="c.iso === focusIso().slice(0, 7) ? 0 : -1"
              (click)="pickMonth(c.iso)"
              (keydown)="onListKey($event, 'month')"
            >
              {{ c.label }}
            </button>
          }
        </div>
      }
      @case ('year') {
        <div class="ams-date__months">
          @for (c of years(); track c.iso) {
            <button
              type="button"
              class="ams-date__month"
              [class.ams-date__day--sel]="c.selected"
              [class.ams-date__day--today]="c.current"
              [attr.data-iso]="c.iso"
              [attr.aria-pressed]="c.selected"
              [disabled]="c.disabled"
              [tabindex]="c.iso === focusIso().slice(0, 4) ? 0 : -1"
              (click)="pickYear(c.iso)"
              (keydown)="onListKey($event, 'year')"
            >
              {{ c.label }}
            </button>
          }
        </div>
      }
    }
  `,
  styleUrl: './calendar.scss',
  host: { class: 'ams-cal' },
})
export class AmsCalendar implements OnInit {
  readonly mode = input<'date' | 'month'>('date');
  /** The single selection (ISO). */
  readonly value = input<string>('');
  /** Range mode: the two ends (ISO or `''`). */
  readonly rangeFrom = input<string>('');
  readonly rangeTo = input<string>('');
  readonly minDate = input<string | null>(null);
  readonly maxDate = input<string | null>(null);
  readonly startView = input<'day' | 'year'>('day');
  /** The title's id: the host dialog is labelled by it. */
  readonly titleId = input.required<string>();
  readonly picked = output<string>();

  protected readonly weekdays = WEEKDAYS_AR;
  protected readonly today = todayCairo();
  protected readonly level = signal<Level>('day');
  /** Any day inside the viewed month (day level), year (month level) or page of years (year level). */
  protected readonly view = signal(this.today);
  protected readonly focusIso = signal(this.today);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  ngOnInit(): void {
    const anchor = this.value() || this.rangeFrom() || this.rangeTo();
    let base = anchor ? (anchor.length === 7 ? `${anchor}-01` : anchor) : this.today;
    let level: Level = this.mode() === 'month' ? 'month' : 'day';
    if (!anchor && this.mode() === 'date' && this.startView() === 'year') {
      base = `${Number(this.today.slice(0, 4)) - 30}-01-01`;
      level = 'year';
    }
    this.view.set(base);
    this.focusIso.set(base);
    this.level.set(level);
    // After the host dialog renders and the focus trap's own initial focus: the current cell takes focus.
    setTimeout(() => this.focusCurrent());
  }

  protected readonly title = computed(() => {
    const v = this.view();
    const year = v.slice(0, 4);
    switch (this.level()) {
      case 'day':
        return `${MONTHS_AR[Number(v.slice(5, 7)) - 1]} ${year}`;
      case 'month':
        return year;
      case 'year': {
        const start = this.pageStart(Number(year));
        return isolate(`${start} – ${start + 11}`);
      }
    }
  });

  protected readonly upLabel = computed(() => (this.level() === 'day' ? 'اختر الشهر' : 'اختر السنة'));
  protected readonly prevLabel = computed(() => ({ day: 'الشهر السابق', month: 'السنة السابقة', year: 'السنوات السابقة' })[this.level()]);
  protected readonly nextLabel = computed(() => ({ day: 'الشهر التالي', month: 'السنة التالية', year: 'السنوات التالية' })[this.level()]);

  /** Six weeks, Saturday first, around the viewed month. */
  protected readonly weeks = computed<DayCell[][]>(() => {
    const v = this.view();
    const first = `${v.slice(0, 7)}-01`;
    const offset = (weekdayOf(first) + 1) % 7; // Saturday = 0
    const start = addDays(first, -offset);
    const month = v.slice(0, 7);
    const single = this.value();
    const [lo, hi] = this.orderedRange();
    const weeks: DayCell[][] = [];
    for (let w = 0; w < 6; w++) {
      const row: DayCell[] = [];
      for (let d = 0; d < 7; d++) {
        const iso = addDays(start, w * 7 + d);
        row.push({
          iso,
          day: Number(iso.slice(8, 10)),
          inMonth: iso.startsWith(month),
          disabled: !this.inBounds(iso),
          selected: iso === single || iso === lo || iso === hi,
          between: !!lo && !!hi && iso > lo && iso < hi,
        });
      }
      weeks.push(row);
    }
    return weeks;
  });

  protected readonly months = computed<Cell[]>(() => {
    const year = this.view().slice(0, 4);
    const chosen = (this.value() || this.rangeFrom()).slice(0, 7);
    return MONTHS_AR.map((label, i) => {
      const iso = `${year}-${String(i + 1).padStart(2, '0')}`;
      return { iso, label, disabled: !this.inBounds(iso), selected: iso === chosen, current: iso === this.today.slice(0, 7) };
    });
  });

  protected readonly years = computed<Cell[]>(() => {
    const start = this.pageStart(Number(this.view().slice(0, 4)));
    const chosen = (this.value() || this.rangeFrom()).slice(0, 4);
    return Array.from({ length: 12 }, (_, i) => {
      const iso = String(start + i);
      return { iso, label: iso, disabled: !this.inBounds(iso), selected: iso === chosen, current: iso === this.today.slice(0, 4) };
    });
  });

  protected dayLabel(iso: string): string {
    return `${Number(iso.slice(8, 10))} ${MONTHS_AR[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
  }

  protected levelUp(): void {
    const next: Level = this.level() === 'day' ? 'month' : 'year';
    this.level.set(next);
    this.focusIso.set(this.view());
    setTimeout(() => this.focusCurrent());
  }

  protected shiftView(step: number): void {
    const months = { day: 1, month: 12, year: 144 }[this.level()];
    const next = addMonths(this.view(), step * months);
    this.view.set(next);
    this.focusIso.set(next);
  }

  protected pickDay(iso: string): void {
    if (this.inBounds(iso)) this.picked.emit(iso);
  }

  protected pickMonth(iso: string): void {
    if (!this.inBounds(iso)) return;
    if (this.mode() === 'month') {
      this.picked.emit(iso);
      return;
    }
    this.down(`${iso}-01`, 'day');
  }

  protected pickYear(year: string): void {
    if (this.inBounds(year)) this.down(`${year}-${this.view().slice(5, 7)}-01`, 'month');
  }

  protected onDayKey(event: KeyboardEvent): void {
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

  protected onListKey(event: KeyboardEvent, level: 'month' | 'year'): void {
    const steps: Record<string, number> = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 3, ArrowUp: -3 };
    if (!(event.key in steps)) return;
    event.preventDefault();
    const unit = level === 'month' ? 1 : 12;
    const next = addMonths(`${this.focusIso().slice(0, 7)}-01`, steps[event.key] * unit);
    this.focusIso.set(next);
    const page = level === 'month' ? next.slice(0, 4) !== this.view().slice(0, 4) : this.pageStart(Number(next.slice(0, 4))) !== this.pageStart(Number(this.view().slice(0, 4)));
    if (page) this.view.set(next);
    setTimeout(() => this.focusCurrent());
  }

  private down(iso: string, level: Level): void {
    this.view.set(iso);
    this.focusIso.set(iso);
    this.level.set(level);
    setTimeout(() => this.focusCurrent());
  }

  private orderedRange(): [string, string] {
    const a = this.rangeFrom();
    const b = this.rangeTo();
    return a && b && b < a ? [b, a] : [a, b];
  }

  private pageStart(year: number): number {
    return Math.floor(year / 12) * 12;
  }

  private focusCurrent(): void {
    const f = this.focusIso();
    const key = { day: f, month: f.slice(0, 7), year: f.slice(0, 4) }[this.level()];
    this.host.nativeElement.querySelector<HTMLButtonElement>(`[data-iso="${key}"]`)?.focus();
  }

  /** A day, month or year key against the ISO bounds, by prefix: a month or year is in when any part of it is. */
  private inBounds(key: string): boolean {
    const min = this.minDate();
    const max = this.maxDate();
    if (min && key < min.slice(0, key.length)) return false;
    if (max && key > max.slice(0, key.length)) return false;
    return true;
  }
}
