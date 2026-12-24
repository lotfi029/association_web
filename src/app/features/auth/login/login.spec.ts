import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LoginPage } from './login';

@Component({ template: '' })
class Blank {}

const USER = 'اسم المستخدم أو البريد الإلكتروني';
const PASSWORD = 'كلمة المرور';
const LOGIN_URL = '/api/auth/login';
const PANEL_URL = '/api/organization/sign-in';

/** «تسجيل الدخول» as a person uses it; only the server is answered here. */
describe('«تسجيل الدخول»', () => {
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
  const main = (): HTMLButtonElement => root().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  /** Enter in a field and the button both submit the form. */
  const submit = async (): Promise<void> => {
    main().click();
    await settle();
  };
  const signIn = async (): Promise<void> => {
    await type(USER, 'sara.m');
    await type(PASSWORD, 'secret-1');
    await submit();
  };
  /** The API's refusal (`ResultHttpExtensions.ToProblem`): the sentence is in `detail` and under its code in `errors`. */
  const refuse = async (code: string, sentence: string, status = 400): Promise<void> => {
    http.expectOne(LOGIN_URL).flush({ title: code, status, detail: sentence, errors: { [code]: [sentence] } }, { status, statusText: 'x' });
    await settle();
  };

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'login', component: LoginPage },
          { path: '**', component: Blank },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create('/login');
    document.body.append(harness.fixture.nativeElement);
    await settle();
    // The panel's text is refused all through: signing in never depends on it.
    http.expectOne(PANEL_URL).flush(null, { status: 429, statusText: 'x' });
    await settle();
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('stands beside a panel that says whose system this is, and nothing else', () => {
    const panel = root().querySelector('[data-testid="sign-in-panel"]');
    expect(text(panel)).toBe('جمعية رواد للأعمال الخيرية نظام إدارة الجمعية');
    expect(panel!.querySelector('ams-brand-mark svg')).not.toBeNull();
    expect(root().querySelectorAll('img')).toHaveLength(0);
  });

  it('empty fields each say that they are required, and nothing is sent', async () => {
    await submit();
    expect(told(USER)).toBe('هذا الحقل مطلوب.');
    expect(told(PASSWORD)).toBe('هذا الحقل مطلوب.');
    await type(USER, 'sara.m');
    expect(told(USER)).toBe('');
    await submit();
    expect(told(PASSWORD)).toBe('هذا الحقل مطلوب.');
  });

  it("wrong details show the server's sentence once, tied to both fields, until one is edited", async () => {
    await signIn();
    await refuse('Auth.InvalidCredentials', 'اسم المستخدم أو كلمة المرور غير صحيحة.');
    expect(text(root().querySelector('[role="alert"]'))).toBe('اسم المستخدم أو كلمة المرور غير صحيحة.');
    for (const label of [USER, PASSWORD]) {
      expect(told(label)).toBe('اسم المستخدم أو كلمة المرور غير صحيحة.');
      expect(input(label).getAttribute('aria-invalid')).toBe('true');
    }
    await type(PASSWORD, 'secret-2');
    expect(root().querySelector('[role="alert"]')).toBeNull();
    expect(told(USER)).toBe('');
  });

  it("an account that may not sign in shows the server's own sentence, not the app's", async () => {
    await signIn();
    await refuse('Auth.AccessRevoked', 'لم يعد لهذا الحساب صلاحية الدخول إلى النظام.');
    expect(text(root().querySelector('[role="alert"]'))).toBe('لم يعد لهذا الحساب صلاحية الدخول إلى النظام.');
    expect(input(PASSWORD).getAttribute('aria-invalid')).toBeNull();
  });

  it('while signing in the button says so and a second submit sends nothing; then the app opens', async () => {
    expect(text(main())).toBe('دخول');
    await signIn();
    expect(text(main())).toBe('جارٍ الدخول…');
    expect(main().disabled).toBe(true);
    root().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    // `expectOne` fails on a second request.
    http.expectOne(LOGIN_URL).flush({ accessToken: 'a.b.c', mustChangePassword: false });
    await settle();
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('a forgotten password: says whom to ask, on demand', async () => {
    const button = [...root().querySelectorAll('button')].find((b) => text(b) === 'اعرف ماذا تفعل')!;
    const answer = 'اطلب كلمة مرور جديدة من مدير النظام.';
    expect(text(root())).not.toContain(answer);
    button.click();
    await settle();
    expect(text(root())).toContain(answer);
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('a person who must change the password goes to that screen', async () => {
    await signIn();
    http.expectOne(LOGIN_URL).flush({ accessToken: 'a.b.c', mustChangePassword: true });
    await settle();
    expect(TestBed.inject(Router).url).toBe('/change-password');
  });
});
