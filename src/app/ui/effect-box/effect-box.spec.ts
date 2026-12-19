import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsEffectBox, EffectFigure } from './effect-box';

@Component({
  imports: [AmsEffectBox],
  template: `<ams-effect-box sentence="بعد الترحيل يخرج 2,500.00 من الخزينة." [figures]="figures" />`,
})
class Host {
  readonly figures: readonly EffectFigure[] = [
    { label: 'الرصيد بعدها', value: '39,600.00', tone: 'out' },
    { label: 'ثانٍ', value: '—' },
    { label: 'ثالث', value: '1.00' },
  ];
}

describe('ams-effect-box (FRD)', () => {
  it('shows the title, the sentence and at most two figures, left to right', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.ams-effect__title')?.textContent).toBe('ماذا بعد؟');
    expect(el.querySelector('[data-testid="effect-sentence"]')?.textContent).toContain('يخرج');
    const figs = [...el.querySelectorAll<HTMLElement>('[data-testid="effect-figure"]')];
    expect(figs.map((f) => f.textContent)).toEqual(['39,600.00', '—']);
    expect(figs.every((f) => f.getAttribute('dir') === 'ltr')).toBe(true);
    expect(figs[0].classList.contains('ams-effect__num--out')).toBe(true);
  });
});
