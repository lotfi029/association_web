import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsPinButton } from './pin-button';

@Component({
  imports: [AmsPinButton],
  template: `<ams-pin-button name="دفتر الحركة" [on]="on()" (toggled)="on.set(!on())" />`,
})
class Host {
  readonly on = signal(false);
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
});
