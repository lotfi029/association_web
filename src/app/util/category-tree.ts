/** CAT: the category tree, computed from the flat list (`parentCategoryId`). The API allows 5 levels
 * (`ProductCategory.MaxDepth`); the server checks every rule again — these helpers only keep a mistake off the wire. */
export const CATEGORY_MAX_DEPTH = 5;

export interface CategoryNode {
  readonly id: string;
  readonly nameAr: string;
  readonly parentCategoryId: string | null;
  readonly isActive: boolean;
  readonly level?: number;
  readonly pathAr?: string;
}

export interface CategoryRow<T extends CategoryNode> {
  readonly category: T;
  /** 1 for a top-level category. */
  readonly level: number;
  readonly pathAr: string;
  readonly hasChildren: boolean;
}

function childrenOf<T extends CategoryNode>(items: readonly T[]): Map<string | null, T[]> {
  const ids = new Set(items.map((c) => c.id));
  const map = new Map<string | null, T[]>();
  for (const c of items) {
    // A parent outside the list (an inactive one in an active-only list) reads as a top-level row.
    const key = c.parentCategoryId && ids.has(c.parentCategoryId) ? c.parentCategoryId : null;
    const list = map.get(key) ?? [];
    list.push(c);
    map.set(key, list);
  }
  for (const list of map.values()) list.sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'));
  return map;
}

/** Depth-first rows: each parent directly above its sub-categories, siblings by name. */
export function categoryRows<T extends CategoryNode>(items: readonly T[]): CategoryRow<T>[] {
  const children = childrenOf(items);
  const rows: CategoryRow<T>[] = [];
  const walk = (parent: string | null, level: number, prefix: string): void => {
    if (level > CATEGORY_MAX_DEPTH + 1) return;
    for (const c of children.get(parent) ?? []) {
      const pathAr = prefix ? `${prefix} / ${c.nameAr}` : c.nameAr;
      rows.push({ category: c, level, pathAr, hasChildren: (children.get(c.id) ?? []).length > 0 });
      walk(c.id, level + 1, pathAr);
    }
  };
  walk(null, 1, '');
  return rows;
}

/** The category and everything under it. */
export function subtreeIds(items: readonly CategoryNode[], id: string): Set<string> {
  const children = childrenOf(items);
  const out = new Set<string>([id]);
  const queue = [id];
  while (queue.length) {
    for (const c of children.get(queue.shift()!) ?? []) {
      if (!out.has(c.id)) {
        out.add(c.id);
        queue.push(c.id);
      }
    }
  }
  return out;
}

/** 1 for a category with no sub-categories. */
export function subtreeHeight(items: readonly CategoryNode[], id: string): number {
  const children = childrenOf(items);
  const height = (node: string, depth: number): number =>
    depth > CATEGORY_MAX_DEPTH ? 1 : 1 + Math.max(0, ...(children.get(node) ?? []).map((c) => height(c.id, depth + 1)));
  return height(id, 1);
}

/** The parents a category may take: active, outside its own subtree, and shallow enough that its subtree still fits
 * in 5 levels. `movingId` null = a new category. The current parent stays selectable even when inactive. */
export function parentChoices<T extends CategoryNode>(items: readonly T[], movingId: string | null): CategoryRow<T>[] {
  const own = movingId ? subtreeIds(items, movingId) : new Set<string>();
  const height = movingId ? subtreeHeight(items, movingId) : 1;
  const current = movingId ? (items.find((c) => c.id === movingId)?.parentCategoryId ?? null) : null;
  return categoryRows(items).filter(
    (r) => !own.has(r.category.id) && r.level + height <= CATEGORY_MAX_DEPTH && (r.category.isActive || r.category.id === current),
  );
}
