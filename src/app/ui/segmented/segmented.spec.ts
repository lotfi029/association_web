import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { AmsSegmented, SegmentOption } from './segmented';

const OPTIONS: SegmentOption[] = [
  { value: 'all', label: 'الكل' },
  { value: 'late', label: 'متأخر' },
  { value: 'paid', label: 'مدفوع' },
];

@Component({
  imports: [AmsSegmented],
  template: `<ams-segmented label="الحالة" [options]="options" [(value)]="value" />`,
})
class Host {
  readonly options = OPTIONS;
  readonly value = signal('late');
}

function setup() {
  const fixture = TestBed.createComponent(Host);
  document.body.append(fixture.nativeElement);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const radios = () => [...el.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const key = (i: number, k: string) => {
    radios()[i].dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    fixture.detectChanges();
  };
  return { fixture, el, host: fixture.componentInstance, radios, key };
}

/** RVF-LOW (W9): a radiogroup is one tab stop; the arrows (RTL) move and select, with Home / End. */
describe('ams-segmented roving radios (RVF-LOW W9)', () => {
  afterEach(() => document.body.replaceChildren());

  it('gives the tab stop to the checked radio only', () => {
    const { radios } = setup();
    expect(radios().map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
  });

  it('moves and selects with the RTL arrows, wrapping, and with Home / End', () => {
    const { host, radios, key } = setup();
    key(1, 'ArrowLeft'); // RTL: left is the next one
    expect(host.value()).toBe('paid');
    expect(document.activeElement).toBe(radios()[2]);
    key(2, 'ArrowLeft'); // wraps
    expect(host.value()).toBe('all');
    key(0, 'ArrowRight'); // RTL: right is the previous one, wrapping
    expect(host.value()).toBe('paid');
    key(2, 'Home');
    expect(host.value()).toBe('all');
    key(0, 'End');
    expect(host.value()).toBe('paid');
  });

  it('keeps one tab stop following the selection', async () => {
    const { fixture, host, radios } = setup();
    host.value.set('all');
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r)); // the MutationObserver runs as a microtask
    expect(radios().map((r) => r.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
  });
});
