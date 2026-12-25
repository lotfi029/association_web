import { Component, input, model } from '@angular/core';
import { AmsCard } from '@ui/card/card';
import { inputValue } from '@util/dom';

/** One quick chip: a status (or `all`) with its count; `null` count = not known yet. */
export interface ListChip {
  readonly key: string;
  readonly label: string;
  readonly count: number | null;
}

/**
 * K-R2: the frame of the old material requests and transfers, which are opened by their addresses only; the kitchen's lists
 * are on `ams-list-frame`. One card holding the search, the quick status chips with their counts and the row count, then the
 * list itself (default slot). The list keeps its own data, table and pager.
 */
@Component({
  selector: 'app-kitchen-list-shell',
  imports: [AmsCard],
  template: `
    <ams-card [flush]="true">
      <div class="toolbar">
        <input
          class="ams-field toolbar__search"
          aria-label="بحث"
          [placeholder]="searchPlaceholder()"
          [value]="search()"
          (input)="typed(inputValue($event))"
          [attr.data-testid]="testId() + '-search'"
        />
      </div>
      <div class="chips" role="group" aria-label="الحالة">
        @for (c of chips(); track c.key) {
          <button type="button" class="chip" [class.is-on]="c.key === chip()" [attr.aria-pressed]="c.key === chip()" (click)="pick(c.key)" [attr.data-testid]="testId() + '-chip-' + c.key">
            {{ c.label }}
            @if (c.count !== null) {
              <span class="chip__n" dir="ltr">{{ c.count }}</span>
            }
          </button>
        }
        <span class="chips__count" [attr.data-testid]="testId() + '-count'"><span dir="ltr">{{ total() }}</span> {{ unit() }}</span>
      </div>
      <ng-content />
    </ams-card>
  `,
  styleUrl: './kitchen-list-shell.scss',
})
export class KitchenListShell {
  readonly testId = input.required<string>();
  readonly searchPlaceholder = input.required<string>();
  readonly search = model('');
  readonly chips = input<readonly ListChip[]>([]);
  /** The chosen chip key (`all` = none). */
  readonly chip = model('all');

  readonly total = input(0);
  readonly unit = input('');

  protected readonly inputValue = inputValue;
  private timer: ReturnType<typeof setTimeout> | null = null;

  protected typed(value: string): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.search.set(value.trim()), 300);
  }
  protected pick(key: string): void {
    this.chip.set(this.chip() === key && key !== 'all' ? 'all' : key);
  }
}

/**
 * Builds the chip row: «الكل» (the sum) + one chip per status in `order`, from a `{status: count}` map (missing = 0).
 * A status with no rows is left out once the counts are known, unless it is the chosen one.
 */
export function statusChips(
  order: readonly string[],
  labels: Readonly<Record<string, string>>,
  counts: Readonly<Record<string, number>> | null,
  chosen = 'all',
): readonly ListChip[] {
  const n = (k: string) => (counts ? (counts[k] ?? 0) : null);
  const all = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null;
  const shown = order.filter((k) => !counts || (counts[k] ?? 0) > 0 || k === chosen);
  return [{ key: 'all', label: 'الكل', count: all }, ...shown.map((k) => ({ key: k, label: labels[k] ?? k, count: n(k) }))];
}

/** Counts rows per key - the chips of a list the API answers whole. */
export function countBy<T>(rows: readonly T[], key: (r: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) out[key(r)] = (out[key(r)] ?? 0) + 1;
  return out;
}

/** Case-insensitive client search over a row's texts (a list the API answers whole). */
export function matchesSearch(search: string, ...texts: readonly (string | null | undefined)[]): boolean {
  if (!search) return true;
  const q = search.toLowerCase();
  return texts.some((t) => !!t && t.toLowerCase().includes(q));
}


/** Whether a row with `isActive` passes the chosen active chip. */
export function activeMatch(chip: string, isActive: boolean): boolean {
  return chip === 'all' || (chip === 'active') === isActive;
}
