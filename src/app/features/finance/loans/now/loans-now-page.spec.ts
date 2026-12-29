import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { FinancePermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { addDays, todayCairo } from '@util/date';
import { LoansNowPage } from './loans-now-page';

type Reply = Observable<HttpResponse<unknown>>;
const LOANS = '/api/finance/loans';
const { View, Manage, Collect, Setup } = FinancePermissions.Loans;
const day = (n: number): string => addDays(todayCairo(), n);

const loan = (id: string, status: string, figures: object = {}, patch: object = {}) => ({
  id, number: `LN_${id}`, borrowerId: `b-${id}`, borrowerName: `مستفيد ${id}`, nationalId: `2900101000000${id}`, phone: '01012345678', centerNameAr: 'سنورس',
  villageNameAr: 'فيديمين', productNameAr: 'تمويل', amount: 12000, installmentCount: 12, installmentAmount: 900, lastInstallmentAmount: 900, status, isOpeningBalance: false,
  figures: { remaining: 9000, paidCount: 1, late: 0, requiredThisMonth: 1, amountThisMonth: 900, paidThisMonth: 0, firstUnpaid: null, displayStatus: 'Regular', ...figures },
  ...patch,
});

/** «المطلوب الآن» over its own service, router and HTTP client; only the wire is faked. */
describe('LoansNowPage', () => {
  let loans: Record<string, unknown[]>;
  let held: readonly string[];
  let failing: boolean;
  let calls: HttpRequest<unknown>[];

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    failing = false;
    calls = [];
    held = [View, Manage, Collect, Setup];
    loans = {
      Active: [
        loan('1', 'Active', { firstUnpaid: day(3) }),
        loan('2', 'Active', { firstUnpaid: day(-20), late: 1, displayStatus: 'Late' }, { phone: null }),
        loan('3', 'Active', { firstUnpaid: day(-60), late: 2, displayStatus: 'Late' }),
        loan('4', 'Active', { firstUnpaid: day(8) }),
      ],
      Draft: [loan('5', 'Draft')],
      AwaitingApproval: [loan('6', 'AwaitingApproval', {}, { isOpeningBalance: true })],
      PayoutPending: [],
    };
    const handle = (req: HttpRequest<unknown>): Reply => {
      calls.push(req);
      if (req.method === 'POST' && req.url.endsWith('/contacts')) return of(new HttpResponse({ status: 201, body: { id: 'c1' } }));
      if (req.url === `${LOANS}/readiness`) return of(new HttpResponse({ body: { loanFundId: 'f', inScope: true, activeAccounts: 1, availableBalance: 1, largestAccountAvailable: 1, activeProducts: 1, centersWithActiveVillage: 1, activeProjects: 1 } }));
      if (req.url === LOANS) {
        if (failing) return throwError(() => new HttpErrorResponse({ status: 500, error: null }));
        const rows = loans[req.params.get('lifecycle') ?? ''] ?? [];
        return of(new HttpResponse({ body: rows, headers: new HttpHeaders({ 'X-Total-Count': String(rows.length) }) }));
      }
      if (/\/(centers|villages|projects|products)$/.test(req.url)) return of(new HttpResponse({ body: [] }));
      return NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'finance/loans', component: LoansNowPage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)), employeeId: () => null } },
      ],
    });
  });

  const open = async (query = '') => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/finance/loans${query}`, LoansNowPage);
    const el = harness.routeNativeElement!;
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r));
        harness.detectChanges();
      }
    };
    await settle();
    const row = (id: string) => el.querySelector<HTMLElement>(`tr[data-row-id="${id}"]`);
    const order = () => [...el.querySelectorAll('tr [data-loan]')].map((r) => r.getAttribute('data-loan'));
    const press = async (target: Element | null | undefined) => {
      (target?.querySelector('button') ?? (target as HTMLElement)).click();
      await settle();
    };
    return { el, row, order, press, settle };
  };

  it('holds the late, the due within 7 days and the waiting, the most late first', async () => {
    const { order, el } = await open();
    expect(order()).toEqual(['LN_3', 'LN_2', 'LN_1', 'LN_5', 'LN_6']);
    expect([...el.querySelectorAll('[data-view]')].map((v) => v.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['الكل 5', 'متأخر 2', 'خلال 7 أيام 1', 'ينتظر الصرف أو التفعيل 2']);
  });

  it('each row has its own button', async () => {
    const { row } = await open();
    const next = (id: string) => row(id)!.querySelector('[data-next]')!;
    expect(['3', '1', '5', '6'].map((id) => `${next(id).getAttribute('data-next')} ${next(id).textContent!.trim()}`)).toEqual(['collect تحصيل قسط', 'collect تحصيل قسط', 'payout صرف القرض', 'activate تفعيل القرض']);
  });

  it('a ready list, the centre and the village are read from the URL and written to it', async () => {
    const { order, el, press } = await open('?tab=dashboard&center=c1&village=v1&show=wait');
    expect(order()).toEqual(['LN_5', 'LN_6']);
    expect(calls.filter((c) => c.url === LOANS).every((c) => c.params.get('centerId') === 'c1' && c.params.get('villageId') === 'v1')).toBe(true);
    await press(el.querySelector('[data-view="late"]'));
    expect(order()).toEqual(['LN_3', 'LN_2']);
    expect(TestBed.inject(Router).url).toBe('/finance/loans?tab=dashboard&center=c1&village=v1&show=late');
  });

  it('a row with a phone calls and writes; one with none says so and offers «تعديل المستفيد»', async () => {
    const { row } = await open();
    expect(row('3')!.querySelector('[data-testid="tel-link"]')!.getAttribute('href')).toBe('tel:01012345678');
    expect(row('3')!.querySelector('[data-testid="wa-link"]')!.getAttribute('href')).toBe('https://wa.me/201012345678');
    expect(row('2')!.textContent).toContain('لا يوجد رقم');
    expect(row('2')!.querySelector('[data-testid="worklist-edit-borrower"]')).not.toBeNull();
  });

  it('«نتيجة التواصل» is sent with the reason of the row, and shown on it', async () => {
    const { row, press } = await open();
    for (const [id, reason] of [['3', 'Overdue'], ['1', 'DueThisMonth']]) {
      await press(row(id)!.querySelector('[data-testid="contact-toggle"]'));
      await press(row(id)!.querySelector('[data-outcome="Promised"]'));
      const sent = calls.filter((c) => c.method === 'POST').at(-1)!;
      expect(sent.url).toBe(`${LOANS}/${id}/contacts`);
      expect(sent.body).toMatchObject({ reason, outcome: 'Promised' });
      expect(row(id)!.querySelector('[data-testid="last-contact"]')).not.toBeNull();
    }
    expect(row('5')!.querySelector('[data-testid="contact-toggle"]')).toBeNull();
  });

  it('a reader sees the rows with no button that would be refused', async () => {
    held = [View];
    const { order, el } = await open();
    expect(order()).toHaveLength(5);
    expect(el.querySelectorAll('[data-next], [data-testid="contact-toggle"], [data-testid="worklist-edit-borrower"], [data-testid="dash-collect"], [data-testid="now-new-loan"]')).toHaveLength(0);
  });

  it('a failed read says so, never an empty list', async () => {
    failing = true;
    const { el, order } = await open();
    expect(order()).toEqual([]);
    expect(el.querySelector('[data-testid="now-none"]')).toBeNull();
    expect(el.querySelector('[data-testid="now-error"]')).not.toBeNull();
  });
});
