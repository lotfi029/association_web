import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsStatCard } from './stat-card';

@Component({
  imports: [AmsStatCard],
  template: `
    <ams-stat-card id="plain" label="المخازن" [value]="null" />
    <ams-stat-card id="pick" label="موقوفون" [value]="3" caption="بلا دخول" [pressed]="on()" (picked)="on.set(!on())" />
  `,
})
class Host {
  readonly on = signal(false);
}

describe('ams-stat-card', () => {
  it('is a plain tile without `pressed`, and «—» for a figure that is not known', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const plain: HTMLElement = fixture.nativeElement.querySelector('#plain');
    expect(plain.querySelector('button')).toBeNull();
    expect(plain.querySelector('b')?.textContent).toBe('—');
  });

  it('is a button that says whether it is on', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('#pick button');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    button.click();
    fixture.detectChanges();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.querySelector('div')).toBeNull();
  });
});
