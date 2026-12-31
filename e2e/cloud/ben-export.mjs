// The files of «الأسر والكفالات» (association_docs#332), in a browser, through the real /login: the administrator (may export) and a person who
// only reads, each on a desktop and on a phone. On two families, their needs and a sponsorship's records of their own:
//   1  in the families, a family's needs and the four lists of the sponsorships two are chosen, «تصدير» gives one PDF and one sheet of
//      both, and another list or filter drops the choice
//   2  the window of one of them exports that one, a draft too; a need's page has it in «المزيد»
//   3  who only reads gets the PDF and is not offered «إكسل», and has nothing to tick in the families, whose file asks for its permission
//   4  the page «الاحتياجات» has nothing to tick
// After each step: no failed call, no visible id, no Latin word, nothing wider than the screen.
//
// It writes KPROOF- data that is never deleted, so it runs only on this computer against a database named twice:
//   scripts/kproof/stack/stack.sh walk <web checkout> ben-export        (in association_api)
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { lib } from './chain.mjs';
import { exportWalk, SCREENS, visible } from './exportlib.mjs';
import { createFamily, familyHead } from './famlib.mjs';
import { refusal } from './invlib.mjs';
import { launch, login, Proof, settled, visit } from './login.mjs';
import { ensureBenReader, newTag, today } from './r2lib.mjs';

const why = refusal();
if (why) {
  console.error(`ben-export refuses to run: ${why}.`);
  process.exit(2);
}

const shots = process.argv[2]?.startsWith('--') ? null : process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ben-export');
const { clean, walkList } = exportWalk(proof, shots);
const TAG = newTag('EB');
const call = (method, path, body) => must('Admin', method, path, body);
const { sql1 } = lib;
const APPLIANCES = '0f1c0205-0000-7000-8000-000003000000';

/** Two of each: families, a family's needs, sponsorships, sponsored needs, payments and orders. */
async function seed() {
  const caseTypeIds = [sql1('select "Id" from ben."CaseTypes" where "IsActive" order by "Id" limit 1')];
  const categoryId = sql1(`select c."Id" from ben."NeedCategories" c join ben."NeedCategories" p on p."Id" = c."ParentId"
    where c."IsSelectable" and c."IsActive" and (p."Id" = '${APPLIANCES}' or p."ParentId" = '${APPLIANCES}') order by c."Id" limit 1`);
  const families = [];
  for (const word of ['أولى', 'ثانية']) {
    families.push((await createFamily(call, { fullNameAr: `KPROOF أسرة ${word} ${TAG}`, caseTypeIds, head: familyHead(`KPROOF رب أسرة ${word} ${TAG}`) })).id);
  }
  const needs = [];
  for (const amount of [120, 340]) {
    needs.push((await call('POST', `/api/families/${families[0]}/needs`, {
      beneficiaryId: null, kind: 'Finance', categoryId, itemId: null, quantity: null, warehouseId: null, receiverName: null, receiverNationalId: null, receiverPhone: null,
      periodType: null, amount, accountId: null, expenseCategoryId: null, description: null, priority: null, neededBy: null, notes: null,
    })).id);
  }

  const start = sql1(`select ((now() at time zone 'Africa/Cairo')::date - interval '2 month')::date`);
  const monthly = sql1('select "Id" from spn."DurationTypes" where "Unit" = 3 and "Every" = 1 and "IsActive" limit 1');
  const supplierId = (await call('POST', '/api/suppliers', {
    nameAr: `KPROOF كافل ${TAG}`, supplierType: 'DonorIndividual', phone: `0106${Math.floor(Math.random() * 9e6) + 1e6}`, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF',
  })).id;
  const sponsorships = [];
  for (const word of ['أولى', 'ثانية']) {
    sponsorships.push((await call('POST', '/api/spn/sponsorships', {
      type: 'Direct', sponsorship: { nameAr: `KPROOF كفالة ${word} ${TAG}`, targetFamilies: null, startDate: start, endDate: null, notes: null },
      sponsor: { supplierId, share: 'Full', paysIn: 'Cash', durationTypeId: null, amount: null, startDate: start, endDate: null, notes: null },
    })).id);
  }
  const [sponsorship] = sponsorships;
  const sponsored = [];
  for (const word of ['مصروف', 'تعليم']) {
    sponsored.push((await call('POST', `/api/spn/families/${families[0]}/needs`, {
      need: { beneficiaryId: null, titleAr: `KPROOF ${word} ${TAG}`, kind: 'Repeating', nature: 'Cash', durationTypeId: monthly, dueDate: start, endDate: null, itemId: null, warehouseId: null, priceSource: 'Manual', notes: null },
      cost: { quantity: null, unitPrice: null, amount: 300 }, cashAlternative: null,
    })).id);
  }
  await call('POST', `/api/spn/needs/${sponsored[0]}/submit`);
  await call('POST', `/api/spn/sponsorships/${sponsorship}/activate`);
  await call('POST', `/api/spn/sponsorships/${sponsorship}/assignments`, { needId: sponsored[0], memberId: null, fromDate: start });
  const memberId = (await call('GET', `/api/spn/sponsorships/${sponsorship}`)).members[0].id;
  const payments = [];
  for (const amount of [50, 60]) payments.push((await call('POST', `/api/spn/sponsorships/${sponsorship}/payments`, { memberId, amount, paidOn: today(), reference: null, notes: null })).id);
  const orders = [];
  for (const row of (await call('GET', `/api/spn/due?sponsorshipId=${sponsorship}`)).rows.slice(0, 2)) {
    orders.push((await call('POST', '/api/spn/orders', { sponsorshipId: sponsorship, kind: 'Cash', rows: [{ assignmentId: row.assignmentId, day: row.day }], notes: null })).id);
  }
  return {
    families: { list: 'families', path: '/beneficiaries?size=100', search: TAG, ids: families, menu: 'families-selected-export', next: 'موقوفة' },
    sponsorships: { list: 'sponsorships', path: '/sponsorships?tab=sponsorships&size=100', search: TAG, ids: sponsorships.toReversed(), menu: 'spn-sponsorships-export', one: 'spn-sp-export' },
    sponsored: { list: 'sponsored needs', path: '/sponsorships?tab=needs&size=100', search: TAG, ids: sponsored.toReversed(), menu: 'spn-needs-export', one: 'spn-need-export' },
    payments: { list: 'payments', path: '/sponsorships?tab=payments&size=100', ids: payments, menu: 'spn-payments-export' },
    orders: { list: 'orders', path: '/sponsorships?tab=orders&size=100', ids: orders, menu: 'spn-orders-export', one: 'spn-order-export' },
    needs: { list: 'needs', path: `/beneficiaries/${families[0]}/needs`, ids: needs, menu: 'needs-export', one: 'need-export', stays: true },
  };
}

