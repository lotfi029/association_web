// FAM-W1: the family-shaped bodies the proofs send. A family is created WITH its head (API FAM-A2: `head` required,
// gender required) — every creator in this folder calls `familyHead`, and `createFamily` sends it.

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
  // The birth year varies too (1960-1999, an adult), or runs on one database soon repeat a number (409 NationalIdTaken).
  const year = 60 + Math.floor(Math.random() * 40);
  return `2${year}${month}${day}01${s.slice(-4).padStart(4, '0')}`.slice(0, 12) + String(g) + s.slice(-1);
}

/** FC A1: a fresh national id for a female (the gender is derived from it). */
export const freshFemaleNationalId = () => freshNationalId(undefined, 'Female');

/** FC W2: the registration form requires a governorate (D6) - pick the first active one. */
export async function pickGovernorate(scope) {
  const select = scope.getByTestId('address-governorate').locator('select');
  await select.locator('option').nth(1).waitFor({ state: 'attached', timeout: 10000 });
  await select.selectOption({ index: 1 });
}

// RD2 (redesign v2): the household forms are wizards (`ams-form-wizard`) and dialogs (`ams-dialog`); `ams-button` hosts
// are `display: contents`, so a click goes to the inner <button>.
/** The inner <button> of the `ams-button` (or menu button) with this test id inside `scope`. */
export const tidButton = (scope, id) => scope.getByTestId(id).locator('button').first();
/** What a member's row can do, as its menu names it (association_docs#258): one menu in a table's row, buttons on a card. */
const MEMBER_ACTION = { edit: 'edit', status: 'status', reactivate: 'status', wait: 'wait', unwait: 'unwait', 'make-head': 'head', move: 'move', delete: 'delete' };
/** Clicks the inner <button> of an `ams-button` by test id. */
export async function clickTid(scope, id) {
  const [, action, number] = /^member-(edit|status|reactivate|wait|unwait|make-head|move|delete)-(.+)$/.exec(id) ?? [];
  const menu = number && scope.getByTestId(`member-menu-${number}`);
  if (menu) await menu.or(tidButton(scope, id)).first().waitFor({ state: 'attached' });
  if (menu && (await menu.isVisible())) {
    await menu.click();
    await scope.locator('ams-menu-button').filter({ has: menu }).locator(`[data-action-id="${MEMBER_ACTION[action]}"]`).click();
    return;
  }
  await tidButton(scope, id).click();
}
/** «التالي» on a wizard. */
export async function wizardNext(wz) {
  await tidButton(wz, 'wizard-next').click();
  await wz.page().waitForTimeout(200);
}
/** Walks a wizard with «التالي» to its last step (stops early if a step refuses). */
export async function wizardToEnd(wz) {
  for (let i = 0; i < 10 && (await wz.getByTestId('wizard-save').count()) === 0; i++) {
    const step = await wz.locator('.ams-wizard__pane').getAttribute('data-step');
    await wizardNext(wz);
    if ((await wz.getByTestId('wizard-save').count()) === 0 && (await wz.locator('.ams-wizard__pane').getAttribute('data-step')) === step) break;
  }
}
/** Walks to the last step and clicks the wizard's save. */
export async function wizardSave(wz) {
  await wizardToEnd(wz);
  await tidButton(wz, 'wizard-save').click();
}
/** The current step key of a wizard. */
export const wizardStep = (wz) => wz.locator('.ams-wizard__pane').getAttribute('data-step');
/** Opens a household page tab directly. */
export async function openTab(page, visitFn, familyId, tab) {
  await visitFn(page, `/beneficiaries/${familyId}/${tab}`);
  // BRD: an old tab is now a section of one of the five tabs; its address still opens it.
  await page.locator(`section.ptab[data-tab="${tab}"], section.ptab[data-section="${tab}"]`).waitFor({ timeout: 10000 });
}
/** Closes a wizard / dialog with Escape, confirming «تجاهل» when it asks. */
export async function closeOverlay(page, box) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  for (const id of ['wizard-discard', 'dialog-discard']) {
    if (await page.getByTestId(id).count()) await page.getByTestId(id).getByRole('button', { name: 'تجاهل' }).click();
  }
  await box.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
}

/**
 * INV3-W: create a family through `POST /api/families` (the FC body), not the one-release `/api/beneficiaries` alias.
 * `call(method, path, body)` returns the parsed body (`api`, or `(m, p, b) => must('Admin', m, p, b)`). The input is the
 * flat FAM shape the proofs already build: `fullNameAr` (or `nameAr`), the family fields, the family's `socialStatusId`
 * (it now belongs to the head, S1), `head` and `members`. A governorate is required on this route: the input's own, else
 * the first active one from the picker (`/api/families/lookups/case/governorates`, Beneficiaries.View).
 */
const governorateFor = new WeakMap();
export async function createFamily(call, input) {
  const { fullNameAr, nameAr, socialStatusId = null, head, members = [], governorateId = null, centerId = null, villageId = null,
    phone = null, declaredHouseholdSize = null, address = null, notes = null, caseTypeIds = [], priorityId = null,
    incomeStatusId = null, monthlyIncome = null, incomeSources = null } = input;
  let gov = governorateId;
  if (!gov) {
    if (!governorateFor.has(call)) {
      const rows = await call('GET', '/api/families/lookups/case/governorates');
      governorateFor.set(call, (Array.isArray(rows) ? rows : []).find((g) => g.isActive !== false)?.id ?? null);
    }
    gov = governorateFor.get(call);
    if (!gov) throw new Error('createFamily: no active governorate — add one in «إعدادات الوحدة» first');
  }
  return call('POST', '/api/families', {
    family: { nameAr: nameAr ?? fullNameAr, phone, declaredHouseholdSize, address, notes, caseTypeIds, priorityId, incomeStatusId,
      monthlyIncome, incomeSources, governorateId: gov, centerId, villageId },
    head: { ...head, socialStatusId: head?.socialStatusId ?? socialStatusId },
    beneficiaries: members,
  });
}
