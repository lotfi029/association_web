import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { AmsField } from './field';

@Component({
  imports: [AmsField],
  template: `<ams-field kind="date" label="التاريخ" [(value)]="value" [minDate]="min()" [maxDate]="max()" (textCleared)="emptied = emptied + 1" />
    <ams-field kind="month" label="الشهر" [(value)]="month" />`,
})
class Host {
  readonly value = signal('');
  readonly month = signal('');
  readonly min = signal<string | null>(null);
  readonly max = signal<string | null>(null);
  emptied = 0;
}

function setup() {
  const fixture = TestBed.createComponent(Host);
  document.body.append(fixture.nativeElement);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const [date, month] = [...el.querySelectorAll<HTMLInputElement>('input[data-date]')];
  const type = (input: HTMLInputElement, text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  return { fixture, el, host: fixture.componentInstance, date, month, type };
}

/** BS-W0: the date field — no native date input; a dd/mm/yyyy mask, ISO out, bounds, the calendar dialog. */
describe('ams-field kind="date" (BS-W0)', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('renders a text input in dir="ltr", never type="date", labelled by its label', () => {
    const { el, date } = setup();
    expect(el.querySelector('input[type="date"]')).toBeNull();
    expect(date.type).toBe('text');
    expect(date.getAttribute('dir')).toBe('ltr');
    expect(el.querySelector(`label[for="${date.id}"]`)?.textContent).toBe('التاريخ');
  });

  it('masks typing and emits ISO only for a complete real date', () => {
    const { host, date, type } = setup();
    type(date, '1710');
    expect(date.value).toBe('17/10');
    expect(host.value()).toBe('');
    type(date, '17102026');
    expect(date.value).toBe('17/10/2026');
    expect(host.value()).toBe('2026-10-17');
    type(date, '31022026');
    expect(host.value()).toBe('');
  });

  it('says when the user removes the last of the text, and only then', () => {
    const { fixture, host, date, type } = setup();
    type(date, 'x');
    expect(host.emptied).toBe(0); // it was empty already
    type(date, '17102026');
    type(date, '1710202');
    host.value.set('2026-10-17');
    fixture.detectChanges();
    host.value.set('');
    fixture.detectChanges();
    date.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(host.emptied).toBe(0);
    type(date, '1');
    type(date, '');
    expect(host.emptied).toBe(1);
  });

  it('accepts a whole ISO value (a paste or a programmatic fill) and shows it as dd/mm/yyyy', () => {
    const { host, date, type } = setup();
    type(date, '2026-03-05');
    expect(date.value).toBe('05/03/2026');
    expect(host.value()).toBe('2026-03-05');
  });

  it('shows a model value set from outside', () => {
    const { fixture, host, date } = setup();
    host.value.set('2026-12-01');
    fixture.detectChanges();
    expect(date.value).toBe('01/12/2026');
  });

  it('refuses a typed date outside maxDate', () => {
    const { fixture, el, host, date, type } = setup();
    host.max.set('2026-10-17');
    fixture.detectChanges();
    type(date, '18102026');
    expect(host.value()).toBe('');
    expect(el.querySelector('.ams-fgroup__error')?.textContent).toContain('17/10/2026');
    type(date, '17102026');
    expect(host.value()).toBe('2026-10-17');
  });

  it('opens a named calendar dialog; a day click picks it; days beyond maxDate are disabled', () => {
    const { fixture, el, host } = setup();
    host.value.set('2026-10-10');
    host.max.set('2026-10-17');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.ams-date__btn')!.click();
    fixture.detectChanges();
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(el.querySelector(`#${dialog.getAttribute('aria-labelledby')}`)?.textContent).toBe('أكتوبر 2026');
    expect(dialog.querySelector<HTMLButtonElement>('[data-iso="2026-10-18"]')!.disabled).toBe(true);
    dialog.querySelector<HTMLButtonElement>('[data-iso="2026-10-12"]')!.click();
    fixture.detectChanges();
    expect(host.value()).toBe('2026-10-12');
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('starts the week on Saturday and closes on Escape', () => {
    const { fixture, el, host } = setup();
    host.value.set('2026-10-10');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.ams-date__btn')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.ams-date__wd')?.getAttribute('aria-label')).toBe('السبت');
    el.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('kind="month" emits YYYY-MM; it shows mm/yyyy while edited and the Arabic month name otherwise', () => {
    const { fixture, host, month, type } = setup();
    month.dispatchEvent(new Event('focus'));
    type(month, '102026');
    expect(month.value).toBe('10/2026');
    expect(host.month()).toBe('2026-10');
    month.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(month.value).toBe('أكتوبر 2026');
    month.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(month.value).toBe('10/2026');
  });

  it('the box is the global .ams-field with the calendar button inside it', () => {
    const { date } = setup();
    expect(date.classList).toContain('ams-field');
    expect(date.closest('.ams-date')?.querySelector('.ams-date__btn')).not.toBeNull();
  });

  it('the title climbs day → month → year; a year then a month lead back to its days', () => {
    const { fixture, el, host } = setup();
    host.value.set('2026-10-10');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.ams-date__btn')!.click();
    fixture.detectChanges();
    const title = () => el.querySelector<HTMLButtonElement>('.ams-date__title')!;
    title().click();
    fixture.detectChanges();
    expect(title().textContent).toBe('2026');
    expect(el.querySelector('[data-iso="2026-03"]')?.textContent?.trim()).toBe('مارس');
    title().click();
    fixture.detectChanges();
    expect(title().disabled).toBe(true);
    el.querySelector<HTMLButtonElement>('[data-iso="2019"]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-iso="2019-03"]')!.click();
    fixture.detectChanges();
    expect(title().textContent).toBe('مارس 2019');
    el.querySelector<HTMLButtonElement>('[data-iso="2019-03-15"]')!.click();
    fixture.detectChanges();
    expect(host.value()).toBe('2019-03-15');
  });
});
