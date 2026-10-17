import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { datePresetRange, todayCairo } from '@util/date';
import { afterEach, describe, expect, it } from 'vitest';
import { AmsDateRange } from './date-range';
import { AmsField } from './field';

@Component({
  imports: [AmsDateRange, AmsField],
  template: `<ams-date-range [(from)]="from" [(to)]="to" [maxDate]="max()" />
    <ams-field kind="date" label="تاريخ الميلاد" startView="year" [(value)]="birth" />`,
})
class Host {
  readonly from = signal('2026-10-05');
  readonly to = signal('2026-10-12');
  readonly birth = signal('');
  readonly max = signal<string | null>(null);
}

function setup() {
  const fixture = TestBed.createComponent(Host);
  document.body.append(fixture.nativeElement);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const range = el.querySelector('ams-date-range')!;
  const open = () => {
    range.querySelector<HTMLButtonElement>('.ams-date__btn')!.click();
    fixture.detectChanges();
  };
  const click = (selector: string) => {
    el.querySelector<HTMLButtonElement>(selector)!.click();
    fixture.detectChanges();
  };
  return { fixture, el, range, host: fixture.componentInstance, open, click };
}

/** Design د: two design أ boxes, one range calendar with shortcuts. */
describe('ams-date-range', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('renders two labelled date boxes with the range text', () => {
    const { range } = setup();
    const inputs = [...range.querySelectorAll<HTMLInputElement>('input[data-date]')];
    expect(inputs.map((i) => i.value)).toEqual(['05/10/2026', '12/10/2026']);
    expect(range.querySelector(`label[for="${inputs[0].id}"]`)?.textContent).toBe('من');
    expect(range.querySelector(`label[for="${inputs[1].id}"]`)?.textContent).toBe('إلى');
  });

  it('either calendar button opens ONE named dialog showing the range', () => {
    const { range, open } = setup();
    open();
    const dialogs = range.querySelectorAll('[role="dialog"]');
    expect(dialogs.length).toBe(1);
    expect(range.querySelector(`#${dialogs[0].getAttribute('aria-labelledby')}`)?.textContent).toBe('أكتوبر 2026');
    expect(range.querySelector('[data-iso="2026-10-05"]')?.classList).toContain('ams-date__day--sel');
    expect(range.querySelector('[data-iso="2026-10-08"]')?.classList).toContain('ams-date__day--in');
    expect(range.querySelector('[data-iso="2026-10-12"]')?.classList).toContain('ams-date__day--sel');
    expect(range.querySelector('[data-iso="2026-10-13"]')?.classList).not.toContain('ams-date__day--in');
  });

  it('the first click starts a new range, the second ends it (swapped when earlier) and commits both', () => {
    const { host, el, open, click } = setup();
    open();
    click('[data-iso="2026-10-20"]');
    expect(host.from()).toBe('2026-10-05'); // nothing committed mid-pick
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
    click('[data-iso="2026-10-14"]');
    expect([host.from(), host.to()]).toEqual(['2026-10-14', '2026-10-20']);
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('a shortcut commits both ends and is shown as active next time', () => {
    const { host, el, open, click } = setup();
    open();
    click('[data-preset="last7"]');
    const r = datePresetRange('last7', todayCairo());
    expect([host.from(), host.to()]).toEqual([r.from, r.to]);
    open();
    expect(el.querySelector('[data-preset="last7"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('مسح clears both; Escape closes; a shortcut beyond maxDate is disabled', () => {
    const { fixture, host, el, open } = setup();
    host.max.set('2026-01-01');
    fixture.detectChanges();
    open();
    expect(el.querySelector<HTMLButtonElement>('[data-preset="today"]')!.disabled).toBe(true);
    [...el.querySelectorAll<HTMLButtonElement>('.ams-range__link')].find((b) => b.textContent?.trim() === 'مسح')!.click();
    fixture.detectChanges();
    expect([host.from(), host.to()]).toEqual(['', '']);
    el.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('startView="year": an empty birth date opens on the years around today − 30', () => {
    const { fixture, el } = setup();
    const birth = el.querySelectorAll<HTMLElement>('ams-field .ams-date')[0];
    birth.querySelector<HTMLButtonElement>('.ams-date__btn')!.click();
    fixture.detectChanges();
    const year = String(Number(todayCairo().slice(0, 4)) - 30);
    expect(birth.querySelector(`[data-iso="${year}"]`)).not.toBeNull();
    expect(birth.querySelector('.ams-date__day')).toBeNull();
  });
});
