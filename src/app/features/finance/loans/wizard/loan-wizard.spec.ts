import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ToastBus } from '@util/toast-bus';
import { LoanWizard } from './loan-wizard';

type Reply = Observable<HttpResponse<unknown>>;
const ok = (body: unknown): Reply => of(new HttpResponse({ status: 200, body }));
const refused = (status: number, error: unknown = null): Reply => throwError(() => new HttpErrorResponse({ status, error }));

const NID = '29001011234567';
const LOANS = '/api/finance/loans';
const LOAN = `${LOANS}/l1`;
const borrower = { id: 'b1', fullName: 'سعاد علي', nationalId: NID, phone: null, centerNameAr: 'مركز', villageNameAr: 'قرية', isActive: true };
const detail = (status: string) => ({ loan: { id: 'l1', number: 'LN_1', status } });

/** The wizard over its own services and HTTP client; only the wire is faked. */
describe('LoanWizard: the payout', () => {
  let fixture: ComponentFixture<LoanWizard>;
  let calls: string[];
  let saved: string[];
  /** The borrower's other loans. */
  let others: unknown[];
  /** The loan's status when it is read after «حفظ». */
  let registered: string;
  let payout: () => Reply;
  /** The read of the loan after the payout. */
  let reread: () => Reply;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const byId = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const payButton = (): HTMLButtonElement | null => root().querySelector<HTMLButtonElement>('[data-testid="wizard-payout-request"] button');
  const status = (): string | null => (fixture.componentInstance as unknown as { savedStatus(): string | null }).savedStatus();
  const payAgain = (): Promise<void> => (fixture.componentInstance as unknown as { requestPayout(): Promise<void> }).requestPayout();
  const payouts = (): number => calls.filter((c) => c === `POST ${LOAN}/payout`).length;
  const toasts = (): string[] => TestBed.inject(ToastBus).messages().map((m) => `${m.kind}: ${m.text}`);
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const press = async (name: string): Promise<void> => {
    const button = [...root().querySelectorAll('button')].find((b) => words(b) === name);
    if (!button) throw new Error(`no button «${name}»`);
    button.click();
    await settle();
  };

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    calls = [];
    saved = [];
    others = [];
    registered = 'Draft';
    payout = () => ok({ transactionId: 't1', number: 'EXP_7' });
    reread = () => ok(detail('Active'));
    const wire: Readonly<Record<string, unknown>> = {
      'GET /api/finance/borrowers': [borrower],
      [`GET ${LOANS}/centers`]: [],
      [`GET ${LOANS}/villages`]: [],
      [`GET ${LOANS}/projects`]: [{ id: 'j1', nameAr: 'مشروع', isActive: true }],
      [`GET ${LOANS}/lookups/products`]: [{ id: 'p1', nameAr: 'تمويل', amount: 12000, discountRate: 0.1, months: 12, netDue: 10800, installment: 900, lastInstallment: 900 }],
      [`GET ${LOANS}/lookups/accounts`]: [{ id: 'a1', number: 'AC_1', nameAr: 'خزينة', type: 'Cash' }],
      [`GET ${LOANS}/settings`]: { daysToExecution: 7, lateGraceDays: 0 },
      [`POST ${LOANS}`]: { id: 'l1' },
    };
    const handle = (req: HttpRequest<unknown>): Reply => {
      const call = `${req.method} ${req.url}`;
      calls.push(call);
      if (call === 'GET /api/finance/borrowers/b1') return ok({ borrower, status: 'NoFunding', loans: others });
      if (call === `POST ${LOAN}/payout`) return payout();
      if (call === `GET ${LOAN}`) return payouts() ? reread() : ok(detail(registered));
      return call in wire ? ok(wire[call]) : NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => null } },
      ],
    });
  });

  /** The wizard open on a borrower found by the national ID. */
  async function search(): Promise<void> {
    fixture = TestBed.createComponent(LoanWizard);
    fixture.componentInstance.saved.subscribe((id) => saved.push(id));
    fixture.componentRef.setInput('open', true);
    await settle();
    const nid = byId('wizard-step-borrower')!.querySelector('input')!;
    nid.value = NID;
    nid.dispatchEvent(new Event('input'));
    await settle();
    await press('بحث');
  }

  /** A known borrower's loan, registered: the only funding type, project and account are picked by themselves. */
  async function register(): Promise<void> {
    await search();
    for (const name of ['التالي', 'التالي', 'حفظ']) await press(name);
  }

  /** What the window says once the money is out, whatever the read after it answered. */
  function expectPaid(): void {
    expect(words(byId('wizard-payout-done'))).toBe('صُرف القرض ورُحّل المستند EXP_7. جدول الأقساط في صفحة القرض.');
    expect(toasts().at(-1)).toBe('success: صُرف القرض ورُحّل المستند EXP_7');
    expect(toasts().filter((t) => t.startsWith('danger'))).toEqual([]);
    expect(byId('wizard-error')).toBeNull();
    expect(byId('wizard-payout')).toBeNull();
    expect(payButton()).toBeNull();
    expect(words(root())).not.toMatch(/ينتظر الاعتماد|كمسودة/);
  }

  it('is posted at once: the loan takes its real status, and there is nothing left to pay', async () => {
    await register();
    expect(status()).toBe('Draft');
    await press('صرف القرض الآن');
    expectPaid();
    expect(status()).toBe('Active');
    expect(saved).toEqual(['l1', 'l1']);
  });

  it.each([0, 404, 500])('a read that fails after it (%i) is no failure of the payout, and never offers a second one', async (code) => {
    reread = () => refused(code);
    await register();
    await press('صرف القرض الآن');
    expectPaid();
    expect(status()).toBeNull();
    expect(saved).toEqual(['l1', 'l1']);
    await payAgain();
    expect(payouts()).toBe(1);
  });

  it('says it is paid before the read answers, and a read that still says «Draft» does not offer it again', async () => {
    const late = new Subject<HttpResponse<unknown>>();
    reread = () => late;
    await register();
    await press('صرف القرض الآن');
    expectPaid();
    late.next(new HttpResponse({ status: 200, body: detail('Draft') }));
    late.complete();
    await settle();
    expectPaid();
    await payAgain();
    expect(payouts()).toBe(1);
  });

  it('a refused payout says why, and can be tried again', async () => {
    payout = () => refused(409, { type: 'about:blank', title: 'Finance.Busy', status: 409, detail: 'الخدمة مشغولة، حاول بعد قليل.' });
    await register();
    await press('صرف القرض الآن');
    expect(words(byId('wizard-error'))).toBe('الخدمة مشغولة، حاول بعد قليل.');
    expect(byId('wizard-payout-done')).toBeNull();
    expect(status()).toBe('Draft');
    payout = () => ok({ transactionId: 't1', number: 'EXP_7' });
    await press('صرف القرض الآن');
    expectPaid();
    expect(payouts()).toBe(2);
  });

  it('a loan that waits to be activated names the button that does it, and is not paid here', async () => {
    registered = 'AwaitingApproval';
    await register();
    expect(words(byId('wizard-awaiting'))).toContain('افتح صفحته واضغط «تفعيل القرض»، ثم يمكن صرفه.');
    expect(payButton()).toBeNull();
    expect(byId('wizard-payout')).toBeNull();
  });

  it('a second loan to a borrower who still owes one is marked, promises no approval, and is paid out here too', async () => {
    others = [{ id: 'l0', number: 'LN_0', status: 'Active' }];
    await register();
    expect(words(root())).not.toContain('موافقة المدير');
    expect(payButton()).not.toBeNull();
    await press('صرف القرض الآن');
    expectPaid();
  });

  it('the found borrower who still owes a loan reads «قرض متزامن»', async () => {
    others = [{ id: 'l0', number: 'LN_0', status: 'Active' }];
    await search();
    expect(words(byId('wizard-concurrent'))).toBe('قرض متزامن على المستفيد قرض آخر لم يكتمل سداده.');
  });
});
