import { Component, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AmsIcon, IconName } from '@ui/icon/icon';

export type StatTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'accent';

/**
 * DS: the one tile for a figure - its name, the value with an optional small unit («ج.م»), and a caption tinted by `tone`;
 * an optional icon, and an optional link over the whole tile. With `pressed` (not null) the tile is a button that filters its
 * page: it says whether it is on, and `picked` when it is pressed. `ams-kpi-row` and `ams-metric` go when their pages move here.
 * Values are always real (bound by the page) - `null` renders «—», never a placeholder number.
 */
@Component({
  selector: 'ams-stat-card',
  imports: [NgTemplateOutlet, RouterLink, AmsIcon],
  template: `
    @if (link()) {
      <a class="ams-stat" [routerLink]="link()" [queryParams]="linkQuery()">
        <ng-container [ngTemplateOutlet]="body" />
      </a>
    } @else if (pressed() !== null) {
      <button type="button" class="ams-stat ams-stat--pick" [class.is-on]="pressed()" [attr.aria-pressed]="pressed()" (click)="picked.emit()">
        <ng-container [ngTemplateOutlet]="body" />
      </button>
    } @else {
      <div class="ams-stat"><ng-container [ngTemplateOutlet]="body" /></div>
    }
    <ng-template #body>
      <span class="ams-stat__top">
        <span class="ams-stat__label">{{ label() }}</span>
        @if (icon()) {
          <span class="ams-stat__icon" [class]="'ams-stat__icon--' + tone()"><ams-icon [name]="icon()!" [size]="18" /></span>
        }
      </span>
      <span class="ams-stat__value">
        <b class="num" [style.--letters]="('' + (value() ?? '—')).length">{{ value() ?? '—' }}</b>
        @if (unit()) {
          <span>{{ unit() }}</span>
        }
      </span>
      @if (caption()) {
        <span class="ams-stat__caption" [class]="'ams-stat__caption--' + tone()">{{ caption() }}</span>
      }
    </ng-template>
  `,
  styleUrl: './stat-card.scss',
  host: { style: 'display: block' },
})
export class AmsStatCard {
  readonly label = input.required<string>();
  readonly value = input.required<string | number | null>();
  readonly unit = input<string>('');
  readonly caption = input<string>('');
  readonly tone = input<StatTone>('neutral');
  readonly icon = input<IconName | null>(null);
  readonly link = input<string | null>(null);
  readonly linkQuery = input<Record<string, string> | null>(null);
  readonly pressed = input<boolean | null>(null);

  readonly picked = output<void>();
}
