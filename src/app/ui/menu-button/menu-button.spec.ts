import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { AmsMenuButton, MenuItem } from './menu-button';

@Component({
  imports: [AmsMenuButton],
  template: `<ams-menu-button label="مستند جديد" [items]="items()" />`,
})
class Host {
  readonly items = signal<readonly MenuItem[]>([
    { id: 'a', label: 'أ', detail: 'تفصيل', path: '/x', query: { tab: 'a', new: '1' } },
    { id: 'b', label: 'ب', path: '/x', query: { tab: 'b', new: '1' } },
  ]);
}

/** D4: several items → a toggle button over a labelled group of links; one item → a plain link; Escape closes. */
describe('AmsMenuButton (D4)', () => {
  it('toggles its links and closes on Escape', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const button = el.querySelector('button')!;
    const pop = el.querySelector<HTMLElement>('.ams-menu-button__pop')!;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(pop.hidden).toBe(true);
    button.click();
    fixture.detectChanges();
    expect(pop.hidden).toBe(false);
    expect([...pop.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/x?tab=a&new=1', '/x?tab=b&new=1']);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(pop.hidden).toBe(true);
  });

  it('renders a single item as a plain link', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.items.set([{ id: 'only', label: 'وحيد', path: '/y', query: null }]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('button')).toBeNull();
    expect(el.querySelector('a')?.getAttribute('data-action-id')).toBe('only');
  });
});
