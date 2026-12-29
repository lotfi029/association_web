import { Component, computed, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AmsIcon } from '@ui/icon/icon';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { arabicIncludes } from '@util/arabic-normalize';
import { inputValue } from '@util/dom';

export interface HubSideItem {
  /** Unique in the list (`<tab>` for a section, `<tab>:<report key>` for a report). */
  readonly id: string;
  readonly label: string;
  /** The IA tab the item belongs to (`data-tab-id` — the proofs' hook, as on a tab strip). */
  readonly tabId: string;
  /** The query the item navigates to on its own page (`{ s }` for a section, `{ m, r }` for a report). */
  readonly query: Record<string, string>;
  /** `data-report` (the report proofs' hook). */
  readonly report?: string;
  /** An item that opens another page instead (R1 / plan / R2 → the list their report is launched from). */
  readonly link?: { readonly path: string; readonly query: Record<string, string> | null };
  readonly hint?: string;
  /** Words the search also matches (the values inside a settings list); the one that matched shows under the label. */
  readonly keywords?: readonly string[];
}

export interface HubSideGroup {
  readonly label: string;
  readonly items: readonly HubSideItem[];
}

/**
 * D2 (design v2, artboards Reports / Settings): a hub's side list — module headers with a count, the items under them,
 * the current one in --accent-bg; an optional search («ابحث عن تقرير»). Feature-agnostic: the hub page feeds it.
 * A list short enough to need no search stays a plain list at every width.
 */
@Component({
  selector: 'app-hub-side',
  imports: [RouterLink, AmsIcon],
  template: `
    @if (folded()) {
      <button #fold type="button" class="hside-fold" aria-haspopup="true" [attr.aria-expanded]="open()" (click)="open.set(!open())" data-testid="side-fold">
        <span>{{ pickLabel() }}</span><strong>{{ activeLabel() }}</strong><ams-icon name="chevronD" [size]="18" />
      </button>
    }
    <!-- PHONE: below bp-phone the whole list is one picker «القسم» above the content (the list is hidden by CSS). -->
    @if (searchable() && !folds()) {
      <label class="hside-pick">
        <span>{{ pickLabel() }}</span>
        <select class="ams-field" data-testid="side-select" (change)="onSelect($event)">
          @if (active() === null) {
            <option value="" selected>اختر…</option>
          }
          @for (g of groups(); track g.label) {
            <optgroup [label]="g.label || pickLabel()">
              @for (item of g.items; track item.id) {
                <option [value]="item.id" [selected]="item.id === active()">{{ item.label }}</option>
              }
            </optgroup>
          }
        </select>
      </label>
    }
    @if (!folded() || open()) {
    <nav class="hside" [class.hside--short]="!searchable() && !folded()" [class.hside--framed]="folds()" [class.hside--open]="folded()" [attr.aria-label]="label()" [attr.data-testid]="testId()">
      @if (searchable()) {
        <div class="hside__search">
          <ams-icon name="search" [size]="16" />
          <input
            type="search"
            [placeholder]="searchPlaceholder()"
            [attr.aria-label]="searchPlaceholder()"
            [value]="q()"
            (input)="q.set(inputValue($event))"
            (focus)="searchFocused.emit()"
          />
        </div>
      }
      <div class="hside__list">
        @for (g of filtered(); track g.label) {
          @if (g.label) {
            <div class="hside__group">
              <span>{{ g.label }}</span
              ><span class="num">{{ g.items.length }}</span>
            </div>
          }
          @for (item of g.items; track item.id) {
            @if (item.link) {
              <a
                class="hside__item"
                [routerLink]="item.link.path"
                [queryParams]="item.link.query"
                [attr.data-side-tab]="item.report ? null : ''"
                [attr.data-tab-id]="item.report ? null : item.tabId"
                [attr.data-report]="item.report ?? null"
                [attr.data-section]="item.report ? null : item.id"
                [attr.aria-current]="item.id === active() ? 'page' : null"
                (click)="close()"
              >
                <span>{{ item.label }}</span>
                @if (item.hint) {
                  <small>{{ item.hint }}</small>
                }
              </a>
            } @else {
              <button
                type="button"
                class="hside__item"
                data-side-tab
                [attr.data-tab-id]="item.tabId"
                [attr.data-report]="item.report ?? null"
                [attr.data-section]="item.report ? null : item.id"
                [attr.aria-current]="item.id === active() ? 'page' : null"
                (click)="close(); picked.emit(item)"
              >
                <span>{{ item.label }}</span>
                @if (item.hint) {
                  <small>{{ item.hint }}</small>
                }
              </button>
            }
          }
        } @empty {
          <div class="hside__empty">{{ emptyText() }}</div>
        }
      </div>
    </nav>
    }
  `,
  styleUrl: './hub-side.scss',
  host: { style: 'display: block; min-width: 0; position: relative', '(document:click)': 'onDocumentClick($event)', '(document:keydown.escape)': 'onEscape()' },
})
export class HubSide {
  readonly groups = input.required<readonly HubSideGroup[]>();
  readonly active = input<string | null>(null);
  readonly label = input('');
  readonly testId = input<string | null>(null);
  readonly searchable = input(false);
  readonly searchPlaceholder = input('بحث');
  readonly emptyText = input('لا يوجد عنصر بهذا الاسم.');
  readonly picked = output<HubSideItem>();
  /** The search box took focus: the page reads the items' `keywords` then, not before. */
  readonly searchFocused = output<void>();
  readonly pickLabel = input('القسم');
  /** On a page frame: the list never scrolls. Without the room for all of it (`folded`) it is one button that opens it, search and all. */
  readonly folds = input(false);
  readonly folded = input(false);

  private readonly router = inject(Router);

  // ─── the list behind its button ──────────────────────────────────────────────────────────────────────────────────
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly fold = viewChild<ElementRef<HTMLButtonElement>>('fold');
  protected readonly open = signal(false);
  private readonly overlay = useOverlay(() => this.folded() && this.open(), 'hub-side');
  protected readonly activeLabel = computed(() => this.groups().flatMap((g) => g.items).find((i) => i.id === this.active())?.label ?? '');

  protected close(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.q.set('');
    this.fold()?.nativeElement.focus(); // the pressed item goes away with the list
  }
  protected onEscape(): void {
    if (this.folded() && this.open() && this.overlay.isTop()) this.close();
  }
  protected onDocumentClick(event: Event): void {
    if (this.open() && !this.host.contains(event.target as Node)) this.open.set(false);
  }

  protected readonly inputValue = inputValue;

  protected onSelect(event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const id = event.target.value;
    const item = this.groups()
      .flatMap((g) => g.items)
      .find((i) => i.id === id);
    if (!item) return;
    if (item.link) void this.router.navigate([item.link.path], { queryParams: item.link.query ?? {} });
    else this.picked.emit(item);
  }

  protected readonly q = signal('');
  protected readonly filtered = computed(() => {
    const q = this.q().trim();
    return this.groups()
      .map((g) => ({ ...g, items: q ? g.items.flatMap((i) => matchItem(i, q)) : g.items }))
      .filter((g) => g.items.length > 0);
  });
}

/** The item when its label matches; when only a keyword does, the item with that keyword under its label. */
function matchItem(item: HubSideItem, q: string): readonly HubSideItem[] {
  if (arabicIncludes(item.label, q)) return [item];
  const word = item.keywords?.find((k) => arabicIncludes(k, q));
  return word ? [{ ...item, hint: word }] : [];
}
