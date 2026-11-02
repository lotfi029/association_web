import { RELATION_LABELS, type FamilyRelation, type MemberGender } from '@data/beneficiaries/models/family-member.model';
import type { RelationInput } from '@data/beneficiaries/models/family-restructure.model';

/** One active member as the prefill sees it: their relation to the CURRENT head (`Head` for the head). */
export interface PrefillMember {
  readonly id: string;
  readonly relation: FamilyRelation;
  readonly relationOther: string | null;
  readonly gender: MemberGender | null;
}

const byGender = (
  g: MemberGender | null,
  male: FamilyRelation,
  female: FamilyRelation,
): FamilyRelation | null => (g === 'Male' ? male : g === 'Female' ? female : null);

/**
 * FAM-W2 (plan §3.3): a SENSIBLE GUESS of every member's relation to a NEW head, which the user confirms row by row — the
 * server decides (a missing or wrong row is the API's 400 `Family.RelationsIncomplete`, never a client rule). The rules
 * (recorded in PROGRESS FAM-W2), each relation relative to the old head:
 * - the new head was the old head's **wife** (or husband): the old head becomes «زوج» (or «زوجة»); the old head's children
 *   stay «ابن/ابنة» (the new head is taken to be their mother/father);
 * - the new head was the old head's **son or daughter**: the old head becomes «أب/أم» (by the old head's gender), the old
 *   head's spouse «أم/أب», the other children «أخ/أخت»;
 * - the new head was the old head's **father or mother**: the old head becomes «ابن/ابنة»;
 * - the new head was the old head's **brother or sister**: the old head becomes «أخ/أخت»;
 * - anyone else keeps the old relation; the old head, when nothing above applies, «أخرى» (with an empty text to fill).
 * Returns one row per member except the new head.
 */
export function prefillRelations(
  members: readonly PrefillMember[],
  newHeadId: string,
): readonly RelationInput[] {
  const newHead = members.find((m) => m.id === newHeadId);
  if (!newHead) return [];
  const nh = newHead.relation;
  const spouseHead = nh === 'Wife' || nh === 'Husband';
  const childHead = nh === 'Son' || nh === 'Daughter';
  return members
    .filter((m) => m.id !== newHeadId)
    .map((m): RelationInput => {
      if (m.relation === 'Head') {
        let rel: FamilyRelation | null = null;
        if (nh === 'Wife') rel = 'Husband';
        else if (nh === 'Husband') rel = 'Wife';
        else if (childHead) rel = byGender(m.gender, 'Father', 'Mother');
        else if (nh === 'Father' || nh === 'Mother') rel = byGender(m.gender, 'Son', 'Daughter');
        else if (nh === 'Brother' || nh === 'Sister') rel = byGender(m.gender, 'Brother', 'Sister');
        return rel
          ? { beneficiaryId: m.id, relation: rel, relationOther: null }
          : { beneficiaryId: m.id, relation: 'Other', relationOther: null };
      }
      if (spouseHead && (m.relation === 'Son' || m.relation === 'Daughter')) return keep(m);
      if (childHead) {
        if (m.relation === 'Wife')
          return { beneficiaryId: m.id, relation: 'Mother', relationOther: null };
        if (m.relation === 'Husband')
          return { beneficiaryId: m.id, relation: 'Father', relationOther: null };
        if (m.relation === 'Son')
          return { beneficiaryId: m.id, relation: 'Brother', relationOther: null };
        if (m.relation === 'Daughter')
          return { beneficiaryId: m.id, relation: 'Sister', relationOther: null };
      }
      return keep(m);
    });
}

function keep(m: PrefillMember): RelationInput {
  return {
    beneficiaryId: m.id,
    relation: m.relation,
    relationOther: m.relation === 'Other' ? m.relationOther : null,
  };
}

/** FAM-W3a (E2): a row as the user edits it — `''` = not chosen yet. Only `toRelationInputs` turns it into a request. */
export interface RelationDraft {
  readonly beneficiaryId: string;
  readonly relation: FamilyRelation | '';
  readonly relationOther: string | null;
}

/**
 * FAM-W3a (E2): members joining ANOTHER family's head (a move to an existing family, a merge). Nothing is known about how
 * they relate to that head, so every row starts unset and the user chooses each one (or presses «نفس الصلة»).
 */
export function prefillKeep(members: readonly PrefillMember[]): readonly RelationDraft[] {
  return members.map((m) => ({ beneficiaryId: m.id, relation: '', relationOther: null }));
}

/** «نفس الصلة»: the member's old relation, kept as is (the old head → «أخرى», its text still to be typed). */
export function sameRelation(m: Pick<PrefillMember, 'id' | 'relation' | 'relationOther'>): RelationDraft {
  return m.relation === 'Head' ? { beneficiaryId: m.id, relation: 'Other', relationOther: null } : keep({ ...m, gender: null });
}

/** A relation row is complete when it is chosen, not `Head`, and «أخرى» has its text (the API's own shape rule). */
export function relationRowComplete(r: RelationDraft): boolean {
  return r.relation !== '' && r.relation !== 'Head' && (r.relation !== 'Other' || !!r.relationOther?.trim());
}

/** The request rows — called only once every row is complete; a `''` never reaches the API. */
export function toRelationInputs(rows: readonly RelationDraft[]): readonly RelationInput[] {
  return rows.map((r) => {
    if (r.relation === '') throw new Error(`relation not chosen for ${r.beneficiaryId}`);
    return { beneficiaryId: r.beneficiaryId, relation: r.relation, relationOther: r.relation === 'Other' ? (r.relationOther?.trim() ?? null) : null };
  });
}

/** The summary's wording of a row: «أخرى» shows its own text. */
export function relationDraftText(r: RelationDraft): string {
  if (r.relation === '') return '—';
  return r.relation === 'Other' ? (r.relationOther?.trim() || 'أخرى') : RELATION_LABELS[r.relation];
}
