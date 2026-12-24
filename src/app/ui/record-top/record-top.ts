import { Component, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { RouterLink, UrlTree } from '@angular/router';
import { AmsIcon } from '@ui/icon/icon';

/**
 * DS (association_docs#60): the one top of a record's page - the way back to its list, then the name, the status, one line about
 * the record and the actions. The page's tabs come under it. A create page and a confirmation have the same top: the title is
 * the heading, a sentence is the line under it, and «إلغاء» is one of the other buttons.
 *
 * Slots: `[recordStatus]` the pills beside the name, `[recordMeta]` the line under it (code, group, phone), `[recordMain]` the
 * one main button (fixed at the bottom on a phone), `[recordActions]` the other buttons. A form may put its question or its
 * refusal in `[recordMain]` too: the same place, so it is in sight on a phone.
 */
@Component({
  selector: 'ams-record-top',
  imports: [AmsIcon, RouterLink],
  template: `
    <nav class="ams-top__crumbs" aria-label="مسار الصفحة">
      <a [routerLink]="backLink()" [queryParams]="backQuery()" data-testid="record-back" #back>{{ backLabel() }}</a>
      <ams-icon name="chevronL" [size]="14" />
      <span aria-current="page">{{ heading() || '—' }}</span>
    </nav>
    <header class="ams-top__head">
      <div class="ams-top__text">
        <div class="ams-top__title">
          <h1 data-testid="record-name">@if (headingLink(); as link) {<a [routerLink]="link" data-testid="record-name-link">{{ heading() || '—' }}</a>} @else {{{ heading() || '—' }}}</h1>
          <ng-content select="[recordStatus]" />
        </div>
        <div class="ams-top__meta"><ng-content select="[recordMeta]" /></div>
      </div>
      <div class="ams-top__actions">
        <div class="ams-top__main"><ng-content select="[recordMain]" /></div>
        <ng-content select="[recordActions]" />
      </div>
    </header>
  `,
  styleUrl: './record-top.scss',
})
export class AmsRecordTop {
  /** The record's name; empty while it loads (shown as «—»). */
  readonly heading = input.required<string>();
  /** Where the name goes, when it is the name of another record (a need carries its family's name). */
  readonly headingLink = input<string | null>(null);
  /** The list the record belongs to. */
  readonly backLabel = input.required<string>();
  /** A path, or a `UrlTree` when the page returns to the list with its filters. */
  readonly backLink = input.required<string | readonly unknown[] | UrlTree>();
  /** Leave empty with a `UrlTree`, which holds its own. */
  readonly backQuery = input<Record<string, string> | undefined>(undefined);
  /**
   * The way back was pressed, before the router acts. A form with something typed stops it with `preventDefault()` and
   * `stopImmediatePropagation()`, and asks. Not sent when the press opens another tab or window: this page stays then.
   */
  readonly backPressed = output<MouseEvent>();

  private readonly back = viewChild.required<ElementRef<HTMLAnchorElement>>('back');

  constructor() {
    // While capturing: a `(click)` on the link itself may run after `routerLink`'s own, too late to stop it.
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.addEventListener(
      'click',
      (event) => {
        const elsewhere = event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
        if (!elsewhere && event.target instanceof Node && this.back().nativeElement.contains(event.target)) this.backPressed.emit(event);
      },
      { capture: true },
    );
  }
}
