import { TestBed } from '@angular/core/testing';
import { provideRouter, Route, UrlSegment } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { tabAnyOf } from '@core/nav/ia';
import { RECORD_PAGES, RecordPageKind, recordPageAnyOf, recordPageLink } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions, HrPermissions, IdentityPermissions, InventoryPermissions, KitchenPermissions, SettingsPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { KITCHEN_PO_PAGE_READ } from '@features/kitchen-store/po-page';
import type { DetailRouteData } from '@layout/detail/detail-page';
import { detailRoutes } from './app.pages';

const ID = '0193a000-0000-7000-8000-000000000042';

/** SFW: the nine record pages are detail routes under their modules; the kitchen PO page is guarded by its read. */
describe('detailRoutes (SFW)', () => {
  const match = (url: string): Route | undefined => {
    const segments = url.split('/').filter(Boolean).map((p) => new UrlSegment(p, {}));
    return detailRoutes().find((r) => r.matcher?.(segments, {} as never, {} as never));
  };

  it.each([
    ['inventory/purchase-orders', 'invpo'],
    ['kitchen/supply/purchase-orders', 'ksupply'],
    ['suppliers', 'sups'],
    ['inventory/warehouses', 'invsetup'],
    ['finance/transactions', 'ftx'],
    ['finance/entries', 'ftx'],
    ['finance/accounts', 'facc'],
    ['finance/funds', 'settings'],
    ['finance/reconciliations', 'facc'],
  ])('/%s/<guid> is a detail page of %s', (prefix, pageId) => {
    const route = match(`${prefix}/${ID}`);
    expect((route?.data as DetailRouteData | undefined)?.pageId).toBe(pageId);
    // a word after the prefix is never a detail page (the hub's tabs and the redirects own those)
    expect((match(`${prefix}/register`)?.data as DetailRouteData | undefined)?.pageId).not.toBe(pageId);
  });

  const canMatch = (route: Route, held: readonly string[]): boolean => {
      TestBed.configureTestingModule({
        providers: [provideRouter([]), { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } }],
      });
      const result = TestBed.runInInjectionContext(() => (route.canMatch![0] as (r: Route, s: UrlSegment[]) => unknown)(route, []));
      TestBed.resetTestingModule();
      return result === true;
  };

  it('the kitchen PO page is guarded by KITCHEN_PO_PAGE_READ, not the kitchen tab', () => {
    const route = match(`kitchen/supply/purchase-orders/${ID}`)!;
    const run = (held: readonly string[]) => canMatch(route, held);
    expect(run(['Kitchen.Store.View'])).toBe(false);
    for (const p of KITCHEN_PO_PAGE_READ) expect(run([p])).toBe(true);
    expect(run(['Inventory.PurchaseOrders.View'])).toBe(false);
  });

  /** Every permission in the catalog (the leaves of the module objects). */
  const catalog = (() => {
    const out: string[] = [];
    const walk = (o: unknown): void => {
      if (typeof o === 'string') out.push(o);
      else if (o && typeof o === 'object') Object.values(o).forEach(walk);
    };
    [HrPermissions, IdentityPermissions, SettingsPermissions, InventoryPermissions, SuppliersPermissions, BeneficiariesPermissions, KitchenPermissions, FinancePermissions].forEach(walk);
    return [...new Set(out)];
  })();

  it.each(Object.keys(RECORD_PAGES) as RecordPageKind[])(
    'SFW-FIX-4: %s - the route and the window\'s «فتح كصفحة» open with exactly the same permissions',
    (kind) => {
      const page = RECORD_PAGES[kind];
      const route = match(`${page.prefix}/${ID}`)!;
      const data = route.data as DetailRouteData;
      expect([data.pageId, data.tabId]).toEqual([page.pageId, page.tabId]);
      const anyOf = recordPageAnyOf(kind);
      expect(anyOf.length).toBeGreaterThan(0);
      for (const p of anyOf) {
        expect(canMatch(route, [p])).toBe(true);
        expect(recordPageLink(kind, ID, (x) => x === p)).toBe(`/${page.prefix}/${ID}`);
      }
      // everything else in the catalog opens neither
      const rest = catalog.filter((p) => !anyOf.includes(p as never));
      expect(canMatch(route, rest)).toBe(false);
      expect(recordPageLink(kind, ID, (x) => rest.includes(x))).toBeNull();
    },
  );

  it('SFW-FIX-4: a missing tab fails closed; no id, no link', () => {
    expect(tabAnyOf('no-such-page', 'no-such-tab')).toEqual([]);
    expect(tabAnyOf('settings', 'no-such-tab')).toEqual([]);
    expect(recordPageLink('fund', null, () => true)).toBeNull();
  });
});
