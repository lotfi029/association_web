import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { downloadFile } from '@core/http/download';
import { totalCount } from '@util/server-paging';
import {
  PartyAccountDetail,
  PartyAccountFacets,
  PartyAccountRow,
  PartyListParams,
  PartyMoveRequest,
  PartyMoveResult,
  PartyPocket,
  PartyStatement,
  PartyType,
} from './models/party-account.model';

/** The statement's query: a period, and optionally one fund / one sponsorship pocket. */
export interface PartyStatementParams {
  readonly from?: string | null;
  readonly to?: string | null;
  readonly fundId?: string | null;
  readonly sponsorshipId?: string | null;
}

/**
 * PTY (party accounts): `/api/finance/party-accounts` — `Finance.Infrastructure/Endpoints/PartyAccountEndpoints.cs`.
 * The reads answer `Finance.Transactions.View` OR `Beneficiaries.Sponsorships.View` (amounts null without the first);
 * the limit and the move need `Finance.PartyAccounts.Move`; the statement CSV needs `Finance.Reports.Export`. The caller
 * gates each call like its button (never a 403).
 */
@Injectable({ providedIn: 'root' })
export class PartyAccountsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/finance/party-accounts';

  /** The query string of the list / facets (empty values dropped; `page` is 0-based). */
  static params(p: PartyListParams): Record<string, string> {
    const out: Record<string, string> = {};
    if (p.type) out['type'] = p.type;
    if (p.search?.trim()) out['search'] = p.search.trim();
    if (p.hasWaiting !== null && p.hasWaiting !== undefined) out['hasWaiting'] = String(p.hasWaiting);
    if (p.page !== null && p.page !== undefined) out['page'] = String(p.page);
    if (p.pageSize !== null && p.pageSize !== undefined) out['pageSize'] = String(p.pageSize);
    return out;
  }

  /** The list and its `X-Total-Count` (the whole list when `page` is absent). */
  list(p: PartyListParams) {
    return this.http
      .get<PartyAccountRow[]>(this.base, { params: PartyAccountsApiService.params(p), observe: 'response' })
      .pipe(map((res) => ({ items: res.body ?? [], totalCount: totalCount(res.headers, res.body?.length ?? 0) })));
  }

  facets(p: PartyListParams) {
    return this.http.get<PartyAccountFacets>(`${this.base}/facets`, {
      params: PartyAccountsApiService.params({ ...p, page: null, pageSize: null }),
    });
  }

  get(id: string) {
    return this.http.get<PartyAccountDetail>(`${this.base}/${id}`);
  }

  /** A sponsor or a family, with or without an account yet (the association with no `partyId`). */
  byParty(type: PartyType, partyId: string | null) {
    const params: Record<string, string> = { type };
    if (partyId) params['partyId'] = partyId;
    return this.http.get<PartyAccountDetail>(`${this.base}/by-party`, { params });
  }

  pockets(id: string) {
    return this.http.get<PartyPocket[]>(`${this.base}/${id}/pockets`);
  }

  statement(id: string, p: PartyStatementParams) {
    return this.http.get<PartyStatement>(`${this.base}/${id}/statement`, { params: statementParams(p) });
  }

  /** The statement as CSV (`?format=csv`, `Finance.Reports.Export`). */
  downloadStatementCsv(id: string, p: PartyStatementParams): Promise<void> {
    return downloadFile(this.http, `${this.base}/${id}/statement`, {
      params: statementParams(p).set('format', 'csv'),
      fallbackName: 'party-statement.csv',
    });
  }

  /** A sponsorship pocket's spending limit; `null` clears it (no limit). */
  setLimit(id: string, fundId: string, sponsorshipId: string, spendLimit: number | null) {
    return this.http.put<void>(`${this.base}/${id}/pockets/limit`, { fundId, sponsorshipId, spendLimit });
  }

  move(id: string, body: PartyMoveRequest) {
    return this.http.post<PartyMoveResult>(`${this.base}/${id}/moves`, body);
  }
}

function statementParams(p: PartyStatementParams): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(p)) {
    if (value) params = params.set(key, value);
  }
  return params;
}
