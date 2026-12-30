import { Component, ElementRef, inject, input, output, signal } from '@angular/core';
import { useFixedPopup } from '@ui/overlay/fixed-popup';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { RouterLink } from '@angular/router';
import { AmsIcon, type IconName } from '@ui/icon/icon';

export interface MenuItem {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  /** A link (navigation). FC W4: null = a command — the item is a button and the menu emits `selected(id)`. */
  readonly path: string | null;
  /** A command that cannot be given now: it stays in the menu and does nothing. */
  readonly disabled?: boolean;
  readonly query: Record<string, string> | null;
  /** The name over the first of the items beside each other that share it. */
  readonly group?: string;
}

/**
 * Design v2 «مستند جديد ▾» (artboards InvDocs / InvOverview): a primary button opening a list of links, each a title
 * over a --text-2 line. One item → a plain primary link. Escape or a click outside closes it; the button carries
 * `aria-expanded`, the list is a labelled group of links (navigation, not an ARIA menu of commands). It opens where the window has room for it.
 * `size="sm"`: beside the small button of a table's row, as high as that one; it says its label and ▾, with no icon before them.
 */
@Component({
  selector: 'ams-menu-button',
  imports: [RouterLink, AmsIcon],
  template: `
    @if (items().length === 1 && items()[0].path !== null) {
      <a class="ams-menu-button__btn" [class.ams-menu-button__btn--secondary]="variant() === 'secondary'" [routerLink]="items()[0].path" [queryParams]="items()[0].query" [attr.data-action-id]="items()[0].id">
        <ams-icon name="plus" [size]="16" />{{ items()[0].label }}
      </a>
    } @else if (items().length > 0) {
      <button type="button" class="ams-menu-button__btn" [class.ams-menu-button__btn--secondary]="variant() === 'secondary'" [class.ams-menu-button__btn--sm]="size() === 'sm'" [disabled]="disabled()" [attr.aria-expanded]="open()" aria-haspopup="true" (click)="open.set(!open())" [attr.data-testid]="testId()">
        @if (size() === 'md') {
          <ams-icon [name]="icon()" [size]="16" />
        }
        {{ label() }}<ams-icon name="chevronD" [size]="14" />
      </button>
      <div class="ams-menu-button__pop" role="group" [attr.aria-label]="label()" [hidden]="!open()">
        @for (item of items(); track item.id) {
          @if (item.group && item.group !== items()[$index - 1]?.group) {
            <div class="ams-menu-button__group">{{ item.group }}</div>
          }
          @if (item.path !== null) {
            <a class="ams-menu-button__item" [routerLink]="item.path" [queryParams]="item.query" [attr.data-action-id]="item.id" (click)="open.set(false)">
              <b>{{ item.label }}</b>
              @if (item.detail) {
                <span>{{ item.detail }}</span>
              }
            </a>
          } @else {
            <button type="button" class="ams-menu-button__item" [disabled]="!!item.disabled" [attr.data-action-id]="item.id" (click)="choose(item.id)">
              <b>{{ item.label }}</b>
              @if (item.detail) {
                <span>{{ item.detail }}</span>
              }
            </button>
          }
        }
      </div>
    }
  `,
  styleUrl: './menu-button.scss',
  host: {
    class: 'ams-menu-button',
    '(click)': 'onClick($event)',
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class AmsMenuButton {
  private readonly host = inject(ElementRef<HTMLElement>);
  readonly label = input('جديد');
  readonly items = input.required<readonly MenuItem[]>();
  /** FC W4: the button's icon and look (a command menu such as «تصدير» is secondary). */
  readonly icon = input<IconName>('plus');
  readonly variant = input<'primary' | 'secondary'>('primary');
  readonly size = input<'md' | 'sm'>('md');
  readonly testId = input<string | null>(null);
  readonly disabled = input(false);
  /** FC W4: a command item (`path: null`) was chosen. */
  readonly selected = output<string>();
  protected readonly open = signal(false);

  constructor() {
    useFixedPopup(() => this.open(), '.ams-menu-button__btn', '.ams-menu-button__pop', 280);
  }

  protected choose(id: string): void {
    this.open.set(false);
    // RD2: the command may open an overlay that hands focus back to its opener on close - make that the trigger (the
    // menu item that was focused is about to disappear).
    this.focusButton();
    this.selected.emit(id);
  }
  private focusButton(): void {
    (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.ams-menu-button__btn')?.focus();
  }
  /** A press in the list beside its items does nothing, and does not open the row that the menu stands in. */
  protected onClick(event: Event): void {
    if (!(event.target as Element).closest('a, button')) event.stopPropagation();
  }
  /** WEB-7 (C-3): an open menu is the topmost overlay — Escape closes it, not the drawer it sits in. */
  private readonly overlay = useOverlay(() => this.open(), 'menu');

  protected onEscape(): void {
    if (!this.open() || !this.overlay.isTop()) return;
    this.open.set(false);
    this.focusButton();
  }

  protected onDocumentClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
