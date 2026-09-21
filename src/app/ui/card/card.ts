import { Component, input } from '@angular/core';

/**
 * Ported from the prototype's .card/.card-head/.card-body. Border, never a shadow — cards are
 * structural, not floating (G2's rule).
 */
@Component({
  selector: 'ams-card',
  template: `
    <section class="ams-card">
      @if (heading() || subheading()) {
        <div class="ams-card__head">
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
}
