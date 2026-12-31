import { Component, DestroyRef, ElementRef, HostListener, afterRenderEffect, computed, inject, input, model, output, signal } from '@angular/core';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { tellChosen } from '@ui/overlay/typed-work';
import { AmsIcon } from '@ui/icon/icon';

export interface EntityPickerOption {
  readonly id: string;
  readonly label: string;
  readonly disabled?: boolean;
}

let nextInstanceId = 0;

/**
 * M0. Async debounced search-select — plan §3.5: "Async search-select with debounced `search`, a
 * keyboard-accessible RTL listbox, and a displayed label for the chosen id." `ui/` has no data
 * access (G1's boundary — `ui -> ui|util` only), so this component never fetches anything itself:
 * typing emits a 300ms-debounced `searchChanged` string, the caller (a feature, backed by
 * `data/reference` or its own `data/<module>`) runs the actual HTTP search and hands the results
 * back through `options`. Selecting one sets `value` (the id) and `valueChange` fires; the caller
 * also supplies `selectedLabel` (looked up from whatever reference cache it already has) so this
 * component can show the chosen item without re-fetching or caching anything of its own.
 *
 * Keyboard: ArrowDown/ArrowUp move the active option, Enter selects it, Escape closes the list
 * without changing the value — the same shape as a native `<select>`, since a screen-reader user
 * gets no other signal that this is a listbox otherwise.
 */
@Component({
  selector: 'ams-entity-picker',
  imports: [AmsIcon],
  template: `
    <div class="ams-fgroup">
      @if (label()) {
        <label [for]="inputId">{{ label() }}</label>
      }

      @if (selectedLabel() !== null && selectedLabel() !== '') {
        <div class="ams-entity-picker__chosen">
          <span>{{ selectedLabel() }}</span>
          @if (!disabled()) {
            <button type="button" class="ams-entity-picker__clear" (click)="clear()" aria-label="إزالة الاختيار">
              <ams-icon name="x" [size]="14" />
            </button>
          }
        </div>
      } @else {
        <div class="ams-entity-picker">
          <div class="ams-entity-picker__inputwrap">
            <ams-icon name="search" [size]="16" />
            <input
              [id]="inputId"
              class="ams-entity-picker__input"
              type="text"
              [placeholder]="placeholder()"
              [disabled]="disabled()"
              role="combobox"
              aria-autocomplete="list"
              [attr.aria-expanded]="open()"
              [attr.aria-controls]="listId"
              [attr.aria-activedescendant]="open() ? optionId(activeIndex()) : null"
              (input)="onInput($event)"
              (focus)="open.set(true)"
              (keydown)="onKeydown($event)"
            />
          </div>

          @if (open()) {
            <ul class="ams-entity-picker__list" [id]="listId" role="listbox">
              @if (loading()) {
                <li class="ams-entity-picker__status">جارٍ البحث…</li>
              } @else {
                @if (failure(); as why) {
                  <li class="ams-entity-picker__status" role="presentation">{{ why }}</li>
                } @else if (options().length === 0) {
                  <li class="ams-entity-picker__status" role="presentation">{{ query().length ? 'لا نتائج' : hint() || 'اكتب للبحث' }}</li>
                }
                @for (option of options(); track option.id; let i = $index) {
                  <li
                    [id]="optionId(i)"
                    role="option"
                    [attr.aria-selected]="i === activeIndex()"
                    [attr.aria-disabled]="option.disabled ?? false"
                    class="ams-entity-picker__option"
                    [class.ams-entity-picker__option--active]="i === activeIndex()"
                    [class.ams-entity-picker__option--disabled]="option.disabled"
                    (mousedown)="onOptionMouseDown(option, $event)"
                  >
                    {{ option.label }}
                  </li>
                }
                @if (createLabel(); as create) {
                  <li
                    [id]="optionId(options().length)"
                    role="option"
                    [attr.aria-selected]="activeIndex() === options().length"
                    class="ams-entity-picker__option ams-entity-picker__create"
                    [class.ams-entity-picker__option--active]="activeIndex() === options().length"
                    data-testid="picker-create"
                    (mousedown)="onCreateMouseDown($event)"
                  >
                    {{ create }}
                    @if (query().trim()) {
                      <span class="ams-entity-picker__create-text">«{{ query().trim() }}»</span>
                    }
                  </li>
                }
              }
            </ul>
          }
        </div>
      }
    </div>
  `,
  styleUrl: './entity-picker.scss',
  host: { style: 'display: block' },
})
export class AmsEntityPicker {
  private readonly elementRef = inject(ElementRef<HTMLElement>);
  private readonly instanceId = nextInstanceId++;
  protected readonly inputId = `ams-entity-picker-${this.instanceId}`;
  protected readonly listId = `ams-entity-picker-list-${this.instanceId}`;

  readonly label = input<string>('');
  readonly hint = input<string>('');
  readonly placeholder = input<string>('ابحث…');
  readonly disabled = input(false);
  readonly loading = input(false);
  /** Why the last search has no answer, when it failed: shown instead of «لا نتائج». */
  readonly failure = input<string | null>(null);
  readonly options = input<readonly EntityPickerOption[]>([]);
  /** The chosen item's display label, resolved by the caller — `null`/`''` means "nothing chosen,
   * show the search box". */
  readonly selectedLabel = input<string | null>(null);

