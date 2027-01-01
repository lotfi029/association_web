import { ApplicationInitStatus, Component, inject, provideAppInitializer } from '@angular/core';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RefreshCoordinator } from '@core/auth/refresh-coordinator';
import { downloadCsv } from '@core/csv/csv';
import { authInterceptor } from '@core/http/auth.interceptor';
import { downloadFile, downloadPosted, printPosted } from '@core/http/download';
import { authGuard } from '@core/permissions/permission.guard';
import { openBlob } from '@data/inventory/lending-api.service';
import { LoginPage } from '@features/auth/login/login';
import { NotAuthorizedPage } from '@features/auth/not-authorized/not-authorized';
import { DesignSystemPage } from '@features/design-system/design-system-page';
import { SearchDialog } from '@layout/search/search-dialog';
import { type FakeDevice, onDevice } from '@util/apple-device.fixture';
import { Paper } from '@util/paper';
import { App } from './app';

@Component({ template: '<p>الرئيسية</p>' })
class Home {}

const SHEET = 'text/plain';
const PDF = 'application/pdf';
/** Every way a page makes a file, each behind a button. */
@Component({ template: '@for (way of ways; track way.name) {<button (click)="way.press()">{{ way.name }}</button>}' })
class Files {
  private readonly http = inject(HttpClient);
  private readonly paper = inject(Paper);
  protected readonly ways = [
    { name: 'printed', press: () => this.paper.print(() => void printPosted(this.http, '/api/pdf', {}, 'كشف.pdf')) },
    { name: 'made on the page', press: () => downloadCsv('أصناف.csv', 'x') },
    { name: 'read', press: () => downloadFile(this.http, '/api/file', { fallbackName: 'ملف.txt' }) },
    { name: 'made of what is sent', press: () => downloadPosted(this.http, '/api/file', {}, 'ملف.txt') },
    { name: 'an attachment', press: () => openBlob(new Blob(['x'], { type: SHEET }), 'ملف.txt') },
  ];
}

const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
const session = () => ({
  accessToken: `h.${btoa('{"sub":"sara"}').replaceAll('=', '')}.s`, mustChangePassword: false,
  accessTokenExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), sessionExpiresAt: new Date(Date.now() + 10 * 3600_000).toISOString(),
});

/** The app on the home screen of an iPhone (association_docs#312): the whole app from its start; the API is faked at the wire, and the device
 * at what its browser says of it. */
