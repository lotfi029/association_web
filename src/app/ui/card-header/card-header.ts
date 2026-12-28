import { Component, input } from '@angular/core';

/** J (§2 «Section headers», W2): every card section's header bar - the title on the right (14 / 800 navy), its link,
 * button or legend on the left (the default slot), a divider below. */
@Component({
  selector: 'ams-card-header',
  template: `
    <div class="ams-ch">
      <h2 class="ams-ch__t">{{ heading() }}</h2>
      @if (count() !== null) {
        <span class="j-count">{{ count() }}</span>
      }
      <span class="ams-ch__end"><ng-content /></span>
    </div>
  `,
  styles: `
    .ams-ch { display: flex; align-items: center; gap: 8px; padding: 9px 14px; border-bottom: 1px solid var(--border-card); min-height: 40px; box-sizing: border-box; }
    .ams-ch__t { margin: 0; font-size: 14px; font-weight: 700; color: var(--heading); line-height: 1.3; }
    .ams-ch__end { margin-inline-start: auto; display: inline-flex; align-items: center; gap: 8px; font-size: var(--fs-label); font-weight: 700; }
  `,
})
export class AmsCardHeader {
  readonly heading = input.required<string>();
  readonly count = input<number | null>(null);
}
