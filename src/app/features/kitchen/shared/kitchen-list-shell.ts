import { Component, computed, input, model, output, signal } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsIcon } from '@ui/icon/icon';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';

/** One quick chip: a status (or `all`) with its count; `null` count = not known yet. */
export interface ListChip {
  readonly key: string;
  readonly label: string;
  readonly count: number | null;
}

/**
 * K-R2 (kitchen lists, design A - the beneficiaries / sponsors list's): KPI tiles, then ONE card holding the toolbar
 * (search + «الفلاتر» with a count), the quick status chips with their counts and the row count, then the list itself
 * (default slot). The other filters live in a floating window («الفلاتر», `[shellFilters]`), never a bar or a side panel.
 * The list keeps its own data, table and pager; the shell only frames them.
 */
@Component({
  selector: 'app-kitchen-list-shell',
  imports: [AmsButton, AmsCard, AmsDialog, AmsIcon, AmsKpiRow],
  template: `
    @if (kpis().length) {
      <ams-kpi-row [items]="kpis()" [label]="kpiLabel()" [attr.data-testid]="testId() + '-kpis'" />
    }
    <ams-card class="board" [flush]="true">
      @if (searchPlaceholder() !== null || hasFilters()) {
        <div class="toolbar">
          @if (searchPlaceholder() !== null) {
            <input
              class="ams-field toolbar__search"
              aria-label="بحث"
              [placeholder]="searchPlaceholder()"
              [value]="search()"
              (input)="typed($any($event.target).value)"
              [attr.data-testid]="testId() + '-search'"
            />
          } @else {
            <span class="toolbar__spacer"></span>
          }
          @if (hasFilters()) {
            <button type="button" class="toolbar__filters" [class.is-on]="filtersChosen() > 0" (click)="filtersOpen.set(true)" [attr.data-testid]="testId() + '-filters-open'">
              <ams-icon name="sliders" [size]="16" />
              <span>الفلاتر</span>
              @if (filtersChosen() > 0) {
                <span class="toolbar__badge" dir="ltr">{{ filtersChosen() }}</span>
              }
            </button>
          }
        </div>
      }
      <div class="chips" role="group" [attr.aria-label]="chipsLabel()">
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
      <div class="rows"><ng-content /></div>
    </ams-card>
    @if (hasFilters()) {
      <ams-dialog [(open)]="filtersOpen" title="الفلاتر" [subtitle]="subtitle()" size="md" [showSave]="false" cancelLabel="إغلاق" [testId]="testId() + '-filters'">
        <div class="filters"><ng-content select="[shellFilters]" /></div>
        <span amsDialogFooter>
          @if (filtersChosen() > 0) {
            <ams-button variant="ghost" (click)="cleared.emit()" [attr.data-testid]="testId() + '-filters-clear'">مسح الكل</ams-button>
          }
        </span>
      </ams-dialog>
    }
  `,
  styleUrl: './kitchen-list-shell.scss',
})
export class KitchenListShell {
  readonly testId = input.required<string>();
  readonly kpis = input<readonly KpiItem[]>([]);
  readonly kpiLabel = input('مؤشرات');
  /** `null` hides the search box. */
  readonly searchPlaceholder = input<string | null>(null);
  readonly search = model('');
  readonly chips = input<readonly ListChip[]>([]);
  readonly chipsLabel = input('الحالة');
  /** The chosen chip key (`all` = none). */
  readonly chip = model('all');
  readonly hasFilters = input(false);
  /** How many filters in the window are set (the badge). */
  readonly filtersChosen = input(0);
  readonly total = input(0);
  readonly unit = input('');
  readonly cleared = output<void>();

  protected readonly filtersOpen = signal(false);
  protected readonly subtitle = computed(() => `${this.total()} ${this.unit()}`.trim());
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

/** The «نشط / غير نشط» chips of a master list (`null` rows = not loaded yet). */
export function activeChips(rows: readonly { isActive: boolean }[] | null, chosen = 'all'): readonly ListChip[] {
  const active = rows ? rows.filter((r) => r.isActive).length : null;
  return [
    { key: 'all', label: 'الكل', count: rows ? rows.length : null },
    { key: 'active', label: 'نشط', count: active },
    ...(rows && rows.length === active && chosen !== 'inactive' ? [] : [{ key: 'inactive', label: 'غير نشط', count: rows && active !== null ? rows.length - active : null }]),
  ];
}

/** Whether a row with `isActive` passes the chosen active chip. */
export function activeMatch(chip: string, isActive: boolean): boolean {
  return chip === 'all' || (chip === 'active') === isActive;
}
