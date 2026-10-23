// FAM-W1: the family-shaped bodies the proofs send. A family (`POST /api/beneficiaries`) is created WITH its head
// (API FAM-A2: `head` required, gender required) — every creator in this folder calls `familyHead`.

/** A `FamilyMemberInput` for the head; `nationalId` optional (null = none). */
export function familyHead(fullNameAr, { gender = 'Male', nationalId = null } = {}) {
  return member(fullNameAr, 'Head', { gender, nationalId });
}

/** A `FamilyMemberInput` for another member. */
export function member(fullNameAr, relation, { gender = 'Male', nationalId = null, isOrphan = false, relationOther = null } = {}) {
  return {
    fullNameAr,
    relation,
    relationOther,
    gender,
    nationalId,
    dateOfBirth: null,
    phone: null,
    isOrphan,
    educationStatusId: null,
    educationDetail: null,
    workStatusId: null,
    occupation: null,
    notes: null,
  };
}

/** A well-formed Egyptian national id (century 3, a real date, governorate 01) unique enough per call. */
export function freshNationalId(seed = Date.now()) {
  const s = String(seed);
  const month = String(1 + (Number(s.slice(-4)) % 12)).padStart(2, '0');
  const day = String(1 + (Number(s.slice(-6, -4)) % 28)).padStart(2, '0');
  return `305${month}${day}01${s.slice(-5).padStart(5, '0')}`.slice(0, 14);
}
