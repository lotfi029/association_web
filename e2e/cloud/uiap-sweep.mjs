// Linux cloud container only. UIA-P: the responsive sweep (390 / 768 / 1100 / 1440, scrollWidth ≤ clientWidth) over
// every list page Phase P touched, as Admin through the real /login. Read-only.
//   node e2e/cloud/uiap-sweep.mjs
import { launch, login, Proof, visit } from './login.mjs';

const PAGES = [
  ['stock', '/inventory/stock?tab=stock'],
  ['batches', '/inventory/stock?tab=batches'],
  ['inventory transactions', '/inventory/stock?tab=transactions'],
  ['kitchen requests', '/inventory/kitchen-requests?tab=requests'],
  // INV2-S8: the receipts / returns lists are the stock entries list (receipts) and the stock counts list.
  ['receipts', '/inventory/stock-entries?type=Receipt'],
  ['returns', '/inventory/stock-entries?type=Receipt&purpose=FamilyReturn'],
  ['stock counts', '/inventory/stock-counts'],
  ['products', '/inventory/products'],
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
