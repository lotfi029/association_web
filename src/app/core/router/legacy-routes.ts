import { inject } from '@angular/core';
import { Route, Router, UrlSegment, UrlTree } from '@angular/router';
import { pageForPath, resolveTab } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { LEGACY_RULES, legacyTarget, type LegacyTarget } from './legacy-map';

/**
 * D1 (design v2, D-1): the redirect routes for every pre-v2 URL, built from `legacy-map.ts`. Mounted at the top of
 * the route table (before the Shell), so an old bookmark, an old `?open=` deep link, a nav badge link still pointing
 * at an old path, or an old proof lands on the new page + tab with its query intact; the Shell's `authGuard` and the
 * new page's own tab guard then apply exactly as before. Nothing in the old URL space is dropped.
 *
 * `/kitchen/meals` is the one path both IAs use: its rule only fires for an old URL (no `tab`), decided in `canMatch`
 * against the navigation's query.
 */
export const LEGACY_ROUTES: Route[] = LEGACY_RULES.map((rule): Route => {
  if (rule.when) {
    // A conditional rule can't be a `redirectTo` (Angular runs redirects before guards): its `canMatch` returns the
    // redirect itself when the rule applies, and `false` otherwise so the new page's own route matches.
    return {
      path: rule.from.slice(1),
      pathMatch: 'full',
      children: [],
      canMatch: [
        (_route: Route, segments: UrlSegment[]) => {
          const router = inject(Router);
          const original = router.currentNavigation()?.extractedUrl;
          // Only the URL the user asked for counts: an old path already redirected here (e.g. /kitchen/meal-batches →
          // /kitchen/meals?tab=batches) is a new-IA URL by now, whatever the original query said.
          const originalPath = '/' + (original?.root.children['primary']?.segments ?? []).map((s) => s.path).join('/');
          const query = stringQuery(original?.queryParams ?? {});
          if (originalPath !== rule.from || !rule.when!(query)) return false;
          const target = legacyTarget('/' + segments.map((s) => s.path).join('/'), query)!;
          return router.createUrlTree([target.path], { queryParams: rule.orFirstAllowedTab ? allowedTab(target) : target.query });
        },
      ],
    };
  }
  return {
    path: rule.from.slice(1),
    pathMatch: 'full',
    redirectTo: ({ params, queryParams }): UrlTree => {
      const router = inject(Router);
      const path = rule.from.replace(/:([^/]+)/g, (_, name: string) => String(params[name] ?? ''));
      const target = legacyTarget(path, stringQuery(queryParams))!;
      const { otherwise } = rule;
      const own = !otherwise || inject(PermissionService).hasAny(otherwise.lacks);
      return router.createUrlTree([target.path], { queryParams: own ? target.query : { ...target.query, ...otherwise.query } });
    },
  };
});

/** `LegacyRule.orFirstAllowedTab`: the query with a tab this person may open. With none, it stays as it is and the page's
 * own guard answers. */
function allowedTab(target: LegacyTarget): Readonly<Record<string, string>> {
  const permissions = inject(PermissionService);
  const page = pageForPath(target.path);
  const tab = page && resolveTab(page, target.query[page.tabParam] ?? null, (p) => permissions.has(p));
  return tab ? { ...target.query, [page.tabParam]: tab.id } : target.query;
}

function stringQuery(query: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) out[key] = Array.isArray(value) ? String(value[0]) : String(value);
  }
  return out;
}
