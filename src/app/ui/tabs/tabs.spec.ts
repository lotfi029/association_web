import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsTabs, TabItem } from './tabs';

@Component({
  imports: [AmsTabs],
  template: `<ams-tabs label="اختبار" [tabs]="tabs" [(active)]="active" />`,
})
class Host {
  readonly tabs: readonly TabItem[] = [
    { id: 'a', label: 'أ', count: 3 },
    { id: 'b', label: 'ب' },
    { id: 'c', label: 'ج', count: 0 },
  ];
  readonly active = signal('a');
}

/** D0: ams-tabs is an ARIA tablist — roles, selection, count chips, RTL arrow keys, Home/End. */
describe('AmsTabs (D0)', () => {
  function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const tabs = () => [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const key = (i: number, k: string) => {
      tabs()[i].dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      fixture.detectChanges();
    };
    return { fixture, el, tabs, key };
  }

  it('renders a labelled tablist with one selected, focusable tab', () => {
    const { el, tabs } = render();
    expect(el.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('اختبار');
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    expect(tabs()[0].getAttribute('aria-controls')).toBeNull();
  });

  it('shows a count chip when a count is given, zero included', () => {
    const { tabs } = render();
    expect(tabs()[0].querySelector('.ams-tabs__count')?.textContent?.trim()).toBe('3');
    expect(tabs()[1].querySelector('.ams-tabs__count')).toBeNull();
    expect(tabs()[2].querySelector('.ams-tabs__count')?.textContent?.trim()).toBe('0');
  });

  it('moves with the RTL arrows and Home/End, writing the model', () => {
    const { fixture, key, tabs } = render();
    key(0, 'ArrowLeft');
    expect(fixture.componentInstance.active()).toBe('b');
    key(1, 'ArrowRight');
    expect(fixture.componentInstance.active()).toBe('a');
    key(0, 'ArrowRight');
    expect(fixture.componentInstance.active()).toBe('c');
    key(2, 'Home');
    expect(fixture.componentInstance.active()).toBe('a');
    key(0, 'End');
    expect(fixture.componentInstance.active()).toBe('c');
    expect(tabs()[2].getAttribute('aria-selected')).toBe('true');
  });

  it('keeps the first tab in the keyboard order while none is chosen', () => {
    const { fixture, tabs } = render();
    fixture.componentInstance.active.set('');
    fixture.detectChanges();
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'false', 'false']);
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
  });

  it('selects on click', () => {
    const { fixture, tabs } = render();
    tabs()[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.active()).toBe('b');
  });
});
