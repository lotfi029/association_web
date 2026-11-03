import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsFilterBar } from '@ui/filter-bar/filter-bar';
import { AmsFacetChips } from './facet-chips';
import { AmsFacetPanel } from './facet-panel';
import { type FacetGroup, type FacetSelection, facetCount, setFacet, toggleFacet } from './facet.model';

const GROUPS: readonly FacetGroup[] = [
  { key: 'status', label: 'الحالة', options: [{ value: 'Active', label: 'نشط' }, { value: 'Waiting', label: 'قائمة انتظار' }, { value: 'Inactive', label: 'غير نشط' }] },
  { key: 'priority', label: 'الأولوية', options: [{ value: 'p1', label: 'عالية' }, { value: 'p2', label: 'متوسطة' }] },
];

@Component({
  imports: [AmsFacetPanel, AmsFacetChips, AmsFilterBar],
  template: `<ams-facet-panel [groups]="groups" [selected]="sel()" [counts]="counts" (selectedChange)="sel.set($event)" />
    <ams-facet-chips [groups]="groups" [selected]="sel()" (selectedChange)="sel.set($event)" />
    <ams-filter-bar [groups]="groups" [selected]="sel()" [counts]="counts" [total]="12" [inline]="true" (selectedChange)="sel.set($event)" />`,
})
class Host {
  readonly groups = GROUPS;
  readonly sel = signal<FacetSelection>({});
  readonly counts = { status: { Active: 10, Waiting: 2, Inactive: 0 }, priority: { p1: 4, p2: 8 } };
}

describe('facet model (RD2 A2)', () => {
  it('toggles, sets and counts', () => {
    let s: FacetSelection = {};
    s = toggleFacet(s, 'status', 'Active');
    s = toggleFacet(s, 'status', 'Waiting');
    expect(s).toEqual({ status: ['Active', 'Waiting'] });
    expect(facetCount(s)).toBe(2);
    s = toggleFacet(s, 'status', 'Active');
    expect(s).toEqual({ status: ['Waiting'] });
    expect(setFacet(s, 'status', [])).toEqual({});
  });
});

describe('ams-facet-panel / chips / filter bar (RD2 A2)', () => {
  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, host: fixture.componentInstance };
  }

  it('renders the counts (read as «n نتيجة») and dims a 0-count value, still selectable', () => {
    const { el } = setup();
    const counts = [...el.querySelectorAll('[data-facet-group="status"] .ams-facets__count')].map((c) => c.textContent?.trim());
    expect(counts).toEqual(['10', '2', '0']);
    expect(el.querySelector('[data-facet-group="status"] .ams-facets__count')?.getAttribute('aria-label')).toBe('10 نتيجة');
    const zero = el.querySelectorAll('[data-facet-group="status"] li')[2];
    expect(zero.classList.contains('is-zero')).toBe(true);
    expect((zero.querySelector('input') as HTMLInputElement).disabled).toBe(false);
  });

  it('multi-select: two ticks in one group, the chips show both and ✕ removes one', () => {
    const { el, fixture, host } = setup();
    (el.querySelector('[data-facet-value="Active"]') as HTMLInputElement).click();
    fixture.detectChanges();
    (el.querySelector('[data-facet-value="Waiting"]') as HTMLInputElement).click();
    fixture.detectChanges();
    expect(host.sel()).toEqual({ status: ['Active', 'Waiting'] });
    expect(el.querySelectorAll('[data-testid="facet-chips"] .ams-chip').length).toBe(2);
    (el.querySelector('[data-testid="facet-chips"] .ams-chip button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.sel()).toEqual({ status: ['Waiting'] });
  });

  it('the bar shows «n قيم» for a group holding several desktop values, and counts in its options', () => {
    const { el, fixture, host } = setup();
    host.sel.set({ status: ['Active', 'Waiting'] });
    fixture.detectChanges();
    const select = el.querySelector('[data-testid="filter-bar"] select[data-filter-group="status"]') as HTMLSelectElement;
    const many = [...select.options].find((o) => o.value === '__many')!;
    expect(many.selected).toBe(true);
    expect(many.disabled).toBe(true);
    expect(many.textContent).toContain('2 قيم');
    expect([...select.options].find((o) => o.value === 'Waiting')?.textContent).toContain('(2)');
  });

  it('«مسح الكل» clears the selection', () => {
    const { el, fixture, host } = setup();
    host.sel.set({ priority: ['p1'] });
    fixture.detectChanges();
    (el.querySelector('[data-testid="facet-clear"]') as HTMLButtonElement).click();
    expect(host.sel()).toEqual({});
  });
});
