import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsTrend } from './trend';

describe('AmsTrend', () => {
  it('reads a rise in cost as bad, and shows nothing without a comparison', () => {
    const fixture = TestBed.createComponent(AmsTrend);
    const el: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('change', 12.4);
    fixture.detectChanges();
    expect(el.querySelector('.ams-trend--good')).not.toBeNull();
    fixture.componentRef.setInput('goodWhen', 'down');
    fixture.detectChanges();
    expect(el.querySelector('.ams-trend--bad')).not.toBeNull();
    fixture.componentRef.setInput('change', null);
    fixture.detectChanges();
    expect(el.querySelector('.ams-trend')).toBeNull();
  });
});
