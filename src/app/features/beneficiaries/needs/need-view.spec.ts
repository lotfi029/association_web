import { describe, expect, it } from 'vitest';
import type { NeedCategoryNode } from '@data/beneficiaries/models/need.model';
import { ineligibleReason, needStatusVariant, selectableUnder } from './need-view';

const node = (id: string, nameAr: string, extra: Partial<NeedCategoryNode> = {}, children: NeedCategoryNode[] = []): NeedCategoryNode => ({
  id, parentId: null, nameAr, level: 1, target: null, targetAr: null, isSensitive: false, minAge: null, socialStatusIds: [],
  isSelectable: true, defaultUnit: null, defaultUnitCost: null, sortOrder: 0, isActive: true, children, ...extra,
});

describe('FC W3: need view helpers', () => {
  it('maps every line status to a pill', () => {
    expect(needStatusVariant('Waiting')).toBe('warning');
    expect(needStatusVariant('Fulfilled')).toBe('success');
    expect(needStatusVariant('Cancelled')).toBe('archived');
  });

  it('lists the selectable, active items under a root by path; a heading or an inactive branch is skipped', () => {
    const root = node('r', 'أجهزة', { isSelectable: false }, [
      node('a', 'تبريد', { isSelectable: false, sortOrder: 2 }, [node('a1', 'ثلاجة')]),
      node('b', 'غسالة', { sortOrder: 1 }),
      node('c', 'قديم', { isActive: false }, [node('c1', 'مخفي')]),
    ]);
    expect(selectableUnder(root).map((f) => f.path)).toEqual(['أجهزة › غسالة', 'أجهزة › تبريد › ثلاجة']);
  });
});

describe('FC W3: who may take a line under a root', () => {
  const marriage = node('m', 'زواج', { minAge: 16, socialStatusIds: ['single'] });
  const single = { id: 'single', nameAr: 'أعزب' };

  it('refuses the under-age and the not-eligible social status, with the reason', () => {
    expect(ineligibleReason(marriage, { ageYears: 12, socialStatus: single })).toBe('أقل من 16 سنة');
    expect(ineligibleReason(marriage, { ageYears: 25, socialStatus: { id: 'married', nameAr: 'متزوج' } })).toBe('الحالة الاجتماعية «متزوج» غير مستحقة');
    expect(ineligibleReason(marriage, { ageYears: 25, socialStatus: null })).toBe('الحالة الاجتماعية غير مسجلة');
  });

  it('allows the eligible, and excludes an unknown age when the root has a minimum (the API refuses it - FC-FIX-1)', () => {
    expect(ineligibleReason(marriage, { ageYears: 20, socialStatus: single })).toBeNull();
    expect(ineligibleReason(marriage, { ageYears: null, socialStatus: single })).toBe('تاريخ الميلاد غير مسجل');
    expect(ineligibleReason(node('a', 'أجهزة'), { ageYears: 3, socialStatus: null })).toBeNull();
  });
});
