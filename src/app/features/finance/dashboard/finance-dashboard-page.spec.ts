import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions as P } from '@core/permissions/permissions';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { addDays, todayCairo } from '@util/date';
import { FinanceDashboardPage } from './finance-dashboard-page';

type Reply = Observable<HttpResponse<unknown>>;
const day = (n: number): string => addDays(todayCairo(), n);
const ALL: readonly string[] = [
  P.Dashboard.View, P.Transactions.View, P.Transactions.Create, P.Transactions.Submit, P.Loans.View, P.Loans.Collect, P.Accounts.View, P.Funds.View, P.Funds.AllFunds,
  P.Reconciliation.View, P.Reconciliation.Prepare,
];

const fund = (fundId: string, fundNameAr: string, cash: number, bank: number) => ({
  fundId, fundNameAr, fundKind: 'Other', cash, bank, total: cash + bank,
  accounts: [{ accountId: `box-${fundId}`, type: 'Cash', number: 'A', nameAr: 'خزينة', isActive: true, balance: cash }],
});
const doc = (id: string, patch: object = {}) => ({
  id, number: `EXP_000${id}`, type: 'Expense', status: 'Draft', date: '2026-12-20', amount: 75, fundId: 'f1', fundNameAr: 'العام', isInterFund: false, accountId: 'box',
  accountNameAr: 'الخزينة', fromAccountId: null, toAccountId: null, categoryId: 'c', categoryNameAr: 'كهرباء', counterpartyNameAr: `طرف ${id}`, needsReview: false, ...patch,
});
const box = (id: string, last: string | null) => ({ id, number: id, nameAr: `خزينة ${id}`, type: 'Cash', fundId: 'f1', isActive: true, balance: 0, lastReconciledOn: last });

