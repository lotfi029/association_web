import { Component, input } from '@angular/core';

/** How many rows of a list are ticked, and what can be done with them: over the rows of `ams-table`, and of a list whose rows are the page's own
 * markup (`.ams-rows`, `.ams-row-cards`). It stays in sight while the rows scroll. */
@Component({
  selector: 'ams-selection-bar',
  template: `
    <span>{{ count() }} محدد</span>
    <div class="ams-table-shell__selbar-actions"><ng-content /></div>
  `,
  styleUrl: './selection-bar.scss',
  host: { class: 'ams-table-shell__selbar' },
})
export class AmsSelectionBar {
  readonly count = input.required<number>();
}
