import type { PartyType } from '@data/finance/models/party-account.model';
import { normalizeViewQuery, viewFilters } from '@ui/saved-views/saved-views';
import { enumOptions } from '@util/enum-labels';

/**
 * The filters of «الحركات», read from and written to one query string: the page's address, a saved view and a link from
 * another page all use these names, so none of them may be renamed. A value the page does not know is dropped.
 */
/** Whose documents: a party of the ledger, or a supplier the association buys from (the API's `supplierId`). */
export type RegisterParty = PartyType | 'Supplier';

export interface RegisterFilters {
  readonly type: string;
  readonly status: string;
  readonly source: string;
  readonly fundId: string;
  readonly accountId: string;
  readonly categoryId: string;
  readonly from: string;
  readonly to: string;
  readonly search: string;
  readonly needsReview: boolean;
  /** FRD-A2: a Draft or a PendingApproval, or flagged for review and not closed. */
  readonly needsAction: boolean;
  /** PTY: with `partyId`; the association has no id. */
  readonly partyType: RegisterParty | null;
  readonly partyId: string | null;
}

export const NO_FILTERS: RegisterFilters = {
  type: '',
  status: '',
  source: '',
  fundId: '',
  accountId: '',
  categoryId: '',
  from: '',
  to: '',
  search: '',
  needsReview: false,
  needsAction: false,
  partyType: null,
  partyId: null,
};

export const TYPES = ['Income', 'Expense', 'Transfer', 'FundTransfer', 'Adjustment', 'Reversal'] as const;
const STATUSES = ['Draft', 'PendingApproval', 'Approved', 'Rejected', 'Cancelled'] as const;
const SOURCES = enumOptions('transactionSource').map((o) => o.value);
const PARTY_TYPES: readonly RegisterParty[] = ['Sponsor', 'Family', 'Supplier', 'Association'];

/** «تنتظر الترحيل»: the view of the waiting documents. The finance home lists and counts with the same query. */
export const WAITING_VIEW = 'status=Draft';

/** The filters `get` names (an address's or a view's parameters). */
export function readFilters(get: (key: string) => string | null | undefined): RegisterFilters {
  const text = (key: string): string => get(key) ?? '';
  const oneOf = (key: string, allowed: readonly string[]): string => (allowed.includes(text(key)) ? text(key) : '');
  const party = PARTY_TYPES.find((t) => t === get('partyType')) ?? null;
  const whole = party === 'Association' || (party !== null && text('partyId') !== '');
  return {
    type: oneOf('type', TYPES),
    status: oneOf('status', STATUSES),
    source: oneOf('source', SOURCES),
    fundId: text('fundId'),
    accountId: text('accountId'),
    categoryId: text('categoryId'),
    from: text('from'),
    to: text('to'),
    search: text('search'),
    needsReview: get('needsReview') === 'true',
    needsAction: get('needsAction') === 'true',
    partyType: whole ? party : null,
    partyId: whole && party !== 'Association' ? text('partyId') : null,
  };
}

/** The party as the list endpoint asks for it. */
export function partyParams(f: RegisterFilters): { readonly partyType: PartyType | null; readonly partyId: string | null; readonly supplierId: string | null } {
  return f.partyType === 'Supplier' ? { partyType: null, partyId: null, supplierId: f.partyId } : { partyType: f.partyType, partyId: f.partyId, supplierId: null };
}

/** The filters a view's query stands for. */
export function viewToFilters(query: string): RegisterFilters {
  const values = viewFilters(query);
  return readFilters((key) => values[key]);
}

/** Every filter under its name in the address; null = not set. */
export function filterParams(f: RegisterFilters): Record<keyof RegisterFilters, string | null> {
  return {
    type: f.type || null,
    status: f.status || null,
    source: f.source || null,
    fundId: f.fundId || null,
    accountId: f.accountId || null,
    categoryId: f.categoryId || null,
    from: f.from || null,
    to: f.to || null,
    search: f.search || null,
    needsReview: f.needsReview ? 'true' : null,
    needsAction: f.needsAction ? 'true' : null,
    partyType: f.partyType,
    partyId: f.partyId,
  };
}

/** The filters as a view's query. */
export function filtersToView(f: RegisterFilters): string {
  const set = Object.entries(filterParams(f)).filter((pair): pair is [string, string] => pair[1] !== null);
  return normalizeViewQuery(new URLSearchParams(set).toString());
}
