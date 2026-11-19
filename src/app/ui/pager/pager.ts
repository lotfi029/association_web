import { Component, computed, effect, input, output, untracked } from '@angular/core';
import { AmsIcon } from '@ui/icon/icon';

export const PAGER_SIZE_OPTIONS: readonly number[] = [20, 50, 100];
/** BEN-A: the «ملء الشاشة» option's value (core's `FIT_PAGE_SIZE` - `ui` can't import `core`). */
export const PAGER_FIT = 0;

export interface PageChange {
  readonly page: number;
  readonly pageSize: number;
}

/** A page number, or `null` for a «…» gap. */
export type PagerItem = number | null;

/** The first page, the current page ±1 and the last page, with a gap where pages are skipped. A gap of exactly one
 * page shows that page instead, and seven pages or fewer show every number. */
export function pagerItems(page: number, pages: number): readonly PagerItem[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const keep = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const items: PagerItem[] = [];
  for (const n of keep) {
    const prev = items.at(-1);
    if (typeof prev === 'number' && n - prev === 2) items.push(prev + 1);
    else if (typeof prev === 'number' && n - prev > 2) items.push(null);
    items.push(n);
  }
  return items;
}

/**
 * UIA-P: the one numbered pager (plan §P.2). 1-based. Rows select · «عرض a–b من n» · first / previous · numbers ·
 * next / last · «اذهب إلى». Hidden while every row fits the smallest page size. Above `bp-tablet` it shows everything;
 * at `bp-tablet` «اذهب إلى» goes; at `bp-phone` it takes two rows without the size select or first / last. A page
 * past the end (an old link, a shrunken list) is brought back to the last page here, where the total is known.
 */
@Component({
  selector: 'ams-pager',
  imports: [AmsIcon],
  template: `
    @if (visible()) {
      <nav class="ams-pager" [attr.aria-label]="label()" data-testid="list-pager">
        @if (showSize()) {
          <label class="ams-pager__size">
            <span>عدد الصفوف</span>
            <select (change)="onSize($event)" data-testid="pager-size">
              @if (fitSize() !== null) {
                <option [value]="0" [selected]="fitting()">ملء الشاشة ({{ fitSize() }})</option>
              }
              @for (size of pageSizeOptions(); track size) {
                <option [value]="size" [selected]="!fitting() && size === pageSize()">{{ size }}</option>
              }
            </select>
          </label>
        }

        <span class="ams-pager__summary">{{ summary() }}</span>

        <div class="ams-pager__nav">
          <button type="button" class="ams-pager__btn ams-pager__edge" aria-label="الصفحة الأولى" [disabled]="page() <= 1" (click)="go(1)">
            <ams-icon name="chevronsR" [size]="16" />
          </button>
          <button type="button" class="ams-pager__btn" aria-label="الصفحة السابقة" [disabled]="page() <= 1" (click)="go(page() - 1)">
            <ams-icon name="chevronR" [size]="16" />
          </button>
          <ol class="ams-pager__pages">
            @for (item of items(); track $index) {
              @if (item === null) {
                <li class="ams-pager__gap" aria-hidden="true">…</li>
              } @else {
                <li>
                  <button
                    type="button"
                    class="ams-pager__btn ams-pager__num"
                    [class.ams-pager__num--current]="item === page()"
                    [attr.aria-current]="item === page() ? 'page' : null"
                    [attr.aria-label]="'الصفحة ' + item"
                    (click)="go(item)"
                  >{{ item }}</button>
                </li>
              }
            }
          </ol>
          <button type="button" class="ams-pager__btn" aria-label="الصفحة التالية" [disabled]="page() >= pages()" (click)="go(page() + 1)">
            <ams-icon name="chevronL" [size]="16" />
          </button>
          <button type="button" class="ams-pager__btn ams-pager__edge" aria-label="الصفحة الأخيرة" [disabled]="page() >= pages()" (click)="go(pages())">
            <ams-icon name="chevronsL" [size]="16" />
          </button>
        </div>

        <label class="ams-pager__jump">
          <span>اذهب إلى</span>
          <input
            type="number"
            inputmode="numeric"
            dir="ltr"
            min="1"
            [max]="pages()"
            [value]="page()"
            (keydown.enter)="jump($event)"
            (blur)="jump($event)"
          />
        </label>
      </nav>
    }
  `,
  styleUrl: './pager.scss',
  host: { style: 'display: block' },
})
export class AmsPager {
  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly totalCount = input.required<number>();
  readonly pageSizeOptions = input<readonly number[]>(PAGER_SIZE_OPTIONS);
  readonly showSize = input(true);
  readonly label = input('ترقيم الصفحات');
  /** BEN-A: the rows that fit the screen (adds «ملء الشاشة (n)» to the size select), and whether that is the size now. */
  readonly fitSize = input<number | null>(null);
  readonly fitting = input(false);
  readonly pageChanged = output<PageChange>();

  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.totalCount() / Math.max(1, this.pageSize()))));
  protected readonly visible = computed(() => this.totalCount() > Math.min(this.pageSize(), ...this.pageSizeOptions()));
  /** The size sent back with a page change: `PAGER_FIT` while the size follows the screen. */
  private readonly sizeOut = computed(() => (this.fitting() ? PAGER_FIT : this.pageSize()));
  protected readonly items = computed(() => pagerItems(Math.min(this.page(), this.pages()), this.pages()));
  protected readonly summary = computed(() => {
    const total = this.totalCount();
    const start = Math.min(total, (this.page() - 1) * this.pageSize() + 1);
    const end = Math.min(total, this.page() * this.pageSize());
    return `عرض ${start}–${end} من ${total}`;
  });

  constructor() {
    effect(() => {
      const total = this.totalCount();
      const pages = this.pages();
      if (total > 0 && this.page() > pages) untracked(() => this.pageChanged.emit({ page: pages, pageSize: this.sizeOut() }));
    });
  }

  protected go(page: number): void {
    const next = Math.min(Math.max(1, page), this.pages());
    if (next !== this.page()) this.pageChanged.emit({ page: next, pageSize: this.sizeOut() });
  }

  protected onSize(event: Event): void {
    const size = Number((event.target as HTMLSelectElement).value);
    if (size === PAGER_FIT ? !this.fitting() : this.fitting() || size !== this.pageSize()) this.pageChanged.emit({ page: 1, pageSize: size });
  }

  protected jump(event: Event): void {
    const input = event.target as HTMLInputElement;
    const n = Number(input.value);
    if (input.value.trim() === '' || !Number.isFinite(n)) {
      input.value = String(this.page());
      return;
    }
    const next = Math.min(Math.max(1, Math.round(n)), this.pages());
    input.value = String(next);
    this.go(next);
  }
}
