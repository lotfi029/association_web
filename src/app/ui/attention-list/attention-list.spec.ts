import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { AmsAttentionList, AttentionItem } from './attention-list';

@Component({
  imports: [AmsAttentionList],
  template: `<ams-attention-list [items]="items" />`,
})
class Host {
  readonly items: readonly AttentionItem[] = [
    { id: 'a', icon: 'file', title: 'مسودة صرف', meta: 'الخزينة', figure: '−2,500.00', figureTone: 'out', actions: [{ id: 'post', label: 'ترحيل', variant: 'primary' }] },
    { id: 'b', icon: 'file', title: 'بلا مبلغ', meta: 'x', link: '/finance' },
  ];
}

describe('ams-attention-list figure (FRD)', () => {
  it('shows the optional figure left to right; a row without one has none', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const figs = el.querySelectorAll<HTMLElement>('[data-testid="attention-figure"]');
    expect(figs.length).toBe(1);
    expect(figs[0].textContent).toBe('−2,500.00');
    expect(figs[0].getAttribute('dir')).toBe('ltr');
    expect(figs[0].classList.contains('ams-attention__figure--out')).toBe(true);
  });
});
