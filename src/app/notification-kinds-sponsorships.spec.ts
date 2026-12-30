import { InteractivityChecker } from '@angular/cdk/a11y';
import { type HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { type NotificationKinds, allowedActions } from '@data/notifications/notification.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
// The windows' own chunks, loaded with this file: a test then times no download, only the window.
import '@features/sponsors/engine/needs/spn-link-window';
import '@features/sponsors/engine/orders/spn-order-window';
import '@features/sponsors/engine/payments/spn-confirm-window';
import '@features/sponsors/engine/payments/spn-payment-form';
import '@features/sponsors/engine/sponsorships/spn-close-window';
import '@features/sponsors/engine/sponsorships/spn-sponsorship-form';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { closeProgram } from './close-program';
import { sponsorshipNotificationKinds } from './notification-kinds-sponsorships';

const { Sponsorships, SponsorOrders, SponsorPayments } = BeneficiariesPermissions;
const OFFICER = [Sponsorships.View, Sponsorships.Manage, SponsorPayments.Record, SponsorOrders.Prepare];

const sponsorship = { id: 's1', number: 'SPS_000001', nameAr: 'كفالة يتيم', type: 'Direct', status: 'Active', startDate: '2026-01-01', endDate: '2027-01-20', targetFamilies: null, fundId: 'f1' };
const member = { id: 'm1', supplierId: 'sup1', supplierNameAr: 'مؤسسة الخير', share: 'Full', paysIn: 'Cash', status: 'Active' };
const payment = { id: 'p1', number: 'SPP_000001', sponsorshipId: 's1', supplierNameAr: 'مؤسسة الخير', amount: 500, status: 'Pending' };
const need = { id: 'n1', number: 'SNE_000001', titleAr: 'احتياج مخفي', status: 'Approved', recipient: { kind: 'Family', id: 'fam1', number: 'BEN_0001', nameAr: 'أسرة أحمد' } };
const order = { id: 'o1', number: 'SPO_000001', sponsorshipNumber: 'SPS_000001', sponsorshipNameAr: 'كفالة يتيم', kind: 'Cash', status: 'Prepared', total: 900, confirmedCount: 0, lineCount: 1, createdAtUtc: '2026-12-01T08:00:00Z' };

/** What a notification of «الكفالات» opens: the real windows over the app root; only the wire is faked. */
describe('sponsorshipNotificationKinds', () => {
  let kinds: NotificationKinds;
  let answers: Record<string, unknown>;
  let sent: { method: string; url: string; body: unknown }[];
  /** How the server refuses a write; status 0: its answer is lost. */
  let refused: { status: number; body?: object } | null;
  const changed = vi.fn();

  function start(held: readonly string[] = OFFICER): void {
    const focusable = (el: HTMLElement): boolean => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (all: readonly string[]) => all.some((p) => held.includes(p)) } },
        { provide: CLOSE_PROGRAM, useFactory: closeProgram },
        { provide: FundScopeStore, useValue: { all: () => [], canRead: () => true, ensureLoaded: () => undefined, reload: () => undefined } },
        { provide: InteractivityChecker, useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: () => false } },
      ],
    });
    kinds = TestBed.runInInjectionContext(sponsorshipNotificationKinds);
  }

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    changed.mockReset();
    sent = [];
    refused = null;
    answers = {
      '/api/spn/sponsorships': [sponsorship],
      '/api/spn/sponsorships/s1': { sponsorship, notes: null, members: [member], assignments: [], events: [] },
      '/api/spn/sponsorships/s1/close-check': { hasMoney: false, waiting: 0, canMove: false, balance: null, parts: [] },
      '/api/spn/payments': [payment],
      '/api/spn/payments/p1/post-options': { canPost: false, accounts: [] },
      '/api/spn/needs/n1': { need, costs: [], assignments: [], events: [] },
      '/api/spn/orders/o1': { order, notes: null, fundBalanceAtExecution: null, lines: [] },
    };
  });
  afterEach(() => TestBed.resetTestingModule());

  /** Answers what was asked, until `check` holds. */
  const until = (check: () => void) =>
    vi.waitFor(
      () => {
        TestBed.inject(ApplicationRef).tick();
        for (const call of TestBed.inject(HttpTestingController).match(() => true)) {
          if (refused && call.request.method !== 'GET') {
            sent.push({ method: call.request.method, url: call.request.url, body: call.request.body });
            if (refused.status) call.flush(refused.body ?? null, { status: refused.status, statusText: 'x' });
            else call.error(new ProgressEvent('error'));
          } else answer(call.request, (body, count) => call.flush(body as never, { headers: { 'X-Total-Count': String(count) } }));
        }
        TestBed.inject(ApplicationRef).tick();
        check();
      },
      { timeout: 10_000, interval: 5 },
    );
  function answer(request: HttpRequest<unknown>, flush: (body: unknown, count: number) => void): void {
    if (request.method !== 'GET') sent.push({ method: request.method, url: request.url, body: request.body });
    const body = request.method === 'GET' ? (answers[request.url] ?? null) : { id: 'new' };
    flush(body, Array.isArray(body) ? body.length : 0);
  }
  const windows = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];
  const words = (e: Element | null | undefined) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const title = () => windows().map((w) => words(w.querySelector('h2'))).join(' / ');
  const press = (text: string): void => {
    const button = windows().flatMap((w) => [...w.querySelectorAll('button')]).find((b) => words(b) === text);
    if (!button) throw new Error(`no button «${text}»`);
    button.click();
  };
  const open = (kind: number, recordId: string, nth = 0): void => allowedActions(kinds[kind])[nth].open(recordId, changed);
  const toasts = () => TestBed.inject(ToastBus).messages().map((m) => m.text);

  it('every kind has its page and its buttons, each for who may do it', () => {
    start();
    const buttons = () => Object.entries(kinds).map(([kind, k]) => `${kind} ${k.pageLabel}: ${allowedActions(k).map((a) => a.label).join('، ')}`);
    expect(buttons()).toEqual([
      '1 الكفلاء: تسجيل دفعة', '2 المستحقات القادمة: إعداد أمر صرف', '3 الكفالات: تغيير النهاية، إغلاق البرنامج', '4 الدفعات: تأكيد', '5 أوامر الصرف: إكمال', '6 احتياجات الكفالات: ربط بكفالة',
    ]);
    TestBed.resetTestingModule();
    start([Sponsorships.View, SponsorPayments.Record]);
    expect(buttons()).toEqual(['1 الكفلاء: تسجيل دفعة', '2 المستحقات القادمة: ', '3 الكفالات: ', '4 الدفعات: تأكيد', '5 أوامر الصرف: ', '6 احتياجات الكفالات: ']);
  });

  it('1: a sponsor opens «تسجيل دفعة» among his sponsorships alone, and nothing is sent', async () => {
    start();
    open(1, 'sup1');
    await until(() => expect(title()).toBe('تسجيل دفعة'));
    const picker = windows()[0].querySelector<HTMLInputElement>('app-spn-lookup-picker input')!;
    picker.focus();
    picker.value = 'يتيم';
    picker.dispatchEvent(new Event('input', { bubbles: true }));
    const http = TestBed.inject(HttpTestingController);
    await vi.waitFor(() => {
      TestBed.inject(ApplicationRef).tick();
      const [asked] = http.match((r) => r.url === '/api/spn/sponsorships');
      expect(asked.request.params.get('supplierId')).toBe('sup1');
    }, { timeout: 5000 });
    press('إلغاء');
    await until(() => expect(windows()).toEqual([]));
    expect(sent).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
  });

  it('2: a sponsorship goes to its order on the page of what is due', async () => {
    start();
    open(2, 's1');
    await until(() => expect(TestBed.inject(Router).url).toBe('/sponsorships?tab=due&order=s1'));
  });

  it('3: a sponsorship that ends opens at its dates; a new end is saved, and the notifications are asked again', async () => {
    start();
    open(3, 's1');
    await until(() => expect(title()).toBe('تعديل الكفالة'));
    await until(() => expect(windows()[0].querySelector('input')?.value).toBe('كفالة يتيم'));
    expect(sent).toEqual([]);
    press('حفظ');
    await until(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(sent.map((s) => `${s.method} ${s.url} ${(s.body as { endDate: string }).endDate}`)).toEqual(['PUT /api/spn/sponsorships/s1 2027-01-20']);
    await until(() => expect(windows()).toEqual([]));
    expect(toasts()).toEqual(['حُفظت الكفالة.']);
  });

  it('3: its second button is «إغلاق البرنامج»', async () => {
    start();
    open(3, 's1', 1);
    await until(() => expect(title()).toContain('إغلاق البرنامج'));
    expect(sent).toEqual([]);
  });

  it('4: an amount opens its confirmation, which says whose it is and how much', async () => {
    start();
    open(4, 'p1');
    await until(() => expect(title()).toBe('تأكيد الدفعة'));
    await until(() => expect(words(windows()[0])).toContain('مؤسسة الخير · 500.00'));
    await until(() => expect(words(windows()[0])).toContain('بانتظار الترحيل'));
    expect(sent).toEqual([]);
    answers['/api/spn/payments'] = [{ ...payment, status: 'Approved', financeState: 'Posted' }];
    press('تأكيد');
    await until(() => expect(toasts()).toEqual(['أُكّدت الدفعة ورُحّلت.']));
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual(['POST /api/spn/payments/p1/confirm']);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(windows()).toEqual([]);
  });

  it('4: one that was confirmed meanwhile is said to be so, and no window opens', async () => {
    start();
    answers['/api/spn/payments'] = [];
    open(4, 'p1');
    await until(() => expect(toasts()).toEqual(['لم يعد المبلغ بانتظار التأكيد.']));
    expect(windows()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('5: an order opens in its window, where «تنفيذ» is', async () => {
    start();
    open(5, 'o1');
    await until(() => expect(title()).toBe('أمر الصرف SPO_000001'));
    expect(windows()[0].querySelector('[data-testid="spn-order-execute"]')).not.toBeNull();
    expect(sent).toEqual([]);
    press('إغلاق');
    await until(() => expect(windows()).toEqual([]));
  });

  const alert = () => words(windows()[0]?.querySelector('[role="alert"]'));
  /** «ربط بكفالة»: the sponsorship is searched for, chosen and loaded. */
  const chooseSponsorship = async (): Promise<void> => {
    const picker = windows()[0].querySelector<HTMLInputElement>('app-spn-lookup-picker input')!;
    picker.focus();
    picker.value = 'يتيم';
    picker.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => expect([...document.querySelectorAll('[role="option"]')].map(words).join()).toContain('كفالة يتيم'));
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => words(o).includes('كفالة يتيم'))!;
    option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    option.click();
    await until(() => expect(words(windows()[0].querySelector('select'))).toContain('مؤسسة الخير'));
  };

  describe('6: a link that did not go through', () => {
    const LOST = 'انقطع الاتصال قبل وصول الرد، وقد يكون الاحتياج رُبط بالكفالة. راجع حالته قبل المحاولة مرة أخرى.';
    const started = async (): Promise<void> => {
      start();
      open(6, 'n1');
      await until(() => expect(words(windows()[0])).toContain('أسرة أحمد'));
      await chooseSponsorship();
    };

    it('a refusal is said in the server\'s own words, a refused field too', async () => {
      await started();
      refused = { status: 400, body: { title: 'Validation.Failed', status: 400, detail: 'x', errors: { FromDate: ['اختر تاريخًا داخل مدة الكفالة.'] } } };
      press('ربط');
      await until(() => expect(alert()).toBe('اختر تاريخًا داخل مدة الكفالة.'));
      expect(changed).not.toHaveBeenCalled();
    });

    it('a lost answer says the link may be made, and the need is read again: it has no sponsorship, so the window stays', async () => {
      await started();
      refused = { status: 0 };
      press('ربط');
      await until(() => expect(alert()).toBe(LOST));
      expect(sent).toHaveLength(1);
      expect(windows()).toHaveLength(1);
      expect(changed).not.toHaveBeenCalled();
    });

    it('a lost answer of a link that was made: the need read again shows it, and the window closes', async () => {
      await started();
      refused = { status: 0 };
      const assignment = { id: 'a1', needId: 'n1', sponsorshipId: 's1', memberId: 'm1', fromDate: todayCairo(), toDate: null, status: 'Active' };
      answers['/api/spn/needs/n1'] = { need: { ...need, sponsorshipId: 's1' }, costs: [], assignments: [assignment], events: [] };
      press('ربط');
      await until(() => expect(changed).toHaveBeenCalledTimes(1));
      expect(windows()).toEqual([]);
      expect(toasts()).toEqual(['انقطع الاتصال قبل وصول الرد، ثم تبيّن أن الاحتياج رُبط بالكفالة. لا حاجة إلى إعادة المحاولة.']);
      expect(sent).toHaveLength(1);
    });

    it('a link of the need that is not the one sent proves nothing', async () => {
      await started();
      refused = { status: 0 };
      const other = { id: 'a1', needId: 'n1', sponsorshipId: 's2', memberId: 'm9', fromDate: todayCairo(), toDate: null, status: 'Active' };
      answers['/api/spn/needs/n1'] = { need: { ...need, sponsorshipId: 's2' }, costs: [], assignments: [other], events: [] };
      press('ربط');
      await until(() => expect(alert()).toBe(LOST));
      expect(changed).not.toHaveBeenCalled();
    });

    it('a lost answer is said also after the window was closed', async () => {
      await started();
      press('ربط');
      TestBed.inject(ApplicationRef).tick();
      await TestBed.inject(Router).navigateByUrl('/elsewhere');
      expect(windows()).toEqual([]);
      refused = { status: 0 };
      await until(() => expect(toasts()).toEqual([LOST]));
      expect(changed).not.toHaveBeenCalled();
    });
  });

  it('6: a sponsor never sponsors himself: his own sponsorship is refused as soon as it is chosen, and nothing is sent', async () => {
    start();
    answers['/api/spn/needs/n1'] = { need: { ...need, recipient: { kind: 'Sponsor', id: 'sup1', number: 'SUP_1', nameAr: 'مؤسسة الخير' } }, costs: [], assignments: [], events: [] };
    open(6, 'n1');
    await until(() => expect(words(windows()[0])).toContain('مؤسسة الخير'));
    await chooseSponsorship();
    await until(() => expect(alert()).toBe('لا يكفل الكفيل احتياجًا يخصه هو.'));
    press('ربط');
    await until(() => expect(alert()).toBe('لا يكفل الكفيل احتياجًا يخصه هو.'));
    expect(sent).toEqual([]);
  });

  it('6: a need is linked to a sponsorship; it is called by its family and never by its title', async () => {
    start();
    open(6, 'n1');
    await until(() => expect(words(windows()[0])).toContain('أسرة أحمد'));
    expect(title()).toBe('ربط بكفالة');
    expect(words(windows()[0])).not.toContain('احتياج مخفي');
    press('ربط');
    await until(() => expect(alert()).toBe('اختر الكفالة.'));
    expect(sent).toEqual([]);

    await chooseSponsorship();
    press('ربط');
    await until(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual(['POST /api/spn/sponsorships/s1/assignments']);
    expect(sent[0].body).toMatchObject({ needId: 'n1', memberId: 'm1' });
    expect(windows()).toEqual([]);
    expect(toasts()).toEqual(['رُبط الاحتياج بالكفالة.']);
  });
});
