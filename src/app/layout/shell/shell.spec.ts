import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NAV_BADGE_SOURCES } from '@core/nav/nav-badge-source';
import { PermissionService } from '@core/permissions/permission.service';
import { Shell } from './shell';

/** The shell on a phone, its menu opened from the top bar. */
function openPhoneMenu() {
  const fixture = TestBed.createComponent(Shell);
  document.body.append(fixture.nativeElement);
  const el: HTMLElement = fixture.nativeElement;
  const render = () => {
    fixture.detectChanges();
    TestBed.tick();
  };
  render();
  const menuButton = el.querySelector<HTMLButtonElement>('header button[aria-label="القائمة"]')!;
  const isOpen = () => el.querySelector('app-sidebar')!.classList.contains('app-sidebar--open');
  menuButton.click();
  render();
  expect(isOpen()).toBe(true);
  return { el, render, menuButton, isOpen };
}

describe('app-shell: the phone menu', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 900px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('«إغلاق» closes it and focus goes back to the top bar\'s menu button', () => {
    const { el, render, menuButton, isOpen } = openPhoneMenu();
    const close = el.querySelector<HTMLButtonElement>('app-sidebar button[aria-label="إغلاق"]')!;
    close.focus();
    close.click();
    render();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(menuButton);
  });

  it('Escape does the same, and does not take the focus when the menu is closed', () => {
    const { el, render, menuButton, isOpen } = openPhoneMenu();
    const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    el.querySelector<HTMLElement>('[data-nav-id="home"]')!.focus();
    escape();
    render();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(menuButton);
    menuButton.blur();
    escape();
    expect(document.activeElement).toBe(document.body);
  });
});

/** The shell for a person holding `held` (`null`: everything), each count of `counts` read with its permission. */
function openShell(held: readonly string[] | null, counts: Readonly<Record<string, readonly [permission: string, count: number]>>) {
  const has = (p: string) => held === null || held.includes(p);
  const asked: string[] = [];
  const sources = Object.entries(counts).map(([key, [permission, count]]) => ({
    key,
    permission,
    load: () => {
      asked.push(key);
      return of(count);
    },
  }));
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: NAV_BADGE_SOURCES, useValue: sources },
      {
        provide: PermissionService,
        useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has), displayName: () => 'سارة', roles: () => [], employeeId: () => null },
      },
    ],
  });
  const fixture = TestBed.createComponent(Shell);
  fixture.detectChanges();
  TestBed.tick();
  const el: HTMLElement = fixture.nativeElement;
  const count = (selector: string) => Number(el.querySelector(`${selector} .sb__badge`)?.textContent ?? 0);
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
  return {
    el,
    asked,
    count,
    bell: () => [...el.querySelectorAll<HTMLAnchorElement>('[data-bell-key]')].map((a) => `${a.textContent!.trim()} → ${a.getAttribute('href')}`),
    bellTotal: () => sum([...el.querySelectorAll('.tb__pop-count')].map((e) => Number(e.textContent))),
    pagesTotal: () => sum([...el.querySelectorAll('.sb__sub .sb__badge')].map((e) => Number(e.textContent))),
    modulesTotal: () => sum([...el.querySelectorAll('[data-mod-id] .sb__badge')].map((e) => Number(e.textContent))),
  };
}

const COUNTS = {
  dDoc: ['Inventory.StockEntries.View', 5],
  dSa: ['Inventory.StockCounts.View', 2],
  openPo: ['Inventory.PurchaseOrders.View', 4],
  readyLn: ['Kitchen.Production.View', 3],
  fRev: ['Finance.Transactions.View', 0],
} as const;

describe('app-shell: the waiting work', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('the bell, the pages of the menu, the modules and «الرئيسية» all add up to the same number', () => {
    const { count, bellTotal, pagesTotal, modulesTotal } = openShell(null, COUNTS);
    expect([bellTotal(), pagesTotal(), modulesTotal(), count('[data-nav-id="home"]')]).toEqual([12, 12, 12, 12]);
    expect([count('[data-nav-id="docs"]'), count('[data-nav-id="invpo"]'), count('[data-nav-id="ksupply"]')]).toEqual([5, 4, 0]);
  });

  it('each line of the bell says what waits, how much, and opens the page that holds it', () => {
    expect(openShell(null, COUNTS).bell()).toEqual([
      'مستندات مخزون مسودة3 → /inventory/documents?tab=all',
      'تسويات مسودة2 → /inventory/documents?tab=sa',
      'أوامر شراء مفتوحة4 → /inventory/purchase-orders',
      'بنود إنتاج جاهزة للتشغيل3 → /kitchen/production?tab=lines',
    ]);
  });

  it('a count the person has no permission for is neither read nor shown', () => {
    const { asked, bell, pagesTotal } = openShell(['Kitchen.Production.View'], COUNTS);
    expect(asked).toEqual(['readyLn']);
    expect(bell()).toEqual(['بنود إنتاج جاهزة للتشغيل3 → /kitchen/production?tab=lines']);
    expect(pagesTotal()).toBe(3);
  });

  it('nothing waits: the bell says so, its icon has no mark, and the menu has no count', () => {
    const { el } = openShell(null, { fRev: ['Finance.Transactions.View', 0] });
    expect(el.querySelector('.tb__pop')!.textContent).toContain('لا شيء مطلوب منك الآن.');
    expect(el.querySelector('[data-testid="bell"]')!.textContent!.trim()).toBe('');
    expect(el.querySelector('[data-testid="bell"] button')!.getAttribute('aria-label')).toBe('التنبيهات');
    expect(el.querySelector('.tb__dot, .sb__badge, .sb__dot')).toBeNull();
  });
});