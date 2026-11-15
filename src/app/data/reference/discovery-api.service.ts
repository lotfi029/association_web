import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

/** DA-2 `SearchHit` / `SearchGroup` (association_api `BuildingBlocks/Discovery/GlobalSearch.cs`). */
export interface SearchHit {
  readonly id: string;
  readonly labelAr: string;
  readonly detailAr: string | null;
  /** `employee`, `beneficiary`, `supplier`, `product`, an inventory kind (`stock-entry`, `stock-count` — INV2-S8),
   * `production-order`, `production-plan`, `production-extra` (KXW-3), `sponsorship`, `transaction`. */
  readonly kind: string;
}
export interface SearchGroup {
  readonly key: string;
  readonly labelAr: string;
  readonly items: readonly SearchHit[];
}
export interface SearchResponse {
  readonly query: string;
  readonly groups: readonly SearchGroup[];
}

/** DA-3 `ActivityItem` (association_api `src/Api/Discovery/DiscoveryEndpoints.cs`). */
export interface ActivityItem {
  readonly atUtc: string;
  readonly actorNameAr: string | null;
  readonly textAr: string;
  /** A web v2 URL (its `?open=` opens the record). */
  readonly link: string;
}

/**
 * D8 (design v2 + DA): the two cross-module reads — `GET /api/search` (Ctrl K) and `GET /api/activity` (Home «آخر
 * النشاط»). Both need only an authenticated caller: each module's source applies its own permission and scope on the
 * server, so a caller sees only what it may read (never a 403). Here, not in a module's `data/`, because the topbar
 * (layout) opens the search and may only reach `data/reference`.
 */
@Injectable({ providedIn: 'root' })
export class DiscoveryApiService {
  private readonly http = inject(HttpClient);

  /** `q` must be 2..100 characters (the caller checks; the API answers 400 otherwise). */
  search(q: string, take = 5) {
    return this.http.get<SearchResponse>('/api/search', { params: { q, take } });
  }

  activity(take = 10) {
    return this.http.get<readonly ActivityItem[]>('/api/activity', { params: { take } });
  }
}

/** Where a search hit opens (the v2 page when the record has one, else its list's drawer). */
export function searchHitLink(hit: SearchHit): { path: string; query: Record<string, string> | null } {
  const id = hit.id;
  switch (hit.kind) {
    case 'employee':
      return { path: `/employees/${id}`, query: null };
    case 'family': // FC A1: the API's kind for a family hit
    case 'beneficiary':
      return { path: `/beneficiaries/${id}`, query: null };
    case 'supplier':
      return { path: '/suppliers', query: { open: id } };
    // INV3-W1: the V3 kinds (API `InventorySearchSource`): an item page, and one page for every document type (AF-1).
    case 'item':
      return { path: `/inventory/items/${id}`, query: null };
    case 'stock-document':
      return { path: `/inventory/documents/${id}`, query: null };
    // KW0: the Kitchen V2 kinds (API `KitchenDiscoverySources`).
    case 'production-request':
      return { path: `/kitchen/requests/${id}`, query: null };
    case 'production-line':
      return { path: `/kitchen/lines/${id}`, query: null };
    case 'operational-plan':
      return { path: `/kitchen/operational-plans/${id}`, query: null };
    case 'production-extra':
      return { path: '/kitchen/requests', query: { tab: 'extras', open: id } };
    case 'sponsorship':
      return { path: `/finance/sponsorships/${id}`, query: null };
    case 'transaction':
      return { path: '/finance/transactions', query: { tab: 'register', open: id } };
    default:
      return { path: '/home', query: null };
  }
}
