import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { FINANCE_REPORTS } from './finance-report-registry';
import { FinanceReportsPage } from './finance-reports-page';

type Reply = Observable<HttpResponse<unknown>>;
const ok = (body: unknown, total?: number): Reply =>
  of(new HttpResponse({ body, headers: new HttpHeaders(total === undefined ? {} : { 'X-Total-Count': String(total) }) }));

/** The page over its registry, through the real router and HTTP client; only the wire is faked. */
describe('FinanceReportsPage', () => {
  let answer: (req: HttpRequest<unknown>) => Reply | null;
  let calls: HttpRequest<unknown>[];
  let print: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    answer = () => null;
    calls = [];
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const handle = (req: HttpRequest<unknown>): Reply => {
      calls.push(req);
      if (req.url === '/api/finance/funds') return ok(['F1', 'F2'].map((id) => ({ id, code: id, nameAr: `صندوق ${id}`, kind: 'General', isActive: true })));
      if (req.url === '/api/finance/accounts') return ok([{ id: 'A1', nameAr: 'الخزينة', fundId: 'F1' }, { id: 'A2', nameAr: 'البنك', fundId: 'F2' }]);
      return answer(req) ?? NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'reports', component: FinanceReportsPage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => null } },
      ],
    });
  });
  afterEach(() => print.mockRestore());

  const open = async (query: string) => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/reports?m=finance&${query}`, FinanceReportsPage);
    const el = harness.routeNativeElement!;
    const settle = async () => {
      await new Promise((r) => setTimeout(r, 5));
      harness.detectChanges();
    };
    await settle();
    const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
    return { harness, el, settle, button };
  };
  const reportCalls = (path: string) => calls.filter((c) => c.url === `/api/finance/reports/${path}`);
  const address = () => TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams;

  it('every report opens with exactly its own filters in the row, required first', async () => {
    const { harness, el, settle } = await open('r=fund');
    for (const report of FINANCE_REPORTS) {
      await harness.navigateByUrl(`/reports?m=finance&r=${report.key}`);
      await settle();
      const wanted = [...report.filters.filter((f) => f.required), ...report.filters.filter((f) => !f.required)];
      const shown = [...el.querySelectorAll('[data-filter]')];
      expect(shown.map((f) => f.getAttribute('data-filter')), report.key).toEqual(wanted.map((f) => f.param));
      expect(shown.map((f) => f.querySelector('label')!.textContent!.trim()), report.key).toEqual(wanted.map((f) => f.label));
    }
  });

  it('opens with nothing set: the defaults are not a choice', async () => {
    const { button } = await open('r=register');
    expect(button('مسح التصفية')).toBeUndefined();
  });

  it('a report that needs an account asks for it, and sends nothing', async () => {
    const { el } = await open('r=account');
    expect(el.querySelector('[data-testid="report-missing"]')!.textContent).toContain('اختر الحساب لعرض التقرير.');
    expect(el.querySelector('[data-filter="accountId"]')).not.toBeNull();
    expect(reportCalls('account-statement')).toEqual([]);
  });

  it('another fund clears the account, which belongs to one fund', async () => {
    const { el, settle } = await open('r=register&f.fundId=F1&f.accountId=A1');
    const fund = el.querySelector<HTMLSelectElement>('[data-filter="fundId"] select')!;
    fund.value = 'F2';
    fund.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(address()['f.fundId']).toBe('F2');
    expect(address()['f.accountId']).toBeUndefined();
  });

  describe('«طباعة» of a paged report', () => {
    const doc = (i: number) => ({ number: `م-${i}`, type: 'Receipt', status: 'Posted', date: '2026-12-01', amount: 1, fundNameAr: 'صندوق', createdAtUtc: '2026-12-01T10:00:00Z' });
    /** 450 documents; the endpoint is 1-based with `size`. */
    const register = (req: HttpRequest<unknown>): Reply | null => {
      if (!req.url.endsWith('/register')) return null;
      const page = Number(req.params.get('page'));
      const size = Number(req.params.get('size'));
      const all = Array.from({ length: 450 }, (_, i) => doc(i + 1));
      return ok({ rows: all.slice((page - 1) * size, page * size), totalCount: 450 });
    };

    it('reads all its pages with the applied filters, then puts every row on paper', async () => {
      answer = register;
      const { el, settle, button } = await open('r=register&page=2&f.type=Receipt');
      let onPaper: string[] = [];
      print.mockImplementation(() => void (onPaper = [...el.querySelectorAll('tbody tr td:first-child')].map((c) => c.textContent!.trim())));
      const before = reportCalls('register').length;
      button('طباعة').click();
      await vi.waitFor(async () => {
        await settle();
        expect(print).toHaveBeenCalled();
      });
      const asked = reportCalls('register').slice(before);
      expect(asked.map((c) => `${c.params.get('page')}/${c.params.get('size')}/${c.params.get('type')}`)).toEqual(['1/200/Receipt', '2/200/Receipt', '3/200/Receipt']);
      expect(asked.some((c) => c.params.has('format'))).toBe(false);
      expect(onPaper.length).toBe(450);
      expect(onPaper[449]).toBe('م-450');
      window.dispatchEvent(new Event('afterprint'));
      await settle();
      expect(el.querySelectorAll('tbody tr').length).toBe(20);
      expect(address()['page']).toBe('2');
    });

    it('a page that fails shows the server\'s own message and prints nothing', async () => {
      answer = (req) =>
        req.params.get('size') === '200' && req.params.get('page') === '2'
          ? throwError(() => new HttpErrorResponse({ status: 503, error: { title: 'Finance.Busy', status: 503, detail: 'الخدمة مشغولة، حاول بعد قليل.' } }))
          : register(req);
      const { el, settle, button } = await open('r=register');
      button('طباعة').click();
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('[data-testid="report-print-error"]')!.textContent).toBe('الخدمة مشغولة، حاول بعد قليل.');
      });
      expect(print).not.toHaveBeenCalled();
      expect(el.querySelectorAll('tbody tr').length).toBe(20);
    });
  });
});
