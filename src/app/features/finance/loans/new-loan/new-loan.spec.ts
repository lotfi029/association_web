import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { onDevice } from '@util/apple-device.fixture';
import { ToastBus } from '@util/toast-bus';
import { NewLoan, type NewLoanResult } from './new-loan';

type Reply = Observable<HttpResponse<unknown>>;
const ok = (body: unknown): Reply => of(new HttpResponse({ status: 200, body }));
const refused = (status: number, error: unknown = null): Reply => throwError(() => new HttpErrorResponse({ status, error }));
const problem = (code: string, detail: string, more: object = {}): Reply => refused(409, { type: 'about:blank', title: code, status: 409, detail, ...more });

const NID = '29001011234567';
const LOANS = '/api/finance/loans';
const LOAN = `${LOANS}/l1`;
const BORROWERS = '/api/finance/borrowers';
const borrower = { id: 'b1', fullName: 'سعاد علي', nationalId: NID, phone: null, centerNameAr: 'مركز', villageNameAr: 'قرية', isActive: true };
const EMPTY = 'ينقصه قبل الصرف';

/** The window over its own services and HTTP client; only the wire is faked. */
describe('NewLoan', () => {
  let fixture: ComponentFixture<NewLoan>;
  let calls: string[];
  let bodies: Record<string, unknown>[];
  let done: NewLoanResult[];
  let closed: number;
  /** The borrower's other loans. */
  let others: unknown[];
  let known: (typeof borrower)[];
  let accounts: unknown[];
  let status: string;
  /** What each call answers instead of its usual reply. */
  let answers: Record<string, () => Reply>;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const byId = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const button = (id: string): HTMLButtonElement => byId(id)!.querySelector('button')!;
  const count = (call: string): number => calls.filter((c) => c === call).length;
  const toasts = (): string[] => TestBed.inject(ToastBus).messages().map((m) => m.text);
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const press = async (id: string): Promise<void> => {
    button(id).click();
    await settle();
  };
  const field = (label: string): HTMLInputElement => {
    const own = [...root().querySelectorAll('label')].find((l) => words(l) === label);
    if (!own) throw new Error(`no field «${label}»`);
    return document.getElementById(own.htmlFor) as HTMLInputElement;
  };
  const type = async (label: string, value: string): Promise<void> => {
    const input = field(label);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  };
  const search = async (text: string): Promise<void> => {
    await type('الرقم القومي أو الاسم أو التليفون', text);
    await new Promise((r) => setTimeout(r, 320));
    await settle();
  };

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    document.body.innerHTML = '';
    calls = [];
    bodies = [];
    done = [];
    closed = 0;
    others = [];
    known = [borrower];
    accounts = [{ id: 'a1', number: 'AC_1', nameAr: 'خزينة', type: 'Cash' }];
    status = 'Draft';
    answers = {};
    const handle = (req: HttpRequest<unknown>): Reply => {
      const call = `${req.method} ${req.url}`;
      const draft = req.method === 'POST' && (req.body as { asDraft?: boolean } | null)?.asDraft === true;
      calls.push(draft ? `${call} asDraft` : call);
      if (req.method === 'POST') bodies.push(req.body as Record<string, unknown>);
      const own = answers[calls.at(-1)!];
      if (own) return own();
      switch (calls.at(-1)) {
        case `GET ${BORROWERS}`:
          return ok(known.filter((b) => b.nationalId === req.params.get('search') || b.fullName.includes(req.params.get('search') ?? '')));
        case `GET ${BORROWERS}/b1`:
          return ok({ borrower, status: 'NoFunding', loans: others });
        case `GET ${LOANS}/centers`:
          return ok([{ id: 'c1', nameAr: 'مركز', isActive: true }]);
        case `GET ${LOANS}/villages`:
          return ok([{ id: 'v1', centerId: 'c1', nameAr: 'قرية', isActive: true }]);
        case `GET ${LOANS}/projects`:
          return ok([{ id: 'j1', nameAr: 'مشروع', isActive: true }]);
        case `GET ${LOANS}/lookups/products`:
          return ok([{ id: 'p1', nameAr: 'تمويل', amount: 12000, discountRate: 0.1, months: 12, netDue: 10800, installment: 900, lastInstallment: 900 }]);
        case `GET ${LOANS}/lookups/accounts`:
          return ok(accounts);
        case `GET ${LOANS}/settings`:
          return ok({ daysToExecution: 7, lateGraceDays: 0 });
        case `POST ${LOANS}`:
        case `POST ${LOANS}/opening`:
          return ok({ id: 'l1' });
        case `POST ${LOAN}/payout`:
          status = 'Active';
          return ok({ transactionId: 't1', number: 'EXP_7' });
        case `POST ${LOAN}/payout asDraft`:
          status = 'PayoutPending';
          return ok({ transactionId: 't1', number: 'EXP_7' });
        case `GET ${LOAN}`:
          return ok({ loan: { id: 'l1', number: 'LN_1', status } });
        default:
          return NEVER;
      }
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => null } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
  });

  async function open(mode: 'new' | 'opening' = 'new'): Promise<void> {
    fixture = TestBed.createComponent(NewLoan);
    document.body.appendChild(root());
    fixture.componentInstance.registered.subscribe((r) => done.push(r));
    fixture.componentInstance.closed.subscribe(() => (closed += 1));
    fixture.componentRef.setInput('mode', mode);
    fixture.componentRef.setInput('open', true);
    await settle();
  }

  it('a known borrower: one press registers the loan and pays it out', async () => {
    await open();
    await search(NID);
    expect(words(byId('new-loan-found'))).toContain('سعاد علي');
    expect(words(byId('new-loan-sentence'))).toContain('يُصرف 12,000.00 ج.م. لـ سعاد علي من صندوق القرض الحسن');
    await press('quick-second');
    expect([count(`POST ${LOANS}`), count(`POST ${LOAN}/payout`), count(`POST ${LOAN}/payout asDraft`)]).toEqual([1, 1, 0]);
    expect(done).toEqual([{ id: 'l1', notice: null, refusal: null }]);
    expect(toasts().at(-1)).toBe('صُرف القرض ورُحّل المستند EXP_7');
  });

  it('«حفظ بلا صرف»: registered, and the payout waits, with the account or without one', async () => {
    await open();
    await search(NID);
    await press('dialog-save');
    expect([count(`POST ${LOAN}/payout asDraft`), count(`POST ${LOAN}/payout`)]).toEqual([1, 0]);
    expect(toasts().at(-1)).toBe('سُجّل القرض، ومستند الصرف ينتظر الترحيل');

    accounts = [...accounts, { id: 'a2', number: 'AC_2', nameAr: 'بنك', type: 'Bank' }];
    calls = [];
    fixture.destroy();
    await open();
    await search(NID);
    await press('dialog-save');
    expect(calls.filter((c) => c.startsWith('POST'))).toEqual([`POST ${LOANS}`, `POST ${LOAN}/payout asDraft`]);
    expect(bodies.at(-1)).toMatchObject({ accountId: null, asDraft: true });
    expect(done.at(-1)).toEqual({ id: 'l1', notice: null, refusal: null });
  });

  it('a refused payout: one loan, its payout waits, and the loan\'s window gets the reason', async () => {
    answers[`POST ${LOAN}/payout`] = () => problem('Finance.InsufficientBalance', 'رصيد الحساب لا يكفي.');
    await open();
    await search(NID);
    await press('quick-second');
    expect([count(`POST ${LOANS}`), count(`POST ${LOAN}/payout`), count(`POST ${LOAN}/payout asDraft`)]).toEqual([1, 1, 1]);
    expect(done).toHaveLength(1);
    expect(done[0].notice).toContain('سُجّل القرض ولم يُصرف: رصيد الحساب لا يكفي.');
    expect(done[0].notice).toContain('«صرف القرض»');
  });

  it.each([0, 500])('a payout with no answer (%i) that went through is no failure, and is not paid again', async (code) => {
    answers[`POST ${LOAN}/payout`] = () => {
      status = 'Active';
      return refused(code);
    };
    await open();
    await search(NID);
    await press('quick-second');
    expect(done).toEqual([{ id: 'l1', notice: null, refusal: null }]);
    expect([count(`POST ${LOAN}/payout`), count(`POST ${LOAN}/payout asDraft`)]).toEqual([1, 0]);
  });

  it('a loan that waits to be activated is kept, and says it was not paid out', async () => {
    status = 'AwaitingApproval';
    answers[`POST ${LOAN}/payout`] = () => problem('Loan.NotPayable', 'القرض ليس في حالة تسمح بالصرف.');
    await open();
    await search(NID);
    await press('quick-second');
    expect(count(`POST ${LOAN}/payout asDraft`)).toBe(0);
    expect(done[0].notice).toContain('سُجّل القرض ولم يُصرف');
  });

  it('a registration with no answer is looked for: the next press finds it and makes no second loan', async () => {
    answers[`POST ${LOANS}`] = () => refused(0);
    answers[`GET ${LOANS}`] = () => refused(0);
    await open();
    await search(NID);
    await press('quick-second');
    expect(done).toEqual([]);
    expect(words(byId('new-loan-error'))).toContain('لن يُسجَّل مرتين');
    const today = fixture.componentInstance['registrationDate']();
    answers[`GET ${LOANS}`] = () => ok([{ id: 'l1', registrationDate: today }]);
    await press('quick-second');
    expect([count(`POST ${LOANS}`), count(`POST ${LOAN}/payout`)]).toEqual([1, 1]);
    expect(done).toEqual([{ id: 'l1', notice: null, refusal: null }]);
  });

  it('two quick presses register once, and every field is off meanwhile', async () => {
    const late = new Subject<HttpResponse<unknown>>();
    answers[`POST ${LOANS}`] = () => late;
    await open();
    await search(NID);
    button('quick-second').click();
    button('quick-second').click();
    button('dialog-save').click();
    await settle();
    expect(root().querySelector<HTMLFieldSetElement>('fieldset')!.disabled).toBe(true);
    expect([button('quick-second').disabled, button('dialog-save').disabled, button('dialog-cancel').disabled]).toEqual([true, true, true]);
    late.next(new HttpResponse({ status: 200, body: { id: 'l1' } }));
    late.complete();
    await settle();
    expect([count(`POST ${LOANS}`), count(`POST ${LOAN}/payout`), done.length]).toEqual([1, 1, 1]);
  });

  it('says what is missing, and sends nothing', async () => {
    await open();
    await press('quick-second');
    expect(words(byId('new-loan-error'))).toBe(`${EMPTY}: المستفيد.`);
    await search('29001019999999');
    await press('quick-second');
    // The only centre and its only village pick themselves.
    expect(words(byId('new-loan-error'))).toBe(`${EMPTY}: الاسم.`);
    expect(calls.some((c) => c.startsWith('POST'))).toBe(false);
  });

  it('a national ID nobody has: the new borrower goes with the loan; a name nobody has asks for the ID', async () => {
    await open();
    await search('فلان');
    expect(words(byId('new-loan-nobody'))).toContain('اكتب الرقم القومي كاملًا');
    expect(byId('new-loan-new-borrower')).toBeNull();
    await search('29001019999999');
    await type('الاسم', 'منى حسن');
    await press('quick-second');
    expect(bodies[0]).toMatchObject({ borrowerId: null, newBorrower: { fullName: 'منى حسن', nationalId: '29001019999999', centerId: 'c1', villageId: 'v1' } });
    expect(done).toHaveLength(1);
  });

  it('a national ID that is taken picks its borrower; nothing is registered', async () => {
    known = [];
    answers[`POST ${LOANS}`] = () => problem('Loan.NationalIdTaken', 'مسجل', { borrowerId: 'b1' });
    await open();
    await search(NID);
    await type('الاسم', 'منى حسن');
    fixture.componentInstance['newVillage'].set('v1');
    await settle();
    await press('quick-second');
    expect(words(byId('new-loan-found'))).toContain('سعاد علي');
    expect(words(byId('new-loan-error'))).toContain('اخترنا المستفيد المسجل');
    expect(done).toEqual([]);
  });

  it('a stopped borrower takes no loan, and the note names the way out', async () => {
    answers[`GET ${BORROWERS}/b1`] = () => ok({ borrower: { ...borrower, isActive: false }, status: 'NoFunding', loans: [] });
    await open();
    await search(NID);
    expect(words(byId('new-loan-inactive'))).toContain('فعّله من «تعديل المستفيد»');
    await press('quick-second');
    expect(calls.some((c) => c.startsWith('POST'))).toBe(false);
  });

  it('the borrower who still owes a loan reads «قرض متزامن», with no approval promised, and is paid out too', async () => {
    others = [{ id: 'l0', number: 'LN_0', status: 'Active' }];
    await open();
    await search(NID);
    expect(words(byId('new-loan-concurrent'))).toBe('قرض متزامن على المستفيد قرض آخر لم يكتمل سداده.');
    expect(words(root())).not.toMatch(/موافقة المدير|ينتظر الاعتماد|كمسودة/);
    await press('quick-second');
    expect(done).toEqual([{ id: 'l1', notice: null, refusal: null }]);
  });

  it('a loan of the borrower opens in its own tab, so the form is not lost', async () => {
    others = [{ id: 'l0', number: 'LN_0', status: 'Active' }];
    await open();
    await search(NID);
    const link = byId('new-loan-found')!.querySelector('a')!;
    expect([link.getAttribute('href'), link.getAttribute('target')]).toEqual(['/finance/loans/l0', '_blank']);
  });

  it('in the app on the home screen of an iPhone, which has no tabs, nothing leads out of the form', async () => {
    const phone = onDevice('iPhone', { fromHomeScreen: true });
    onTestFinished(() => {
      phone.restore();
      vi.unstubAllGlobals();
    });
    others = [{ id: 'l0', number: 'LN_0', status: 'Active' }];
    await open();
    await search(NID);
    expect(words(byId('new-loan-found'))).toContain('LN_0');
    expect(root().querySelectorAll('a').length).toBe(0);
  });

  it('a guarantor with no name is refused', async () => {
    await open();
    await search(NID);
    fixture.componentInstance['guarantorPhone'].set('01012345678');
    await press('quick-second');
    expect(words(byId('new-loan-error'))).toBe(`${EMPTY}: اسم الضامن.`);
    expect(calls.some((c) => c.startsWith('POST'))).toBe(false);
  });

  it('«قرض قائم»: what was collected is checked and previewed; registered with no payout', async () => {
    await open('opening');
    expect(byId('quick-second')).toBeNull();
    expect(byId('new-loan-payout')).toBeNull();
    await search(NID);
    fixture.componentInstance['registrationDate'].set('2026-01-01');
    await type('ما تم تحصيله حتى الآن', '10800');
    expect(words(byId('opening-collected-message'))).toContain('أقل من صافي المستحق');
    await press('dialog-save');
    expect(calls.some((c) => c.startsWith('POST'))).toBe(false);
    for (const bad of ['-5', '10.005', 'x']) {
      await type('ما تم تحصيله حتى الآن', bad);
      expect(words(byId('opening-collected-message'))).toContain('غير سالب بمنزلتين عشريتين على الأكثر');
      await press('dialog-save');
    }
    expect(calls.some((c) => c.startsWith('POST'))).toBe(false);
    await type('ما تم تحصيله حتى الآن', '3600');
    const rows = [...byId('new-loan-preview')!.querySelectorAll('tbody tr')];
    expect([rows.length, rows.filter((r) => words(r).includes('مدفوع')).length]).toEqual([12, 4]);
    await press('dialog-save');
    expect(calls.filter((c) => c.startsWith('POST'))).toEqual([`POST ${LOANS}/opening`]);
    expect(bodies[0]).toMatchObject({ borrowerId: 'b1', collectedToDate: 3600 });
    expect(done).toEqual([{ id: 'l1', notice: null, refusal: null }]);
  });

  it('closing asks first once something is typed, and not before', async () => {
    await open();
    button('dialog-cancel').click();
    await settle();
    expect(closed).toBe(1);
    fixture.componentRef.setInput('open', false);
    await settle();
    fixture.componentRef.setInput('open', true);
    await settle();
    await search('سعاد');
    button('dialog-cancel').click();
    await settle();
    expect([closed, byId('dialog-discard') !== null]).toEqual([1, true]);
  });
});
