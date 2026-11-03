import { Component, computed, input, output } from '@angular/core';
import { AmsIcon } from '@ui/icon/icon';
import { type FacetGroup, type FacetSelection, toggleFacet } from './facet.model';

/** RD2 (A2): the applied filters as removable chips («الحالة: نشط ✕») + «مسح الكل» - shown on every width. */
@Component({
  selector: 'ams-facet-chips',
  imports: [AmsIcon],
  template: `
    @if (chips().length) {
      <div class="ams-chips" data-testid="facet-chips">
        @for (c of chips(); track c.group + ':' + c.value) {
          <span class="ams-chip">
            <span class="ams-chip__group">{{ c.groupLabel }}:</span>
            <b>{{ c.label }}</b>
            <button type="button" [attr.aria-label]="'إزالة ' + c.label" (click)="selectedChange.emit(remove(c.group, c.value))">
              <ams-icon name="x" [size]="12" />
            </button>
          </span>
        }
        <button type="button" class="ams-chips__clear" (click)="selectedChange.emit({})">مسح الكل</button>
      </div>
    }
  `,
  styles: `
    .ams-chips { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
    .ams-chip {
      display: inline-flex; align-items: center; gap: 4px; padding: 3px 4px 3px 10px; border-radius: var(--r-pill);
      background: var(--accent-bg); border: 1px solid var(--accent-bd); color: var(--accent-fg); font-size: var(--fs-sm);
    }
    .ams-chip__group { color: var(--text-2); }
    .ams-chip button {
      display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: 0;
      border-radius: 50%; background: transparent; color: inherit; cursor: pointer;
    }
    .ams-chip button:hover { background: var(--surface); }
    .ams-chips__clear { border: 0; background: none; color: var(--accent); font: inherit; font-size: var(--fs-sm); font-weight: 600; cursor: pointer; }
  `,
})
export class AmsFacetChips {
  readonly groups = input.required<readonly FacetGroup[]>();
  readonly selected = input<FacetSelection>({});
  readonly selectedChange = output<FacetSelection>();

  protected readonly chips = computed(() => {
    const out: { group: string; groupLabel: string; value: string; label: string }[] = [];
    for (const g of this.groups()) {
      for (const v of this.selected()[g.key] ?? []) {
        out.push({ group: g.key, groupLabel: g.label, value: v, label: g.options.find((o) => o.value === v)?.label ?? '—' });
      }
    }
    return out;
  });

  protected remove(group: string, value: string): FacetSelection {
    return toggleFacet(this.selected(), group, value);
  }
}
