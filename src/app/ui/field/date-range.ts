import { CdkTrapFocus } from '@angular/cdk/a11y';
import { Component, ElementRef, computed, inject, input, model, signal } from '@angular/core';
import { DATE_RANGE_PRESETS, type DateRangePreset, datePresetRange, todayCairo } from '@util/date';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useFixedPopup } from '@ui/overlay/fixed-popup';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { tellChosen } from '@ui/overlay/typed-work';
import { AmsCalendar } from './calendar';
import { AmsDateInput } from './date-input';

export const PRESET_LABELS: Record<DateRangePreset, string> = {
  today: 'اليوم',
  yesterday: 'أمس',
  last7: 'آخر 7 أيام',
  thisMonth: 'هذا الشهر',
  lastMonth: 'الشهر الماضي',
  yearStart: 'منذ بداية السنة',
};

let rangeIds = 0;

/**
 * Design د range: «من» and «إلى» as two design أ date boxes (each still typed with its own `dd/mm/yyyy` mask), and either
 * box's calendar button opening ONE calendar that shows the range (ends filled, the days between shaded) with the
 * shortcuts beside it. The first click sets «من», the second «إلى» (swapped when earlier) and commits both; a shortcut
 * commits both at once; «مسح» clears both. The models are ISO `YYYY-MM-DD` or `''`, exactly like two `ams-field
 * kind="date"` — so a screen swaps a من/إلى pair for this with no other change.
 */
@Component({
  selector: 'ams-date-range',
  imports: [CdkTrapFocus, AmsDateInput, AmsCalendar],
  template: `
    <div class="ams-range" (focusout)="onFocusOut($event)">
      <div class="ams-range__fields">
        <div class="ams-range__group">
          <label [for]="fromId">{{ fromLabel() }}</label>
          <ams-date-input
            [inputId]="fromId"
            [externalPicker]="true"
            [disabled]="disabled()"
            [minDate]="minDate()"
            [maxDate]="maxDate()"
            [value]="from()"
            (valueChange)="from.set($event)"
            (openRequest)="toggle()"
          />
        </div>
        <div class="ams-range__group">
          <label [for]="toId">{{ toLabel() }}</label>
          <ams-date-input
            [inputId]="toId"
            [externalPicker]="true"
            [disabled]="disabled()"
            [minDate]="minDate()"
            [maxDate]="maxDate()"
            [value]="to()"
            (valueChange)="to.set($event)"
            (openRequest)="toggle()"
          />
        </div>
      </div>

      @if (open()) {
        <div
          class="ams-range__pop"
          role="dialog"
          aria-modal="true"
          [attr.aria-labelledby]="titleId"
          cdkTrapFocus
          [cdkTrapFocusAutoCapture]="true"
          (keydown.escape)="onEscape($event)"
        >
          @if (presets()) {
            <div class="ams-range__presets" role="group" aria-label="اختصارات الفترة">
              @for (p of presetList(); track p.id) {
                <button
                  type="button"
                  class="ams-range__preset"
                  [class.ams-range__preset--on]="p.id === activePreset()"
                  [attr.aria-pressed]="p.id === activePreset()"
                  [attr.data-preset]="p.id"
                  [disabled]="p.disabled"
                  (click)="applyPreset(p.id)"
                >
                  {{ p.label }}
                </button>
              }
            </div>
          }
          <div class="ams-range__cal">
            <ams-calendar
              [rangeFrom]="draftFrom()"
              [rangeTo]="draftTo()"
              [minDate]="minDate()"
              [maxDate]="maxDate()"
              [titleId]="titleId"
              (picked)="pickDay($event)"
            />
            <div class="ams-range__foot">
              <span aria-live="polite">{{ pickingEnd() ? 'اختر يوم النهاية' : 'اختر يوم البداية أو اختصارًا' }}</span>
              <span>
                <button type="button" class="ams-range__link" (click)="clear()">مسح</button>
                <button type="button" class="ams-range__link" (click)="close()">إغلاق</button>
              </span>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styleUrl: './date-range.scss',
})
export class AmsDateRange {
  readonly from = model<string>('');
  readonly to = model<string>('');
  readonly fromLabel = input<string>('من');
  readonly toLabel = input<string>('إلى');
  readonly minDate = input<string | null>(null);
  readonly maxDate = input<string | null>(null);
  readonly disabled = input(false);
  /** The shortcuts column (اليوم … منذ بداية السنة). */
  readonly presets = input(true);

  private readonly id = ++rangeIds;
  protected readonly fromId = `ams-range-${this.id}-from`;
  protected readonly toId = `ams-range-${this.id}-to`;
  protected readonly titleId = `ams-range-${this.id}-title`;
  private readonly today = todayCairo();

  protected readonly open = signal(false);
  /** The range shown in the calendar while picking; committed to the models on the second pick. */
  protected readonly draftFrom = signal('');
  protected readonly draftTo = signal('');
  protected readonly pickingEnd = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly overlay = useOverlay(() => this.open(), 'date-range');

  constructor() {
    useFocusReturn(() => this.open());
    useFixedPopup(() => this.open(), '.ams-range', '.ams-range__pop', 500);
  }

  protected readonly presetList = computed(() =>
    DATE_RANGE_PRESETS.map((id) => {
      const r = datePresetRange(id, this.today);
      return { id, label: PRESET_LABELS[id], disabled: !this.inBounds(r.from) || !this.inBounds(r.to) };
    }),
  );

  /** The shortcut the committed range equals, if any. */
  protected readonly activePreset = computed<DateRangePreset | null>(() => {
    const from = this.from();
    const to = this.to();
    if (!from || !to) return null;
    return DATE_RANGE_PRESETS.find((id) => {
      const r = datePresetRange(id, this.today);
      return r.from === from && r.to === to;
    }) ?? null;
  });

  protected toggle(): void {
    if (this.open()) {
      this.close();
      return;
    }
    this.draftFrom.set(this.from());
    this.draftTo.set(this.to());
    this.pickingEnd.set(false);
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
  }

  protected pickDay(iso: string): void {
    if (!this.pickingEnd()) {
      this.draftFrom.set(iso);
      this.draftTo.set('');
      this.pickingEnd.set(true);
      return;
    }
    const start = this.draftFrom();
    const [a, b] = iso < start ? [iso, start] : [start, iso];
    this.commit(a, b);
  }

  protected applyPreset(id: DateRangePreset): void {
    const r = datePresetRange(id, this.today);
    this.commit(r.from, r.to);
  }

  protected clear(): void {
    this.from.set('');
    this.to.set('');
    this.draftFrom.set('');
    this.draftTo.set('');
    this.pickingEnd.set(false);
    tellChosen(this.host);
  }

  protected onEscape(event: Event): void {
    event.stopPropagation();
    event.preventDefault();
    if (this.overlay.isTop()) this.close();
  }

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && this.host.nativeElement.contains(next)) return;
    if (this.open()) this.close();
  }

  private commit(from: string, to: string): void {
    this.from.set(from);
    this.to.set(to);
    tellChosen(this.host);
    this.close();
  }

  private inBounds(iso: string): boolean {
    const min = this.minDate();
    const max = this.maxDate();
    return !(min && iso < min) && !(max && iso > max);
  }
}