async function walk(browser, role, screen, lists, sheet) {
  const s = await login(browser, role, SCREENS[screen]);
  const at = `${sheet ? 'admin' : 'reader'}-${screen}`;
  for (const list of lists) await walkList(s, at, { ...list, sheet });
  if (sheet) {
    await visit(s.page, `/beneficiaries/needs/${data.needs.ids[0]}`);
    await visible(s.page.getByTestId('need-more')).click();
    const [asked, file] = await Promise.all([
      s.page.waitForRequest((r) => r.url().endsWith('/api/needs/export')), s.page.waitForEvent('download'), visible(s.page.locator('[data-action-id="pdf"]')).click(),
    ]);
    proof.check(`${at}: a need's page has its file in «المزيد»`, asked.postDataJSON().ids.join() === data.needs.ids[0] && file.suggestedFilename().endsWith('.pdf'));
    await clean(s, `${at} need page`);
  } else {
    await nothingToTick(s, `${at} families`, '/beneficiaries', '[data-row-id]');
  }
  await nothingToTick(s, `${at} needs page`, '/beneficiaries/needs', '[data-testid^="need-row-"], [data-row-id], .ams-row-cards li, tbody tr');
  await s.context.close();
}

async function nothingToTick(s, label, path, rows) {
  await visit(s.page, path);
  await visible(s.page.locator(rows)).waitFor();
  proof.check(`${label}: nothing to tick`, (await s.page.locator('main :is([role="checkbox"], input[type="checkbox"])').count()) === 0);
  await clean(s, label);
}

const data = await seed();
await ensureBenReader();
const browser = await launch();
try {
  const { families: _, ...read } = data;
  for (const screen of Object.keys(SCREENS)) {
    await Promise.all([walk(browser, 'Admin', screen, Object.values(data), true), walk(browser, 'BenReader', screen, Object.values(read), false)]);
  }
} finally {
  await browser.close();
  proof.finish();
}
