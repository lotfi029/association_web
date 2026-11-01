import { describe, expect, it } from 'vitest';
import { eventSummary, type SummaryLine } from './event-summary';

const flat = (lines: readonly SummaryLine[]) =>
  lines.map((l) =>
    l
      .map((p) => (p.kind === 'family' ? `[${p.number}]` : p.text))
      .join('')
      .replace(/[⁦⁩]/g, ''),
  );

describe('event summary (FAM-W2)', () => {
  it("head change: from → to, the old head's fate, the name before → after", () => {
    const lines = eventSummary({
      kind: 'HeadChanged',
      payload: {
        fromHead: { id: 'a', number: 'BEN_FAM_000001', fullNameAr: 'أحمد' },
        toHead: { id: 'b', number: 'BEN_FAM_000002', fullNameAr: 'فاطمة' },
        oldHeadStatus: 'Deceased',
        relationsBefore: [{ Id: 'x', MemberNumber: 'BEN_FAM_000003', relation: 'Son' }],
        familyNameBefore: 'أسرة أحمد',
        familyNameAfter: 'أسرة فاطمة',
      },
    });
    expect(flat(lines)).toEqual([
      'رب الأسرة: من أحمد (BEN_FAM_000001) إلى فاطمة (BEN_FAM_000002)',
      'رب الأسرة السابق: متوفى',
      'اسم الأسرة: من «أسرة أحمد» إلى «أسرة فاطمة»',
    ]);
  });

  it("a split: the moved members (PascalCase list items), the new family as a family part, the source's new head", () => {
    const lines = eventSummary({
      kind: 'Split',
      payload: {
        members: [
          { Id: '1', MemberNumber: 'BEN_FAM_000010', FullNameAr: 'علي', relationAfter: 'Head' },
          { Id: '2', MemberNumber: 'BEN_FAM_000011', FullNameAr: 'سارة' },
        ],
        otherFamily: { id: 'f2', number: 'BEN_0099', fullNameAr: 'أسرة علي' },
        sourceHeadChanged: true,
        sourceNewHead: { id: '3', number: 'BEN_FAM_000012', fullNameAr: 'منى' },
      },
    });
    expect(flat(lines)).toEqual([
      'الأفراد المنقولون: علي (BEN_FAM_000010)، سارة (BEN_FAM_000011)',
      'إلى الأسرة الجديدة [BEN_0099]',
      'رب الأسرة الجديد للأسرة الأصلية: منى (BEN_FAM_000012)',
    ]);
    const family = lines[1].find((p) => p.kind === 'family');
    expect(family).toEqual({ kind: 'family', id: 'f2', number: 'BEN_0099', nameAr: 'أسرة علي' });
  });

  it('a member status change in Arabic with the date dd/mm/yyyy', () => {
    const lines = eventSummary({
      kind: 'MemberStatusChanged',
      payload: {
        beneficiaryId: 'm',
        beneficiaryNumber: 'BEN_FAM_000005',
        fullNameAr: 'خالد',
        from: 'Active',
        to: 'Left',
        date: '2026-10-23',
      },
    });
    expect(flat(lines)).toEqual(['خالد (BEN_FAM_000005): من نشط إلى ترك الأسرة بتاريخ 23/10/2026']);
  });

  it('ignores unknown keys, unknown kinds and non-object payloads — nothing raw', () => {
    expect(eventSummary({ kind: 'HeadChanged', payload: { surprise: { deep: 1 } } })).toEqual([]);
    expect(
      eventSummary({ kind: 'SomethingNew', payload: { members: [{ FullNameAr: 'x' }] } }),
    ).toEqual([]);
    expect(eventSummary({ kind: 'MergedInto', payload: '{"a":1}' })).toEqual([]);
    expect(eventSummary({ kind: 'MergedInto', payload: null })).toEqual([]);
  });

  it("a merge from the target's side: the joining members and the source family", () => {
    const lines = eventSummary({
      kind: 'MergedFrom',
      payload: {
        otherFamily: { id: 's', number: 'BEN_0007', fullNameAr: 'أسرة ب' },
        members: [{ Id: '1', MemberNumber: 'BEN_FAM_000020', FullNameAr: 'هند' }],
      },
    });
    expect(flat(lines)).toEqual(['الأفراد المنضمون: هند (BEN_FAM_000020)', 'من أسرة [BEN_0007]']);
  });
});
