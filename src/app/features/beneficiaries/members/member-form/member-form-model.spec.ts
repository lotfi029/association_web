import { describe, expect, it } from 'vitest';
import { todayCairo } from '@util/date';
import { emptyMember, memberErrors, repeatedNationalIdIndexes, toMemberInput, type MemberDraft } from './member-form-model';

const named = (over: Partial<MemberDraft> = {}): MemberDraft => ({ ...emptyMember(), fullNameAr: 'فرد', relation: 'Son', gender: 'Male', nationalId: '29001010112345', ...over });

describe('member form model (FAM-W1)', () => {
  it('FC A1: the id is required; a national id is checked (the failing part named) and derives the gender', () => {
    expect(memberErrors(named({ nationalId: '' }), { mode: 'add', head: false }).nationalId).toBe('رقم الهوية مطلوب.');
    expect(memberErrors(named({ nationalId: '12345' }), { mode: 'add', head: false }).nationalId).toContain('14 رقمًا');
    expect(memberErrors(named({ nationalId: '49001010112345' }), { mode: 'add', head: false }).nationalId).toContain('القرن');
    expect(memberErrors(named({ nationalId: '31002300112345' }), { mode: 'add', head: false }).nationalId).toContain('غير صحيح');
    expect(memberErrors(named({ gender: '' }), { mode: 'add', head: false }).gender).toBeUndefined();
    expect(toMemberInput(named(), { mode: 'add', head: false }, false).gender).toBeNull();
  });

  it('FC A1: a passport needs the typed date of birth and gender', () => {
    const passport = named({ idType: 'Passport', nationalId: 'P123', gender: '', dateOfBirth: '' });
    const e = memberErrors(passport, { mode: 'add', head: false });
    expect(e.dateOfBirth).toBeDefined();
    expect(e.gender).toBeDefined();
    expect(memberErrors(named({ idType: 'Passport', nationalId: 'P123', dateOfBirth: '2000-01-01' }), { mode: 'add', head: false })).toEqual({});
    expect(memberErrors(named({ idType: 'Passport', nationalId: 'P1', dateOfBirth: '2999-01-01' }), { mode: 'add', head: false }).dateOfBirth).toBeDefined();
    expect(todayCairo().length).toBe(10);
  });

  it('needs the «أخرى» text when the relation is Other', () => {
    expect(memberErrors(named({ relation: 'Other' }), { mode: 'add', head: false }).relationOther).toBe('اكتب صلة القرابة عند اختيار «أخرى».');
    expect(memberErrors(named({ relation: 'Other', relationOther: 'ابن عم' }), { mode: 'add', head: false })).toEqual({});
  });

  it('never lets a non-head pick Head, and fixes the head relation', () => {
    expect(memberErrors(named({ relation: 'Head' }), { mode: 'add', head: false }).relation).toBeDefined();
    const head = toMemberInput({ ...emptyMember(true), fullNameAr: 'رب', relation: 'Son', gender: 'Male', nationalId: '29001010112345' }, { mode: 'add', head: true }, false);
    expect(head.relation).toBe('Head');
    expect(head.relationOther).toBeNull();
  });

  it('sends no health field at all without Members.Health', () => {
    const d = named({ healthStatusId: 'h1', hasDisability: true, healthNotes: 'سكري' });
    const without = toMemberInput(d, { mode: 'add', head: false }, false);
    expect('healthStatusId' in without).toBe(false);
    expect('hasDisability' in without).toBe(false);
    expect('healthNotes' in without).toBe(false);
    const withHealth = toMemberInput(d, { mode: 'add', head: false }, true);
    expect(withHealth).toMatchObject({ healthStatusId: 'h1', hasDisability: true, healthNotes: 'سكري' });
  });

  it('sends blanks as null and the national id as typed (the server normalises)', () => {
    const input = toMemberInput(named({ nationalId: ' ٢٩٠-٠١ ', phone: '  ' }), { mode: 'add', head: false }, false);
    expect(input.nationalId).toBe('٢٩٠-٠١');
    expect(input.phone).toBeNull();
  });

  it('locates every field of a repeated national id', () => {
    const drafts = [named({ nationalId: '29001010123456' }), named({ nationalId: '' }), named({ nationalId: '2900-1010-123456' })];
    expect(repeatedNationalIdIndexes(drafts)).toEqual([0, 2]);
    expect(repeatedNationalIdIndexes([named({ nationalId: '1' }), named({ nationalId: '2' })])).toEqual([]);
  });
});
