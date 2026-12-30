import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { reader, screen, words } from '@features/kitchen/meals-out/hand-out.fixture';
// The tabs' chunks, loaded with this file: a test then times no download, only the page.
import '@features/finance/loans/list/loans-list';
import '@features/finance/loans/now/loans-now-page';
import { hubRoutes } from './app.pages';

@Component({ template: '' })
class Blank {}

const LOANS = '/api/finance/loans';
const VIEW = 'Finance.Loans.View';
const COLLECT = 'Finance.Loans.Collect';
const MANAGE = 'Finance.Loans.Manage';
const SETUP = 'Finance.Loans.Setup';
const READY = { loanFundId: 'f', inScope: true, activeAccounts: 1, availableBalance: 1, largestAccountAvailable: 1, activeProducts: 1, centersWithActiveVillage: 1, activeProjects: 1 };

/** «القرض الحسن» as a person uses it: the real route and its tabs, and only the server answered here. */
describe('the loans page', () => {
  let harness: RouterTestingHarness;
  const root = (): HTMLElement => harness.fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const page = reader(root, settle);
  /** Every button and link that creates something, or is the menu «جديد», in reading order. */
  const creates = (): string[] => page.all('button, a').map(words).filter((w) => /^(جديد|قرض جديد|تحصيل قسط|قرض قائم)/.test(w));

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(held: readonly string[], to: string, on: string): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([...hubRoutes().filter((r) => r.path === 'finance/loans'), { path: '**', component: Blank }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { employeeId: signal('e1'), has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
      ],
    });
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(to);
    await vi.waitFor(async () => {
      await settle();
      if (!page.byId(on)) throw new Error(`«${on}» is not on the page`);
    }, 8000);
  }

  /** Answers every open read: no loan yet, and `readiness` for whether loans can be made. */
  async function answer(readiness: object = READY): Promise<void> {
    await settle();
    for (const r of TestBed.inject(HttpTestingController).match((q) => q.method === 'GET')) r.flush(r.request.url === `${LOANS}/readiness` ? readiness : []);
    await settle();
  }

  it('«المطلوب الآن» has two create buttons, and no menu «جديد» that repeats them', async () => {
    await open([VIEW, COLLECT, MANAGE, SETUP], '/finance/loans', 'now-new-loan');
    await answer();
    expect(creates()).toEqual(['قرض جديد', 'تحصيل قسط']);
  });

  describe('«قرض قائم», in «المزيد» of «القروض»', () => {
    const existing = () => page.byId('loans-more')!.closest('ams-menu-button')!.querySelector<HTMLButtonElement>('[data-action-id="existing"]');
    const windowTitle = () => words(root().querySelector('[data-testid="drawer-window"] h2'));

    it('is there for who may set loans up, and opens the window of an existing loan', async () => {
      await open([VIEW, SETUP], '/finance/loans?tab=loans', 'loans-more');
      await answer();
      expect(creates()).toEqual(['قرض قائم']);
      page.byId('loans-more')!.click();
      existing()!.click();
      await settle();
      expect(windowTitle()).toBe('قرض قائم');
    });

    it('is not there without that permission, whatever else is held', async () => {
      await open([VIEW, COLLECT, MANAGE, 'Finance.Reports.Export'], '/finance/loans?tab=loans', 'loans-more');
      await answer();
      expect(existing()).toBeNull();
      expect(creates()).toEqual(['قرض جديد', 'تحصيل قسط']);
    });

    it('waits, as «قرض جديد» beside it does, until the page knows that loans can be made', async () => {
      await open([VIEW, MANAGE, SETUP], '/finance/loans?tab=loans', 'loans-more');
      const newLoan = () => page.byId('loans-new')!.querySelector('button')!;
      expect([newLoan().disabled, existing()!.disabled]).toEqual([true, true]);
      await answer();
      expect([newLoan().disabled, existing()!.disabled]).toEqual([false, false]);
    });
  });

  describe('the old addresses', () => {
    const titles = () => page.all('[data-testid="drawer-window"] h2').map(words);

    it.each([
      ['new=1&mode=opening', [VIEW, SETUP], 'قرض قائم'],
      ['new=1&kind=collect', [VIEW, COLLECT], 'تحصيل قسط'],
    ] as const)('?tab=loans&%s opens its window, for who may, and leaves the address', async (query, held, title) => {
      await open(held, `/finance/loans?tab=loans&${query}`, 'loans-more');
      await answer();
      expect(titles()).toEqual([expect.stringContaining(title)]);
      expect(TestBed.inject(Router).url).toBe('/finance/loans?tab=loans');
    });

    it.each([
      ['new=1&mode=opening', [VIEW, COLLECT, MANAGE]],
      ['new=1&kind=collect', [VIEW, MANAGE, SETUP]],
    ] as const)('?tab=loans&%s opens nothing for who may not', async (query, held) => {
      await open(held, `/finance/loans?tab=loans&${query}`, 'loans-more');
      await answer();
      expect(titles()).toEqual([]);
    });

    // association_docs#324: they open a window only when the page's own button would.
    describe.each([
      ['new=1', 'قرض جديد'],
      ['new=1&mode=opening', 'قرض قائم'],
      ['new=1&kind=collect', 'تحصيل قسط'],
    ] as const)('?tab=loans&%s, before the page knows that loans can be made', (query, title) => {
      const visit = () => open([VIEW, COLLECT, MANAGE, SETUP], `/finance/loans?tab=loans&${query}`, 'loans-more');

      it('waits, then opens its window once', async () => {
        await visit();
        expect(titles()).toEqual([]);
        await answer();
        expect(titles()).toEqual([expect.stringContaining(title)]);
        expect(TestBed.inject(Router).url).toBe('/finance/loans?tab=loans');
      });

      it('opens nothing for who has no access to the loan fund, and the page says so', async () => {
        await visit();
        await answer({ ...READY, inScope: false });
        expect(titles()).toEqual([]);
        expect(words(page.byId('no-loan-access'))).toContain('ليس لديك وصول إلى صندوق القرض الحسن');
        expect(TestBed.inject(Router).url).toBe('/finance/loans?tab=loans');
      });

      it.each([
        ['could not be read', null],
        ['said "no access"', { ...READY, inScope: false }],
      ] as const)('opened after an earlier answer that %s, waits for the new one', async (_, earlier) => {
        await open([VIEW, COLLECT, MANAGE, SETUP], '/finance/loans?tab=loans', 'loans-more');
        if (earlier) await answer(earlier);
        else TestBed.inject(HttpTestingController).expectOne(`${LOANS}/readiness`).flush(null, { status: 500, statusText: 'x' });
        await answer();
        await harness.navigateByUrl('/finance/loans');
        await settle();
        await answer(earlier ?? { ...READY, inScope: false });
        await harness.navigateByUrl(`/finance/loans?tab=loans&${query}`);
        await settle();
        expect(titles()).toEqual([]);
        await answer();
        expect(titles()).toEqual([expect.stringContaining(title)]);
      });

      it('opens nothing when that could not be read, and the page says so', async () => {
        await visit();
        TestBed.inject(HttpTestingController).expectOne(`${LOANS}/readiness`).flush(null, { status: 500, statusText: 'x' });
        await answer();
        expect(titles()).toEqual([]);
        expect(words(page.byId('loan-readiness-error'))).toBe('تعذّر التحقق من إعداد القروض');
        expect(TestBed.inject(Router).url).toBe('/finance/loans?tab=loans');
      });
    });
  });
});