  /** CAT-2: when set, the list ends with this row («+ صنف جديد»); choosing it emits `createRequested` with the typed
   * text. The caller opens its own create form — `ui` never touches data. */
  readonly createLabel = input<string | null>(null);

  readonly value = model<string | null>(null);
  readonly searchChanged = output<string>();
  readonly cleared = output<void>();
  readonly createRequested = output<string>();

  protected readonly query = signal('');
  protected readonly open = signal(false);
  /** WEB-7 (C-3): the open list is the topmost overlay (registered only — its own Escape is element-level). */
  protected readonly overlay = useOverlay(() => this.open(), 'picker');
  protected readonly activeIndex = signal(0);

  /** Options plus the create row: what the arrow keys walk. */
  private readonly rowCount = computed(() => this.options().length + (this.createLabel() ? 1 : 0));

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // CAT-2: the list is `position: fixed`, placed under (or above) the input after every render while open, so a
    // scrolling ancestor (a lines table, a drawer body) never cuts it off.
    document.addEventListener('scroll', this.onAnyScroll, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('scroll', this.onAnyScroll, true));
    afterRenderEffect(() => {
      if (!this.open()) return;
      this.options();
      this.loading();
      this.query();
      this.place();
    });
  }

  private place(): void {
    const host: HTMLElement = this.elementRef.nativeElement;
    const anchor = host.querySelector<HTMLElement>('.ams-entity-picker__inputwrap');
    const list = host.querySelector<HTMLElement>('.ams-entity-picker__list');
    if (!anchor || !list) return;
    const gap = 4;
    const edge = 8;
    const r = anchor.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - gap - edge;
    const above = r.top - gap - edge;
    list.style.maxHeight = '240px';
    const wanted = Math.min(240, list.scrollHeight + 2);
    const placeBelow = below >= wanted || below >= above;
    const height = Math.max(96, Math.min(240, placeBelow ? below : above));
    list.style.maxHeight = `${height}px`;
    list.style.width = `${r.width}px`;
    const shown = Math.min(height, list.scrollHeight + 2);
    let top = placeBelow ? r.bottom + gap : r.top - gap - shown;
    let left = r.left;
    list.style.top = `${top}px`;
    list.style.left = `${left}px`;
    // An ancestor with a transform (a sliding drawer) makes `fixed` relative to it: measure and correct once.
    const got = list.getBoundingClientRect();
    top += top - got.top;
    left += left - got.left;
    list.style.top = `${top}px`;
    list.style.left = `${left}px`;
  }

  @HostListener('window:resize')
  protected onViewportChange(): void {
    if (this.open()) this.place();
  }

  /** Any scroll (capture: an inner scroller's scroll does not bubble) moves the input - except the list's own. */
  private readonly onAnyScroll = (event: Event): void => {
    const target = event.target;
    if (target instanceof HTMLElement && target.classList.contains('ams-entity-picker__list')) return;
    if (this.open()) this.place();
  };

  protected onCreateMouseDown(event: Event): void {
    event.preventDefault();
    this.requestCreate();
  }

  private requestCreate(): void {
    const text = this.query().trim();
    this.open.set(false);
    this.query.set('');
    const input = (this.elementRef.nativeElement as HTMLElement).querySelector<HTMLInputElement>('.ams-entity-picker__input');
    if (input) input.value = '';
    this.createRequested.emit(text);
  }

  protected optionId(index: number): string {
    return `${this.listId}-opt-${index}`;
  }

  protected onInput(event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.query.set(text);
    this.activeIndex.set(0);
    this.open.set(true);
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this.searchChanged.emit(text), 300);
  }

  protected onOptionMouseDown(option: EntityPickerOption, event: Event): void {
    event.preventDefault(); // keep focus on the input; a click alone would blur it first
    if (option.disabled) return;
    this.selectOption(option);
  }

  private selectOption(option: EntityPickerOption): void {
    this.value.set(option.id);
    this.open.set(false);
    this.query.set('');
    tellChosen(this.elementRef);
  }

  protected clear(): void {
    this.value.set(null);
    this.query.set('');
    this.open.set(false);
    this.cleared.emit();
    tellChosen(this.elementRef);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const count = this.rowCount();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.open.set(true);
      if (count > 0) this.activeIndex.set((this.activeIndex() + 1) % count);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (count > 0) this.activeIndex.set((this.activeIndex() - 1 + count) % count);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const option = this.options()[this.activeIndex()];
      if (option && !option.disabled) this.selectOption(option);
      else if (!option && this.open() && this.createLabel() && this.activeIndex() === this.options().length) this.requestCreate();
    } else if (event.key === 'Escape' && this.open()) {
      // WEB-7: closing the open list must not also close the drawer the picker sits in.
      event.stopPropagation();
      event.preventDefault();
      this.open.set(false);
    }
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (!this.elementRef.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }
}
