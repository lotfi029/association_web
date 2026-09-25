import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { AmsPill, PillVariant } from '@ui/pill/pill';

const WARNING_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 hours
/** Re-checks every 30s so a batch crossing into the warning/danger window updates without a page
 * reload — cheap enough for the handful of meal-batch rows a kitchen screen shows at once. */
const TICK_MS = 30_000;

/**
 * M0. A meal-batch countdown-to-use-by indicator — plan §3.5/M7's own "on hand, use-by countdown."
 * `useBy` is a real instant (`DateTimeOffset`, UTC ISO string — a meal batch's use-by is
 * `ProducedAt + ShelfLifeHours`, a point in time, not a `DateOnly`), so this compares it against
 * `Date.now()` directly; no Cairo-local calendar-day logic is needed here the way `ams-expiry`
 * needs it; comparing two real instants is timezone-agnostic by construction.
 *
 * Warning at 2 hours or less remaining, danger once past the use-by instant — the plan's own
 * thresholds verbatim.
 */
@Component({
  selector: 'ams-use-by',
  imports: [AmsPill],
  template: `<ams-pill [variant]="variant()">{{ label() }}</ams-pill>`,
  host: { style: 'display: contents' },
})
export class AmsUseBy {
  /** UTC ISO instant. */
  readonly useBy = input.required<string>();

  private readonly nowMs = signal(Date.now());

  constructor() {
    const timer = setInterval(() => this.nowMs.set(Date.now()), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private readonly remainingMs = computed(() => new Date(this.useBy()).getTime() - this.nowMs());

  protected readonly variant = computed<PillVariant>(() => {
    const remaining = this.remainingMs();
    if (remaining <= 0) return 'danger';
    if (remaining <= WARNING_WINDOW_MS) return 'warning';
    return 'success';
  });

  protected readonly label = computed(() => {
    const remaining = this.remainingMs();
    if (remaining <= 0) return `منتهي منذ ${formatDuration(-remaining)}`;
    return `متبقٍ ${formatDuration(remaining)}`;
  });
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes} د`;
  return `${hours} س ${minutes} د`;
}
