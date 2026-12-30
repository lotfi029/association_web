import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { FinancePermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { LoanSummaryWindow } from './loan-summary-window';

const READINESS = '/api/finance/loans/readiness';
const DASHBOARD = '/api/finance/loans/dashboard';
const FUND_FIGURES = '/api/finance/loans/fund-summary';

/** «ملخص القروض» over its own readiness store, router and HTTP client; only the wire is faked. No page has refreshed the readiness. */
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
    const selected = () => el.querySelector('[data-inner-tab-id][aria-selected="true"]')?.getAttribute('data-inner-tab-id') ?? null;
    /** How many reads of `url` were made since the last look; they stay unanswered. */
    const asked = (url: string) => http.match((r) => r.url === url).length;
    /** Answers the page's one question: is there an active loan fund, and is this person on its list? */
    const answerReadiness = async (inScope: boolean, loanFundId: string | null = 'f-Loan') => {
      http.expectOne(READINESS).flush({ loanFundId, inScope, activeAccounts: 0, availableBalance: null, largestAccountAvailable: null, activeProducts: 1, centersWithActiveVillage: 1, activeProjects: 1 });
      await settle();
    };
    const failReadiness = async () => {
      http.expectOne(READINESS).flush(null, { status: 500, statusText: 'Server Error' });
      await settle();
    };
    const refuseFigures = async (detail: string) => {
      http.expectOne(FUND_FIGURES).flush({ type: 'about:blank', title: 'Loan.FundMissing', status: 409, detail }, { status: 409, statusText: 'Conflict' });
      await settle();
    };
    /** What a failed read shows, and its one button. */
    const failure = () => el.querySelector('ams-load-error strong')?.textContent.trim() ?? null;
    const retry = async () => {
      el.querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')!.click();
      await settle();
    };
    return { go, tabs, selected, asked, answerReadiness, failReadiness, refuseFigures, failure, retry };
  };

  it('a link to «صندوق القرض» for who may not read the funds and is not on its list: no tab, the first one, and no call for its figures', async () => {
    held = [FinancePermissions.Loans.View];
    const { tabs, selected, asked, answerReadiness } = await open('?summary=fund');
    await answerReadiness(false);
    expect([tabs(), selected(), asked(FUND_FIGURES)]).toEqual([['center', 'village', 'project'], 'center', 0]);
  });

  it('opened by a link, has «صندوق القرض» once it is known that the person is on the list of the loan fund, and reads no list of funds', async () => {
    const { tabs, asked, answerReadiness } = await open('?summary=center');
    expect(tabs()).toEqual(['center', 'village', 'project']);
    await answerReadiness(true);
    expect([tabs(), asked('/api/finance/funds')]).toEqual([['center', 'village', 'project', 'fund'], 0]);
  });

  it('a link to «صندوق القرض» waits for that answer: it opens the tab then, and only then asks for its figures', async () => {
    const { selected, asked, answerReadiness } = await open('?summary=fund');
    expect([selected(), asked(FUND_FIGURES)]).toEqual(['center', 0]);
    await answerReadiness(true);
    expect([selected(), asked(FUND_FIGURES)]).toEqual(['fund', 1]);
  });

  it('with no active loan fund: no tab and no call for its figures', async () => {
    const { tabs, selected, asked, answerReadiness } = await open('?summary=fund');
    await answerReadiness(false, null);
    expect([tabs(), selected(), asked(FUND_FIGURES)]).toEqual([['center', 'village', 'project'], 'center', 0]);
  });

  it('a failed read never says "no access": the tab is there, and asks for its figures', async () => {
    const { tabs, selected, asked, failReadiness } = await open('?summary=fund');
    await failReadiness();
    expect([tabs(), selected(), asked(FUND_FIGURES)]).toEqual([['center', 'village', 'project', 'fund'], 'fund', 1]);
  });

  it('closed, it asks for nothing of its own; opening it and changing its tab never read the access again', async () => {
    const { go, asked, answerReadiness } = await open('');
    await answerReadiness(true);
    expect([asked(DASHBOARD), asked(FUND_FIGURES)]).toEqual([0, 0]);
    await go('?summary=center');
    expect(asked(DASHBOARD)).toBe(1);
    await go('?summary=village');
    expect(asked(READINESS)).toBe(0);
  });

  it('reads the figures once for each opening: neither the move to «صندوق القرض» nor another tab reads them again', async () => {
    const { go, asked, answerReadiness } = await open('?summary=fund');
    await answerReadiness(true);
    expect(asked(DASHBOARD)).toBe(1);
    await go('?summary=village');
    expect(asked(DASHBOARD)).toBe(0);
    await go('');
    await go('?summary=center');
    expect(asked(DASHBOARD)).toBe(1);
  });

  it('«صندوق القرض» whose read fails says why, in the words of the server, and can be asked again', async () => {
    const { asked, answerReadiness, refuseFigures, failure, retry } = await open('?summary=fund');
    await answerReadiness(true);
    await refuseFigures('لا يوجد صندوق قرض حسن نشط.');
    expect(failure()).toBe('لا يوجد صندوق قرض حسن نشط.');
    await retry();
    expect(asked(FUND_FIGURES)).toBe(1);
  });
});
