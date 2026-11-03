import { Component, effect, input, model, untracked } from '@angular/core';
import { readJson, writeJson } from '@util/safe-storage';

/**
 * RD2 (A2, plan §4.1): the list + facet panel grid. Desktop: `minmax(0,1fr) 252px`, the results FIRST in the DOM so the
 * panel lands on the LEFT (the inline end, RTL). `[hidden]` hides the panel («إخفاء الفلاتر»), remembered per user in
 * `ams.facets.hidden.<storageKey>` (no key → not remembered, owner revision). Below desktop (`[desktop]` false - the host
 * decides with `util/media` `DESKTOP_QUERY`) the panel slot is not rendered at all and the grid is one column.
 */
@Component({
  selector: 'ams-facet-layout',
  template: `
    <div class="ams-facet-layout" [class.ams-facet-layout--two]="desktop() && !hidden()">
      <div class="ams-facet-layout__results"><ng-content /></div>
      @if (desktop() && !hidden()) {
        <aside class="ams-facet-layout__panel"><ng-content select="[amsFacetPanel]" /></aside>
      }
    </div>
  `,
  styles: `
    .ams-facet-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s4); align-items: start; }
    .ams-facet-layout--two { grid-template-columns: minmax(0, 1fr) 252px; }
    .ams-facet-layout__results { min-width: 0; }
  `,
})
export class AmsFacetLayout {
  readonly desktop = input(false);
  readonly hidden = model(false);
  /** The signed-in employee's id; null = don't read or write the stored preference. */
  readonly storageKey = input<string | null>(null);

  constructor() {
    effect(() => {
      const key = this.storageKey();
      if (!key) return;
      untracked(() => this.hidden.set(readJson<boolean>(`ams.facets.hidden.${key}`, false)));
    });
    effect(() => {
      const value = this.hidden();
      const key = untracked(() => this.storageKey());
      if (key) writeJson(`ams.facets.hidden.${key}`, value);
    });
  }
}
