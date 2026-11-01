// FAM-W1: the family-shaped bodies the proofs send. A family (`POST /api/beneficiaries`) is created WITH its head
// (API FAM-A2: `head` required, gender required) — every creator in this folder calls `familyHead`.

/** A `FamilyMemberInput` for the head; `nationalId` optional (null = none). */
export function familyHead(fullNameAr, { gender = 'Male', nationalId = freshNationalId(undefined, gender) } = {}) {
  return member(fullNameAr, 'Head', { gender, nationalId });
}

/** A `FamilyMemberInput` for another member. */
// FC A1 (ERD rule 3): the national id is required now - a fresh valid one unless the caller gives one.
export function member(fullNameAr, relation, { gender = 'Male', nationalId = freshNationalId(undefined, gender), isOrphan = false, relationOther = null } = {}) {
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
let calls = 0;

/** FAM-W3a (E7): the default seed carries a call counter, so two calls in the same millisecond never collide. */
export function freshNationalId(seed = Date.now() * 100 + (calls++ % 100), gender = 'Male') {
  const s = String(seed);
  const month = String(1 + (Number(s.slice(-4)) % 12)).padStart(2, '0');
  const day = String(1 + (Number(s.slice(-6, -4)) % 28)).padStart(2, '0');
  // FC A1: digit 13 is the gender (odd = male) - the API derives it, so a female needs an even one.
  const g = (Number(s.slice(-1)) * 2 + (gender === 'Female' ? 0 : 1)) % 10;
  return `305${month}${day}01${s.slice(-4).padStart(4, '0')}`.slice(0, 12) + String(g) + s.slice(-1);
}

/** FC A1: a fresh national id for a female (the gender is derived from it). */
export const freshFemaleNationalId = () => freshNationalId(undefined, 'Female');

/** FC W2: the registration form requires a governorate (D6) - pick the first active one. */
export async function pickGovernorate(scope) {
  const select = scope.getByTestId('address-governorate').locator('select');
  await select.locator('option').nth(1).waitFor({ state: 'attached', timeout: 10000 });
  await select.selectOption({ index: 1 });
}
