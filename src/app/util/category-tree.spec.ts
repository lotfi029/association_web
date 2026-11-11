import { CATEGORY_MAX_DEPTH, categoryRows, parentChoices, subtreeHeight, subtreeIds } from './category-tree';

const c = (id: string, parentCategoryId: string | null, isActive = true) => ({ id, nameAr: id, parentCategoryId, isActive });
// a > b > c > d > e (5 levels), x > y
const items = [c('a', null), c('b', 'a'), c('c', 'b'), c('d', 'c'), c('e', 'd'), c('x', null), c('y', 'x')];

describe('category-tree', () => {
  it('orders depth-first with level and path', () => {
    const rows = categoryRows(items);
    expect(rows.map((r) => r.category.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'x', 'y']);
    expect(rows.map((r) => r.level)).toEqual([1, 2, 3, 4, 5, 1, 2]);
    expect(rows[4].pathAr).toBe('a / b / c / d / e');
    expect(rows[4].hasChildren).toBe(false);
    expect(rows[0].hasChildren).toBe(true);
  });

  it('treats a parent missing from the list as the top level', () => {
    expect(categoryRows([c('k', 'gone')])[0].level).toBe(1);
  });

  it('computes subtrees and heights', () => {
    expect([...subtreeIds(items, 'c')].sort()).toEqual(['c', 'd', 'e']);
    expect(subtreeHeight(items, 'a')).toBe(CATEGORY_MAX_DEPTH);
    expect(subtreeHeight(items, 'x')).toBe(2);
    expect(subtreeHeight(items, 'e')).toBe(1);
  });

  it('offers a new category every active parent above the last level', () => {
    expect(parentChoices(items, null).map((r) => r.category.id)).toEqual(['a', 'b', 'c', 'd', 'x', 'y']);
  });

  it('keeps a moved subtree inside 5 levels and out of itself', () => {
    // x has height 2: it fits under levels 1..3
    expect(parentChoices(items, 'x').map((r) => r.category.id)).toEqual(['a', 'b', 'c']);
    // c (height 3) can't go under its own d/e; fits under levels 1..2
    expect(parentChoices(items, 'c').map((r) => r.category.id)).toEqual(['a', 'b', 'x', 'y']);
  });

  it('leaves out inactive parents except the current one', () => {
    const list = [c('p', null, false), c('q', null, false), c('k', 'p')];
    expect(parentChoices(list, 'k').map((r) => r.category.id)).toEqual(['p']);
  });
});
