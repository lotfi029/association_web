import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChangePasswordPage } from './change-password';

@Component({ template: '' })
class Blank {}

const CURRENT = 'كلمة المرور الحالية';
const NEXT = 'كلمة المرور الجديدة';
const CHANGE_URL = '/api/auth/change-password';
const PANEL_URL = '/api/organization/sign-in';

/** The forced change of password as a person uses it; only the server is answered here. */
describe('«كلمة مرور جديدة»', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  const root = (): HTMLElement => harness.fixture.nativeElement as HTMLElement;
  const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r));
      harness.fixture.detectChanges();
    }
  };
  const input = (label: string): HTMLInputElement => {
    const found = [...root().querySelectorAll('label')].find((l) => text(l) === label);
    if (!found) throw new Error(`no field «${label}»`);
    return root().querySelector<HTMLInputElement>(`#${found.htmlFor}`)!;
  };
  const type = async (label: string, value: string): Promise<void> => {
    input(label).value = value;
    input(label).dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  };
  /** What a screen reader says after the field's name: the messages tied to it. */
  const told = (label: string): string =>
    (input(label).getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((id) => text(root().querySelector(`#${id}`))).join(' ');
  const save = async (): Promise<void> => {
    root().querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await settle();
  };
  const change = async (): Promise<void> => {
    await type(CURRENT, 'given-1');
    await type(NEXT, 'abc');
    await save();
  };
  /** The API's refusal (`ResultHttpExtensions.ToProblem`): the sentence is in `detail` and under its code in `errors`. */
  const refuse = async (code: string, sentence: string): Promise<void> => {
    http.expectOne(CHANGE_URL).flush({ title: code, status: 400, detail: sentence, errors: { [code]: [sentence] } }, { status: 400, statusText: 'x' });
    await settle();
  };

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'change-password', component: ChangePasswordPage },
          { path: '**', component: Blank },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create('/change-password');
    document.body.append(harness.fixture.nativeElement);
    await settle();
    // The panel's text is refused all through: changing the password never depends on it.
    http.expectOne(PANEL_URL).flush(null, { status: 429, statusText: 'x' });
    await settle();
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it("a refused password shows the server's sentence with the new password, until it is edited", async () => {
    await change();
    await refuse('Auth.PasswordRequiresDigit', 'يجب أن تحتوي كلمة المرور على رقم.');
    expect(told(NEXT)).toBe('يجب أن تحتوي كلمة المرور على رقم.');
    expect(told(CURRENT)).toBe('');
    await type(NEXT, 'abc1');
    expect(told(NEXT)).toBe('');
  });

  it('a wrong current password is said with the current password', async () => {
    await change();
    await refuse('Auth.CurrentPasswordIncorrect', 'كلمة المرور الحالية غير صحيحة.');
    expect(told(CURRENT)).toBe('كلمة المرور الحالية غير صحيحة.');
    expect(told(NEXT)).toBe('');
  });

  it('empty fields each say that they are required, and nothing is sent', async () => {
    await save();
    expect(told(CURRENT)).toBe('هذا الحقل مطلوب.');
    expect(told(NEXT)).toBe('هذا الحقل مطلوب.');
  });

  it('says no password rules while it has none, and reads the ones it is given with the new password', async () => {
    expect(told(NEXT)).toBe('');
    expect(text(root().querySelector('main'))).toBe('كلمة مرور جديدةيجب تغيير كلمة المرور قبل المتابعة.كلمة المرور الحاليةكلمة المرور الجديدةحفظ كلمة المرور');
    const page = TestBed.createComponent(ChangePasswordPage);
    page.componentRef.setInput('rules', '10 أحرف على الأقل، منها رقم.');
    page.detectChanges();
    http.expectOne(PANEL_URL).flush(null, { status: 429, statusText: 'x' });
    const el = page.nativeElement as HTMLElement;
    const field = el.querySelector<HTMLInputElement>(`#${[...el.querySelectorAll('label')].find((l) => text(l) === NEXT)!.htmlFor}`)!;
    expect(text(el.querySelector(`#${field.getAttribute('aria-describedby')}`))).toBe('10 أحرف على الأقل، منها رقم.');
  });

  it('lets the browser fill the current password and offer a new one', () => {
    expect([CURRENT, NEXT].map((l) => input(l).getAttribute('autocomplete'))).toEqual(['current-password', 'new-password']);
  });

  it('a changed password, when the page was reloaded meanwhile, asks to sign in again', async () => {
    await change();
    http.expectOne(CHANGE_URL).flush(null);
    await settle();
    expect(TestBed.inject(Router).url).toBe('/login');
  });

  // The API has no Arabic text for this code yet, so its English description is what the person sees.
  it('a refusal the server has no Arabic for shows what the server sent', async () => {
    await change();
    await refuse('Auth.PasswordTooShort', 'Password must be at least 8 characters.');
    expect(told(NEXT)).toBe('Password must be at least 8 characters.');
  });
});
