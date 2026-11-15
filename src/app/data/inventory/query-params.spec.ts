import { describe, expect, it } from 'vitest';
import { toCategory } from '@data/reference/services/master-data-api.service';
import { toParams } from './query-params';

describe('INV3-W1 data helpers', () => {
  it('toParams drops empty values and repeats array keys (the API Guid[] binding)', () => {
    const p = toParams({
      search: '',
      groupId: null,
      kind: 'Stock',
      page: 0,
      ids: ['a', 'b'],
      lendable: false,
      x: undefined,
    });
    expect(p.keys().sort()).toEqual(['ids', 'kind', 'lendable', 'page']);
    expect(p.getAll('ids')).toEqual(['a', 'b']);
    expect(p.get('page')).toBe('0');
    expect(p.get('lendable')).toBe('false');
  });

  it('toCategory maps a V3 item group onto the CAT tree shape (parentId → parentCategoryId)', () => {
    expect(
      toCategory({
        id: 'g2',
        nameAr: 'حبوب',
        parentId: 'g1',
        isActive: true,
        level: 2,
        pathAr: 'أغذية / حبوب',
      }),
    ).toEqual({
      id: 'g2',
      nameAr: 'حبوب',
      parentCategoryId: 'g1',
      isActive: true,
      level: 2,
      pathAr: 'أغذية / حبوب',
    });
  });
});
