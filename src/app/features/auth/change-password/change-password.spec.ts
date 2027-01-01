import { Component } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuthTokens } from '@core/auth/auth-tokens.model';
import { TokenStore } from '@core/auth/token-store';
import { authInterceptor } from '@core/http/auth.interceptor';
import { ChangePasswordPage } from './change-password';

@Component({ template: '' })
class Blank {}

const CURRENT = 'كلمة المرور الحالية';
const NEXT = 'كلمة المرور الجديدة';
const CHANGE_URL = '/api/auth/change-password';
const PANEL_URL = '/api/organization/sign-in';
const RULES_URL = '/api/auth/password-rules';
const RULES = { minLength: 10, requireUppercase: false, requireLowercase: true, requireDigit: true, requireSymbol: false, historyCount: 3 };
const RULES_SAID = '10 أحرف على الأقل، منها حرف صغير ورقم، ولا يمكن تكرار آخر 3 كلمات مرور.';
const NO_RULES = 'كلمة مرور جديدةيجب تغيير كلمة المرور قبل المتابعة.كلمة المرور الحاليةكلمة المرور الجديدةحفظ كلمة المرورتسجيل الخروج';
const session = (n: string): AuthTokens => ({
  accessToken: `h.${btoa('{"sub":"emp-1"}').replaceAll('=', '')}.${n}`,
  accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
  sessionExpiresAt: new Date(Date.now() + 36_000_000).toISOString(),
  mustChangePassword: true,
});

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

  /** The page opened again by a person who is signed in and must change the password; the rules are still being read. */
  const openSignedIn = async (): Promise<void> => {
    await harness.navigateByUrl('/elsewhere');
    TestBed.inject(TokenStore).set(session('1'));
    await harness.navigateByUrl('/change-password');
    await settle();
    http.expectOne(PANEL_URL).flush(null, { status: 429, statusText: 'x' });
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
        provideHttpClient(withInterceptors([authInterceptor])),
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

  // `http.verify()` fails on a call that was not answered here.
  it('signed out it reads no rules, states none and stays where it is', () => {
    expect(told(NEXT)).toBe('');
    expect(text(root().querySelector('main'))).toBe(NO_RULES);
    expect(TestBed.inject(Router).url).toBe('/change-password');
  });

  it('states the saved rules with the new password before the first try', async () => {
    await openSignedIn();
    const read = http.expectOne({ method: 'GET', url: RULES_URL });
    expect(read.request.headers.get('Authorization')).toBe(`Bearer ${TestBed.inject(TokenStore).accessToken()}`);
    read.flush(RULES);
    await settle();
    expect(told(NEXT)).toBe(RULES_SAID);
    expect(told(CURRENT)).toBe('');
  });

  it("keeps the rules beside the server's refusal, and checks nothing itself", async () => {
    await openSignedIn();
    http.expectOne(RULES_URL).flush(RULES);
    await settle();
    await change(); // «abc» breaks the rules, and is sent all the same
    await refuse('Auth.PasswordRequiresDigit', 'يجب أن تحتوي كلمة المرور على رقم.');
    expect(told(NEXT)).toBe(`${RULES_SAID} يجب أن تحتوي كلمة المرور على رقم.`);
  });

  it('while the rules are read it states none, and the form works', async () => {
    await openSignedIn();
    const read = http.expectOne(RULES_URL);
    expect(text(root().querySelector('main'))).toBe(NO_RULES);
    await change();
    await refuse('Auth.PasswordRequiresDigit', 'يجب أن تحتوي كلمة المرور على رقم.');
    expect(told(NEXT)).toBe('يجب أن تحتوي كلمة المرور على رقم.');
    read.flush(RULES);
  });

  it.each([
    [401, 'stamp_mismatch'],
    [401, 'must_change_password'],
    [401, null],
    [404, null],
    [429, null],
    [500, null],
    [503, null],
    [0, null],
  ])('a failed read (%i %s) changes nothing: no rules, no error, the same page and session, no second call', async (status, detail) => {
    await openSignedIn();
    const read = http.expectOne(RULES_URL);
    if (status) read.flush(detail && { title: 'x', status, detail }, { status, statusText: 'x' });
    else read.error(new ProgressEvent('error'));
    await settle();
    expect(text(root().querySelector('main'))).toBe(NO_RULES);
    expect(root().querySelector('[role="alert"]')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/change-password');
    expect(TestBed.inject(TokenStore).isAuthenticated()).toBe(true);
    await change();
    await refuse('Auth.PasswordRequiresDigit', 'يجب أن تحتوي كلمة المرور على رقم.');
    expect(told(NEXT)).toBe('يجب أن تحتوي كلمة المرور على رقم.');
  });

  it('a renewed token does not read the rules again', async () => {
    await openSignedIn();
    http.expectOne(RULES_URL).flush(RULES);
    await settle();
    TestBed.inject(TokenStore).set(session('2'));
    await settle();
    expect(told(NEXT)).toBe(RULES_SAID);
  });

  it('reads nothing once another tab ended the session', async () => {
    await harness.navigateByUrl('/elsewhere');
    TestBed.inject(TokenStore).set(session('1'));
    TestBed.inject(TokenStore).markChangedElsewhere();
    await harness.navigateByUrl('/change-password');
    await settle();
    http.expectOne(PANEL_URL).flush(null, { status: 429, statusText: 'x' });
    await settle();
    expect(told(NEXT)).toBe('');
  });

  it('lets the browser fill the current password and offer a new one', () => {
    expect([CURRENT, NEXT].map((l) => input(l).getAttribute('autocomplete'))).toEqual(['current-password', 'new-password']);
  });

  it('who will not change it now signs out, and is back at the sign-in page', async () => {
    await openSignedIn();
    http.expectOne(RULES_URL).flush(RULES);
    await settle();
    [...root().querySelectorAll('button')].find((b) => text(b) === 'تسجيل الخروج')!.click();
    await settle();
    http.expectOne({ method: 'POST', url: '/api/auth/logout' }).flush(null);
    await settle();
    expect([TestBed.inject(Router).url, TestBed.inject(TokenStore).isAuthenticated()]).toEqual(['/login', false]);
  });

  it('with nobody signed in it only leads to the sign-in page', async () => {
    [...root().querySelectorAll('button')].find((b) => text(b) === 'تسجيل الخروج')!.click();
    await settle();
    http.expectNone('/api/auth/logout');
    expect(TestBed.inject(Router).url).toBe('/login');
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
