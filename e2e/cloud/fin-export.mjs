// The files of the finance documents (association_docs#331), in a browser, through the real /login: «المدير المالي» (may export reports) on
// «الحركات», «القروض», «التحصيلات» and «الجرد والمطابقة», and a person who only reads the loans; each on a desktop and on a phone. On
// documents, loans and counts of their own:
//   1  in each list two are chosen, «تصدير» gives one PDF and one sheet of both, and the next list drops the choice
//   2  the window of one of them exports that one, a draft too
//   3  who only reads the loans gets the PDF and is not offered «إكسل», and has nothing to tick in «التحصيلات»
// After each step: no failed call, no visible id, no Latin word, nothing wider than the screen.
//
// It writes KPROOF- data that is never deleted, so it runs only on this computer against a database named twice:
//   scripts/kproof/stack/stack.sh walk <web checkout> fin-export        (in association_api)
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { exportWalk, SCREENS } from './exportlib.mjs';
import { refusal } from './invlib.mjs';
import { launch, login, Proof, settled, visit } from './login.mjs';
import { categoryByCode, ensureLoansReader, fundedAccount, fundOf, loanWorld, newTag, payOut, registerLoan, today } from './r2lib.mjs';

const why = refusal();
if (why) {
  console.error(`fin-export refuses to run: ${why}.`);
  process.exit(2);
}

const shots = process.argv[2]?.startsWith('--') ? null : process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('fin-export');
const { clean, walkList } = exportWalk(proof, shots);
const TAG = newTag('FX');
const FM = 'FinanceManager';
const make = (path, body) => must(FM, 'POST', `/api/finance/${path}`, body);

/** Two of each: draft payments, a loan paid out with a collection and one that is not, two drafts of a count. */
async function seed() {
  const [fund, category] = [await fundOf('General'), await categoryByCode('GENERAL-EXP')];
  const boxes = [await fundedAccount(`أ ${TAG}`, { fundKind: 'General', amount: 500, categoryCode: 'DONATIONS' }), await fundedAccount(`ب ${TAG}`, { fundKind: 'General', amount: 700, categoryCode: 'DONATIONS' })];
  const transactions = [];
  for (const amount of [30, 40]) {
    transactions.push((await make('expenses', {
      date: today(), amount, accountId: boxes[0], fundId: fund.id, categoryId: category.id, paymentMethod: 'Cash', payeeSupplierId: null, payeeFamilyId: null, payeeText: `KPROOF مستلم ${TAG}`,
      reference: null, notes: `KPROOF ${TAG}`, kitchenId: null, seasonId: null, productionOrderId: null,
    })).id);
  }
  const reconciliations = [];
  for (const accountId of boxes) reconciliations.push((await make('reconciliations', { accountId, kind: 'CashCount', asOfDate: today(), notes: null })).id);
  const world = await loanWorld(TAG, { amount: 1200, rate: 0, months: 12 });
  const loanBox = await fundedAccount(`ق ${TAG}`, { amount: 5000 });
  const loans = [];
  for (const name of ['أول', 'ثان']) loans.push((await registerLoan(FM, world, { name: `KPROOF مقترض ${name} ${TAG}` })).loan);
  await payOut(FM, loans[0], loanBox);
  const collections = [];
  for (const amount of [100, 60]) collections.push((await make(`loans/${loans[0]}/collections`, { date: today(), amount, accountId: loanBox, method: null, notes: null })).transactionId);
  return {
    transactions: { list: 'transactions', path: '/finance/transactions?size=100', search: TAG, ids: transactions, menu: 'tx-export', one: 'tx-export', next: 'تنتظر الترحيل' },
    loans: { list: 'loans', path: '/finance/loans?tab=loans', ready: 'الكل', search: TAG, ids: loans, menu: 'loans-export', one: 'loan-export', next: 'مسدَّدة' },
    collections: { list: 'collections', path: '/finance/loans?tab=collections', search: TAG, ids: collections, menu: 'collections-export', next: 'مسودات' },
    reconciliations: { list: 'reconciliations', path: '/finance/accounts?tab=reconciliations&size=100', ready: 'مسودات', ids: reconciliations, menu: 'reconciliations-export', one: 'check-export', next: 'الكل' },
  };
}

async function walk(browser, role, screen, lists, sheet) {
  const s = await login(browser, role, SCREENS[screen]);
  const at = `${sheet ? 'manager' : 'reader'}-${screen}`;
  for (const list of lists) await walkList(s, at, { ...list, sheet });
  if (!sheet) {
    await visit(s.page, '/finance/loans?tab=collections');
    await settled(s.page);
    proof.check(`${at} collections: nothing to tick`, (await s.page.locator('[data-row-id]').count()) > 0 && (await s.page.locator('[data-row-id] [role="checkbox"]').count()) === 0);
    await clean(s, `${at} collections`);
  }
  await s.context.close();
}

const lists = await seed();
await ensureLoansReader();
const browser = await launch();
try {
  for (const screen of Object.keys(SCREENS)) {
    await Promise.all([walk(browser, FM, screen, Object.values(lists), true), walk(browser, 'LoansReader', screen, [lists.loans], false)]);
  }
} finally {
  await browser.close();
  proof.finish();
}
