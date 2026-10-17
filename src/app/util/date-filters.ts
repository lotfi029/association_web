/** A report filter's place in a من/إلى pair (`ams-date-range`), keyed by its param. */
export type DateRangeRole = { readonly role: 'from'; readonly toParam: string; readonly toLabel: string } | { readonly role: 'to' };

const PAIRS: Readonly<Record<string, string>> = { from: 'to', fromDate: 'toDate' };

/**
 * The report registries list a date range as two adjacent date filters (`from`/`to`, `fromDate`/`toDate`). This finds
 * those pairs so a report page renders each as ONE `ams-date-range` (design د) while the registry, its defaults and the
 * query string keep the two params exactly as before. A lone date filter (`asOf`, a `from` with no `to`) gets no role.
 */
export function dateRangeRoles(
  filters: readonly { readonly param: string; readonly kind: string; readonly label: string }[],
): Readonly<Record<string, DateRangeRole>> {
  const roles: Record<string, DateRangeRole> = {};
  filters.forEach((f, i) => {
    const next = filters[i + 1];
    if (f.kind === 'date' && next?.kind === 'date' && PAIRS[f.param] === next.param) {
      roles[f.param] = { role: 'from', toParam: next.param, toLabel: next.label };
      roles[next.param] = { role: 'to' };
    }
  });
  return roles;
}
