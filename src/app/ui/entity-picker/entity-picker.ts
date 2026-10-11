import { Component, ElementRef, HostListener, inject, input, model, output, signal } from '@angular/core';
import { useOverlay } from '@ui/overlay/overlay-stack';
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
              } @else if (options().length === 0) {
                <li class="ams-entity-picker__status">{{ query().length ? 'لا نتائج' : hint() || 'اكتب للبحث' }}</li>
              } @else {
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
  readonly options = input<readonly EntityPickerOption[]>([]);
  /** The chosen item's display label, resolved by the caller — `null`/`''` means "nothing chosen,
   * show the search box". */
  readonly selectedLabel = input<string | null>(null);

  readonly value = model<string | null>(null);
  readonly searchChanged = output<string>();
  readonly cleared = output<void>();

  protected readonly query = signal('');
  protected readonly open = signal(false);
  /** WEB-7 (C-3): the open list is the topmost overlay (registered only — its own Escape is element-level). */
  protected readonly overlay = useOverlay(() => this.open(), 'picker');
  protected readonly activeIndex = signal(0);

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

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
  }

  protected clear(): void {
    this.value.set(null);
    this.query.set('');
    this.open.set(false);
    this.cleared.emit();
  }

  protected onKeydown(event: KeyboardEvent): void {
    const count = this.options().length;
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
