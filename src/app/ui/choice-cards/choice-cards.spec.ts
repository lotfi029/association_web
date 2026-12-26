import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsChoiceCards } from './choice-cards';

@Component({ imports: [AmsChoiceCards], template: `<ams-choice-cards label="الحالة" [options]="options" [(value)]="value" [disabled]="disabled()" />` })
class Host {
  readonly options = [
    { value: 'a', label: 'موقوف', description: 'يمكن إعادته.' },
    { value: 'b', label: 'منتهي' },
  ];
  readonly value = signal('');
  readonly disabled = signal(false);
}

describe('AmsChoiceCards', () => {
  it('is a named group of radio buttons, each with its meaning; pressing a card chooses it', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('الحالة');
    const radios = [...el.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => r.checked)).toEqual([false, false]);
    expect(new Set(radios.map((r) => r.name)).size).toBe(1);
    expect(el.querySelector('#' + radios[0].getAttribute('aria-describedby'))?.textContent).toBe('يمكن إعادته.');
    expect(radios[1].hasAttribute('aria-describedby')).toBe(false);
    el.querySelectorAll<HTMLElement>('label')[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('b');
    expect(el.querySelector('.is-on')?.textContent).toContain('منتهي');
  });

  it('can be disabled', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.disabled.set(true);
    fixture.detectChanges();
    expect([...fixture.nativeElement.querySelectorAll('input')].every((i: HTMLInputElement) => i.disabled)).toBe(true);
  });
});
