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

  it('FC W4: a command item (no path) is a button that emits `selected` and closes the menu', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AmsMenuButton);
    fixture.componentRef.setInput('label', 'تصدير');
    fixture.componentRef.setInput('items', [
      { id: 'pdf', label: 'ملف', path: null, query: null },
      { id: 'docx', label: 'وورد', path: null, query: null },
    ]);
    const chosen: string[] = [];
    fixture.componentInstance.selected.subscribe((id) => chosen.push(id));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLButtonElement>('.ams-menu-button__btn')!.click();
    fixture.detectChanges();
    const items = el.querySelectorAll<HTMLButtonElement>('.ams-menu-button__pop button');
    expect(items.length).toBe(2);
    items[1].click();
    fixture.detectChanges();
    expect(chosen).toEqual(['docx']);
    expect(el.querySelector<HTMLElement>('.ams-menu-button__pop')!.hidden).toBe(true);
  });

  it('FC W4: a single command item still opens the menu (never a link)', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AmsMenuButton);
    fixture.componentRef.setInput('items', [{ id: 'blank', label: 'فارغة', path: null, query: null }]);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('a')).toBeNull();
  });

  it('a command that cannot be given now stays in the menu, disabled', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AmsMenuButton);
    fixture.componentRef.setInput('items', [{ id: 'csv', label: 'تصدير CSV', path: null, query: null, disabled: true }]);
    const chosen: string[] = [];
    fixture.componentInstance.selected.subscribe((id) => chosen.push(id));
    fixture.detectChanges();
    const item = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-action-id="csv"]')!;
    item.click();
    expect([item.disabled, chosen]).toEqual([true, []]);
  });
});
