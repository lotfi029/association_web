import { describe, expect, it } from 'vitest';
import {
  prefillKeep,
  prefillRelations,
  relationRowComplete,
  sameRelation,
  toRelationInputs,
  type PrefillMember,
} from './relation-prefill';

const m = (
  id: string,
  relation: PrefillMember['relation'],
  gender: PrefillMember['gender'] = 'Male',
  relationOther: string | null = null,
): PrefillMember => ({
  id,
  relation,
  gender,
  relationOther,
});

const family = [
  m('h', 'Head', 'Male'),
  m('w', 'Wife', 'Female'),
  m('s', 'Son', 'Male'),
  m('d', 'Daughter', 'Female'),
  m('g', 'Father', 'Male'),
  m('o', 'Other', 'Male', 'ابن عم'),
];
const rel = (rows: ReturnType<typeof prefillRelations>, id: string) =>
  rows.find((r) => r.beneficiaryId === id);

describe('relation prefill (FAM-W2)', () => {
  it('wife becomes head: the old head is «زوج», the children stay ابن/ابنة, others keep their relation', () => {
    const rows = prefillRelations(family, 'w');
    expect(rows.map((r) => r.beneficiaryId)).toEqual(['h', 's', 'd', 'g', 'o']);
    expect(rel(rows, 'h')?.relation).toBe('Husband');
    expect(rel(rows, 's')?.relation).toBe('Son');
    expect(rel(rows, 'd')?.relation).toBe('Daughter');
    expect(rel(rows, 'g')?.relation).toBe('Father');
    expect(rel(rows, 'o')).toEqual({ beneficiaryId: 'o', relation: 'Other', relationOther: 'ابن عم' });
  });

  it('a son becomes head: his mother «أم», his father «أب», his sister «أخت»', () => {
    const rows = prefillRelations(family, 's');
    expect(rel(rows, 'w')?.relation).toBe('Mother');
    expect(rel(rows, 'h')?.relation).toBe('Father');
    expect(rel(rows, 'd')?.relation).toBe('Sister');
  });

  it('a female old head becomes «أم» of a son; a husband becomes «أب»', () => {
    const rows = prefillRelations(
      [m('h', 'Head', 'Female'), m('x', 'Husband', 'Male'), m('s', 'Son')],
      's',
    );
    expect(rel(rows, 'h')?.relation).toBe('Mother');
    expect(rel(rows, 'x')?.relation).toBe('Father');
  });

  it('a parent or sibling becomes head; anything else makes the old head «أخرى» with text to fill', () => {
    expect(rel(prefillRelations([m('h', 'Head'), m('f', 'Father')], 'f'), 'h')?.relation).toBe(
      'Son',
    );
    expect(
      rel(prefillRelations([m('h', 'Head', 'Female'), m('b', 'Brother')], 'b'), 'h')?.relation,
    ).toBe('Sister');
    const other = rel(prefillRelations([m('h', 'Head'), m('x', 'Grandson')], 'x'), 'h');
    expect(other).toEqual({ beneficiaryId: 'h', relation: 'Other', relationOther: null });
    expect(relationRowComplete(other!)).toBe(false);
  });

  it('never returns the new head, never «رب الأسرة»; an unknown new head gives nothing', () => {
    const rows = prefillRelations(family, 'w');
    expect(rows.some((r) => r.beneficiaryId === 'w' || r.relation === 'Head')).toBe(false);
    expect(prefillRelations(family, 'nobody')).toEqual([]);
  });

  it('E2: members joining another head start unset — never complete, never sent', () => {
    const rows = prefillKeep([m('h', 'Head'), m('s', 'Son')]);
    expect(rows).toEqual([
      { beneficiaryId: 'h', relation: '', relationOther: null },
      { beneficiaryId: 's', relation: '', relationOther: null },
    ]);
    expect(rows.some(relationRowComplete)).toBe(false);
    expect(() => toRelationInputs(rows)).toThrow();
  });

  it('E2: «نفس الصلة» gives the old relation; the old head becomes «أخرى» with its text to type', () => {
    expect(sameRelation(m('s', 'Son'))).toEqual({ beneficiaryId: 's', relation: 'Son', relationOther: null });
    expect(sameRelation(m('o', 'Other', 'Male', 'ابن عم'))).toEqual({ beneficiaryId: 'o', relation: 'Other', relationOther: 'ابن عم' });
    const head = sameRelation(m('h', 'Head'));
    expect(head).toEqual({ beneficiaryId: 'h', relation: 'Other', relationOther: null });
    expect(relationRowComplete(head)).toBe(false);
    expect(toRelationInputs([{ ...head, relationOther: ' زوج الابنة ' }])).toEqual([{ beneficiaryId: 'h', relation: 'Other', relationOther: 'زوج الابنة' }]);
  });
});
