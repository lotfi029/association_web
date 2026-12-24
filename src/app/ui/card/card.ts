import { Component, input } from '@angular/core';
import { AmsIcon, IconName } from '@ui/icon/icon';

/**
 * Design v2 card: border + soft two-layer shadow, radius 16 (DesignSystem artboard).
 * With an `icon` the head is the teal band with that icon, and the card fills the height it is given, so a row of cards ends
 * on one line.
 */
@Component({
  selector: 'ams-card',
  imports: [AmsIcon],
  template: `
    <section class="ams-card" [class.ams-card--band]="icon()">
      @if (heading() || subheading()) {
        <div class="ams-card__head">
          @if (icon(); as name) {
            <span class="ams-card__icon"><ams-icon [name]="name" [size]="20" /></span>
          }
          <div>
            @if (heading()) {
              <h2>{{ heading() }}</h2>
            }
            @if (subheading()) {
              <span class="ams-card__sub">{{ subheading() }}</span>
            }
          </div>
          <div class="ams-card__actions">
            <ng-content select="[amsCardActions]" />
          </div>
        </div>
      }
      <div class="ams-card__body" [class.ams-card__body--flush]="flush()">
        <ng-content />
      </div>
    </section>
  `,
  styleUrl: './card.scss',
  host: { style: 'display: block' },
})
export class AmsCard {
  readonly heading = input<string>('');
  readonly subheading = input<string>('');
  readonly flush = input(false);
  readonly icon = input<IconName | null>(null);
}
