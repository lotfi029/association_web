import type { ParamMap } from '@angular/router';
import type { DocStatus } from '@data/inventory/models/document.model';

/** The two ready lists: drafts and transfers on their way, or every document. */
export type DocumentList = 'waiting' | 'all';

/** What narrows the list. All of it is in the address, so a reload, a link of another page and the back button give the same list. */
export interface DocumentFilters {
  readonly list: DocumentList;
  readonly q: string;
  readonly status: DocStatus | '';
  readonly from: string;
  readonly to: string;
  readonly warehouseId: string;
  readonly supplierId: string;
  readonly familyId: string;
  /** The documents with a line of this item or of one of its variants (opened from the item's «الحركات»). */
  readonly itemId: string;
}

export const NO_FILTERS: DocumentFilters = { list: 'waiting', q: '', status: '', from: '', to: '', warehouseId: '', supplierId: '', familyId: '', itemId: '' };

const STATUSES: readonly DocStatus[] = ['Draft', 'InTransit', 'Submitted', 'Cancelled'];
const isFinished = (status: DocStatus | ''): boolean => status === 'Submitted' || status === 'Cancelled';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A tab opens on what waits; a link that names a status, a supplier, a family or an item means all of theirs. */
const opensOn = (f: Pick<DocumentFilters, 'status' | 'supplierId' | 'familyId' | 'itemId'>): DocumentList => (f.status || f.supplierId || f.familyId || f.itemId ? 'all' : 'waiting');

export function readFilters(query: Pick<ParamMap, 'get'>): DocumentFilters {
  const text = (key: string): string => (query.get(key) ?? '').trim();
  const day = (key: string): string => (DAY.test(text(key)) ? text(key) : '');
  const f = {
    q: text('q'), status: STATUSES.find((s) => s === text('status')) ?? ('' as const), from: day('from'), to: day('to'),
    warehouseId: text('warehouseId'), supplierId: text('supplierId'), familyId: text('familyId'), itemId: text('itemId'),
  };
  const asked = text('list');
  return { ...f, list: isFinished(f.status) ? 'all' : asked === 'all' || asked === 'waiting' ? asked : opensOn(f) };
}

/** The same filters on the other ready list: a finished document does not wait, so there its status goes. */
export function onList(f: DocumentFilters, list: DocumentList): DocumentFilters {
  return { ...f, list, status: list === 'waiting' && isFinished(f.status) ? '' : f.status };
}

/** As the address keeps them: nothing for what is not chosen. */
export function addressOf(f: DocumentFilters): Record<string, string | null> {
  const { list, ...rest } = f;
  const own = Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, value || null]));
  return { ...own, list: isFinished(f.status) || list === opensOn(f) ? null : list };
}

/** As the API reads them. */
export function wireOf(f: DocumentFilters): Record<string, string> {
  const { list, q, ...rest } = f;
  const own = Object.entries(rest).filter(([, value]) => value !== '');
  return { ...(Object.fromEntries(own) as Record<string, string>), ...(q ? { search: q } : {}), ...(list === 'waiting' ? { waiting: 'true' } : {}) };
}
