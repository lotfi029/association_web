import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsConversionPair } from './conversion-pair';

@Component({
  imports: [AmsConversionPair],
  template: `<ams-conversion-pair
    [fromName]="from()"
    [toQty]="toQty()"
    toName="كيلو"
    [reverse]="reverse()"
  />`,
})
class Host {
  readonly from = signal('شوال - 50');
  readonly toQty = signal(50);
  readonly reverse = signal(true);
}

function setup(change?: (h: Host) => void) {
  const fixture = TestBed.createComponent(Host);
  change?.(fixture.componentInstance);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const text = (id: string) =>
    el.querySelector(`[data-testid="${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  return { el, text };
}

describe('ams-conversion-pair', () => {
  it('reads «كل 1 من يساوي n إلى», each unit in its own isolated pill', () => {
    const { el, text } = setup((h) => h.from.set('KG 5'));
    expect(el.querySelectorAll('bdi.cp__unit').length).toBe(2);
    expect(text('conversion-from')).toBe('1 KG 5');
    expect(text('conversion-to')).toBe('50 كيلو');
    expect(el.querySelector('.cp__main')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'كل 1 KG 5 يساوي 50 كيلو',
    );
  });

  it('shows the reverse line', () => {
    const { text } = setup();
    expect(text('conversion-reverse')).toBe('والعكس: 1 كيلو = 0.02 شوال - 50');
  });

  it('drops the reverse when not asked or when it cannot be computed', () => {
    expect(setup((h) => h.reverse.set(false)).text('conversion-reverse')).toBeNull();
    expect(setup((h) => h.toQty.set(0)).text('conversion-reverse')).toBeNull();
  });
});
