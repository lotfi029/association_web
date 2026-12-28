import { Component, ElementRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { useFixedPopup } from '@ui/overlay/fixed-popup';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { readJson, writeJson } from '@util/safe-storage';

/** One view: a name and the list filters it stands for, as a query string (`status=Draft&type=Income`). */
export interface SavedView {
  readonly id: string;
  readonly label: string;
  readonly query: string;
  /** A view the user saved (renamed and deleted from its menu); the page's fixed views have none. */
  readonly own?: boolean;
}

const MAX_OWN = 12;
const OPEN_MENU_BUTTON = '.ams-views__more[aria-expanded="true"]';

/** The query string in one order (keys sorted, empty values dropped), so the same filters always compare equal. */
export function normalizeViewQuery(query: string): string {
  const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  const pairs = [...params.entries()].filter(([, v]) => v !== '').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return new URLSearchParams(pairs).toString();
}

/** The filters of a query string, as a plain object (`status=Draft` → `{ status: 'Draft' }`). */
export function viewFilters(query: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(query).entries());
}

/**
 * FRD saved views: the row of views above a Finance list, each with its count, the active one highlighted.
 *
 * - The page gives its fixed views and the counts (by view id; `null` = not counted, nothing shown).
 * - «+ احفظ عرضًا» saves `current` (the list's filters as a query string) under a name asked in a small centred dialog.
 *   The user's views are stored in the browser under `storageKey` (the caller builds it per employee:
 *   `ams.views.<employeeId>.<page>.<tab>`), as `{ id, label, query }` only: filter query strings, never a token, a
 *   name or an amount. Without a key (no user yet) nothing is saved and the button is hidden.
 * - A user's own view has a menu: rename, delete. It is placed on the screen (`useFixedPopup`), because the row scrolls
 *   sideways and would cut it off. Escape or a press outside closes it.
 * - `picked` gives the chosen view's query; `viewsChanged` gives every view (fixed and own) when that list differs
 *   from what the page already has (it starts from `views`), so the page can count the own views too.
 */
