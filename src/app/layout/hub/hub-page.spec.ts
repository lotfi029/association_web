import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { HubPage } from './hub-page';

/** The tabs of a page as a person holding `held` (`null`: everything) reads them, each with its count. */
async function tabsOf(pageId: string, held: readonly string[] | null, counts: Readonly<Record<string, number>>, query = '') {
  const has = (p: string) => held === null || held.includes(p);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: 'page', component: HubPage, data: { pageId, loaders: {} } }]),
      { provide: PermissionService, useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has) } },
      { provide: NavBadgeService, useValue: { count: (key: string) => counts[key] ?? null } },
    ],
  });
  const harness = await RouterTestingHarness.create('/page' + query);
  return [...harness.routeNativeElement!.parentElement!.querySelectorAll('[role="tab"]')].map((t) => t.textContent!.replace(/\s+/g, ' ').trim());
}

describe('hub page: the counts on its tabs are the menu\'s', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('draft adjustments are counted on their own tab and not again on «الكل»', async () => {
    const tabs = await tabsOf('docs', null, { dDoc: 5, dSa: 2 });
    expect(tabs).toEqual(['الكل 3', 'رصيد أول المدة', 'الاستلام', 'الصرف', 'التحويل', 'التسوية 2']);
  });

  it('open purchase orders are counted in the kitchen only for a person without the inventory page', async () => {
    const count = { openPo: 4 };
    expect(await tabsOf('ksupply', null, count)).toContain('أوامر الشراء');
    TestBed.resetTestingModule();
    expect(await tabsOf('ksupply', ['Kitchen.Stock.View', 'Kitchen.Store.View'], count)).toContain('أوامر الشراء 4');
  });

  it('#88: the kitchen requests have no tab, until one is opened by its address or a transfer waits to be received', async () => {
    const three = ['المخزن', 'أوامر الشراء', 'الصادر'];
    expect(await tabsOf('ksupply', null, {})).toEqual(three);
    TestBed.resetTestingModule();
    expect(await tabsOf('ksupply', null, {}, '?tab=material-requests')).toEqual([...three, 'طلبات المواد والاستلام']);
    TestBed.resetTestingModule();
    // The menu counts it on «المواد», so the page says where it is.
    expect(await tabsOf('ksupply', null, { pendTrf: 2 })).toEqual([...three, 'طلبات المواد والاستلام 2']);
  });
});