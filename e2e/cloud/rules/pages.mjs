// The pages the check opens. Every page and tab comes from the app's own menu table, read when the check runs, so a new page
// is checked from its first day. The table does not hold records, forms and sign-in: those are the short list below.
import { IA_PAGES } from '../../../src/app/core/nav/ia.ts';
import { guid } from './answers.mjs';

/** `{ id: 'kprod.lines', path: '/kitchen/production?tab=lines' }` for every page and tab, the unlisted and the under ones too. */
export function menuPages(pages = IA_PAGES) {
  return pages.flatMap((page) => {
    if (!page.tabs.length) return [{ id: page.id, path: page.path }];
    return page.tabs.map((tab) => ({
      id: `${page.id}.${tab.id}`,
      path: page.tabFromPath ? `${page.path}/${tab.id}` : `${page.path}?${page.tabParam}=${tab.id}`,
    }));
  });
}

const record = (id, path, kind) => ({ id, path: `${path}/${guid(kind, 0)}` });

/** What the menu table does not hold. `press`: what to press first; `narrow`: its side window is then made as
 * narrow as it goes; `states`: only these (the
 * others look the same); `skip`: rules that say nothing about it; `becomes`: the address it turns into. */
export const OTHER_PAGES = [
  // Outside the shell: a form in the middle of the screen has no title's row for its button.
  { id: 'sign-in', path: '/login', signedIn: false, skip: ['main'] },
  { id: 'change-password', path: '/change-password', skip: ['main'] },
  { id: 'not-authorized', path: '/not-authorized', skip: ['main'] },
  record('employee', '/employees', 'employee'),
  record('role', '/roles', 'role'),
  record('family', '/beneficiaries', 'family'),
  record('need', '/beneficiaries/needs', 'need'),
  record('sponsor', '/sponsors', 'supplier'),
  record('sponsorship', '/sponsorships', 'sponsorship'),
  record('line', '/kitchen/lines', 'line'),
  record('meal', '/kitchen/masters/meals', 'meal'),
  record('meal-batch', '/kitchen/meal-batches', 'batch'),
  record('meal-distribution', '/kitchen/meal-distributions', 'distribution'),
  record('loan', '/finance/loans', 'loan'),
  record('transaction', '/finance/transactions', 'transaction'),
  record('account', '/finance/accounts', 'account'),
  record('fund', '/finance/funds', 'fund'),
  record('reconciliation', '/finance/reconciliations', 'reconciliation'),
  record('purchase-order', '/inventory/purchase-orders', 'order'),
  record('supplier', '/suppliers', 'supplier'),
  record('warehouse', '/inventory/warehouses', 'warehouse'),
  record('item', '/inventory/items', 'item'),
  record('document', '/inventory/documents', 'document'),
  { id: 'new-document', path: '/inventory/documents/new?type=PurchaseReceipt' },
  { id: 'new-family', path: '/beneficiaries/new' },
  // A form with errors, and a window over a list.
  { id: 'new-family-errors', path: '/beneficiaries/new', press: '[data-testid="new-family-save"]', states: ['normal'] },
  { id: 'new-family-window', path: '/beneficiaries?tab=list&new=1', becomes: '/beneficiaries?tab=list' },
  { id: 'report', path: '/reports?m=inventory&r=stock-balance' },
];

/** The windows of `/design-system`, each with a button that opens it. */
const WINDOWS = ['record', 'long', 'create', 'wizard', 'side-wizard', 'dialog', 'delete', 'confirm', 'side-confirm', 'reason'];
const opens = (kind) => `[data-testid="ds-open-${kind}"] button`;
const catalogue = { path: '/design-system', states: ['normal'], mayScroll: true };

/** The catalogue of the shared parts and each kind of window it opens: always checked, never on the not-moved list. */
export const DESIGN_SYSTEM = [
  { id: 'design-system', ...catalogue },
  ...WINDOWS.map((kind) => ({ id: `design-system.${kind}`, ...catalogue, press: opens(kind) })),
  // As narrow as a person can make them, and a form that was refused.
  ...['long', 'create', 'side-wizard', 'side-confirm'].map((kind) => ({ id: `design-system.${kind}-narrow`, ...catalogue, press: opens(kind), narrow: true })),
  { id: 'design-system.create-refused', ...catalogue, press: [opens('create'), '[data-testid="dialog-save"] button'] },
  { id: 'design-system.create-asked', ...catalogue, press: [opens('create'), '[data-testid="ds-create-more"] button', '[data-testid="dialog-cancel"] button'] },
];
