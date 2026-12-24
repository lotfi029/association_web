import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsPinButton } from './pin-button';

@Component({
  imports: [AmsPinButton],
  template: `<ams-pin-button name="دفتر الحركة" [on]="on()" [disabled]="full()" [note]="full() ? 'الحد 5 صفحات' : ''" [inMenu]="inMenu()" (toggled)="on.set(!on())" />`,
})
class Host {
  readonly on = signal(false);
  readonly full = signal(false);
  readonly inMenu = signal(false);
}

describe('ams-pin-button', () => {
  it('names what it pins, says whether it is pinned, and asks for the other state when pressed', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    const state = () => [button.getAttribute('aria-label'), button.title, button.getAttribute('aria-pressed')];
    expect(state()).toEqual(['تثبيت دفتر الحركة', 'تثبيت دفتر الحركة', 'false']);
    button.click();
    fixture.detectChanges();
    expect(state()).toEqual(['إلغاء تثبيت دفتر الحركة', 'إلغاء تثبيت دفتر الحركة', 'true']);
    button.click();
    fixture.detectChanges();
    expect(state()[2]).toBe('false');
  });

  it('that cannot pin more says why in its name, and does nothing when pressed', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.full.set(true);
    fixture.detectChanges();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('تثبيت دفتر الحركة (الحد 5 صفحات)');
    expect(button.disabled).toBe(true);
    button.click();
    expect(fixture.componentInstance.on()).toBe(false);
  });

  it('inside a menu is an item of the menu that is checked or not', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.inMenu.set(true);
    fixture.detectChanges();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    const state = () => ['role', 'aria-checked', 'aria-pressed'].map((name) => button.getAttribute(name));
    expect(state()).toEqual(['menuitemcheckbox', 'false', null]);
    button.click();
    fixture.detectChanges();
    expect(state()).toEqual(['menuitemcheckbox', 'true', null]);
  });
});
