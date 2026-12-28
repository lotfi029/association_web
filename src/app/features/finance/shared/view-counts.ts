import { HttpClient, HttpParams } from '@angular/common/http';
import { computed, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { SavedView } from '@ui/saved-views/saved-views';
import { viewFilters } from '@ui/saved-views/saved-views';
import { safeResource } from '@util/safe-resource';

type ParamValue = string | number | boolean | null | undefined;

/** What one page counts: its list's URL, the params every view shares (the header fund, the scope), the paging params
 * that ask for one row, and the views. Undefined = not yet (the fund scope is loading) or not allowed. */
export interface ViewCountRequest {
  readonly url: string;
  /** The params the list forces whatever the view - the header `fundId`, any scope - laid over each view's filters (an
   * empty one is left out), so a chip and the list it opens always count the same rows. */
  readonly base: Readonly<Record<string, ParamValue>>;
  /** One row only: `{ page: 1, size: 1 }` (transactions, 1-based) or `{ page: 0, pageSize: 1 }` (entries, 0-based). */
  readonly onePage: Readonly<Record<string, ParamValue>>;
  readonly views: readonly SavedView[];
  /** A view's query as the list sends it; as it stands when left out. */
  readonly filtersOf?: (query: string) => Readonly<Record<string, ParamValue>>;
  /** A view whose list the caller can't read is not counted (null). */
  readonly canCount?: (view: SavedView) => boolean;
}

/**
 * FRD view counts: one count call per view (`onePage`), reading the body's `totalCount` or the `X-Total-Count` header.
 * Runs when the request changes (a page visit, the header fund, a view saved) and on `reload()` (after a save or a post).
 * A failed call leaves that view's count out (null), never 0.
 */
export function viewCounts(request: () => ViewCountRequest | undefined) {
  const http = inject(HttpClient);
  const counts = safeResource({
    params: request,
    loader: async ({ params: r }) => {
      const pairs = await Promise.all(
        r.views.map(async (view): Promise<readonly [string, number | null]> => {
          if (r.canCount && !r.canCount(view)) return [view.id, null];
          let params = new HttpParams();
          // The page's forced params (the header fund, the scope) win over a view's own, as they do on the list.
          const forced = Object.fromEntries(Object.entries(r.base).filter(([, v]) => v !== null && v !== undefined && v !== ''));
          for (const [k, v] of Object.entries({ ...(r.filtersOf ?? viewFilters)(view.query), ...forced, ...r.onePage })) {
            if (v !== null && v !== undefined && v !== '') params = params.set(k, String(v));
          }
          try {
            const res = await firstValueFrom(http.get<unknown>(r.url, { params, observe: 'response' }));
            return [view.id, totalOf(res.body, res.headers.get('X-Total-Count'))];
          } catch {
            return [view.id, null];
          }
        }),
      );
      return Object.fromEntries(pairs) as Readonly<Record<string, number | null>>;
    },
  });
  return {
    counts: computed<Readonly<Record<string, number | null>>>(() => counts.value() ?? {}),
    reload: () => counts.reload(),
  };
}

function totalOf(body: unknown, header: string | null): number | null {
  if (body && typeof body === 'object' && 'totalCount' in body && typeof (body as { totalCount: unknown }).totalCount === 'number') {
    return (body as { totalCount: number }).totalCount;
  }
  const n = header === null ? NaN : Number(header);
  return Number.isFinite(n) ? n : Array.isArray(body) ? body.length : null;
}
