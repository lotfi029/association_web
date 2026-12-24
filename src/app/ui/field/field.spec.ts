import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { AmsField } from './field';

@Component({
  imports: [AmsField],
  template: `<p id="why">البيانات غير صحيحة.</p>
    <ams-field kind="password" label="كلمة المرور" [hint]="hint()" [invalidBy]="refusedBy()" [(value)]="secret" />`,
})
class Host {
  readonly secret = signal('');
  readonly hint = signal('');
  readonly refusedBy = signal<string | null>(null);
}

function setup() {
  const fixture = TestBed.createComponent(Host);
  document.body.append(fixture.nativeElement);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const input = (label: string): HTMLInputElement => {
    const found = [...el.querySelectorAll('label')].find((l) => l.textContent === label);
    return el.querySelector<HTMLInputElement>(`#${found!.htmlFor}`)!;
  };
  const press = (name: string): void => {
    el.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!.click();
    fixture.detectChanges();
  };
  return { fixture, el, host: fixture.componentInstance, input, press };
}

describe('ams-field: signing in', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('the eye shows what was typed in a password, and hides it again', () => {
    const { input, press } = setup();
    expect(input('كلمة المرور').type).toBe('password');
    press('إظهار كلمة المرور');
    expect(input('كلمة المرور').type).toBe('text');
    press('إخفاء كلمة المرور');
    expect(input('كلمة المرور').type).toBe('password');
  });

  it('a note says that Caps Lock is on while a password is typed, and goes when it is off or the person moves on', () => {
    const { el, fixture, input } = setup();
    const note = (): string => el.querySelector('[role="status"]')?.textContent?.trim() ?? '';
    const key = (target: Element, on: boolean): void => {
      target.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true, modifierCapsLock: on }));
      fixture.detectChanges();
    };
    key(input('كلمة المرور'), true);
    expect(note()).toBe('زر الحروف الكبيرة Caps Lock مفعّل.');
    key(input('كلمة المرور'), false);
    expect(note()).toBe('');
    key(input('كلمة المرور'), true);
    key(document.body, true);
    expect(note()).toBe('');
    // A browser filling a saved password sends a key event that is not a keyboard one.
    input('كلمة المرور').dispatchEvent(new Event('keyup', { bubbles: true }));
    expect(note()).toBe('');
  });

  it('a refusal written elsewhere on the page is read with the field it refuses, beside the hint', () => {
    const { el, fixture, host, input } = setup();
    const told = (): string[] => (input('كلمة المرور').getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((id) => el.querySelector(`#${id}`)!.textContent!);
    expect(told()).toEqual([]);
    host.hint.set('8 أحرف على الأقل');
    host.refusedBy.set('why');
    fixture.detectChanges();
    expect(told()).toEqual(['8 أحرف على الأقل', 'البيانات غير صحيحة.']);
    expect(input('كلمة المرور').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('ams-field: a number on a phone', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('asks for the keyboard of digits when it cannot be below zero, and leaves a minus sign within reach when it can', () => {
    const fixture = TestBed.createComponent(AmsField<number | null>);
    const keyboard = (kind: string, minValue: number | null) => {
      fixture.componentRef.setInput('kind', kind);
      fixture.componentRef.setInput('minValue', minValue);
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('input')!.getAttribute('inputmode');
    };
    expect(keyboard('number', 0)).toBe('decimal');
    expect(keyboard('number', null)).toBeNull();
    expect(keyboard('number', -5)).toBeNull();
    expect(keyboard('text', 0)).toBeNull();
  });
});