@Component({
  selector: 'ams-saved-views',
  imports: [AmsDialog, AmsField, AmsIcon],
  template: `
    <nav class="ams-views" aria-label="طرق العرض المحفوظة" data-testid="saved-views">
      @for (v of all(); track v.id) {
        <span class="ams-views__item">
          <button
            type="button"
            class="ams-views__view"
            [class.ams-views__view--on]="activeId() === v.id"
            [attr.aria-pressed]="activeId() === v.id"
            [attr.data-view]="v.id"
            (click)="picked.emit(v.query)"
          >
            {{ v.label }}
            @if (counts()[v.id] !== null && counts()[v.id] !== undefined) {
              <span class="ams-views__count" dir="ltr" data-testid="view-count">{{ counts()[v.id] }}</span>
            }
          </button>
          @if (v.own) {
            <button type="button" class="ams-views__more" [attr.aria-label]="'خيارات العرض ' + v.label" [attr.aria-expanded]="menuFor() === v.id" (click)="toggleMenu(v.id)">
              <ams-icon name="chevronD" [size]="14" />
            </button>
            @if (menuFor() === v.id) {
              <span class="ams-views__menu" role="group" [attr.aria-label]="'خيارات العرض ' + v.label">
                <button type="button" data-testid="view-rename" (click)="startRename(v)">إعادة تسمية</button>
                <button type="button" data-testid="view-delete" (click)="remove(v.id)">حذف العرض</button>
              </span>
            }
          }
        </span>
      }
      @if (storageKey() && own().length < maxOwn) {
        <button type="button" class="ams-views__view ams-views__add" data-testid="view-save" (click)="startSave()">+ احفظ عرضًا</button>
      }
    </nav>
    <ams-dialog [(open)]="naming" [title]="renaming() ? 'إعادة تسمية العرض' : 'حفظ العرض الحالي'" saveLabel="حفظ" testId="view-name-dialog" (saved)="confirmName()">
      <ams-field label="اسم العرض" [value]="name()" (valueChange)="name.set($any($event) ?? '')" />
      @if (!renaming()) {
        <p class="ams-views__hint">يُحفظ في هذا المتصفح لك وحدك: التصفية الحالية فقط.</p>
      }
      @if (nameError()) {
        <p class="ams-views__error" role="alert">{{ nameError() }}</p>
      }
    </ams-dialog>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .ams-views {
      display: flex;
      gap: var(--s1);
      overflow-x: auto;
      padding: var(--s1);
      background: var(--th-bg);
      border-radius: var(--r-card);
    }
    .ams-views__item {
      position: relative;
      display: inline-flex;
      align-items: center;
      flex: none;
    }
    .ams-views__view {
      display: inline-flex;
      align-items: center;
      gap: var(--s2);
      height: 40px;
      padding: 0 var(--s4);
      border-radius: var(--r-btn);
      border: 1px solid transparent;
      background: none;
      font: inherit;
      font-size: var(--fs-body);
      color: var(--text-2);
      cursor: pointer;
      white-space: nowrap;
      flex: none;
    }
    .ams-views__view--on {
      background: var(--surface);
      border-color: var(--border-card);
      color: var(--heading);
      font-weight: 700;
      box-shadow: var(--shadow-card);
    }
    .ams-views__view:focus-visible,
    .ams-views__more:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
    .ams-views__count {
      font-family: var(--font-num);
      font-size: var(--fs-label);
      min-width: 22px;
      height: 22px;
      padding: 0 6px;
      border-radius: var(--r-pill);
      background: var(--archived-bg);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .ams-views__add {
      color: var(--accent-fg);
    }
    .ams-views__more {
      border: 0;
      background: none;
      color: var(--text-2);
      width: 28px;
      height: var(--ctl-h-row);
      border-radius: var(--r-sm);
      cursor: pointer;
    }
    .ams-views__menu {
      position: fixed;
      top: 0;
      z-index: var(--z-picker);
      display: grid;
      padding: var(--s1);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--r-btn);
      box-shadow: var(--shadow-pop);
    }
    .ams-views__menu button {
      border: 0;
      background: none;
      font: inherit;
      text-align: start;
      padding: var(--s2) var(--s3);
      border-radius: var(--r-sm);
      cursor: pointer;
      color: var(--text);
    }
    @media (max-width: 560px) {
      .ams-views__menu button {
        min-height: var(--ctl-h-touch);
      }
    }
    .ams-views__menu button:hover {
      background: var(--row-hover);
    }
    /* PHONE: the row's buttons are 44px tap targets. */
    @media (max-width: 560px) {
      .ams-views__view,
      .ams-views__more {
        height: var(--ctl-h-touch);
      }
    }
    .ams-views__hint {
      margin: 0;
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    .ams-views__error {
      margin: 0;
      color: var(--danger);
      font-size: var(--fs-sm);
    }
  `,
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class AmsSavedViews {
  /** The page's fixed views, in order. */
  readonly views = input.required<readonly SavedView[]>();
  /** Counts by view id (`null` / absent = not shown). */
  readonly counts = input<Readonly<Record<string, number | null>>>({});
  /** The list's current filters, as a query string. */
  readonly current = input('');
  /** Where the user's own views live (`ams.views.<employeeId>.<page>.<tab>`); null = none can be saved. */
  readonly storageKey = input<string | null>(null);

  readonly picked = output<string>();
  readonly viewsChanged = output<readonly SavedView[]>();

  protected readonly maxOwn = MAX_OWN;
  protected readonly own = signal<readonly SavedView[]>([]);
  protected readonly all = computed(() => [...this.views(), ...this.own()]);
  protected readonly activeId = computed(() => {
    const current = normalizeViewQuery(this.current());
    return this.all().find((v) => normalizeViewQuery(v.query) === current)?.id ?? null;
  });

  protected readonly naming = signal(false);
  protected readonly renaming = signal<string | null>(null);
  protected readonly name = signal('');
  protected readonly nameError = signal<string | null>(null);
  protected readonly menuFor = signal<string | null>(null);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly overlay = useOverlay(() => this.menuFor() !== null, 'saved-view-menu');

  constructor() {
    useFixedPopup(() => this.menuFor() !== null, OPEN_MENU_BUTTON, '.ams-views__menu', 160);
    effect(() => {
      const key = this.storageKey();
      this.views();
      untracked(() => {
        this.own.set(key ? readOwn(key) : []);
        this.emitViews();
      });
    });
  }

  /** The views last given to the page. A page starts its list from the fixed `views` (every caller does), so a load
   * that finds no own views emits nothing and the page's counts are not asked twice (FRD review R7). */
  private emitted: string | null = null;
  private emitViews(): void {
    this.emitted ??= JSON.stringify(this.views());
    const all = this.all();
    const key = JSON.stringify(all);
    if (key === this.emitted) return;
    this.emitted = key;
    this.viewsChanged.emit(all);
  }

  protected toggleMenu(id: string): void {
    this.menuFor.update((open) => (open === id ? null : id));
  }

  protected onEscape(): void {
    if (this.menuFor() === null || !this.overlay.isTop()) return;
    this.focusMenuButton();
    this.menuFor.set(null);
  }

  protected onDocumentClick(event: Event): void {
    if (this.menuFor() === null) return;
    const part = event.target instanceof Element ? event.target.closest('.ams-views__more, .ams-views__menu') : null;
    if (!part || !this.host.nativeElement.contains(part)) this.menuFor.set(null);
  }

  /** The menu is about to go: focus moves to its button, so the name dialog also hands focus back there. */
  private focusMenuButton(): void {
    this.host.nativeElement.querySelector<HTMLElement>(OPEN_MENU_BUTTON)?.focus();
  }

  protected startSave(): void {
    this.menuFor.set(null);
    this.renaming.set(null);
    this.name.set('');
    this.nameError.set(null);
    this.naming.set(true);
  }

  protected startRename(view: SavedView): void {
    this.focusMenuButton();
    this.menuFor.set(null);
    this.renaming.set(view.id);
    this.name.set(view.label);
    this.nameError.set(null);
    this.naming.set(true);
  }

  protected confirmName(): void {
    const name = this.name().trim();
    if (!name) {
      this.nameError.set('اكتب اسمًا للعرض.');
      return;
    }
    if (name.length > 40) {
      this.nameError.set('الاسم 40 حرفًا على الأكثر.');
      return;
    }
    const renaming = this.renaming();
    if (this.all().some((v) => v.label === name && v.id !== renaming)) {
      this.nameError.set('يوجد عرض بهذا الاسم.');
      return;
    }
    const own = renaming
      ? this.own().map((v) => (v.id === renaming ? { ...v, label: name } : v))
      : [...this.own(), { id: `u${Date.now().toString(36)}`, label: name, query: normalizeViewQuery(this.current()), own: true }];
    this.store(own);
    this.naming.set(false);
  }

  protected remove(id: string): void {
    this.menuFor.set(null);
    this.store(this.own().filter((v) => v.id !== id));
  }

  private store(own: readonly SavedView[]): void {
    const key = this.storageKey();
    if (!key) return;
    this.own.set(own);
    writeJson(
      key,
      own.map((v) => ({ id: v.id, label: v.label, query: v.query })),
    );
    this.emitViews();
  }
}

/** The stored views, checked shape by shape (a hand-edited or old value never breaks the page). */
function readOwn(key: string): readonly SavedView[] {
  const raw = readJson<unknown>(key, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is { id: string; label: string; query: string } => !!v && typeof v.id === 'string' && typeof v.label === 'string' && typeof v.query === 'string')
    .slice(0, MAX_OWN)
    .map((v) => ({ id: v.id, label: v.label, query: normalizeViewQuery(v.query), own: true }));
}
