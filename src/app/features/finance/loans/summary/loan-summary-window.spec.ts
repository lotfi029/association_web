import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { FinancePermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { LoanSummaryWindow } from './loan-summary-window';

const FUNDS = '/api/finance/funds';
const DASHBOARD = '/api/finance/loans/dashboard';
const FUND_FIGURES = '/api/finance/loans/fund-summary';
const fund = (kind: string) => ({ id: `f-${kind}`, code: kind, nameAr: `صندوق ${kind}`, kind, isActive: true, parentFundId: null, balance: 0 });

/** «ملخص القروض» over its own fund scope, router and HTTP client; only the wire is faked. No other page has read the funds. */
describe('LoanSummaryWindow', () => {
  let held: readonly string[];

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    held = [FinancePermissions.Loans.View, FinancePermissions.Funds.View];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'finance/loans', component: LoanSummaryWindow }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)), employeeId: () => null } },
      ],
    });
  });

  const open = async (query: string) => {
    const harness = await RouterTestingHarness.create();
    const http = TestBed.inject(HttpTestingController);
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r));
        harness.detectChanges();
      }
    };
    const go = async (to: string) => {
      await harness.navigateByUrl(`/finance/loans${to}`, LoanSummaryWindow);
      await settle();
    };
    await go(query);
    const el = harness.routeNativeElement!;
    const tabs = () => [...el.querySelectorAll('[data-inner-tab-id]')].map((t) => t.getAttribute('data-inner-tab-id'));
    /** Answers the one read of the funds that waits. */
    const answerFunds = async (...kinds: string[]) => {
      http.expectOne(FUNDS).flush(kinds.map(fund));
      await settle();
    };
    const selected = () => el.querySelector('[data-inner-tab-id][aria-selected="true"]')?.getAttribute('data-inner-tab-id') ?? null;
    /** How many reads of `url` were made since the last look; they stay unanswered. */
    const asked = (url: string) => http.match((r) => r.url === url).length;
    const failFunds = async () => {
      http.expectOne(FUNDS).flush(null, { status: 500, statusText: 'Server Error' });
      await settle();
    };
    return { go, tabs, selected, asked, answerFunds, failFunds };
  };

  it('opened by a link, reads the funds itself and then has «صندوق القرض» for who has the loan fund', async () => {
    const { tabs, answerFunds } = await open('?summary=center');
    await answerFunds('General', 'Loan');
    expect(tabs()).toEqual(['center', 'village', 'project', 'fund']);
  });

  it('a link to «صندوق القرض» opens it once the funds are known to hold the loan fund, and only then asks for its figures', async () => {
    const { selected, asked, answerFunds } = await open('?summary=fund');
    expect([selected(), asked(FUND_FIGURES)]).toEqual(['center', 0]);
    await answerFunds('Loan');
    expect([selected(), asked(FUND_FIGURES)]).toEqual(['fund', 1]);
  });

  it('a link to it for who has no loan fund: the first tab, no fourth one and no call for its figures, before and after the funds are read', async () => {
    const { tabs, selected, asked, answerFunds } = await open('?summary=fund');
    expect([tabs(), selected(), asked(FUND_FIGURES)]).toEqual([['center', 'village', 'project'], 'center', 0]);
    await answerFunds('General');
    expect([tabs(), selected(), asked(FUND_FIGURES)]).toEqual([['center', 'village', 'project'], 'center', 0]);
  });

  it('who may not read the funds has the tab at once, and the funds are not asked for', async () => {
    held = [FinancePermissions.Loans.View];
    const { tabs, selected, asked } = await open('?summary=fund');
    expect([tabs(), selected()]).toEqual([['center', 'village', 'project', 'fund'], 'fund']);
    expect([asked(FUND_FIGURES), asked(FUNDS)]).toEqual([1, 0]);
  });

  it('closed, it asks for nothing; the funds are read when it opens', async () => {
    const { go, asked } = await open('');
    expect([asked(FUNDS), asked(DASHBOARD)]).toEqual([0, 0]);
    await go('?summary=center');
    expect([asked(FUNDS), asked(DASHBOARD)]).toEqual([1, 1]);
  });

  it('after a failed read of the funds, a change of tab does not read them again; opening the window anew does', async () => {
    const { go, selected, asked, failFunds } = await open('?summary=center');
    await failFunds();
    await go('?summary=fund');
    expect([selected(), asked(FUNDS)]).toEqual(['fund', 0]);
    await go('');
    await go('?summary=center');
    expect(asked(FUNDS)).toBe(1);
  });
});
