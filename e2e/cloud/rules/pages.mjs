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

const record = (id, path, kind) => ({ id, path: `${path}/${guid(kind, 0)}`, record: true });

/** The sections of a record behind its first one, with too much data: what they hold is longer than the window. */
const sections = (name, path, kind, ids) => ids.map((id) => ({ id: `${name}.${id}`, path: `${path}/${guid(kind, 0)}/${id}`, record: true, section: true, states: ['much'] }));

/** What the menu table does not hold. `press`: what to press first; `narrow`: its side window is then made as
 * narrow as it goes; `states`: only these (the
 * others look the same); `skip`: rules that say nothing about it; `becomes`: the address it turns into; `record`: one record or a
 * form, whose content is the one thing that moves; `section`: a part of one that is in the list too, which opens the windows. */
export const OTHER_PAGES = [
  // Outside the shell: a form in the middle of the screen has no title's row for its button.
  { id: 'sign-in', path: '/login', signedIn: false, skip: ['main'] },
  { id: 'change-password', path: '/change-password', skip: ['main'] },
  { id: 'not-authorized', path: '/not-authorized', skip: ['main'] },
  record('employee', '/employees', 'employee'),
  record('role', '/roles', 'role'),
  record('family', '/beneficiaries', 'family'),
  ...sections('family', '/beneficiaries', 'family', ['members', 'money', 'aid', 'needs', 'sponsorships', 'distributions', 'lendings', 'history']),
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
  record('lending', '/inventory/lending', 'lending'),
  record('device', '/inventory/lending/devices', 'unit'),
  record('retirement', '/inventory/lending/retirement', 'request'),
  record('item', '/inventory/items', 'item'),
  record('document', '/inventory/documents', 'document'),
  record('kitchen-order', '/kitchen/supply/purchase-orders', 'order'),
  // A document that is typed: as a page, over its list, refused, and a saved draft with its items.
  { id: 'new-document', record: true, path: '/inventory/documents/new?type=PurchaseReceipt' },
  ...[['issue', 'StockIssue'], ['transfer', 'StockTransfer']].map(([name, type]) => ({ id: `new-document-${name}`, record: true, path: `/inventory/documents/new?type=${type}`, states: ['normal', 'much'] })),
  { id: 'new-document-errors', record: true, path: '/inventory/documents/new?type=StockIssue', press: '[data-testid="draft-finish"] button', states: ['normal'] },
  { id: 'new-document-window', path: '/inventory/documents?tab=pr&new=1&type=PurchaseReceipt', becomes: '/inventory/documents?tab=pr', states: ['normal', 'much'] },
  { id: 'document-draft', record: true, path: `/inventory/documents/${guid('document', 0)}?edit=1`, states: ['normal', 'much'] },
  // What corrects the stock (association_docs#239): a count, with three items and in its window, a return, and the reason of a cancelling.
  { id: 'new-count', record: true, path: '/inventory/documents/new?type=StockAdjustment', states: ['normal'] },
  {
    id: 'new-count-rows', record: true, path: `/inventory/documents/new?type=StockAdjustment&warehouseId=${guid('warehouse', 0)}`, states: ['normal', 'much'],
    press: Array.from({ length: 3 }, () => ['app-item-picker input', 'app-item-picker [role="option"]']).flat(),
  },
  { id: 'new-count-window', path: '/inventory/documents?tab=sa&new=1&type=StockAdjustment', becomes: '/inventory/documents?tab=sa', states: ['normal', 'much'] },
  { id: 'new-return', record: true, path: `/inventory/documents/new?returnOf=${guid('document', 0)}`, states: ['much'] },
  { id: 'document-cancel', record: true, path: `/inventory/documents/${guid('document', 0)}`, states: ['much'], press: '[data-testid="doc-cancel"] button' },
  { id: 'new-family', record: true, path: '/beneficiaries/new' },
  // A form with errors, and a window over a list.
  { id: 'new-family-errors', record: true, path: '/beneficiaries/new', press: '[data-testid="new-family-save"]', states: ['normal'] },
  { id: 'new-family-window', path: '/beneficiaries?tab=list&new=1', becomes: '/beneficiaries?tab=list' },
  // The windows of a family's file. With any data its made-up family is merged into another one and cannot be changed, so an empty one opens them.
  ...[
    ['need-new', '', '[data-testid="profile-need-add"] button'],
    ['more', '', '[data-testid="profile-more"] button'],
    ['edit', '', '[data-testid="profile-more"] button', '[data-action-id="edit"] button'],
    ['status', '', '[data-testid="family-status-open"] button'],
    ['member-new', '/members', '[data-testid="member-add"] button'],
  ].map(([id, at, ...press]) => ({ id: `family-${id}`, path: `/beneficiaries/${guid('family', 0)}${at}`, record: true, states: ['nothing'], press })),
  // The steps of a loan (association_docs#244), from the row of a loan that is out, and the other half of «إعارة جديدة».
  ...['return', 'period'].map((step) => ({ id: `lending-${step}`, path: '/inventory/lending?tab=dash', states: ['normal', 'much'], press: `[data-testid="lnd-now-${step}"] button` })),
  { id: 'lending-new-more', path: '/inventory/lending?tab=lendings&new=1', becomes: '/inventory/lending?tab=lendings', states: ['normal', 'much'], press: '[data-testid="quick-more"] button' },
  {
    id: 'lending-old', path: '/inventory/lending?tab=lendings&new=1', becomes: '/inventory/lending?tab=lendings', states: ['normal', 'much'],
    press: ['[data-segment="old"]', '[data-testid="quick-more"] button', '[data-testid="dialog-save"] button'],
  },
  // The windows that change an item, each opened from its section.
  ...[
    ['edit', 'data', '[data-testid="item-edit"] button'],
    ['attributes', 'data', '[data-testid="item-attributes-edit"] button'],
    ['unit', 'data', '[data-testid="item-unit-add"] button'],
    ['unit-refused', 'data', '[data-testid="item-unit-add"] button', '[data-testid="item-unit-dialog"] [data-testid="dialog-save"] button'],
    ['levels', 'data', '[data-testid="item-levels-edit"] button'],
  ].map(([id, at, ...press]) => ({ id: `item-${id}`, path: `/inventory/items/${guid('item', 0)}?section=${at}`, record: true, states: ['much'], press })),
  // A supplier's sections (association_docs#246), and the windows opened from its list and its page.
  ...['items', 'orders', 'receipts', 'money'].map((at) => ({ id: `supplier.${at}`, path: `/suppliers/${guid('supplier', 0)}?section=${at}`, record: true, section: true, states: ['much'] })),
  { id: 'supplier-window', path: `/suppliers?tab=list&open=${guid('supplier', 0)}`, states: ['normal', 'much'] },
  { id: 'supplier-new', path: '/suppliers?tab=list', states: ['normal'], press: ['[data-testid="supplier-new"] button', '[data-testid="quick-more"] button', '[data-testid="dialog-save"] button'] },
  { id: 'supplier-edit', path: `/suppliers/${guid('supplier', 0)}`, record: true, states: ['much'], press: '[data-testid="supplier-edit"] button' },
  { id: 'supplier-item-link', path: `/suppliers/${guid('supplier', 0)}?section=items`, record: true, states: ['much'], press: ['[data-testid="supplier-item-add"] button', '[data-testid="quick-more"] button'] },
  // A sponsor beside their list (association_docs#270), and a new one that is refused.
  { id: 'sponsor-window', path: `/sponsors?tab=list&open=${guid('supplier', 0)}`, states: ['nothing', 'normal', 'much'] },
  { id: 'sponsor-new', path: '/sponsors?tab=list', states: ['normal'], press: ['[data-testid="sponsor-create-open"] button', '[data-testid="quick-more"] button', '[data-testid="dialog-save"] button'] },
  // «شراء» of an item under «حد الطلب» (association_docs#242): the order it opens, already filled.
  { id: 'item-buy', path: `/inventory/items/${guid('item', 0)}`, record: true, states: ['normal', 'much'], press: '[data-testid="item-buy"] button' },
  // «الإشعارات» (association_docs#293): its list, filtered, and what one of them opens.
  { id: 'notifications', path: '/home', press: '[data-testid="bell"] button' },
  { id: 'notifications-filtered', path: '/home', states: ['normal'], press: ['[data-testid="bell"] button', '[data-chip="waiting"]', '[data-chip="kitchen"]'] },
  { id: 'notification', path: '/home', states: ['normal', 'much'], press: ['[data-testid="bell"] button', '[data-testid="notification-open"]'] },
  // «إعدادات الإشعارات» over the list (association_docs#296): what reaches the person, and the days for everyone.
  // The bell opens this list only where the made-up session says so, and a reader has no days.
  { id: 'notification-settings', path: '/home', states: ['normal', 'much', 'reader'], press: ['[data-testid="bell"] button', '[data-testid="notifications-settings"] button'] },
  { id: 'notification-days', path: '/home', states: ['normal', 'much'], press: ['[data-testid="bell"] button', '[data-testid="notifications-settings"] button', '[data-testid="notification-settings-window"] [data-inner-tab-id="days"]'] },
  // One report of each module: each has a page of its own.
  { id: 'report', path: '/reports?m=inventory&r=stock-balance' },
  { id: 'report-movements', path: '/reports?m=inventory&r=stock-ledger' },
  { id: 'report-kitchen', path: '/reports?m=kitchen&r=materials' },
  { id: 'report-finance', path: '/reports?m=finance&r=balances' },
];

/** The windows of `/design-system`, each with a button that opens it. */
const WINDOWS = ['record', 'long', 'create', 'centre', 'wizard', 'side-wizard', 'dialog', 'delete', 'confirm', 'side-confirm', 'reason'];
const opens = (kind) => `[data-testid="ds-open-${kind}"] button`;
const catalogue = { path: '/design-system', states: ['normal'], mayScroll: true };

/** The catalogue of the shared parts and each kind of window it opens. */
export const DESIGN_SYSTEM = [
  { id: 'design-system', ...catalogue },
  ...WINDOWS.map((kind) => ({ id: `design-system.${kind}`, ...catalogue, press: opens(kind) })),
  // As narrow as a person can make them, and a form that was refused.
  ...['long', 'create', 'side-wizard', 'side-confirm'].map((kind) => ({ id: `design-system.${kind}-narrow`, ...catalogue, press: opens(kind), narrow: true })),
  { id: 'design-system.create-refused', ...catalogue, press: [opens('create'), '[data-testid="dialog-save"] button'] },
  { id: 'design-system.create-asked', ...catalogue, press: [opens('create'), '[data-testid="ds-create-more"] button', '[data-testid="dialog-cancel"] button'] },
];
