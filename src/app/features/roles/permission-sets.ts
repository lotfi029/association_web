import type { PermissionCatalogEntry, RoleDetail } from './models/role.model';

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

/** The role with this set in place of its own, as the API reads it back. */
export function withPermissions(role: RoleDetail, permissions: readonly string[], catalog: Catalog): RoleDetail {
  let { matchesDefault } = role;
  if (role.defaultPermissions) {
    const { added, removed } = comparePermissions(role.defaultPermissions, permissions, catalog);
    matchesDefault = added.length + removed.length === 0;
  }
  return { ...role, permissions, effectivePermissions: [...allowedBy(permissions, catalog)], matchesDefault };
}

/** How a default role that was changed differs from its definition: from the definition to the role. Null for any other role,
 * and until the catalog is there to name the permissions. That it was changed is the API's word (`matchesDefault`), the same
 * one the list shows. */
export function changeFromDefault(role: Pick<RoleDetail, 'permissions' | 'defaultPermissions' | 'matchesDefault'> | null | undefined, catalog: Catalog | undefined): PermissionDifference | null {
  if (role?.matchesDefault !== false || !role.defaultPermissions || !catalog) return null;
  const change = comparePermissions(role.defaultPermissions, role.permissions, catalog);
  return change.added.length + change.removed.length > 0 ? change : null;
}