/** The finance home over its own services, router and HTTP client; only the wire is faked. */
describe('FinanceDashboardPage', () => {
  let held: readonly string[];
  let calls: HttpRequest<unknown>[];
  let funds: object[];
  let docs: ReturnType<typeof doc>[];
  let accounts: ReturnType<typeof box>[];
  let late: object[];
  let lateBorrowers: number;
  let inScope: boolean;
  let onSubmit: () => Reply;
  let detail: unknown;

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    held = ALL;
    calls = [];
    funds = [fund('f1', 'العام', 300, 1200)];
    docs = [doc('1'), doc('2', { accountId: null, accountNameAr: null })];
    accounts = [box('أ', day(-1))];
    late = [{ loanId: 'l1', number: 'LN_1', borrowerName: 'مقترض', phone: null, late: 3, remaining: 900, firstUnpaid: day(-40) }];
    lateBorrowers = 1;
    inScope = true;
    detail = null;
    onSubmit = () => {
      docs = docs.filter((d) => d.id !== '1');
      return of(new HttpResponse({ status: 204 }));
    };
    const body = (value: unknown): Reply => of(new HttpResponse({ body: value }));
    const handle = (req: HttpRequest<unknown>): Reply => {
      calls.push(req);
      switch (`${req.method} ${req.url}`) {
        case 'GET /api/finance/dashboard': {
          const sum = (of_: 'cash' | 'bank') => (funds as { cash: number; bank: number }[]).reduce((n, f) => n + f[of_], 0);
          return body({ funds, cashTotal: sum('cash'), bankTotal: sum('bank'), accountsNotReconciled: [] });
        }
        case 'GET /api/finance/transactions':
          return body({ items: docs, totalCount: docs.length, page: 1, size: 5 });
        case 'GET /api/finance/accounts':
          return body(accounts);
        case 'GET /api/finance/funds':
          return body([]);
        case 'GET /api/finance/loans/readiness':
          return body({ loanFundId: 'lf', inScope, activeAccounts: 1 });
        case 'GET /api/finance/loans/dashboard':
          return body({ month: { lateBorrowers }, topLate: late, byCenter: [{ late: late.length }] });
        case 'POST /api/finance/transactions/1/submit':
          return onSubmit();
        case 'GET /api/finance/transactions/1':
          return detail ? body(detail) : NEVER;
        default:
          return NEVER;
      }
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'finance', component: FinanceDashboardPage }]),
        provideHttpClient(),
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
        { provide: HttpBackend, useValue: { handle } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)), employeeId: () => null } },
      ],
    });
  });

  const open = async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/finance', FinanceDashboardPage);
    const el = harness.routeNativeElement!;
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r));
        harness.detectChanges();
      }
    };
    await settle();
    const by = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    /** As it is read: a space between two elements. */
    const text = (id: string) => {
      const root = by(id);
      if (!root) return null;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const parts: string[] = [];
      while (walker.nextNode()) parts.push(walker.currentNode.textContent!);
      return parts.join(' ').replace(/[\u200e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
    };
    const row = (id: string) => el.querySelector<HTMLElement>(`[data-attention-id="${id}"]`);
    const buttons = (scope: Element | null) => [...(scope?.querySelectorAll('button') ?? [])].map((b) => b.textContent!.trim());
    const press = async (scope: Element | null) => {
      scope!.querySelector('button')!.click();
      await settle();
    };
    return { el, by, text, row, buttons, press, settle };
  };
  const asked = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);

  it('says the bank and the cash as two figures, and never one total', async () => {
    const { el, text } = await open();
    expect([text('home-bank-figure'), text('home-cash-figure')]).toEqual(['1,200.00 ج.م.', '300.00 ج.م.']);
    expect(el.textContent).not.toContain('1,500.00');
    expect(el.textContent).not.toContain('الإجمالي');
  });

  it('a person with no fund reads no figure, not 0', async () => {
    funds = [];
    const { by, text } = await open();
    expect([by('home-bank-figure'), by('home-cash-figure')]).toEqual([null, null]);
    expect(text('home-no-money')).toBe('لا خزائن ولا حسابات بنكية في صناديقك.');
  });

  it('each quick button only for who may do it', async () => {
    const { by, buttons } = await open();
    expect(buttons(by('home-quick'))).toEqual(['قبض', 'صرف', 'تحويل', 'تحصيل قسط']);
  });

  it('no «تحصيل قسط» and no late borrowers without the loan fund; the documents then stand alone', async () => {
    inScope = false;
    const { by, buttons } = await open();
    expect(buttons(by('home-quick'))).toEqual(['قبض', 'صرف', 'تحويل']);
    expect([!!by('home-docs'), by('home-late')]).toEqual([true, null]);
    expect(asked('GET', '/api/finance/loans/dashboard')).toEqual([]);
  });

  it('without the documents permission the list is absent and never asked for', async () => {
    held = ALL.filter((p) => !p.startsWith('Finance.Transactions.'));
    const { by, buttons } = await open();
    expect([by('home-docs'), !!by('home-late')]).toEqual([null, true]);
    expect(buttons(by('home-quick'))).toEqual(['تحصيل قسط']);
    expect(asked('GET', '/api/finance/transactions')).toEqual([]);
  });

  it('the documents are the register’s own waiting list, and the heading is its total', async () => {
    const { by, text } = await open();
    const [call] = asked('GET', '/api/finance/transactions');
    expect([call.params.get('status'), call.params.get('page'), call.params.has('needsAction')]).toEqual(['Draft', '1', false]);
    expect(text('home-docs-count')).toBe('2');
    expect(by('home-docs-all')!.getAttribute('href')).toBe('/finance/transactions?tab=register&status=Draft');
  });

  it('«ترحيل» posts at once, once, says what was posted, and reads everything again', async () => {
    const answer = new Subject<HttpResponse<unknown>>();
    onSubmit = () => answer;
    const { el, row, text, press, settle } = await open();
    const before = asked('GET', '/api/finance/dashboard').length;
    await press(row('1'));
    expect(row('1')!.querySelector('button')!.disabled).toBe(true);
    expect(row('2')!.querySelector('button')!.disabled).toBe(false);
    row('1')!.querySelector('button')!.click();
    docs = [docs[1]];
    answer.next(new HttpResponse({ status: 204 }));
    answer.complete();
    await settle();
    expect(asked('POST', '/api/finance/transactions/1/submit').length).toBe(1);
    expect([row('1'), text('home-docs-count')]).toEqual([null, '1']);
    expect(asked('GET', '/api/finance/dashboard').length).toBe(before + 1);
    expect(asked('GET', '/api/finance/loans/dashboard').length).toBe(2);
    expect(el.querySelector('[data-testid="drawer-window"]')).toBeNull();
  });

  it('a refused «ترحيل» opens the document, and the row can be pressed again', async () => {
    onSubmit = () => throwError(() => new HttpErrorResponse({ status: 409, error: { status: 409, title: 'X', detail: 'رصيد الحساب لا يكفي لهذه الحركة.' } }));
    const { row, press } = await open();
    await press(row('1'));
    expect(asked('GET', '/api/finance/transactions/1').length).toBe(1);
    expect(row('1')!.querySelector('button')!.disabled).toBe(false);
  });

  it('«ترحيل» on a short fund asks in the document\'s window, and the answer posts it', async () => {
    const short = {
      status: 409, title: 'Finance.FundShort', detail: '', fundName: 'صندوق المطبخ', has: 10, needed: 40, missing: 30, after: -30, canTakeRest: true, canGoBelowZero: false, reason: null,
      generalName: 'صندوق الخير العام', generalHas: 900, generalAfter: 870, generalBelowZero: false,
    };
    detail = { id: '1', number: 'EXP_1', type: 'Expense', status: 'Draft', date: '2026-12-20', amount: 40, fundId: 'F2', fundNameAr: 'صندوق المطبخ', accountId: 'a', accountNameAr: 'الخزينة', categoryId: 'c', categoryNameAr: 'كهرباء', createdBy: 'me', createdAtUtc: '2026-12-20T08:00:00Z', source: 'Manual' };
    onSubmit = () => throwError(() => new HttpErrorResponse({ status: 409, error: short }));
    const { row, press, by } = await open();
    await press(row('1'));
    expect(by('fund-offer')!.textContent).toContain('30.00');
    expect(by('transaction-error')).toBeNull();
  });

  it('a row that lacks something says what, and «إكمال» opens its window and posts nothing', async () => {
    const { row, buttons, press } = await open();
    expect(row('2')!.textContent).toContain('ينقصه: الحساب');
    expect(buttons(row('2'))).toEqual(['إكمال']);
    await press(row('2'));
    expect(asked('GET', '/api/finance/transactions/2').length).toBe(1);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('a late borrower: how many installments, since when, and one button', async () => {
    const { row, text, buttons, press } = await open();
    expect(text('home-late-count')).toBe('1');
    expect(row('l1')!.textContent).toContain('3 أقساط متأخرة · متأخر منذ 40 يومًا · الباقي على القرض 900.00');
    expect(buttons(row('l1'))).toEqual(['تحصيل قسط']);
    await press(row('l1'));
    expect(asked('GET', '/api/finance/loans/l1').length).toBeGreaterThan(0);
  });

  it('without the collect permission a late borrower is only opened', async () => {
    held = ALL.filter((p) => p !== P.Loans.Collect);
    const { row, buttons } = await open();
    expect(buttons(row('l1'))).toEqual(['فتح']);
  });

  it('says how many loans are late when a borrower has two', async () => {
    late = [...late, { ...late[0], loanId: 'l2' }];
    const { text } = await open();
    expect(text('home-late-count')).toBe('1');
    expect(text('home-late')).toContain('لهم قرضان متأخران');
  });

  it('a fund below zero stands above the lists, in words, with its button', async () => {
    funds = [fund('f1', 'العام', 300, 1200), fund('f2', 'صندوق المطبخ', -500, 100)];
    const { el, by, text, buttons, press } = await open();
    expect(text('home-below')).toContain('صندوق المطبخ تحت الصفر رصيده -400.00 ج.م.');
    expect(by('home-below')!.compareDocumentPosition(by('home-docs')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(buttons(by('home-below'))).toEqual(['فتح الصندوق']);
    await press(el.querySelector('[data-fund="f2"]'));
    expect(asked('GET', '/api/finance/funds/f2').length).toBe(1);
  });

  it('a fund below zero has no button for who may not open the funds', async () => {
    held = ALL.filter((p) => p !== P.Funds.View);
    funds = [fund('f2', 'صندوق المطبخ', -500, 100)];
    const { by, buttons } = await open();
    expect(buttons(by('home-below'))).toEqual([]);
  });

  it('names the box that waited longest and how many more; one counted 6 days ago is not due', async () => {
    accounts = [box('أ', day(-7)), box('ب', null), box('ج', day(-6))];
    const { text, by, buttons } = await open();
    expect(text('home-cash-due')).toBe('خزينة ب: لم تُجرد من قبل جرد خزينة وخزينة أخرى');
    expect(buttons(by('home-cash-due'))).toEqual(['جرد خزينة']);
  });

  it('no reminder for who may not count', async () => {
    held = ALL.filter((p) => p !== P.Reconciliation.Prepare);
    accounts = [box('ب', null)];
    const { by } = await open();
    expect(by('home-cash-due')).toBeNull();
  });

  it('an empty list says so beside the other; with nothing at all the page says so once', async () => {
    docs = [];
    const first = await open();
    expect(first.text('home-docs-none')).toBe('كل المستندات مُرحّلة.');
    expect([!!first.by('home-late'), first.by('home-clear')]).toEqual([true, null]);
  });

  it('nothing waits', async () => {
    docs = [];
    late = [];
    lateBorrowers = 0;
    const { by, text } = await open();
    expect(text('home-clear')).toBe('لا شيء ينتظرك الآن.');
    expect([by('home-docs'), by('home-late')]).toEqual([null, null]);
  });

  it('a box to count is work too: the page does not say that nothing waits', async () => {
    docs = [];
    late = [];
    lateBorrowers = 0;
    accounts = [box('ب', null)];
    const { by } = await open();
    expect([by('home-clear'), !!by('home-docs-none'), !!by('home-late-none')]).toEqual([null, true, true]);
  });
});
