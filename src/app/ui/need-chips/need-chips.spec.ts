import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { AmsNeedChips, type NeedChipItem } from './need-chips';

@Component({
  imports: [AmsNeedChips],
  template: `<ams-need-chips [needs]="needs()" label="لاحتياجات" />`,
})
class Host {
  readonly needs = signal<readonly NeedChipItem[]>([]);
}

function render(needs: readonly NeedChipItem[]): HTMLElement {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.needs.set(needs);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const ID = '01a29997-bffa-7e5e-8767-1c3f07587d58';

/** NWF N5: the need chips of the stock issue, lending, purchase order and expense windows. */
describe('AmsNeedChips', () => {
  it('renders nothing without needs', () => {
    expect(render([]).querySelector('.ams-needchip')).toBeNull();
  });

  it('one readable need: «احتياج NED-…» linking to its page', () => {
    const a = render([{ id: ID, number: 'NED-2026-000001', hidden: false }]).querySelector('a[data-testid="need-chip"]')!;
    expect(a.textContent?.replace(/\s+/g, ' ').trim()).toBe('احتياج NED-2026-000001');
    expect(a.getAttribute('href')).toBe(`/beneficiaries/needs/${ID}`);
  });

  it('one hidden need: «احتياج محجوب», never a link, never a number', () => {
    const el = render([{ id: null, number: null, hidden: true }]);
    expect(el.querySelector('[data-testid="need-chip-hidden"]')?.textContent).toBe('احتياج محجوب');
    expect(el.querySelector('a')).toBeNull();
  });

  it('several: «<label>: n», and the popover lists each (hidden ones unnamed)', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.needs.set([
      { id: ID, number: 'NED-2026-000001', hidden: false },
      { id: null, number: null, hidden: true },
    ]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="need-chip-count"]')!;
    expect(btn.textContent?.replace(/\s+/g, ' ').trim()).toBe('لاحتياجات: 2');
    expect(el.querySelector('[data-testid="need-chip-list"]')).toBeNull();
    btn.click();
    fixture.detectChanges();
    const items = [...el.querySelectorAll('[data-testid="need-chip-list"] li')].map((li) => li.textContent?.trim());
    expect(items).toEqual(['NED-2026-000001', 'احتياج محجوب']);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
  });
});
