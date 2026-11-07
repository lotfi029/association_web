import { describe, expect, it } from 'vitest';
import { IA_PAGES, IaPage, IaTab } from '@core/nav/ia';
import { legacyTarget, legacyUrl, LEGACY_RULES } from './legacy-map';
import { OLD_ROUTES, OldRoute } from './legacy-routes.fixture';

/** Old paths that are not IA pages and keep living at the same URL. */
const KEPT = ['/login', '/change-password', '/not-authorized', '/design-system', '/kitchen/production/:orderId/report', '/kitchen/plans/:planId/report', '/kitchen/seasons/:seasonId/report'];

/** RD2 (A4): the IA page a target path opens - its own path, or `<path>/<section>` of a `tabFromPath` page. */
function pageAt(path: string): { page: IaPage; section: string | null } | null {
  const exact = IA_PAGES.find((p) => p.path === path);
  if (exact) return { page: exact, section: null };
  const owner = IA_PAGES.find((p) => p.tabFromPath && path.startsWith(p.path + '/') && !path.slice(p.path.length + 1).includes('/'));
  return owner ? { page: owner, section: path.slice(owner.path.length + 1) } : null;
}

const sample = (path: string) => path.replace(/:(\w+)/g, (_, name: string) => (name === 'key' ? 'current-stock' : `x-${name}`));

function landing(old: OldRoute, query: Record<string, string> = {}): { page: IaPage; tab: IaTab; query: Record<string, string> } {
  const path = sample(old.path);
  const target = legacyTarget(path, query) ?? { path, query };
  const at = pageAt(target.path);
  if (!at) throw new Error(`${old.path} → ${target.path}: no IA page`);
  const page = at.page;
  const tabId = at.section ?? target.query[page.tabParam];
  const tab = tabId ? page.tabs.find((t) => t.id === tabId) : page.tabs[0];
  if (!tab) throw new Error(`${old.path} → ${target.path}?${page.tabParam}=${tabId}: no such tab`);
  return { page, tab, query: { ...target.query } };
}

/**
 * D1 (design v2, D-1 + N1 + N3): every leaf route of the pre-v2 router (`legacy-routes.fixture.ts`, generated from
 * `origin/master` by `scripts/old-routes.py`) lands on a new page + tab whose guard is exactly the old route's, with and
 * without `?open=`; nothing of the old URL space is dropped.
 */
