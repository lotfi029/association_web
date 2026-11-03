import { Component, computed, input, model, output } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';
import { type FacetCounts, type FacetGroup, type FacetSelection, facetCount, setFacet } from '@ui/facet-panel/facet.model';
import { AmsSheet } from '@ui/sheet/sheet';

/**
 * RD2 (redesign v2, A2 - the "previous" filters, v1 D10/U2), fed by the SAME selection as the desktop facet panel:
 * - `[inline]` (the rail band, 901-1199): the first `inlineCount` groups as selects in the toolbar;
 * - always (below desktop): «فلاتر (n)» → `ams-sheet` with EVERY group as a select - «الكل», each value «label (count)»,
 *   and «n قيم» (selected, disabled) when the group already holds several values from the desktop panel; the footer
 *   «عرض n نتيجة» (closes) + «مسح كل الفلاتر».
 * `(sheetOpened)` lets the host fetch the counts only then (owner revision M3, ≤ 900). Search and sort are the host's
 * (projected before the button).
 */
@Component({
  selector: 'ams-filter-bar',
  imports: [AmsButton, AmsIcon, AmsSheet],
  templateUrl: './filter-bar.html',
  styleUrl: './filter-bar.scss',
})
export class AmsFilterBar {
  readonly groups = input.required<readonly FacetGroup[]>();
  readonly selected = input<FacetSelection>({});
  readonly counts = input<FacetCounts>({});
  readonly total = input<number | null>(null);
  readonly inline = input(false);
  readonly inlineCount = input(3);
  readonly selectedChange = output<FacetSelection>();
  readonly sheetOpened = output<void>();
  readonly sheetOpen = model(false);

  protected readonly chosen = computed(() => facetCount(this.selected()));
  protected readonly inlineGroups = computed(() => this.groups().slice(0, this.inlineCount()));

  protected openSheet(): void {
    this.sheetOpen.set(true);
    this.sheetOpened.emit();
  }

  /** The select's current value: '' (الكل), the one value, or '__many' («n قيم»). */
  protected valueOf(group: string): string {
    const v = this.selected()[group] ?? [];
    return v.length === 0 ? '' : v.length === 1 ? v[0] : '__many';
  }

  protected optionLabel(group: string, value: string, label: string): string {
    const n = this.counts()[group]?.[value];
    return n === undefined ? label : `${label} (${n})`;
  }

  protected onSelect(group: string, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value === '__many') return;
    this.selectedChange.emit(setFacet(this.selected(), group, value ? [value] : []));
  }
}
