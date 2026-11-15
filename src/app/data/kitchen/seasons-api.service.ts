import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddSeasonSponsorRequest,
  CreateSeasonCommand,
  SeasonCloseCheck,
  SeasonDetail,
  SeasonSponsorItem,
  SeasonSummary,
  UpdateSeasonRequest,
  UpdateSeasonSponsorRequest,
} from './models/season.model';

/** W6 (SE-W). `Kitchen.Infrastructure/Endpoints/SeasonEndpoints.cs` — reads `Kitchen.Seasons.View`, writes `…Manage`. */
@Injectable({ providedIn: 'root' })
export class SeasonsApiService {
  private readonly http = inject(HttpClient);

  list(filters: { readonly kitchenId?: string | null; readonly status?: string } = {}) {
    const params: Record<string, string> = {};
    if (filters.kitchenId) params['kitchenId'] = filters.kitchenId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly SeasonSummary[]>('/api/kitchen/seasons', { params });
  }

  get(id: string) {
    return this.http.get<SeasonDetail>(`/api/kitchen/seasons/${id}`);
  }

  create(command: CreateSeasonCommand) {
    return this.http.post<{ id: string }>('/api/kitchen/seasons', command);
  }

  /** Planned only (409 `Season.NotPlanned`). */
  update(id: string, request: UpdateSeasonRequest) {
    return this.http.put<void>(`/api/kitchen/seasons/${id}`, request);
  }

  /** One Active season per kitchen (409 `Season.AlreadyActive`). */
  activate(id: string) {
    return this.http.post<void>(`/api/kitchen/seasons/${id}/activate`, {});
  }

  /** KV2: `carryOver` = the check for a close that carries the store's stock over to another Planned season (the store balance
   * is then not a blocker). Open store documents (Draft / InTransit) are blockers too. */
  closeCheck(id: string, carryOver = false) {
    return this.http.get<SeasonCloseCheck>(`/api/kitchen/seasons/${id}/close-check`, { params: carryOver ? { carryOver: 'true' } : {} });
  }

  /** 409 `Season.CloseBlocked` while any blocker remains. Without carry-over the kitchen and its store become inactive and the
   * season report freezes; with `carryOverToSeasonId` (another Planned season of the same kitchen) nothing moves and both stay
   * active (SE-4/5). */
  close(id: string, notes: string | null, carryOverToSeasonId: string | null = null) {
    return this.http.post<void>(`/api/kitchen/seasons/${id}/close`, { notes, carryOverToSeasonId });
  }

  /** KV2 (SE-6): only a season with no confirmed run; its open plans and lines are cancelled. */
  cancel(id: string, reason: string) {
    return this.http.post<void>(`/api/kitchen/seasons/${id}/cancel`, { reason });
  }

  sponsors(id: string) {
    return this.http.get<readonly SeasonSponsorItem[]>(`/api/kitchen/seasons/${id}/sponsors`);
  }

  addSponsor(id: string, request: AddSeasonSponsorRequest) {
    return this.http.post<{ id: string }>(`/api/kitchen/seasons/${id}/sponsors`, request);
  }

  updateSponsor(sponsorId: string, request: UpdateSeasonSponsorRequest) {
    return this.http.put<void>(`/api/kitchen/seasons/sponsors/${sponsorId}`, request);
  }

  setSponsorActive(sponsorId: string, isActive: boolean) {
    return this.http.put<void>(`/api/kitchen/seasons/sponsors/${sponsorId}/active`, { isActive });
  }
}
