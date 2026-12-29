import { Component, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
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

describe('hub page: the module\'s settings, off its menu', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** The link as a person holding `held` sees it on the page `pageId`: its words and its address. */
  async function linkOn(pageId: string, held: readonly string[]): Promise<string | null> {
    await tabsOf(pageId, held, {});
    const links = [...document.querySelectorAll('[data-testid="module-settings-link"]')];
    expect(links.length).toBeLessThanOrEqual(1);
    return links.length ? `${links[0].textContent!.trim()} ${links[0].getAttribute('href')}` : null;
  }

  it.each(['fov', 'ftx', 'facc', 'ffund', 'floan'])('%s links to them, on the first section the person may open', async (pageId) => {
    const pages = ['Finance.Dashboard.View', 'Finance.Transactions.View', 'Finance.Accounts.View', 'Finance.Funds.View', 'Finance.Loans.View'];
    expect(await linkOn(pageId, [...pages, 'Finance.Categories.View'])).toBe('إعدادات الحسابات /finance/settings?tab=categories');
  });

  it('is not shown to who may open none of its sections, on the page itself, or in a module whose menu lists its settings', async () => {
    expect(await linkOn('ffund', ['Finance.Funds.View'])).toBeNull();
    TestBed.resetTestingModule();
    expect(await linkOn('fset', ['Finance.Categories.View'])).toBeNull();
    TestBed.resetTestingModule();
    expect(await linkOn('kprod', ['Kitchen.Production.View', 'Kitchen.Meals.View'])).toBeNull();
  });
});

@Component({ imports: [AmsPageFrame], template: '<ams-page-frame><button frameMain id="new">جديد</button><p id="rows">الصفوف</p></ams-page-frame>' })
class OnFrame {}
@Component({ imports: [AmsPageFrame], template: '<ams-page-frame><p id="rows">الصفوف</p></ams-page-frame>' })
class OnFrameNoButton {}
@Component({ template: '<p id="rows">الصفوف</p>' })
class NotMoved {}

describe('hub page: a screen on a page frame', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function open(pageId: string, screens: Readonly<Record<string, Type<unknown>>>) {
    const loaders = Object.fromEntries(Object.entries(screens).map(([tab, screen]) => [tab, () => Promise.resolve(screen)]));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'page', component: HubPage, data: { pageId, loaders } }]),
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true } },
        { provide: NavBadgeService, useValue: { count: () => null } },
      ],
    });
    const harness = await RouterTestingHarness.create('/page');
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await new Promise((r) => setTimeout(r));
        harness.detectChanges();
      }
    };
    await settle();
    const el = harness.routeNativeElement!.parentElement!;
    /** The page's parts in reading order, each marked when it is inside the frame. */
    const parts = () => [...el.querySelectorAll('h1, [role="tablist"], [data-testid="module-settings-link"], #new, #rows')].map((e) => `${e.id || e.getAttribute('data-testid') || e.getAttribute('role') || e.tagName}${e.closest('ams-page-frame') ? ' in the frame' : ''}`);
    return { el, harness, settle, parts };
  }

  it('shows the page\'s title and tabs once, in the frame, with the screen\'s button on the title\'s row', async () => {
    const { el, parts } = await open('kprod', { lines: OnFrame });
    expect(parts()).toEqual(['H1 in the frame', 'new in the frame', 'tablist in the frame', 'rows in the frame']);
    expect(el.querySelector('#rows')!.closest('[role="tabpanel"]')!.id).toBe(el.querySelector('[role="tab"][aria-selected="true"]')!.getAttribute('aria-controls'));
    expect(el.querySelectorAll('[role="tabpanel"]').length).toBe(1);
  });

  it('leaves them where they were for a screen that has not moved, also after one that has', async () => {
    const { harness, settle, parts } = await open('kprod', { lines: OnFrame, meals: NotMoved });
    await harness.navigateByUrl('/page?tab=meals');
    await settle();
    expect(parts()).toEqual(['H1', 'tablist', 'rows']);
  });

  it('a side list goes into the frame with the title, and opens no panel of tabs', async () => {
    const { el, harness, settle, parts } = await open('settings', { 'password-policy': OnFrame, modules: NotMoved });
    await harness.navigateByUrl('/page?s=password-policy');
    await settle();
    expect(parts()).toEqual(['H1 in the frame', 'new in the frame', 'rows in the frame']);
    expect(el.querySelectorAll('app-hub-side').length).toBe(1);
    expect(el.querySelector('app-hub-side')!.closest('.ams-frame__side')).not.toBeNull();
    expect(el.querySelector('[role="tabpanel"]')).toBeNull();
    await harness.navigateByUrl('/page?s=modules');
    await settle();
    expect(parts()).toEqual(['H1', 'rows']);
    expect(el.querySelectorAll('app-hub-side').length).toBe(1);
  });

  it('the menu of what the page creates is its main button only where the screen has none', async () => {
    const { el, harness, settle } = await open('kmeals', { waste: OnFrame, batches: OnFrameNoButton });
    const menu = () => [...el.querySelectorAll('ams-menu-button')].map((m) => [!!m.closest('.ams-main'), !!m.querySelector('.ams-menu-button__btn--secondary')]);
    await harness.navigateByUrl('/page?tab=waste');
    await settle();
    expect(menu()).toEqual([[false, true]]);
    await harness.navigateByUrl('/page?tab=batches');
    await settle();
    expect(menu()).toEqual([[true, false]]);
  });

  it('a page with no title of its own gives the frame its link to the settings', async () => {
    const { parts } = await open('fov', { overview: OnFrame });
    expect(parts()).toEqual(['module-settings-link in the frame', 'new in the frame', 'rows in the frame']);
  });
});
