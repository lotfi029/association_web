import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmsIcon } from '@ui/icon/icon';

/**
 * Design v2 page header: title 26/700 (-0.02em), a 15px --text-2 subtitle, actions at the far (left) end — the one
 * primary button goes there. An optional back link sits above the title for the detail pages (employee, document,
 * plan, sponsorship).
 */
@Component({
  selector: 'ams-page-header',
  imports: [RouterLink, AmsIcon],
  template: `
    <header class="ams-page-header">
      <div class="ams-page-header__text">
        @if (backLink()) {
          <a class="ams-page-header__back" [routerLink]="backLink()" [queryParams]="backQuery()">
            <ams-icon name="chevronR" [size]="16" />
            {{ backLabel() }}
          </a>
        }
        <div class="ams-page-header__title">
          <h1>{{ heading() }}</h1>
          <ng-content select="[amsPageBadge]" />
        </div>
        @if (subheading()) {
          <p>{{ subheading() }}</p>
        }
        <ng-content select="[amsPageMeta]" />
      </div>
      <div class="ams-page-header__actions">
        <ng-content />
      </div>
    </header>
  `,
  styleUrl: './page-header.scss',
  host: { style: 'display: block' },
})
export class AmsPageHeader {
  readonly heading = input.required<string>();
  readonly subheading = input<string>('');
  readonly backLink = input<string | readonly unknown[] | null>(null);
  readonly backQuery = input<Record<string, string> | null>(null);
  readonly backLabel = input<string>('رجوع');
}
