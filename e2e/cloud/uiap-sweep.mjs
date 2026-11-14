// Linux cloud container only. UIA-P: the responsive sweep (390 / 768 / 1100 / 1440, scrollWidth ≤ clientWidth) over
// every list page Phase P touched, as Admin through the real /login. Read-only.
//   node e2e/cloud/uiap-sweep.mjs
import { launch, login, Proof, visit } from './login.mjs';

const PAGES = [
  // INV3-W: stock / transactions are the V3 balance and ledger tabs; batches are gone (D12); «طلبات المطابخ» is gone until
  // the kitchen plan (WD3). The receipts / returns / stock counts lists are the V3 documents tabs; products are items.
  ['stock balance', '/inventory/stock?tab=balance'],
  ['stock ledger', '/inventory/stock?tab=ledger'],
  ['documents', '/inventory/documents?tab=all'],
  ['receipts', '/inventory/documents?tab=pr'],
  ['issues', '/inventory/documents?tab=si'],
  ['transfers', '/inventory/documents?tab=st'],
  ['adjustments', '/inventory/documents?tab=sa'],
  ['items', '/inventory/items'],
  ['suppliers', '/suppliers'],
  ['meal batches', '/kitchen/meals?tab=batches'],
  ['production orders', '/kitchen/production?tab=orders'],
  ['purchase orders', '/kitchen/store?tab=purchase-orders'],
  ['reconciliations', '/finance/accounts?tab=reconciliations'],
  ['approvals', '/finance/transactions?tab=approvals'],
  ['entries', '/finance/transactions?tab=entries'],
  ['sponsorships', '/finance/sponsorships'],
  ['leaves', '/leaves'],
];

const proof = new Proof('uiap-sweep');
const browser = await launch();
try {
  const s = await login(browser, 'Admin');
  for (const [name, path] of PAGES) {
    await visit(s.page, path);
    await proof.sweep(s, `uiap-${name.replaceAll(' ', '-')}`);
    await proof.step(s, `${name} › sweep`);
  }
  await s.context.close();
} finally {
  await browser.close();
  proof.finish();
}
