import type { PermissionCatalogEntry } from './models/role.model';

type Catalog = readonly PermissionCatalogEntry[];

/** What each permission brings along, link after link (`impliedBy` names the next one), itself left out. */
export function broughtAlong(catalog: Catalog): (permission: string) => ReadonlySet<string> {
  const next = new Map(catalog.map((e) => [e.permission, e.impliedBy]));
  return (permission) => {
    const chain = new Set<string>();
    for (let p = next.get(permission); p && p !== permission && !chain.has(p); p = next.get(p)) chain.add(p);
    return chain;
  };
}

/** What a set of permissions allows: the ones given and all they bring along, as the API's evaluator works it out. */
export function allowedBy(given: Iterable<string>, catalog: Catalog): ReadonlySet<string> {
  const brings = broughtAlong(catalog);
  const own = [...given];
  return new Set([...own, ...own.flatMap((p) => [...brings(p)])]);
}

export interface PermissionDifference {
  readonly added: Catalog;
  readonly removed: Catalog;
}

/** How two sets differ in what they allow, in the order of the catalog: a permission given by itself in one and brought along
 * in the other is no difference. */
export function comparePermissions(before: Iterable<string>, after: Iterable<string>, catalog: Catalog): PermissionDifference {
  const [was, is] = [allowedBy(before, catalog), allowedBy(after, catalog)];
  return {
    added: catalog.filter((e) => is.has(e.permission) && !was.has(e.permission)),
    removed: catalog.filter((e) => was.has(e.permission) && !is.has(e.permission)),
  };
}
