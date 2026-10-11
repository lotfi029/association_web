import { Component, ElementRef, inject, input, signal } from '@angular/core';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { RouterLink } from '@angular/router';
import { AmsIcon } from '@ui/icon/icon';

export interface MenuItem {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly path: string;
  readonly query: Record<string, string> | null;
}

/**
 * Design v2 «مستند جديد ▾» (artboards InvDocs / InvOverview): a primary button opening a list of links, each a title
 * over a --text-2 line. One item → a plain primary link. Escape or a click outside closes it; the button carries
 * `aria-expanded`, the list is a labelled group of links (navigation, not an ARIA menu of commands).
 */
@Component({
  selector: 'ams-menu-button',
  imports: [RouterLink, AmsIcon],
  template: `
    @if (items().length === 1) {
      <a class="ams-menu-button__btn" [routerLink]="items()[0].path" [queryParams]="items()[0].query" [attr.data-action-id]="items()[0].id">
        <ams-icon name="plus" [size]="16" />{{ items()[0].label }}
      </a>
    } @else if (items().length > 1) {
      <button type="button" class="ams-menu-button__btn" [attr.aria-expanded]="open()" aria-haspopup="true" (click)="open.set(!open())">
        <ams-icon name="plus" [size]="16" />{{ label() }}<ams-icon name="chevronD" [size]="14" />
      </button>
      <div class="ams-menu-button__pop" role="group" [attr.aria-label]="label()" [hidden]="!open()">
        @for (item of items(); track item.id) {
          <a class="ams-menu-button__item" [routerLink]="item.path" [queryParams]="item.query" [attr.data-action-id]="item.id" (click)="open.set(false)">
            <b>{{ item.label }}</b>
            @if (item.detail) {
              <span>{{ item.detail }}</span>
            }
          </a>
        }
      </div>
    }
  `,
  styleUrl: './menu-button.scss',
  host: {
    class: 'ams-menu-button',
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class AmsMenuButton {
  private readonly host = inject(ElementRef<HTMLElement>);
  readonly label = input('جديد');
  readonly items = input.required<readonly MenuItem[]>();
  protected readonly open = signal(false);
  /** WEB-7 (C-3): an open menu is the topmost overlay — Escape closes it, not the drawer it sits in. */
  private readonly overlay = useOverlay(() => this.open(), 'menu');

  protected onEscape(): void {
    if (this.open() && this.overlay.isTop()) this.open.set(false);
  }

  protected onDocumentClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