describe('the app on the home screen of an iPhone', () => {
  let device: ReturnType<typeof onDevice> | null = null;
  let http: HttpTestingController;
  let fixture: ComponentFixture<App>;
  /** Every request, as «METHOD url». */
  let calls: string[];

  const on = (name: FakeDevice, fromHomeScreen: boolean): void => {
    device?.restore();
    device = onDevice(name, { fromHomeScreen });
  };
  const answer = (): void => {
    for (const request of http.match(() => true)) {
      const { method, url } = request.request;
      calls.push(`${method} ${url}`);
      if (url === '/api/file') request.flush(new Blob(['x'], { type: SHEET }));
      else if (url === '/api/pdf') request.flush(new Blob(['x'], { type: PDF }));
      else request.flush((url === '/api/auth/refresh' || url === '/api/auth/login' ? session() : null) as never);
    }
  };
  const settle = async (): Promise<void> => {
    for (let n = 0; n < 6; n++) {
      fixture?.detectChanges();
      await new Promise((done) => setTimeout(done));
      answer();
    }
  };

  /** The app opens. The browser has the cookie of a sign-in: the API renews whatever session it is asked for. */
  async function open(at = '/'): Promise<void> {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
    calls = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'login', component: LoginPage },
          { path: 'home', component: Home, canMatch: [authGuard] },
          { path: 'files', component: Files },
          { path: 'search', component: SearchDialog },
          { path: 'not-authorized', component: NotAuthorizedPage },
          { path: 'design-system', component: DesignSystemPage },
          { path: '**', redirectTo: () => '/home' },
        ]),
        provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(),
        // As `app.config.ts`.
        provideAppInitializer(() => inject(RefreshCoordinator).restore()),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    // The app starts when the initializers are over.
    const started = TestBed.inject(ApplicationInitStatus);
    await vi.waitFor(() => {
      answer();
      expect(started.done).toBe(true);
    }, { interval: 5 });
    fixture = TestBed.createComponent(App);
    document.body.append(fixture.nativeElement as HTMLElement);
    void TestBed.inject(Router).navigateByUrl(at);
    await settle();
  }
  const url = () => TestBed.inject(Router).url;
  const auth = () => calls.filter((c) => c.includes('/api/auth/'));
  const type = (label: string, value: string): void => {
    const id = [...document.querySelectorAll('label')].find((l) => words(l) === label)!.htmlFor;
    const input = document.querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const signIn = async (): Promise<void> => {
    type('اسم المستخدم أو البريد الإلكتروني', 'sara.m');
    type('كلمة المرور', 'secret-1');
    await settle();
    document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await settle();
  };

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    device?.restore();
    device = null;
    document.body.innerHTML = '';
  });

  describe('its first opening', () => {
    it.each<FakeDevice>(['iPhone', 'iPad', 'iPad as a Mac'])('%s: a sign-in copied from Safari is left alone, until the person signs in there', async (name) => {
      on(name, true);
      await open();
      expect(url()).toBe('/login');
      expect(auth()).toEqual([]);
      // Closed before anybody signed in: the copied one is still there.
      await open();
      expect([url(), ...auth()]).toEqual(['/login']);
      await signIn();
      expect([url(), ...auth()]).toEqual(['/home', 'POST /api/auth/login']);
      // From here on the sign-in is its own.
      await open();
      expect([url(), ...auth()]).toEqual(['/home', 'POST /api/auth/refresh']);
    });

    it.each<[FakeDevice, boolean]>([['iPhone', false], ['iPad as a Mac', false], ['Mac', true], ['Android', true]])('%s, from the home screen %s: the sign-in goes on as before', async (name, fromHomeScreen) => {
      on(name, fromHomeScreen);
      await open();
      expect([url(), ...auth()]).toEqual(['/home', 'POST /api/auth/refresh']);
    });
  });

  describe('a file', () => {
    /** What the browser saved by itself, as «address name». */
    let saved: string[];
    /** The names, types and texts that the share sheet was given. */
    let shared: string[][];
    /** What the person does with the sheet. */
    let sheet: () => Promise<void>;
    const real = [URL.createObjectURL, URL.revokeObjectURL] as const;

    const press = async (text: string): Promise<void> => {
      const button = [...document.querySelectorAll('button')].find((b) => words(b) === text || b.getAttribute('aria-label') === text);
      if (!button) throw new Error(`no button «${text}»`);
      button.click();
      await settle();
    };
    /** The window of the file: its title, then its text and buttons; null: none. */
    const ready = () => {
      const at = document.querySelector('[data-testid="save-file"]');
      const window = at?.closest('[role="dialog"]');
      return window ? [words(window.querySelector('h2')), ...[...at!.querySelectorAll('p')].map(words), ...[...window.querySelectorAll('ams-button')].map(words)] : null;
    };

    beforeEach(() => {
      saved = [];
      shared = [];
      sheet = async () => undefined;
      URL.createObjectURL = () => 'blob:x';
      URL.revokeObjectURL = () => undefined;
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        saved.push(`${this.href} ${this.download}`);
      });
      Object.assign(navigator, {
        canShare: () => true,
        share: async ({ files = [], ...rest }: ShareData) => {
          expect(rest).toEqual({});
          shared.push(...(await Promise.all(files.map(async (f) => [f.name, f.type, await f.text()]))));
          return sheet();
        },
      });
    });
    afterEach(() => {
      vi.restoreAllMocks();
      [URL.createObjectURL, URL.revokeObjectURL] = real;
      for (const name of ['canShare', 'share']) Reflect.deleteProperty(navigator, name);
    });

    const WAYS = [['made on the page', 'أصناف.csv', 'text/csv;charset=utf-8'], ['read', 'ملف.txt', SHEET], ['made of what is sent', 'ملف.txt', SHEET], ['an attachment', 'ملف.txt', SHEET]];

    it.each(WAYS)('%s: «حفظ الملف» opens the share sheet with it, and the browser saves nothing by itself', async (way, name, type) => {
      on('iPhone', true);
      await open('/files');
      await press(way);
      await vi.waitFor(() => expect(ready()).toEqual(['الملف جاهز', name, 'حفظ الملف']));
      expect(shared).toEqual([]);
      await press('حفظ الملف');
      expect(shared).toEqual([[name, type, 'x']]);
      expect(ready()).toBeNull();
      expect(saved).toEqual([]);
    });

    it.each<[FakeDevice, boolean]>([['iPhone', false], ['iPad', false], ['Mac', true], ['Android', true]])('%s, from the home screen %s: the browser saves it, with no window', async (name, fromHomeScreen) => {
      on(name, fromHomeScreen);
      const revoked: string[] = [];
      URL.revokeObjectURL = (address) => void revoked.push(address);
      await open('/files');
      for (const [way] of WAYS) await press(way);
      expect(saved).toEqual(WAYS.map(([, file]) => `blob:x ${file}`));
      // The last one, an attachment, is kept a minute.
      expect(revoked).toEqual(['blob:x', 'blob:x', 'blob:x']);
      expect([ready(), shared]).toEqual([null, []]);
    });

    const FAILED = 'تعذّر حفظ الملف. حاول مرة أخرى، أو افتح النظام في متصفح Safari واحفظه منه.';

    it('the sheet is closed with nothing chosen: the file still waits, and nothing went wrong', async () => {
      on('iPhone', true);
      sheet = () => Promise.reject(new DOMException('', 'AbortError'));
      await open('/files');
      await press('made on the page');
      await vi.waitFor(() => expect(ready()).not.toBeNull());
      await press('حفظ الملف');
      expect(ready()).toEqual(['الملف جاهز', 'أصناف.csv', 'حفظ الملف']);
      sheet = async () => undefined;
      await press('حفظ الملف');
      expect([ready(), shared.length]).toEqual([null, 2]);
    });

    it('the phone refuses it: the window says so, and it can be tried again', async () => {
      on('iPhone', true);
      sheet = () => Promise.reject(new DOMException('', 'NotAllowedError'));
      await open('/files');
      await press('made on the page');
      await vi.waitFor(() => expect(ready()).not.toBeNull());
      await press('حفظ الملف');
      expect(ready()).toEqual(['الملف جاهز', 'أصناف.csv', FAILED, 'حفظ الملف']);
      expect(saved).toEqual([]);
      sheet = async () => undefined;
      await press('حفظ الملف');
      expect(ready()).toBeNull();
    });

    it.each([
      ['has no share sheet', () => Reflect.deleteProperty(navigator, 'share')],
      ['shares no such file', () => Object.assign(navigator, { canShare: () => false })],
    ])('the phone %s: the window says so', async (_, lacks) => {
      on('iPhone', true);
      lacks();
      await open('/files');
      await press('made on the page');
      await vi.waitFor(() => expect(ready()).not.toBeNull());
      await press('حفظ الملف');
      expect(ready()).toEqual(['الملف جاهز', 'أصناف.csv', FAILED, 'حفظ الملف']);
      expect([saved, shared]).toEqual([[], []]);
    });

    it('it goes with the page, and with its own «إغلاق»', async () => {
      on('iPhone', true);
      await open('/files');
      await press('made on the page');
      await vi.waitFor(() => expect(ready()).not.toBeNull());
      await press('إغلاق');
      expect(ready()).toBeNull();
      await press('made on the page');
      await vi.waitFor(() => expect(ready()).not.toBeNull());
      await TestBed.inject(Router).navigateByUrl('/login');
      await settle();
      expect(ready()).toBeNull();
    });

    describe('made for printing', () => {
      const HOW = 'اضغط «طباعة»، ثم اختر الطباعة من قائمة الآيفون.';
      const waits = ['الملف جاهز', 'كشف.pdf', HOW, 'طباعة'];
      let printed: number;
      beforeEach(() => {
        printed = 0;
        vi.stubGlobal('print', () => printed++);
      });

      it.each<[FakeDevice, boolean]>([['iPhone', false], ['iPhone', true], ['iPad', false], ['iPad as a Mac', false]])('%s, from the home screen %s: «طباعة» in the window gives it to the share sheet', async (name, fromHomeScreen) => {
        on(name, fromHomeScreen);
        await open('/files');
        await press('printed');
        await vi.waitFor(() => expect(ready()).toEqual(waits));
        expect(shared).toEqual([]);
        await press('طباعة');
        expect(shared).toEqual([['كشف.pdf', PDF, 'x']]);
        expect([ready(), saved, printed]).toEqual([null, [], 0]);
      });

      it.each<[FakeDevice, boolean]>([['Mac', false], ['Mac', true], ['Android', false], ['Android', true]])('%s, from the home screen %s: the browser prints, and no file is asked for', async (name, fromHomeScreen) => {
        on(name, fromHomeScreen);
        await open('/files');
        await press('printed');
        expect([printed, calls.filter((c) => c.endsWith('/api/pdf')), ready(), saved]).toEqual([1, [], null, []]);
      });

      it('the sheet does not open: the window says so, and it can be tried again; a sheet closed with nothing chosen is no failure', async () => {
        on('iPhone', false);
        sheet = () => Promise.reject(new DOMException('', 'NotAllowedError'));
        await open('/files');
        await press('printed');
        await vi.waitFor(() => expect(ready()).toEqual(waits));
        await press('طباعة');
        expect(ready()).toEqual(['الملف جاهز', 'كشف.pdf', HOW, 'تعذّر فتح قائمة الطباعة. حاول مرة أخرى.', 'طباعة']);
        sheet = () => Promise.reject(new DOMException('', 'AbortError'));
        await press('طباعة');
        expect(ready()).toEqual(waits);
        sheet = async () => undefined;
        await press('طباعة');
        expect(ready()).toBeNull();
      });
    });
  });

  it('the search window has a button that closes it, with no key and no press beside it', async () => {
    on('iPhone', false);
    await open('/search');
    document.querySelector<HTMLElement>('[data-testid="search-open"]')!.click();
    await settle();
    const window = () => document.querySelector('[data-testid="search-dialog"]');
    window()!.querySelector<HTMLElement>('button[aria-label="إغلاق"]')!.click();
    await settle();
    expect(window()).toBeNull();
  });

  it.each(['/not-authorized', '/design-system'])('%s has no menu around it: it leads back to «الرئيسية» itself', async (address) => {
    on('Mac', false);
    await open(address);
    expect(url()).toBe(address);
    [...document.querySelectorAll('button')].find((b) => words(b) === 'العودة إلى الرئيسية')!.click();
    await settle();
    expect(url()).toBe('/home');
  });
});
