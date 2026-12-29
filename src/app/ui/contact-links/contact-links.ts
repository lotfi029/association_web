import { Component, computed, input } from '@angular/core';
import { AmsIcon } from '@ui/icon/icon';
import { telHref, waHref } from '@util/phone';

/**
 * RD2 (redesign v2, v1 U7/D4): call / WhatsApp / e-mail for a sponsor - `compact` = icon buttons (a table row), else
 * labelled buttons (the profile's contact bar). A number the strict normalisers refuse shows «—» (BS-W5b phone rule).
 */
@Component({
  selector: 'ams-contact-links',
  imports: [AmsIcon],
  template: `
    @if (tel() || wa() || email()) {
      <span class="ams-contact" [class.ams-contact--compact]="compact()">
        @if (tel(); as h) {
          <a class="ams-contact__btn" [href]="h" [attr.aria-label]="'اتصال ' + (name() ?? '')" data-testid="contact-call" (click)="$event.stopPropagation()">
            <ams-icon name="send" [size]="14" />@if (!compact()) {<span>اتصال</span>}
          </a>
        }
        @if (wa(); as h) {
          <a class="ams-contact__btn" [href]="h" target="_blank" rel="noopener" [attr.aria-label]="'واتساب ' + (name() ?? '')" data-testid="contact-wa" (click)="$event.stopPropagation()">
            <ams-icon name="external" [size]="14" />@if (!compact()) {<span>واتساب</span>}
          </a>
        }
        @if (email(); as e) {
          <a class="ams-contact__btn" [href]="'mailto:' + e" [attr.aria-label]="'بريد ' + (name() ?? '')" data-testid="contact-mail" (click)="$event.stopPropagation()">
            <ams-icon name="file" [size]="14" />@if (!compact()) {<span>بريد</span>}
          </a>
        }
        @if (!compact() && phone()) {
          <span class="ams-contact__num" dir="ltr">{{ phone() }}</span>
        }
      </span>
    } @else {
      <span class="ams-contact__none">—</span>
    }
  `,
  styles: `
    .ams-contact { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
    /* A link with the shape of the shared button: its height, its letters and its icon (\`button.scss\`). */
    .ams-contact__btn {
      --ams-icon-size: 18px; --ams-icon-shift: calc(var(--letters-drop) / -2);
      display: inline-flex; align-items: center; justify-content: center; gap: var(--s2); height: var(--ctl-h-auto);
      padding: var(--letters-drop) var(--s4) 0; border: 1px solid var(--border-2); border-radius: var(--r-btn); color: var(--text); text-decoration: none;
      font-size: var(--fs-body); font-weight: 500; line-height: 22px; white-space: nowrap; background: var(--surface);
    }
    .ams-contact__btn:hover { background: var(--hover); }
    .ams-contact--compact .ams-contact__btn { --ams-icon-shift: 0; padding: 0; width: var(--ctl-h-row-auto); height: var(--ctl-h-row-auto); }
    .ams-contact__num { font-size: var(--fs-sm); color: var(--text-2); }
    .ams-contact__none { color: var(--text-3); }
  `,
})
export class AmsContactLinks {
  readonly phone = input<string | null>(null);
  readonly email = input<string | null>(null);
  readonly name = input<string | null>(null);
  readonly compact = input(false);
  protected readonly tel = computed(() => telHref(this.phone()));
  protected readonly wa = computed(() => waHref(this.phone()));
}
