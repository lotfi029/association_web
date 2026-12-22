import { describe, expect, it } from 'vitest';
import type { NeedCategoryNode, NeedDto } from '@data/beneficiaries/models/need.model';
import { byNeedOrder, canEditAll, ineligibleReason, needState, needStatusVariant, needTagVariant, rootRefusal, selectableUnder } from './need-rules';

const node = (id: string, nameAr: string, extra: Partial<NeedCategoryNode> = {}, children: NeedCategoryNode[] = []): NeedCategoryNode => ({
  id, parentId: null, nameAr, level: 1, target: 'Either', targetAr: null, isSensitive: false, minAge: null, socialStatusIds: [],
  isSelectable: true, defaultUnit: null, defaultUnitCost: null, sortOrder: 0, isActive: true, children, ...extra,
});

describe('the one state of a need in a list', () => {
  const n = (o: Partial<NeedDto>): NeedDto => ({ status: 'Draft', statusAr: 'مسودة', kind: 'Issue', tags: [], missing: [], turn: 'Step', waitsFor: null, ...o }) as NeedDto;

  it('says what is ready, whom it waits for, or what it lacks', () => {
    expect(needState(n({ turn: 'Now' })).label).toBe('متاح الآن');
    expect(needState(n({ turn: 'Now', kind: 'Finance', missing: ['الحساب'] })).label).toBe('جاهز للصرف');
    expect(needState(n({ turn: 'Other', waitsFor: 'Finance', missing: ['الحساب'] })).label).toBe('بانتظار المالية');
    expect(needState(n({ turn: 'Other', waitsFor: 'Stock', tags: ['Unavailable'] })).label).toBe('بانتظار المخزن');
    expect(needState(n({ turn: 'Other', waitsFor: 'Data' })).label).toBe('بانتظار إكمال البيانات');
    expect(needState(n({ missing: ['اسم المستلم'], tags: ['Incomplete'] })).label).toBe('ينقصه: اسم المستلم');
    expect(needState(n({ tags: ['AwaitingCompletion', 'Incomplete'], missing: ['المخزن'] })).label).toBe('المستند ينتظر الإكمال');
    expect(needState(n({ tags: ['Unavailable', 'Buying'] })).label).toBe('قيد الشراء');
    expect(needState(n({ tags: ['Unavailable'], missing: ['المخزن'] })).label).toBe('غير متاح');
    expect(needState(n({ status: 'Completed', statusAr: 'مكتمل', turn: 'Done' }))).toEqual({ label: 'مكتمل', tone: 'success' });
  });
});

describe('NWF: need pills', () => {
  it('maps every status and tag to a pill', () => {
    expect(needStatusVariant('Draft')).toBe('warning');
    expect(needStatusVariant('Completed')).toBe('success');
    expect(needStatusVariant('Returned')).toBe('info');
    expect(needStatusVariant('Reversed')).toBe('neutral');
    expect(needStatusVariant('Cancelled')).toBe('archived');
    expect(needTagVariant('Available')).toBe('success');
    expect(needTagVariant('Incomplete')).toBe('danger');
    expect(needTagVariant('AwaitingCompletion')).toBe('info');
  });

  it('edits and cancels a Draft only, never while a Draft document waits (D24)', () => {
    expect(canEditAll({ status: 'Draft', tags: [] })).toBe(true);
    expect(canEditAll({ status: 'Draft', tags: ['AwaitingCompletion'] })).toBe(false);
    expect(canEditAll({ status: 'Completed', tags: [] })).toBe(false);
  });

  it('orders urgent first, then by creation time, then by id', () => {
    const n = (id: string, priority: 'Urgent' | 'Normal', createdAtUtc: string) => ({ id, priority, createdAtUtc }) as NeedDto;
    const rows = [n('c', 'Normal', '2026-01-01'), n('b', 'Urgent', '2026-02-01'), n('a', 'Normal', '2026-01-01')];
    expect([...rows].sort(byNeedOrder).map((r) => r.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('NWF: the category tree', () => {
  it('lists the selectable, active items under a root by path; a heading or an inactive branch is skipped', () => {
    const root = node('r', 'أجهزة', { isSelectable: false }, [
      node('a', 'تبريد', { isSelectable: false, sortOrder: 2 }, [node('a1', 'ثلاجة')]),
      node('b', 'غسالة', { sortOrder: 1 }),
      node('c', 'قديم', { isActive: false }, [node('c1', 'مخفي')]),
    ]);
    expect(selectableUnder(root).map((f) => f.path)).toEqual(['أجهزة › غسالة', 'أجهزة › تبريد › ثلاجة']);
  });
});

describe('NWF: who may take a need under a root', () => {
  const marriage = node('m', 'زواج', { minAge: 16, socialStatusIds: ['single'], target: 'Beneficiary' });
  const single = { id: 'single', nameAr: 'أعزب' };

  it('refuses the under-age and the not-eligible social status, with the reason', () => {
    expect(ineligibleReason(marriage, { ageYears: 12, socialStatus: single })).toBe('أقل من 16 سنة');
    expect(ineligibleReason(marriage, { ageYears: 25, socialStatus: { id: 'married', nameAr: 'متزوج' } })).toBe('الحالة الاجتماعية «متزوج» غير مستحقة');
    expect(ineligibleReason(marriage, { ageYears: 25, socialStatus: null })).toBe('الحالة الاجتماعية غير مسجلة');
    expect(ineligibleReason(marriage, { ageYears: null, socialStatus: single })).toBe('تاريخ الميلاد غير مسجل');
    expect(ineligibleReason(marriage, { ageYears: 20, socialStatus: single })).toBeNull();
  });

  it('follows the root target: a person-only root refuses the family, a family-only root refuses a person', () => {
    expect(rootRefusal(marriage, null)).toBe('لفرد فقط');
    expect(rootRefusal(node('f', 'أجهزة', { target: 'Family' }), { ageYears: 30, socialStatus: null })).toBe('للأسرة كلها فقط');
    expect(rootRefusal(node('e', 'علاج'), null)).toBeNull();
  });
});
