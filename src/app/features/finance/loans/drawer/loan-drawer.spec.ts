import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions as P } from '@core/permissions/permissions';
import type { LoanWriteOffItem } from '@data/finance/models/loan.model';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { TypedWork } from '@ui/overlay/typed-work';
import { GETS_A_PDF, onDevice, PRINTS_ITSELF } from '@util/apple-device.fixture';
import { fileToSave } from '@util/file-to-save';
import { LoanDrawer } from './loan-drawer';

type Reply = Observable<HttpResponse<unknown>>;
const ok = (body: unknown): Reply => of(new HttpResponse({ status: 200, body }));
const LOAN = '/api/finance/loans/l1';

const short = new HttpErrorResponse({
  status: 409,
  error: {
    status: 409, title: 'Finance.FundShort', detail: '', fundName: 'صندوق القرض الحسن', has: 100, needed: 3600, missing: 3500, after: -3500, canTakeRest: true, canGoBelowZero: false, reason: null,
    generalName: 'صندوق الخير العام', generalHas: 9000, generalAfter: 5500, generalBelowZero: false,
  },
});

const schedule = (paid: number) => Array.from({ length: 4 }, (_, i) => ({ seqNo: i + 1, dueDate: `2026-${String(i + 6).padStart(2, '0')}-10`, amount: 900, paidAmount: i < paid ? 900 : 0, state: i < paid ? 'Paid' : i < paid + 2 ? 'Late' : 'Upcoming' }));
const off = (id: string, reversed = false): LoanWriteOffItem => ({
  id, date: '2026-12-20', amount: 1800, reason: `سبب ${id}`, hasAttachment: true, attachmentFileName: 'قرار.pdf', writtenOffBy: 'e', writtenOffByName: 'منى', writtenOffAtUtc: '2026-12-20T09:00:00Z',
  reversal: reversed ? { date: '2026-12-21', reason: 'خطأ', reversedBy: 'e', reversedByName: 'سامي', reversedAtUtc: '2026-12-21T09:00:00Z' } : null,
});

