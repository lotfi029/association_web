import { Component, computed, input } from '@angular/core';
import { AmsPill, PillVariant } from '@ui/pill/pill';

export type ExpiryState = 'ok' | 'warning' | 'danger';

/**
 * M0. A generic expiry indicator — plan §3.5's `ams-expiry` (a batch's `ExpiryDate`, a
 * beneficiary need's deadline, anything with a plain `DateOnly` expiry). `expiryDate`/`today` are
 * both `DateOnly` strings (`YYYY-MM-DD`) compared with pure calendar-day arithmetic
 * (`Date.UTC`-based, the same technique `core/date/date.ts`'s own `inclusiveDayCount` uses) —
 * never a bare `new Date(dateOnly)` diff, which would be off by the browser's own UTC offset.
 *
 * `today` is deliberately an input, not computed internally from `new Date()`: `ui/` may not
 * import `core` (the boundary G1 set up is `ui -> ui|util` only), so this component cannot call
 * `core/date`'s own `todayCairo()` itself. A caller that cares about agreeing exactly with the
 * server's calendar day (which every other date computation in this app does) passes
 * `[today]="todayCairo()"`; the browser-local fallback below is only for a caller that doesn't
 * bother, and is a rough approximation, not a guarantee.
 */
@Component({
  selector: 'ams-expiry',
  imports: [AmsPill],
  template: `<ams-pill [variant]="variant()">{{ label() }}</ams-pill>`,
  host: { style: 'display: contents' },
})
export class AmsExpiry {
  /** `DateOnly` string, `YYYY-MM-DD`. */
  readonly expiryDate = input.required<string>();
  readonly expiryWarningDays = input(7);
  /** `DateOnly` string, `YYYY-MM-DD` — see the class doc comment for why this isn't computed
   * internally. */
  readonly today = input<string>(browserTodayFallback());

  protected readonly daysRemaining = computed(() => dayDiff(this.today(), this.expiryDate()));

  protected readonly state = computed<ExpiryState>(() => {
    const days = this.daysRemaining();
    if (days < 0) return 'danger';
    if (days <= this.expiryWarningDays()) return 'warning';
    return 'ok';
  });

  protected readonly variant = computed<PillVariant>(() => {
    const state = this.state();
    if (state === 'danger') return 'danger';
    if (state === 'warning') return 'warning';
    return 'success';
  });

  protected readonly label = computed(() => {
    const days = this.daysRemaining();
    if (days < 0) return `منتهي منذ ${Math.abs(days)} يوم`;
    if (days === 0) return 'ينتهي اليوم';
    return `ينتهي خلال ${days} يوم`;
  });
}

function dayDiff(fromDateOnly: string, toDateOnly: string): number {
  const from = Date.UTC(...parseDateOnlyParts(fromDateOnly));
  const to = Date.UTC(...parseDateOnlyParts(toDateOnly));
  return Math.round((to - from) / 86_400_000);
}

function parseDateOnlyParts(value: string): [number, number, number] {
  const [year, month, day] = value.split('-').map(Number);
  return [year, month - 1, day];
}

function browserTodayFallback(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
