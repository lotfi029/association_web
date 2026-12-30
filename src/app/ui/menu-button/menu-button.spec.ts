import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
  afterEach(() => vi.unstubAllGlobals());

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

  /** association_docs#232: «المزيد» opened over the top of the window on a loan's page, and past the side of a phone. */
  it.each([
    ['under a button at the top of the page', { left: 40, top: 56 }, { left: 40, top: 100 }],
    ['over a button at the foot of a window', { left: 40, top: 700 }, { left: 40, top: 594 }],
    ['from the right edge of a button that has the room for it', { left: 600, top: 56 }, { left: 420, top: 100 }],
    ['inside a phone, whose button has room at neither side', { left: 150, top: 56, screen: 390 }, { left: 8, top: 100 }],
  ])('opens inside the window: %s', async (_, at: { left: number; top: number; screen?: number }, wanted) => {
    vi.stubGlobal('innerWidth', at.screen ?? 1366);
    vi.stubGlobal('innerHeight', 768);
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const button = el.querySelector<HTMLElement>('.ams-menu-button__btn')!;
    const pop = el.querySelector<HTMLElement>('.ams-menu-button__pop')!;
    button.getBoundingClientRect = () => new DOMRect(at.left, at.top, 100, 38);
    Object.defineProperty(pop, 'offsetHeight', { value: 100 });
    // As the browser puts what is `fixed`: where its styles say.
    pop.getBoundingClientRect = () => new DOMRect(parseFloat(pop.style.left), parseFloat(pop.style.top), 280, 100);
    button.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect({ left: parseFloat(pop.style.left), top: parseFloat(pop.style.top) }).toEqual(wanted);
  });

  it('names a group of commands once, over its first one; a press on the name is no press on what the menu stands in', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AmsMenuButton);
    const command = { path: null, query: null };
    fixture.componentRef.setInput('items', [{ id: 'a', label: 'أ', group: 'النتيجة', ...command }, { id: 'b', label: 'ب', group: 'النتيجة', ...command }, { id: 'c', label: 'ج', ...command }]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    let outside = 0;
    el.parentElement!.addEventListener('click', () => outside++);
    expect([...el.querySelector('.ams-menu-button__pop')!.children].map((e) => e.textContent!.trim())).toEqual(['النتيجة', 'أ', 'ب', 'ج']);
    el.querySelector<HTMLElement>('.ams-menu-button__group')!.click();
    expect(outside).toBe(0);
    el.querySelector<HTMLElement>('[data-action-id="a"]')!.click();
    expect(outside).toBe(1);
  });

  it('Escape in the open menu gives the focus back to its button', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const button = el.querySelector('button')!;
    button.click();
    fixture.detectChanges();
    el.querySelector<HTMLElement>('.ams-menu-button__item')!.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(button);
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
