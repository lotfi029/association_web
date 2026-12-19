import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsMenuButton } from '@ui/menu-button/menu-button';

@Component({
  imports: [AmsDrawer, AmsMenuButton],
  template: `
    <ams-drawer sizeKey="spec-outer" [open]="drawerOpen()" title="الدرج" (closed)="drawerOpen.set(false)">
      <ams-menu-button label="جديد" [items]="items" />
      <ams-drawer sizeKey="spec-inner" [open]="innerOpen()" title="داخلي" (closed)="innerOpen.set(false)"><p>داخلي</p></ams-drawer>
    </ams-drawer>
  `,
})
class Host {
  readonly drawerOpen = signal(true);
  readonly innerOpen = signal(false);
  readonly items = [
    { id: 'a', label: 'أ', path: '/a', query: null },
    { id: 'b', label: 'ب', path: '/b', query: null },
  ];
}

const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

/** CR-WEB WEB-7 (C-3): one Escape closes exactly the topmost overlay. */
describe('OverlayStack (WEB-7)', () => {
  function setUp() {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture;
  }

  it('drawer + open menu: the first Escape closes the menu, the second the drawer', async () => {
    const fixture = setUp();
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLButtonElement>('.ams-menu-button__btn')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(el.querySelector('.ams-menu-button__pop')!.hasAttribute('hidden')).toBe(false);

    escape();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(el.querySelector('.ams-menu-button__pop')!.hasAttribute('hidden')).toBe(true);
    expect(fixture.componentInstance.drawerOpen()).toBe(true);

    escape();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.drawerOpen()).toBe(false);
  });

  it('a drawer opened inside a drawer closes alone', async () => {
    const fixture = setUp();
    fixture.componentInstance.innerOpen.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    escape();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.innerOpen()).toBe(false);
    expect(fixture.componentInstance.drawerOpen()).toBe(true);
  });

  it('the overlay drawer is a named modal dialog', () => {
    const fixture = setUp();
    const dialog = (fixture.nativeElement as HTMLElement).querySelector('.ams-drawer[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = document.getElementById(dialog.getAttribute('aria-labelledby')!);
    expect(title?.textContent?.trim()).toBe('الدرج');
  });
});
