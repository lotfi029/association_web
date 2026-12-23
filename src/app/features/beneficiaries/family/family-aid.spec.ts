import type { FamilyAidItem } from '@data/beneficiaries/models/family-aid.model';
import { aidState, aidTitle } from './family-aid';

const row = (over: Partial<FamilyAidItem>) => ({ kind: 'Distribution', state: 'Submitted', titleAr: 'كرتونة', dueDate: null, outcomeAr: null, need: null, ...over }) as FamilyAidItem;
const said = (over: Partial<FamilyAidItem>) => `${aidState(row(over)).label}|${aidState(row(over)).tone}`;

describe('a row of everything given to the family', () => {
  it('a sponsorship payment says its month, the rest their own name', () => {
    expect(aidTitle(row({ kind: 'Sponsorship', titleAr: 'كفالة', dueDate: '2026-11-01' }))).toBe('كفالة - نوفمبر 2026');
    expect(aidTitle(row({}))).toBe('كرتونة');
  });

  it('a need reads as in the needs list', () => {
    const need = { status: 'Draft', kind: 'Issue', turn: 'Now', tags: [], missing: [] } as never;
    expect(said({ kind: 'Need', state: 'Draft', need })).toBe('متاح الآن|success');
  });

  it('a sponsorship payment by its delivery', () => {
    expect(['Delivered', 'NotReceived', 'Pending'].map((state) => said({ kind: 'Sponsorship', state }))).toEqual(['سُلّم|success', 'لم يُستلم|danger', 'لم يؤكَّد|warning']);
  });

  it('a stock issue: given, cancelled or a return', () => {
    expect(['Submitted', 'Cancelled', 'Returned'].map((state) => said({ state }))).toEqual(['صُرف|success', 'ملغى|danger', 'مرتجع|neutral']);
  });

  it('a device: still with the family, late, or how it ended', () => {
    expect([said({ kind: 'Lending', state: 'Open' }), said({ kind: 'Lending', state: 'Overdue' })]).toEqual(['ما زال لديها|info', 'متأخر الإرجاع|danger']);
    expect(said({ kind: 'Lending', state: 'Closed', outcomeAr: 'أُعيد إلى المخزن' })).toBe('أُعيد إلى المخزن|neutral');
  });

  it('a state it does not know is a dash, never the raw word', () => expect(said({ state: 'Other' })).toBe('—|neutral'));
});
