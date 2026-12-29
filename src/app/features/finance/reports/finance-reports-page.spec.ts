import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { datePresetRange, todayCairo } from '@core/date/date';
import { RECORD_WINDOW,RecordRef } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { TYPING_DELAY_MS } from '@core/report/report-query';
import { shown } from '@util/shown.fixture';
import { FINANCE_REPORTS, findFinanceReport } from './finance-report-registry';
import { FinanceReportsPage } from './finance-reports-page';

type Reply = Observable<HttpResponse<unknown>>;
const ok = (body: unknown, total?: number): Reply =>
  of(new HttpResponse({ body, headers: new HttpHeaders(total === undefined ? {} : { 'X-Total-Count': String(total) }) }));

/** The page over its registry, through the real router and HTTP client; only the wire is faked. */
describe('FinanceReportsPage', () => {
  let answer: (req: HttpRequest<unknown>) => Reply | null;
  let calls: HttpRequest<unknown>[];
  let print: ReturnType<typeof vi.spyOn>;
  let opened: RecordRef[];

  beforeEach(() => {
    answer = () => null;
    calls = [];
    opened = [];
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
        { provide: RECORD_WINDOW, useValue: { open: (ref: RecordRef) => opened.push(ref) } },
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

  it('another fund keeps the account, which serves every fund', async () => {
    const { el, settle } = await open('r=register&f.fundId=F1&f.accountId=A1');
    const fund = el.querySelector<HTMLSelectElement>('[data-filter="fundId"] select')!;
    fund.value = 'F2';
    fund.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(address()['f.fundId']).toBe('F2');
    expect(address()['f.accountId']).toBe('A1');
  });

  it('a change names the header fund in the address though it is «كل الصناديق» for this user', async () => {
    const { el, settle } = await open('r=register');
    const type = el.querySelector<HTMLSelectElement>('[data-filter="type"] select')!;
    type.value = 'Income';
    type.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(address()).toMatchObject({ 'f.type': 'Income', 'f.fundId': '' });
    expect(address()['f.from']).toMatch(/^\d{4}-\d{2}-01$/);
    expect(address()['f.accountId']).toBeUndefined();
  });

  it('a ready period of the summary is one request and stays marked; other dates mark none; no other report has them', async () => {
    const { harness, el, settle } = await open('r=summary');
    const marked = () => [...el.querySelectorAll('[data-testid="report-preset"] [aria-checked="true"]')].map((b) => b.getAttribute('data-segment'));
    expect(marked()).toEqual(['thisMonth']);
    const before = reportCalls('summary').length;
    el.querySelector<HTMLButtonElement>('[data-testid="report-preset"] [data-segment="lastMonth"]')!.click();
    await settle();
    await settle();
    const { from, to } = datePresetRange('lastMonth', todayCairo());
    expect(address()).toMatchObject({ 'f.from': from, 'f.to': to });
    expect(reportCalls('summary').slice(before).map((c) => [c.params.get('from'), c.params.get('to')])).toEqual([[from, to]]);
    expect(marked()).toEqual(['lastMonth']);
    await harness.navigateByUrl('/reports?m=finance&r=summary&f.from=2026-01-05&f.to=2026-01-09');
    await settle();
    expect(marked()).toEqual([]);
    await harness.navigateByUrl('/reports?m=finance&r=cash');
    await settle();
    expect(el.querySelector('[data-testid="report-preset"]')).toBeNull();
  });

  it('a paged report asks once for the rows the window holds, and offers at most the 200 its endpoint gives', async () => {
    answer = (req) => (/register|account-statement/.test(req.url) ? ok({ rows: [], totalCount: 450 }) : null);
    const { harness, el, settle } = await open('r=fund');
    for (const [report, path] of [['register', 'register'], ['account&f.accountId=A1&f.from=2026-12-01&f.to=2026-12-20', 'account-statement']]) {
      await harness.navigateByUrl(`/reports?m=finance&r=${report}`);
      await settle();
      await settle();
      expect(reportCalls(path).length, path).toBe(1);
      expect(reportCalls(path)[0].params.get('page')).toBe('1');
      const buttons = [...el.querySelectorAll('[data-testid="list-pager"] [role="group"] button')].map((b) => b.textContent!.trim());
      expect(buttons).toEqual([`حسب الشاشة (${reportCalls(path)[0].params.get('size')})`, '20', '100', '200']);
    }
  });

  describe('the columns', () => {
    const names = (el: Element) => [...el.querySelectorAll('tbody td:first-child .ams-name > *')].map((x) => x.textContent);
    const press = async (el: Element, label: string, settle: () => Promise<void>) => {
      [...el.querySelectorAll<HTMLElement>('th .ams-sort')].find((b) => b.textContent!.includes(label))!.click();
      await settle();
    };

    it('the balances have the account first with its number under it; each fund sorts alone, its total last', async () => {
      const account = (n: number, nameAr: string, balance: number) => ({ accountId: `a${n}`, number: `AC-${n}`, nameAr, type: 'Cash', isActive: n !== 2, balance });
      const fund = (id: string) => ({ fundId: id, fundNameAr: id, cash: 0, bank: 0, total: 5, accounts: [account(1, 'خزينة', 1000), account(2, 'بنك', -5)] });
      answer = (req) => (req.url.endsWith('/balances') ? ok({ asOf: '2026-12-20', cashTotal: 0, bankTotal: 0, total: 0, funds: [fund('F1'), fund('F2')] }) : null);
      const { el, settle } = await open('r=balances');
      await settle();
      const tables = () => [...el.querySelectorAll('ams-table')];
      expect(names(tables()[1])).toEqual(['خزينة', 'AC-1', 'بنك', 'AC-2']);
      await press(tables()[1], 'الرصيد', settle);
      expect(names(tables()[0])).toEqual(['خزينة', 'AC-1', 'بنك', 'AC-2']);
      expect(names(tables()[1])).toEqual(['بنك', 'AC-2', 'خزينة', 'AC-1']);
      expect(address()['sort']).toBe('2.balance');
      expect(tables()[1].querySelector('tfoot td')!.textContent!.trim()).toBe('الإجمالي');
      expect([...tables()[1].querySelectorAll('ams-pill')].map((p) => p.textContent!.trim())).toEqual(['معطّل', 'نشط']);
      tables()[1].querySelector<HTMLElement>('.ams-name .ams-opener')!.click();
      expect(opened).toEqual([{ kind: 'account', id: 'a2' }]);
    });

    const doc = { id: 't1', number: 'TX-1', type: 'Income', status: 'Approved', date: '2026-12-01', amount: 1, fundNameAr: 'صندوق', source: 'Kitchen', createdAtUtc: '2026-12-01T10:00:00Z' };
    const sorting = (el: Element) => [...el.querySelectorAll('th .ams-sort')].map((b) => b.textContent!.replace(/[↕↑↓]/, '').trim());

    it('the register has the document first, its state in a pill, and every title but «المصدر» sorts, who did it included', async () => {
      answer = (req) => (req.url.endsWith('/register') ? ok({ rows: [doc], totalCount: 1 }) : null);
      const { el, settle } = await open('r=register');
      await settle();
      expect(names(el)[1]).toBe('TX-1');
      expect(el.querySelector('tbody .ams-pill--success')).not.toBeNull();
      expect(sorting(el)).toEqual(['المستند', 'الحالة', 'التاريخ', 'المبلغ', 'الصندوق', 'الحساب', 'البند', 'آلي', 'يحتاج مراجعة', 'أنشأه', 'أرسله', 'رحّله', 'رفضه', 'ألغاه']);
      el.querySelector<HTMLElement>('tbody .ams-name .ams-opener')!.click();
      expect(opened).toEqual([{ kind: 'transaction', id: 't1' }]);
    });

    it('the register says where each document came from and asks for one source; an API that does not send it shows «—»', async () => {
      answer = (req) => (req.url.endsWith('/register') ? ok({ rows: [doc, { ...doc, id: 't2', number: 'TX-2', source: undefined }], totalCount: 2 }) : null);
      const { el, settle } = await open('r=register');
      await settle();
      const titles = [...el.querySelectorAll('thead th')].map((t) => t.textContent!.replace(/[↕↑↓]/, '').trim());
      const at = titles.indexOf('المصدر');
      expect(titles[at - 1]).toBe('يحتاج مراجعة');
      expect([...el.querySelectorAll('tbody tr')].map((r) => r.children[at].textContent!.trim())).toEqual(['المطبخ', '—']);
      const source = el.querySelector<HTMLSelectElement>('[data-filter="source"] select')!;
      expect([...source.options].map((o) => o.textContent!.trim())).toEqual(['كل المصادر', 'المخزن', 'المطبخ', 'احتياجات الأسر', 'الكفالات', 'القرض الحسن', 'إدخال يدوي']);
      source.value = 'Loans';
      source.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
      expect(address()['f.source']).toBe('Loans');
      expect(reportCalls('register').at(-1)!.params.get('source')).toBe('Loans');
    });

    it('a pressed title of the register is one request, from page 1, and the rows stay as they come', async () => {
      // The amounts are not in order: rows sorted again here would show.
      const rows = [{ ...doc, number: 'TX-1', amount: 5 }, { ...doc, number: 'TX-2', amount: 9 }, { ...doc, number: 'TX-3', amount: 1 }];
      answer = (req) => (req.url.endsWith('/register') ? ok({ rows: req.params.has('sort') ? [...rows].reverse() : rows, totalCount: 60 }) : null);
      const { el, settle } = await open('r=register&page=2&pageSize=20');
      await settle();
      await press(el, 'المبلغ', settle);
      await settle();
      expect(address()).toMatchObject({ pageSize: '20', sort: 'amount' });
      expect(address()['page']).toBeUndefined();
      expect([...el.querySelectorAll('tbody .ams-name__code')].map((c) => c.textContent)).toEqual(['TX-3', 'TX-2', 'TX-1']);
      expect(reportCalls('register').map((c) => `${c.params.get('page')} ${c.params.get('sort')}`)).toEqual(['2 null', '1 amount']);
    });

    it('the account statement sorts by its date only: each row carries the balance after it', async () => {
      const row = { entryType: 'Income', number: 'TX-1', transactionId: 't1', date: '2026-12-01', amount: 5, running: 5 };
      answer = (req) => (req.url.endsWith('/account-statement') ? ok({ rows: [row], totalCount: 1, nameAr: 'خزينة', number: 'AC-1', type: 'Cash', from: '2026-12-01', to: '2026-12-20', opening: 0, closing: 5 }) : null);
      const { harness, el, settle } = await open('r=account&f.accountId=A1&f.from=2026-12-01&f.to=2026-12-20&sort=-date');
      await settle();
      expect(sorting(el)).toEqual(['التاريخ']);
      await harness.navigateByUrl('/reports?m=finance&r=account&f.accountId=A1&f.from=2026-12-01&f.to=2026-12-20&sort=running');
      await settle();
      expect(reportCalls('account-statement').map((c) => c.params.get('sort'))).toEqual(['-date', null]);
    });

    it('the CSV, the Excel sheet and the paper of the register ask for the sort of the screen', async () => {
      const real = [URL.createObjectURL, URL.revokeObjectURL] as const;
      let files = 0;
      URL.createObjectURL = () => (files++, 'blob:x');
      URL.revokeObjectURL = () => undefined;
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
      try {
        answer = (req) => {
          if (!req.url.endsWith('/register')) return null;
          if (req.params.has('format')) return of(new HttpResponse({ body: new Blob(['x']) }));
          // Two pages on screen, so the paper has to ask for the rest.
          return ok({ rows: Array.from({ length: Math.min(6, Number(req.params.get('size'))) }, () => doc), totalCount: 6 });
        };
        const { settle, button } = await open('r=register&pageSize=5&sort=-created');
        await settle();
        const sorts = async (action: string, done: () => void) => {
          const before = reportCalls('register').length;
          button(action).click();
          await vi.waitFor(done);
          await settle();
          return reportCalls('register').slice(before).map((c) => `${c.params.get('format')} ${c.params.get('sort')}`);
        };
        expect(await sorts('تصدير CSV', () => expect(files).toBe(1))).toEqual(['csv -created']);
        expect(await sorts('تصدير Excel', () => expect(files).toBe(2))).toEqual(['xlsx -created']);
        expect(await sorts('طباعة', () => expect(print).toHaveBeenCalled())).toEqual(['null -created']);
      } finally {
        click.mockRestore();
        [URL.createObjectURL, URL.revokeObjectURL] = real;
      }
    });

    it('a table that is a calculation keeps its order: its titles are plain', async () => {
      const zero = { openingCash: 1, donations: 0, collections: 0, payouts: 0, otherIncome: 0, otherExpenses: 0, transfersAndAdjustments: 0, reversals: 0, closingCash: 1, outstandingWithBorrowers: 0, openingLoans: 0, grants: 0, writeOffs: 0 };
      answer = (req) => (req.url.endsWith('/fund-summary') ? ok({ ...zero, from: '2026-12-01', to: '2026-12-20', donors: [{ supplierId: 's1', name: 'متبرع', amount: 5, count: 1 }, { supplierId: null, name: 'فاعل خير', amount: 7, count: 1 }] }) : null);
      const { el, settle } = await open('r=loan-fund');
      await settle();
      const tables = [...el.querySelectorAll('ams-table')];
      expect(tables.map((t) => t.querySelectorAll('th .ams-sort').length)).toEqual([0, 0, 3]);
      expect([...tables[2].querySelectorAll('tbody td:first-child')].map((c) => !!c.querySelector('button'))).toEqual([true, false]);
    });
  });

  it("the loan fund's report is not asked for when that fund is not the person's", async () => {
    const mine = { has: (p: string) => p !== 'Finance.Funds.AllFunds', hasAny: () => true, employeeId: () => null };
    TestBed.overrideProvider(PermissionService, { useValue: mine });
    const { el, settle } = await open('r=loan-fund');
    await settle();
    expect(calls.some((c) => c.url.endsWith('/fund-summary'))).toBe(false);
    expect(el.textContent).toContain('صندوق القرض الحسن خارج صناديقك.');
  });

  describe('retyping a date slowly', () => {
    afterEach(() => vi.useRealTimers());
    const slowly = async (from: string) => {
      answer = (req) => (req.url.endsWith('/register') ? ok({ rows: [], totalCount: 0 }) : null);
      const { harness, el } = await open(`r=register&f.from=${from}&f.to=2026-12-20`);
      vi.useFakeTimers();
      const input = el.querySelector<HTMLInputElement>('[data-filter="from"] input')!;
      const wait = async () => {
        await vi.advanceTimersByTimeAsync(TYPING_DELAY_MS * 5);
        harness.detectChanges();
      };
      const enter = async (text: string) => {
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await wait();
      };
      return { el, input, enter, wait };
    };

    it('keeps the last date applied until the new one is complete, then applies it', async () => {
      const { el, input, enter } = await slowly('2026-12-01');
      const before = reportCalls('register').length;
      for (const text of ['01/12/202', '01/1', '0', '05', '05/11', '05/11/20']) {
        await enter(text);
        expect(address()['f.from'], text).toBe('2026-12-01');
        expect(input.value).toBe(text);
        expect(el.querySelector('[data-testid="report-missing"]')).toBeNull();
      }
      expect(reportCalls('register').length).toBe(before);
      await enter('05/11/2026');
      expect(address()['f.from']).toBe('2026-11-05');
      expect(reportCalls('register').slice(before).map((c) => c.params.get('from'))).toEqual(['2026-11-05']);
    });

    it('unfinished text is not applied when focus moves to the calendar button or leaves; no text is', async () => {
      const { el, input, enter, wait } = await slowly('2026-12-01');
      await enter('01/12/2');
      for (const relatedTarget of [el.querySelector('[data-filter="from"] button'), null]) {
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget }));
        await wait();
        expect(address()['f.from']).toBe('2026-12-01');
      }
      expect(el.querySelector('[data-filter="from"] .ams-fgroup__error')).not.toBeNull();
      await enter('');
      expect(address()['f.from']).toBe('');
      expect(reportCalls('register').at(-1)!.params.has('from')).toBe(false);
    });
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

    /** The report's own view, spied on, with only its first column (the document) drawn: 450 rows of all 14 take seconds. */
    const documentColumnOnly = () => {
      const report = findFinanceReport('register');
      const real = report.view;
      return vi.spyOn(report, 'view').mockImplementation((data, context) => {
        const view = real(data, context);
        return { ...view, tables: view.tables.map((t) => ({ ...t, columns: t.columns.slice(0, 1) })) };
      });
    };
    let view: ReturnType<typeof documentColumnOnly>;
    beforeEach(() => {
      view = documentColumnOnly();
    });
    afterEach(() => view.mockRestore());

    it('reads all its pages with the applied filters, then puts every row on paper', async () => {
      answer = register;
      const { el, settle, button } = await open('r=register&page=2&pageSize=20&f.type=Receipt');
      await shown(el, () => button('طباعة')?.disabled === false);
      const printed = new Promise<string[]>((resolve) => {
        print.mockImplementation(() => resolve([...el.querySelectorAll('tbody tr .ams-name__code')].map((c) => c.textContent!.trim())));
      });
      const before = reportCalls('register').length;
      button('طباعة').click();
      const onPaper = await printed;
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

    it('shows each reply with the same context as the screen', async () => {
      answer = register;
      const { el, button } = await open('r=register');
      await shown(el, () => button('طباعة')?.disabled === false);
      const onScreen = view.mock.calls.length;
      expect(view.mock.calls[0][1]).toEqual({ headerFundId: null, pockets: false });
      const printed = new Promise<void>((resolve) => print.mockImplementation(() => resolve()));
      button('طباعة').click();
      await printed;
      expect(view.mock.calls.length).toBeGreaterThanOrEqual(onScreen + 3);
      for (const [, context] of view.mock.calls) expect(context).toEqual({ headerFundId: null, pockets: false });
    });

    it('a page that fails shows the server\'s own message and prints nothing', async () => {
      answer = (req) =>
        req.params.get('size') === '200' && req.params.get('page') === '2'
          ? throwError(() => new HttpErrorResponse({ status: 503, error: { title: 'Finance.Busy', status: 503, detail: 'الخدمة مشغولة، حاول بعد قليل.' } }))
          : register(req);
      const { el, settle, button } = await open('r=register&pageSize=20');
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