describe('legacy routes (D1)', () => {
  it('enumerates the whole old router (68 leaf routes)', () => {
    expect(OLD_ROUTES.length).toBe(68);
  });

  for (const old of OLD_ROUTES) {
    if (KEPT.includes(old.path)) {
      it(`${old.path} is kept as it is`, () => {
        expect(legacyTarget(sample(old.path))).toBeNull();
      });
      continue;
    }

    it(`${old.path} → a new page and a tab guarded like the old route`, () => {
      const { tab } = landing(old);
      expect([...tab.anyOf].sort()).toEqual([...(old.anyOf ?? [])].sort());
      expect([...(tab.allOf ?? [])].sort()).toEqual([...(old.allOf ?? [])].sort());
    });

    it(`${old.path}?open=… keeps the deep link`, () => {
      const { query, tab } = landing(old, { open: 'abc' });
      expect(query['open']).toBe('abc');
      expect([...tab.anyOf].sort()).toEqual([...(old.anyOf ?? [])].sort());
    });
  }

  it('RD2 (A4): the old beneficiaries settings land on «إعدادات الوحدة», the old section param dropped', () => {
    expect(legacyUrl('/settings?s=ben-lookups')).toBe('/beneficiaries/settings/gov');
    expect(legacyUrl('/settings?s=ben-lookups&x=1')).toBe('/beneficiaries/settings/gov?x=1');
    expect(legacyUrl('/beneficiaries/lookups')).toBe('/beneficiaries/settings/gov');
    expect(legacyUrl('/settings?s=finance')).toBe('/settings?s=finance');
  });

  it('carries every other query parameter (filters, a request to issue from, report filters)', () => {
    expect(legacyUrl('/inventory/kitchen-issues?kitchenId=k1')).toBe('/inventory/stock-entries?kitchenId=k1&type=Issue&purpose=Kitchen');
    expect(legacyUrl('/finance/reports?r=fund&from=2026-01-01')).toBe('/reports?r=fund&from=2026-01-01&m=finance');
    expect(legacyUrl('/inventory/reports/expiring?days=30')).toBe('/reports?days=30&m=inventory&r=expiring');
    expect(legacyUrl('/kitchen/reports/stock')).toBe('/reports?m=kitchen&r=stock');
  });

  it('keeps /kitchen/meals for the old recipes list and the new ready-meals page apart', () => {
    expect(legacyUrl('/kitchen/meals')).toBe('/kitchen/recipes');
    expect(legacyUrl('/kitchen/meals?open=m1')).toBe('/kitchen/recipes?open=m1');
    expect(legacyUrl('/kitchen/meals?tab=batches&open=b1')).toBe('/kitchen/meals?tab=batches&open=b1');
    expect(IA_PAGES.find((p) => p.path === '/kitchen/meals')?.requiresTab).toBe(true);
  });

  it('INV2-S8: the old documents land on the stock entries / counts, the design-v2 «المستندات» page on its tab\'s new home', () => {
    expect(legacyUrl('/inventory/receipts?open=d1')).toBe('/inventory/stock-entries?open=d1&type=Receipt');
    expect(legacyUrl('/inventory/adjustments?open=a1')).toBe('/inventory/stock-counts?open=a1');
    expect(legacyUrl('/inventory/kitchen-returns')).toBe('/inventory/kitchen-requests?tab=returns');
    expect(legacyUrl('/inventory/kitchen-returns?open=r1')).toBe('/inventory/stock-entries?open=r1&type=Receipt&purpose=KitchenReturn');
    expect(legacyUrl('/inventory/kitchen-requests?tab=issues')).toBe('/inventory/stock-entries?type=Issue&purpose=Kitchen');
    expect(legacyUrl('/inventory/kitchen-requests?tab=issues&open=i1')).toBe('/inventory/stock-entries?open=i1&type=Issue&purpose=Kitchen');
    expect(legacyUrl('/inventory/kitchen-requests?tab=returns&open=r1')).toBe('/inventory/stock-entries?open=r1&type=Receipt&purpose=KitchenReturn');
    expect(legacyUrl('/inventory/kitchen-requests?tab=returns')).toBe('/inventory/kitchen-requests?tab=returns');
    expect(legacyUrl('/inventory/kitchen-requests')).toBe('/inventory/kitchen-requests');
    expect(legacyUrl('/inventory/kitchen-stores')).toBe('/inventory/purchase-orders?tab=kitchen-stores');
    expect(legacyUrl('/inventory/purchase-orders')).toBe('/inventory/purchase-orders');
    expect(legacyUrl('/inventory/documents')).toBe('/inventory/stock-entries');
    expect(legacyUrl('/inventory/documents?tab=receipts')).toBe('/inventory/stock-entries?type=Receipt');
    expect(legacyUrl('/inventory/documents?tab=distributions&open=x')).toBe('/inventory/stock-entries?open=x&type=Issue&purpose=Family');
    expect(legacyUrl('/inventory/documents?tab=adjustments')).toBe('/inventory/stock-counts');
    expect(legacyUrl('/inventory/documents?tab=purchase-orders')).toBe('/inventory/purchase-orders?tab=purchase-orders');
    expect(legacyUrl('/inventory/documents?tab=kitchen-stores')).toBe('/inventory/purchase-orders?tab=kitchen-stores');
  });

  it('INV2-S8: the old kitchen issue / return deep links land on a tab guarded like «طلبات المطابخ»', () => {
    const kitchenRequests = OLD_ROUTES.find((r) => r.path === '/inventory/kitchen-requests')!;
    const kitchenReturns = OLD_ROUTES.find((r) => r.path === '/inventory/kitchen-returns')!;
    for (const [old, query] of [
      [kitchenRequests, { tab: 'issues' }],
      [kitchenRequests, { tab: 'issues', open: 'abc' }],
      [kitchenRequests, { tab: 'returns', open: 'abc' }],
      [kitchenReturns, { open: 'abc' }],
    ] as const) {
      const { page, tab, query: landed } = landing(old, { ...query });
      expect(page.path).toBe('/inventory/stock-entries');
      expect([...tab.anyOf].sort()).toEqual([...(old.anyOf ?? [])].sort());
      if ('open' in query) expect(landed['open']).toBe('abc');
    }
  });

  it('leaves current URLs alone', () => {
    for (const page of IA_PAGES) {
      if (page.requiresTab) continue;
      expect(legacyUrl(page.path)).toBe(page.path);
    }
  });

  it('points every rule at an IA page (or a kept route)', () => {
    for (const rule of LEGACY_RULES) {
      expect(pageAt(rule.to) !== null, rule.from).toBe(true);
    }
  });

  it('gives every old screen a home: each old guard appears on some tab', () => {
    const tabs = IA_PAGES.flatMap((p) => p.tabs);
    for (const old of OLD_ROUTES) {
      if (KEPT.includes(old.path) || !old.anyOf) continue;
      expect(tabs.some((t) => t.anyOf.join() === old.anyOf!.join()), old.path).toBe(true);
    }
  });
});
