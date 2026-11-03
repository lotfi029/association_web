import { Component, computed, input, output } from '@angular/core';
import { AmsIcon } from '@ui/icon/icon';
import { type FacetCounts, type FacetGroup, type FacetSelection, facetCount, toggleFacet } from './facet.model';

/**
 * RD2 (redesign v2, A2 / option F3, plan §4.1): the DESKTOP facet panel (≥ 1200px - the host renders it only there).
 * A sticky 252px card: «الفلاتر» + the number chosen + «مسح الكل»; one collapsible group per filter (a `<details>`
 * whose `<summary>` is its button); a checkbox per value with its count (read as «n نتيجة»); a value with 0 results is
 * dimmed but still selectable. Instant apply: every tick emits the new selection.
 */
@Component({
  selector: 'ams-facet-panel',
  imports: [AmsIcon],
  template: `
    <section class="ams-facets" aria-label="الفلاتر" data-testid="facet-panel">
      <header class="ams-facets__head">
        <ams-icon name="sliders" [size]="16" />
        <h2>الفلاتر</h2>
        @if (chosen() > 0) {
          <span class="ams-facets__badge" dir="ltr">{{ chosen() }}</span>
          <button type="button" class="ams-facets__clear" (click)="selectedChange.emit({})" data-testid="facet-clear">مسح الكل</button>
        }
      </header>
      @for (g of groups(); track g.key) {
        <details class="ams-facets__group" [open]="!g.collapsed || (selected()[g.key]?.length ?? 0) > 0" [attr.data-facet-group]="g.key">
          <summary>
            <span class="ams-facets__glabel">{{ g.label }}</span>
            @if (selected()[g.key]?.length; as n) {
              <span class="ams-facets__gbadge" dir="ltr">{{ n }}</span>
            }
            <ams-icon class="ams-facets__chev" name="chevronD" [size]="14" />
          </summary>
          <ul>
            @for (o of g.options; track o.value) {
              @let n = countOf(g.key, o.value);
              <li [class.is-zero]="n === 0">
                <label>
                  <input
                    type="checkbox"
                    [checked]="isOn(g.key, o.value)"
                    (change)="selectedChange.emit(toggle(g.key, o.value))"
                    [attr.data-facet-value]="o.value"
                  />
                  <span class="ams-facets__olabel">{{ o.label }}</span>
                  @if (n !== null) {
                    <span class="ams-facets__count" dir="ltr" [attr.aria-label]="n + ' نتيجة'">{{ n }}</span>
                  }
                </label>
              </li>
            }
          </ul>
        </details>
      }
    </section>
  `,
  styleUrl: './facet-panel.scss',
})
export class AmsFacetPanel {
  readonly groups = input.required<readonly FacetGroup[]>();
  readonly selected = input<FacetSelection>({});
  readonly counts = input<FacetCounts>({});
  readonly selectedChange = output<FacetSelection>();

  protected readonly chosen = computed(() => facetCount(this.selected()));

  protected isOn(group: string, value: string): boolean {
    return (this.selected()[group] ?? []).includes(value);
  }

  /** null while counts are loading (no number shown). */
  protected countOf(group: string, value: string): number | null {
    const g = this.counts()[group];
    return g ? (g[value] ?? 0) : null;
  }

  protected toggle(group: string, value: string): FacetSelection {
    return toggleFacet(this.selected(), group, value);
  }
}
