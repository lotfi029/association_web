import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';
import { NAV_BADGE_SOURCES } from '@core/nav/nav-badge-source';
import { PermissionService } from '@core/permissions/permission.service';
import { HomePage } from '@features/home/home-page';
import { Shell } from '@layout/shell/shell';

/** One set of sample counts, each with the permission its read needs. */
const COUNTS: Readonly<Record<string, readonly [permission: string, count: number | Observable<number>]>> = {
  // Of the 5 draft documents, 2 are adjustments: the work is 5, not 7.
  dDoc: ['Inventory.StockEntries.View', 5],
  dSa: ['Inventory.StockCounts.View', 2],
  readyLn: ['Kitchen.Production.View', 3],
  fRev: ['Finance.Transactions.View', 6],
  lnLate: ['Finance.Loans.View', 1],
};

/** The frame with «الرئيسية» inside it, for a person holding `held`; every count goes through the one badge service. */
async function open(held: readonly string[], counts = COUNTS) {
  const has = (p: string) => held.includes(p);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: 'home', component: HomePage }]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: NAV_BADGE_SOURCES, useValue: Object.entries(counts).map(([key, [permission, count]]) => ({ key, permission, load: () => (typeof count === 'number' ? of(count) : count) })) },
      {
        provide: PermissionService,
        useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has), displayName: () => 'سارة', roles: () => [], employeeId: () => null },
      },
    ],
  });
  const fixture = TestBed.createComponent(Shell);
  fixture.detectChanges();
  await TestBed.inject(Router).navigateByUrl('/home');
  fixture.detectChanges();
  TestBed.tick();
  const el: HTMLElement = fixture.nativeElement;
  const sum = (selector: string) => [...el.querySelectorAll(selector)].reduce((n, e) => n + Number(e.textContent!.trim()), 0);
  return {
    el,
    totals: () => ({ bell: sum('.tb__pop-count'), menu: sum('.sb__sub .sb__badge'), cards: sum('[data-home-card] [data-work] .num') }),
    line: () => el.querySelector('[data-testid="home-waiting"]')?.textContent!.trim() ?? null,
    bell: () => el.querySelector('.tb__pop')!.textContent!,
  };
}

describe('the waiting work: the bell, the menu and the cards of «الرئيسية»', () => {
  afterEach(() => TestBed.resetTestingModule());
  const all = Object.values(COUNTS).map(([permission]) => permission);

  it('add up to the same number, for a person who sees every count', async () => {
    const { totals, line } = await open(all);
    expect(totals()).toEqual({ bell: 15, menu: 15, cards: 15 });
    expect(line()).toBe('15 أمرًا ينتظر إجراءً منك');
  });

  it('add up to the same smaller number, for a person who sees one of them', async () => {
    const { totals, line } = await open(['Kitchen.Production.View']);
    expect(totals()).toEqual({ bell: 3, menu: 3, cards: 3 });
    expect(line()).toBe('3 أمور تنتظر إجراءً منك');
  });

  it('#88: a kitchen transfer waiting to be received counts on «المواد», though its list left the menu', async () => {
    const counts = { pendTrf: ['Kitchen.Deliveries.View', 2] } as const;
    const { el, totals } = await open(['Kitchen.Deliveries.View', 'Kitchen.Stock.View'], counts);
    expect(totals()).toEqual({ bell: 2, menu: 2, cards: 2 });
    expect(el.querySelector('[data-nav-id="ksupply"] .sb__badge')!.textContent!.trim()).toBe('2');
    expect(el.querySelector('[data-bell-key="pendTrf"]')!.getAttribute('href')).toBe('/kitchen/supply?tab=material-requests');
    TestBed.resetTestingModule();
    // Without a page of the kitchen in the menu, none of the three says anything.
    expect((await open(['Kitchen.Deliveries.View'], counts)).totals()).toEqual({ bell: 0, menu: 0, cards: 0 });
  });
  it('are empty together when nothing waits: the bell and the page say so, and the menu has no count', async () => {
    const { el, totals, line } = await open(all, Object.fromEntries(Object.entries(COUNTS).map(([key, [permission]]) => [key, [permission, 0] as const])));
    expect(totals()).toEqual({ bell: 0, menu: 0, cards: 0 });
    expect(el.querySelector('.tb__pop')!.textContent).toContain('لا شيء مطلوب منك الآن.');
    expect(el.querySelector('.sb__badge, .sb__dot, .tb__dot')).toBeNull();
    expect(line()).toBe('لا شيء مطلوب منك الآن');
  });

  for (const [state, read, words] of [
    ['loading', NEVER, 'جارٍ التحميل'],
    ['failed', throwError(() => new Error('down')), 'تعذّر تحميل بعض'],
  ] as const) {
    it(`agree when a count is ${state}: neither the bell nor the page says that nothing waits`, async () => {
      const { el, totals, line, bell } = await open(['Inventory.StockEntries.View'], { dDoc: ['Inventory.StockEntries.View', read] });
      expect(totals()).toEqual({ bell: 0, menu: 0, cards: 0 });
      expect(line()).toBeNull();
      expect(bell()).toContain(words);
      expect(bell()).not.toContain('لا شيء مطلوب');
      expect(el.querySelector('[data-home-card="inv"]')!.textContent).toContain(words);
      expect(el.querySelector('[data-home-card="inv"]')!.textContent).not.toContain('لا شيء مطلوب');
    });
  }
});