/** The loan's window over its own services and HTTP client; only the wire is faked. */
describe('LoanDrawer', () => {
  let fixture: ComponentFixture<LoanDrawer>;
  let calls: string[];
  let sent: unknown[];
  let status: string;
  let payoutAccountId: string | null;
  let writeOffs: LoanWriteOffItem[];
  let held: (p: string) => boolean;
  let answers: Record<string, () => Reply>;
  let closed: number;
  let opening: boolean;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const byId = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const posts = (): string[] => calls.filter((c) => !c.startsWith('GET'));
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const press = async (id: string): Promise<void> => {
    (byId(id)!.querySelector('button') ?? byId(id)!).click();
    await settle();
  };
  const choose = async (action: string): Promise<void> => {
    root().querySelector<HTMLButtonElement>(`[data-action-id="${action}"]`)!.click();
    await settle();
  };
  const write = async (value: string): Promise<void> => {
    const area = byId('drawer-window')!.querySelector('textarea')!;
    area.value = value;
    area.dispatchEvent(new Event('input'));
    await settle();
  };

  const detail = (): unknown => {
    const paid = 2;
    const writtenOff = status === 'WrittenOff' ? 1800 : 0;
    return {
      loan: {
        id: 'l1', number: 'LN_1', borrowerId: 'b1', borrowerName: 'سعاد علي', nationalId: '29001011234567', phone: null, centerNameAr: 'مركز', villageNameAr: 'قرية', projectId: 'j1', projectNameAr: 'مشروع',
        productNameAr: 'تمويل', amount: 4000, discountRate: 0.1, discountAmount: 400, netDue: 3600, installmentCount: 4, installmentAmount: 900, lastInstallmentAmount: 900, registrationDate: '2026-05-01',
        executionDateOverride: null, executionDate: '2026-05-10', status, isConcurrent: false, writtenOffAmount: writtenOff, guarantorName: null, guarantorNationalId: null, guarantorPhone: null,
        payoutTransactionId: 't1', isOpeningBalance: opening, openingAsOfDate: null,
        figures: { collected: 1800, remaining: 1800 - writtenOff, paidCount: paid, remainingCount: 2, paymentRatio: 0.5, dueToDate: 4, late: 2, requiredThisMonth: 2, amountThisMonth: 1800, paidThisMonth: 0, firstUnpaid: '2026-08-10', lastInstallmentDate: '2026-09-10', displayStatus: 'Late' },
      },
      payoutNumber: 'EXP_7', payoutAccountId, cancelReason: null, notes: null, schedule: schedule(paid), payments: [], contacts: [], writeOffs, openingCollected: 0, openingAsOfDate: opening ? '2026-06-01' : null, openingLine: null,
    };
  };

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    calls = [];
    sent = [];
    status = 'Active';
    payoutAccountId = 'a1';
    writeOffs = [];
    held = () => true;
    answers = {};
    closed = 0;
    opening = false;
    const handle = (req: HttpRequest<unknown>): Reply => {
      const call = `${req.method} ${req.url}`;
      calls.push(call);
      if (req.method !== 'GET') sent.push(req.body);
      if (answers[call]) return answers[call]();
      return call === `GET ${LOAN}` ? ok(detail()) : NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: (p: string) => held(p), hasAny: (ps: string[]) => ps.some((p) => held(p)), employeeId: () => null } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
  });

  async function open(notice: string | null = null, refusal: unknown = null): Promise<void> {
    fixture = TestBed.createComponent(LoanDrawer);
    fixture.componentInstance.closed.subscribe(() => (closed += 1));
    fixture.componentRef.setInput('notice', notice);
    fixture.componentRef.setInput('refusal', refusal);
    fixture.componentRef.setInput('loanId', 'l1');
    await settle();
  }

  it('says what is late, the three figures, and every installment with its status', async () => {
    await open();
    expect(words(byId('loan-box'))).toContain('متأخر 1,800.00 ج.م.');
    expect(['kpi-amount', 'kpi-collected', 'kpi-remaining'].map((id) => words(byId(id)))).toEqual(['3,600.00 ج.م.', '1,800.00 ج.م.', '1,800.00 ج.م.']);
    expect(words(byId('fig-amount'))).toBe('4,000.00 ج.م.');
    const rows = (): string[] => [...byId('loan-schedule')!.querySelectorAll('tbody tr')].map(words);
    expect([rows().length, rows()[0]]).toEqual([3, expect.stringContaining('1–2')]);
    await press('schedule-expand');
    expect(rows()).toHaveLength(4);
    expect(root().querySelector('[role="tab"]')).toBeNull();
  });

  it('a reader has no main button, and only prints or takes the statement as a file', async () => {
    held = (p) => p === P.Loans.View;
    await open();
    expect(byId('loan-main')).toBeNull();
    expect([...root().querySelectorAll('[data-action-id]')].map((e) => e.getAttribute('data-action-id'))).toEqual(['pdf', 'print']);
    await choose('pdf');
    expect([posts(), sent]).toEqual([[`POST /api/finance/loans/export`], [{ ids: ['l1'], format: 'pdf' }]]);
  });

  describe('«طباعة الكشف»', () => {
    let restore: () => void;
    let printed: number;
    beforeEach(() => {
      printed = 0;
      vi.stubGlobal('print', () => printed++);
    });
    afterEach(() => {
      restore();
      vi.unstubAllGlobals();
      fileToSave.set(null);
    });

    it.each(GETS_A_PDF)('%s, from the home screen %s: the server makes the PDF once, and it waits for the share sheet', async (device, fromHomeScreen) => {
      ({ restore } = onDevice(device, { fromHomeScreen }));
      const answer = new Subject<HttpResponse<unknown>>();
      answers[`POST ${LOAN.replace('/l1', '/export')}`] = () => answer;
      await open();
      await choose('print');
      await choose('print');
      expect([posts(), sent]).toEqual([['POST /api/finance/loans/export'], [{ ids: ['l1'], format: 'pdf' }]]);
      answer.next(new HttpResponse({ body: new Blob(['%PDF'], { type: 'application/pdf' }) }));
      answer.complete();
      await settle();
      expect([fileToSave()?.use, fileToSave()?.file.type, printed]).toEqual(['print', 'application/pdf', 0]);
    });

    it('a window closed while the PDF is made drops it', async () => {
      ({ restore } = onDevice('iPhone', { fromHomeScreen: false }));
      const answer = new Subject<HttpResponse<unknown>>();
      answers[`POST ${LOAN.replace('/l1', '/export')}`] = () => answer;
      await open();
      await choose('print');
      fixture.componentRef.setInput('loanId', null);
      await settle();
      answer.next(new HttpResponse({ body: new Blob(['%PDF'], { type: 'application/pdf' }) }));
      answer.complete();
      await settle();
      expect(fileToSave()).toBeNull();
    });

    it.each(PRINTS_ITSELF)('%s, from the home screen %s: the browser prints, as before', async (device, fromHomeScreen) => {
      ({ restore } = onDevice(device, { fromHomeScreen }));
      await open();
      await choose('print');
      expect([printed, posts(), fileToSave()]).toEqual([1, [], null]);
    });
  });

  it('a waiting payout is posted by «صرف القرض», once, and the loan is read again', async () => {
    status = 'PayoutPending';
    const answer = new Subject<HttpResponse<unknown>>();
    answers[`POST ${LOAN}/payout/post`] = () => answer;
    await open('سُجّل القرض ولم يُصرف');
    expect(words(byId('loan-action-error'))).toBe('سُجّل القرض ولم يُصرف');
    expect(words(byId('loan-main'))).toBe('صرف القرض');
    const main = byId('loan-main')!.querySelector('button')!;
    main.click();
    main.click();
    await settle();
    expect(main.disabled).toBe(true);
    status = 'Active';
    answer.next(new HttpResponse({ status: 200, body: null }));
    answer.complete();
    await settle();
    expect(posts()).toEqual([`POST ${LOAN}/payout/post`]);
    expect(words(byId('loan-main'))).toBe('تحصيل قسط');
    expect(byId('loan-action-error')).toBeNull();
  });

  it('a waiting payout with no account asks for the account alone, then posts from it', async () => {
    status = 'PayoutPending';
    payoutAccountId = null;
    answers['GET /api/finance/loans/lookups/accounts'] = () => ok(['a1', 'a2'].map((id) => ({ id, number: id, nameAr: `خزينة ${id}`, type: 'Cash' })));
    answers[`POST ${LOAN}/payout/post`] = () => {
      status = 'Active';
      return ok(null);
    };
    await open();
    expect(words(byId('loan-box'))).toContain('ينتظر اختيار الحساب');
    byId('loan-main')!.querySelector('button')!.click();
    await settle();
    expect(byId('loan-payout-form')!.querySelectorAll('ams-field')).toHaveLength(1);
    await press('loan-payout-save');
    expect([posts(), words(byId('loan-action-error'))]).toEqual([[], 'اختر الحساب الذي يُصرف منه القرض.']);
    fixture.debugElement.query((e) => e.name === 'app-loan-action').componentInstance.account.set('a2');
    await press('loan-payout-save');
    expect([posts(), sent]).toEqual([[`POST ${LOAN}/payout/post`], [{ accountId: 'a2', consent: null }]]);
    expect(words(byId('loan-main'))).toBe('تحصيل قسط');
  });

  it.each([['by «صرف القرض»', null], ['by the window that registered the loan', short]])('a payout its fund cannot pay, met %s, takes the rest from the general fund here', async (_how, refusal) => {
    status = 'PayoutPending';
    answers[`POST ${LOAN}/payout/post`] = () => throwError(() => short);
    await open(null, refusal);
    if (!refusal) await press('loan-main');
    expect(words(byId('fund-offer'))).toContain('3,500.00');
    const before = posts().length;
    answers[`POST ${LOAN}/payout/post`] = () => {
      status = 'Active';
      return ok(null);
    };
    await press('fund-offer-take');
    expect(posts()).toHaveLength(before + 1);
    expect(sent.at(-1)).toMatchObject({ consent: { missing: 3500, fromGeneral: true, generalBelowZero: false } });
    expect([byId('fund-offer'), words(byId('loan-main'))]).toEqual([null, 'تحصيل قسط']);
  });

  it('another date after the question is another payout: the offer goes', async () => {
    status = 'Draft';
    payoutAccountId = null;
    answers['GET /api/finance/loans/lookups/accounts'] = () => ok([{ id: 'a1', number: 'FAC_1', nameAr: 'الخزينة', type: 'Cash', isMain: true }]);
    answers[`POST ${LOAN}/payout`] = () => throwError(() => short);
    await open();
    await press('loan-main');
    const account = root().querySelector<HTMLSelectElement>('app-loan-action select')!;
    account.value = 'a1';
    account.dispatchEvent(new Event('change'));
    await settle();
    await press('loan-payout-save');
    expect(byId('fund-offer')).not.toBeNull();
    const reference = root().querySelector<HTMLInputElement>('app-loan-action input:not([type="date"])')!;
    reference.value = 'شيك 7';
    reference.dispatchEvent(new Event('input'));
    await settle();
    expect(byId('fund-offer')).toBeNull();
  });

  it('«ليس الآن»: the payout waits, and nothing more is sent', async () => {
    status = 'PayoutPending';
    await open(null, short);
    await press('fund-offer-decline');
    expect([byId('fund-offer'), posts()]).toEqual([null, []]);
  });

  it('the write-off asks for its reason here, says it is at once, and sends the reason', async () => {
    answers[`POST ${LOAN}/write-off`] = () => {
      status = 'WrittenOff';
      writeOffs = [off('w1')];
      return ok({ id: 'w1' });
    };
    await open();
    await choose('writeoff');
    expect(words(byId('loan-writeoff-warning'))).toContain('لا يُطالَب المقترض به بعد ذلك، ولا يتحرك مال');
    expect(words(byId('loan-writeoff-warning'))).toContain('1,800.00');
    await press('loan-writeoff-save');
    expect([posts(), words(byId('loan-action-error'))]).toEqual([[], 'اكتب سبب الإعفاء.']);
    await write('  وفاة المقترض ');
    await press('loan-writeoff-save');
    expect((sent[0] as FormData).get('reason')).toBe('وفاة المقترض');
    expect(words(byId('loan-box'))).toContain('أُعفي من الباقي 1,800.00 ج.م.');
    expect(byId('loan-main')).toBeNull();
    expect(words(byId('loan-writeoffs'))).toContain('منى');
  });

  it('only the write-off that stands is reversed, with a reason, by who may', async () => {
    status = 'WrittenOff';
    writeOffs = [off('w2'), off('w1', true)];
    await open();
    expect(root().querySelectorAll('[data-testid="loan-writeoff-reverse"]')).toHaveLength(1);
    await press('loan-writeoff-reverse');
    await write('أخطأنا');
    answers[`POST ${LOAN}/write-offs/w2/reverse`] = () => ok(null);
    await press('loan-reverse-save');
    expect([posts(), sent]).toEqual([[`POST ${LOAN}/write-offs/w2/reverse`], [{ reason: 'أخطأنا' }]]);

    fixture.destroy();
    held = (p) => p !== P.Loans.WriteOff;
    await open();
    expect(byId('loan-writeoffs')).not.toBeNull();
    expect(byId('loan-writeoff-reverse')).toBeNull();
  });

  const fill = async (label: string, value: string): Promise<void> => {
    const own = [...root().querySelectorAll('label')].find((l) => words(l) === label)!;
    const input = root().querySelector<HTMLInputElement>(`#${own.htmlFor}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  };

  it.each([
    ['الرقم القومي للضامن', '29001011234567'],
    ['تليفون الضامن', '01012345678'],
  ])('a guarantor with «%s» and no name is not dropped: the edit is refused', async (label, value) => {
    status = 'Draft';
    answers[`PUT ${LOAN}`] = () => ok(null);
    await open();
    await choose('edit');
    await fill(label, value);
    await press('loan-edit-save');
    expect([posts(), words(byId('loan-action-error'))]).toEqual([[], 'ينقصه قبل الحفظ: اسم الضامن.']);
    await fill('اسم الضامن', 'سامي');
    await press('loan-edit-save');
    expect(sent).toEqual([expect.objectContaining({ guarantor: expect.objectContaining({ name: 'سامي' }) })]);
    expect(JSON.stringify(sent)).toContain(value);
  });

  it.each(['-5', '10.005', ''])('the opening figures: collected so far «%s» is not money, and is refused', async (bad) => {
    opening = true;
    await open();
    await choose('opening');
    await fill('ما تم تحصيله حتى الآن', bad);
    await press('loan-opening-save');
    expect(posts()).toEqual([]);
    expect(words(byId('loan-action-error'))).toContain('غير سالب بمنزلتين عشريتين على الأكثر');
  });

  it('closing with something typed asks first', async () => {
    await open();
    await choose('writeoff');
    await press('loan-back');
    expect(byId('loan-writeoff-form')).toBeNull();
    await choose('writeoff');
    await write('وفاة');
    expect(TestBed.inject(TypedWork).any()).toBe(true);
    await press('drawer-close');
    expect(closed).toBe(0);
    [...root().querySelectorAll('button')].find((b) => words(b) === 'تجاهل التغييرات')!.click();
    await settle();
    expect(closed).toBe(1);
  });
});
