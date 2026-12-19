import { TestBed } from '@angular/core/testing';
import { provideRouter, Route, UrlSegment } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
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

  it('the kitchen PO page is guarded by KITCHEN_PO_PAGE_READ, not the kitchen tab', () => {
    const route = match(`kitchen/supply/purchase-orders/${ID}`)!;
    const run = (held: readonly string[]) => {
      TestBed.configureTestingModule({
        providers: [provideRouter([]), { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } }],
      });
      const result = TestBed.runInInjectionContext(() => (route.canMatch![0] as (r: Route, s: UrlSegment[]) => unknown)(route, []));
      TestBed.resetTestingModule();
      return result === true;
    };
    expect(run(['Kitchen.Store.View'])).toBe(false);
    for (const p of KITCHEN_PO_PAGE_READ) expect(run([p])).toBe(true);
    expect(run(['Inventory.PurchaseOrders.View'])).toBe(false);
  });
});
