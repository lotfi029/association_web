import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { CollectDialog } from './collect-dialog';

type Reply = Observable<HttpResponse<unknown>>;
const ok = (body: unknown): Reply => of(new HttpResponse({ status: 200, body }));
const LOAN = '/api/finance/loans/l1';
const COLLECT = `POST ${LOAN}/collections`;
/** Two of four installments of 900 are late, and the first has 300 already: 1,500 late, 2,700 this month, 3,300 left. */
const LOADED = {
  loan: {
    id: 'l1', number: 'LN_1', borrowerName: 'سعاد علي', centerNameAr: 'مركز', villageNameAr: 'قرية', status: 'Active', installmentAmount: 900,
    figures: { late: 2, amountThisMonth: 2700, remaining: 3300, firstUnpaid: '2026-10-10' },
  },
  schedule: [10, 11, 12, 13].map((m, i) => ({ seqNo: i + 1, dueDate: m > 12 ? '2027-01-10' : `2026-${m}-10`, amount: 900, paidAmount: i ? 0 : 300, state: 'Late' })),
  openingAsOfDate: null, writeOffs: [],
};

describe('CollectDialog', () => {
  let fixture: ComponentFixture<CollectDialog>;
  let calls: string[];
  let sent: unknown[];
  let saved: string[];
  let accounts: unknown[];
  let answer: () => Reply;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const byId = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const save = (): HTMLButtonElement => byId('dialog-save')!.querySelector('button')!;
  const amount = (): HTMLInputElement => root().querySelector<HTMLInputElement>('input[type="number"]')!;
  const settle = async (wait = 0): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r, i ? 0 : wait));
    }
    fixture.detectChanges();
  };
  const type = async (value: string): Promise<void> => {
    amount().value = value;
    amount().dispatchEvent(new Event('input'));
    await settle(320);
  };

  /** The API's walk: oldest first, refused above what is left. */
  const preview = (n: number): unknown => {
    let left = Math.min(n, 3300);
    const coverage = LOADED.schedule.flatMap((i) => {
      const applied = Math.min(left, i.amount - i.paidAmount);
      left -= applied;
      return applied > 0 ? [{ seqNo: i.seqNo, applied, completes: applied === i.amount - i.paidAmount, paidBefore: i.paidAmount }] : [];
    });
    return { scheduledInstallment: 900, nextInstallmentNo: 1, coverage, sentence: 'يغطي', installmentsLeftAfter: 2, remaining: 3300, pendingCollections: 0, remainingAfter: 3300 - n, check: n > 3300 ? 'Loan.Overpaid' : 'AmountDiffers' };
  };

  beforeEach(async () => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    localStorage.clear();
    calls = [];
    sent = [];
    saved = [];
    accounts = [{ id: 'a1', number: 'AC_1', nameAr: 'خزينة', type: 'Cash' }];
    answer = () => ok({ transactionId: 't1', number: 'INC_1', needsReview: false });
    const handle = (req: HttpRequest<unknown>): Reply => {
      const call = `${req.method} ${req.url}`;
      calls.push(call);
      if (call === `GET ${LOAN}`) return ok(LOADED);
      if (call === 'GET /api/finance/loans/lookups/accounts') return ok(accounts);
      if (call === `GET ${LOAN}/collections/preview`) return ok(preview(Number(req.params.get('amount'))));
      if (call !== COLLECT) return NEVER;
      sent.push(req.body);
      return answer();
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => 'e1' } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
  });

  async function open(): Promise<void> {
    fixture = TestBed.createComponent(CollectDialog);
    fixture.componentInstance.saved.subscribe((id) => saved.push(id));
    fixture.componentRef.setInput('request', { loanId: 'l1' });
    await settle();
    await settle(320);
  }

  it('suggests the late amount, says what it covers oldest first, and the button says it', async () => {
    await open();
    expect(amount().value).toBe('1500');
    expect(words(byId('collect-late'))).toContain('متأخر 1,500.00 ج.م.');
    expect(words(save())).toBe('تحصيل 1,500.00 ج.م.');
    expect([...byId('collect-coverage')!.querySelectorAll('dt, dd')].map(words)).toEqual(['باقي القسط 1 · 10/10/2026', '600.00 ج.م.', 'القسط 2 · 10/11/2026', '900.00 ج.م.']);
  });

  it('another amount shows what it covers before it is saved', async () => {
    await open();
    await type('1000');
    expect(words(byId('collect-coverage'))).toContain('القسط 2 · 10/11/2026400.00 ج.م. من 900.00 ج.م.');
    expect(sent).toEqual([]);
    save().click();
    await settle();
    expect(sent).toEqual([expect.objectContaining({ amount: 1000, accountId: 'a1' })]);
    expect(saved).toEqual(['l1']);
  });

  it('more than is left is refused here, with what is left', async () => {
    await open();
    await type('5000');
    expect(words(byId('collect-blocking'))).toContain('3,300.00 ج.م. فقط');
    expect(save().disabled).toBe(true);
    save().click();
    await settle();
    expect(sent).toEqual([]);
  });

  it.each(['10.005', '0', '-5'])('an amount that is not money (%s) is refused here, and nothing is asked or sent', async (bad) => {
    await open();
    const asked = calls.length;
    await type(bad);
    expect(words(byId('collect-amount-message'))).toBe('أدخل مبلغًا أكبر من صفر بمنزلتين عشريتين على الأكثر.');
    expect(save().disabled).toBe(true);
    save().click();
    await settle();
    expect([calls.length, sent]).toEqual([asked, []]);
    await type('10.05');
    expect([byId('collect-amount-message'), save().disabled]).toEqual([null, false]);
  });

  it('two quick presses collect once', async () => {
    await open();
    save().click();
    save().click();
    await settle();
    expect(sent).toHaveLength(1);
  });

  it('with several accounts it takes the last one used, else none', async () => {
    accounts = [...accounts, { id: 'a2', number: 'AC_2', nameAr: 'بنك', type: 'Bank' }];
    await open();
    expect(save().disabled).toBe(true);
    fixture.destroy();
    localStorage.setItem('ams.loans.collect.account.e1', 'a2');
    await open();
    save().click();
    await settle();
    expect(sent).toEqual([expect.objectContaining({ accountId: 'a2' })]);
  });

  it('the main box wins over the last one used', async () => {
    accounts = [...accounts, { id: 'a2', number: 'AC_2', nameAr: 'خزينة ٢', type: 'Cash', isMain: true }];
    localStorage.setItem('ams.loans.collect.account.e1', 'a1');
    await open();
    save().click();
    await settle();
    expect(sent).toEqual([expect.objectContaining({ accountId: 'a2' })]);
  });

  it('no answer: says it does not know, and reads the loan again', async () => {
    answer = () => throwError(() => new HttpErrorResponse({ status: 0 }));
    await open();
    const before = calls.filter((c) => c === `GET ${LOAN}`).length;
    save().click();
    await settle();
    expect(words(byId('collect-error'))).toContain('لا نعرف هل سُجّل التحصيل');
    expect(calls.filter((c) => c === `GET ${LOAN}`)).toHaveLength(before + 1);
    expect(saved).toEqual([]);
  });
});
