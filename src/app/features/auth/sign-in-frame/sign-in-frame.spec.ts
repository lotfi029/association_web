import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenStore } from '@core/auth/token-store';
import { authInterceptor } from '@core/http/auth.interceptor';
import { SignInFrame } from './sign-in-frame';

const SIGN_IN_URL = '/api/organization/sign-in';
const SYSTEM = 'نظام إدارة الجمعية';
const NOTHING = { name: 'جمعية الأمل', line1: null, line2: null, address: null, phone: null, registrationNo: null };

/** The dark panel beside the sign-in form, fed by the public read; only the server is answered here. */
describe('the sign-in panel', () => {
  let fixture: ComponentFixture<SignInFrame>;
  let http: HttpTestingController;

  const panel = (): HTMLElement => (fixture.nativeElement as HTMLElement).querySelector('[data-testid="sign-in-panel"]')!;
  /** Every piece of text in the panel, in reading order. */
  const said = (): string[] => {
    const walker = document.createTreeWalker(panel(), NodeFilter.SHOW_TEXT);
    const out: string[] = [];
    while (walker.nextNode()) out.push((walker.currentNode.textContent ?? '').trim());
    return out.filter(Boolean);
  };
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  };
  const asked = (): TestRequest => http.expectOne({ method: 'GET', url: SIGN_IN_URL });
  const answer = async (body: object): Promise<void> => {
    asked().flush(body);
    await settle();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(TokenStore), 'accessToken').mockReturnValue('a.b.c');
    fixture = TestBed.createComponent(SignInFrame);
    fixture.componentRef.setInput('heading', 'أهلًا بك');
    fixture.componentRef.setInput('subheading', 'سجّل الدخول');
    await settle();
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('shows what was saved: the name, the two lines, the address, the phone and the registration number', async () => {
    await answer({ name: 'جمعية الأمل', line1: 'تأسست عام ٢٠١٤.', line2: 'نخدم ألف أسرة.', address: 'المنيا', phone: '0861234567', registrationNo: '2157' });
    expect(said()).toEqual(['جمعية الأمل', SYSTEM, 'تأسست عام 2014.', 'نخدم ألف أسرة.', 'المنيا', '0861234567', 'مشهرة برقم', '2157']);
    expect(panel().querySelector('bdi[dir="ltr"]')!.textContent).toBe('0861234567');
  });

  it('does not draw what is empty, and leaves no label behind', async () => {
    await answer({ ...NOTHING, line2: 'نخدم ألف أسرة.', address: ' ', phone: '', registrationNo: null });
    expect(said()).toEqual(['جمعية الأمل', SYSTEM, 'نخدم ألف أسرة.']);
  });

  it('with nothing set says the name and the system only', async () => {
    await answer(NOTHING);
    expect(said()).toEqual(['جمعية الأمل', SYSTEM]);
  });

  it('while the answer is late says the name it already has, and the form is there', async () => {
    expect(said()).toEqual(['جمعية رواد للأعمال الخيرية', SYSTEM]);
    expect((fixture.nativeElement as HTMLElement).querySelector('form')).not.toBeNull();
    asked();
  });

  it('asks without a token, though the person holds one', () => {
    expect(asked().request.headers.keys()).toEqual([]);
  });

  it.each([401, 429, 500, 503, 0])('a failed read (%i) says the name only: no error, no other screen, no second call', async (status) => {
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const read = asked();
    if (status) read.flush({ title: 'x', status, detail: 'must_change_password' }, { status, statusText: 'x' });
    else read.error(new ProgressEvent('error'));
    await settle();
    expect(said()).toEqual(['جمعية رواد للأعمال الخيرية', SYSTEM]);
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).toBeNull();
    expect(go).not.toHaveBeenCalled();
  });
});
