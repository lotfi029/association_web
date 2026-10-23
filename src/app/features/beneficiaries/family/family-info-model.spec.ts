import { describe, expect, it } from 'vitest';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import { dropInactive, familyInfoDiff, familyInfoErrors, splitPrefill, type FamilyInfoLookupRows } from './family-info-model';

const source = {
  id: 'f',
  beneficiaryNumber: 'BEN_0001',
  fullNameAr: 'أسرة أحمد',
  phone: '0100',
  socialStatusId: 'ss',
  declaredHouseholdSize: 6,
  address: 'القاهرة',
  notes: 'ملاحظة',
  isActive: true,
  registeredOn: '2026-01-01',
  caseTypes: [
    { id: 'c1', nameAr: 'أيتام' },
    { id: 'c2', nameAr: 'مرضى' },
  ],
  priority: { id: 'p1', nameAr: 'عاجلة', colorToken: 'danger', rank: 1 },
  head: null,
  membersCount: 4,
  incomeStatus: { id: 'i1', nameAr: 'بلا دخل' },
  monthlyIncome: 500,
  incomeSources: 'معاش',
  mergedInto: null,
  hasOrphans: false,
} as unknown as BeneficiarySummary;

const rows = (inactive: readonly string[]): FamilyInfoLookupRows => ({
  caseTypes: [
    { id: 'c1', nameAr: 'أيتام', isActive: !inactive.includes('c1') },
    { id: 'c2', nameAr: 'مرضى', isActive: !inactive.includes('c2') },
  ],
  priorities: [{ id: 'p1', nameAr: 'عاجلة', isActive: !inactive.includes('p1') }],
  incomes: [{ id: 'i1', nameAr: 'بلا دخل', isActive: !inactive.includes('i1') }],
});

describe('FAM-W3a E1: a split\'s new family', () => {
  it('prefills from the source, named after the new head, declared size and notes empty', () => {
    const d = splitPrefill(source, 'محمود');
    expect(d).toMatchObject({ fullNameAr: 'محمود', phone: '0100', address: 'القاهرة', socialStatusId: 'ss', caseTypeIds: ['c1', 'c2'], priorityId: 'p1', incomeStatusId: 'i1', monthlyIncome: 500, incomeSources: 'معاش', declaredHouseholdSize: null, notes: '' });
  });

  it('drops nothing when everything is active', () => {
    const d = splitPrefill(source, 'محمود');
    expect(dropInactive(d, rows([]))).toEqual({ draft: d, dropped: [] });
  });

  it('drops every inactive case type, the inactive priority and income status, and names them', () => {
    const { draft, dropped } = dropInactive(splitPrefill(source, 'محمود'), rows(['c2', 'p1', 'i1']));
    expect(draft.caseTypeIds).toEqual(['c1']);
    expect(draft.priorityId).toBe('');
    expect(draft.incomeStatusId).toBe('');
    expect(dropped).toEqual(['مرضى', 'عاجلة', 'بلا دخل']);
  });

  it('dropping the last case type leaves the draft invalid (≥ 1 required)', () => {
    const { draft } = dropInactive(splitPrefill(source, 'محمود'), rows(['c1', 'c2']));
    expect(draft.caseTypeIds).toEqual([]);
    expect(familyInfoErrors(draft).caseTypeIds).toBeTruthy();
  });

  it('keeps a value the rows don\'t know (the server decides)', () => {
    const d = { ...splitPrefill(source, 'محمود'), caseTypeIds: ['zz'] };
    expect(dropInactive(d, rows([])).draft.caseTypeIds).toEqual(['zz']);
  });

  it('lists the fields that differ from the source', () => {
    const d = { ...splitPrefill(source, 'أسرة أحمد'), address: 'الجيزة', phone: ' 0100 ', caseTypeIds: ['c2', 'c1'] };
    expect(familyInfoDiff(d, source)).toEqual(['العنوان']);
    expect(familyInfoDiff(splitPrefill(source, 'محمود'), source)).toEqual(['الاسم']);
  });
});
