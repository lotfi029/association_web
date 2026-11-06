import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  ChangeHeadRequest,
  FamilyEvent,
  MergeRequest,
  MoveMembersRequest,
  MoveResult,
  RestructureBlocker,
} from './models/family-restructure.model';

/**
 * FAM-W2. Restructuring a family (association_api `Endpoints/FamilyRestructureEndpoints.cs`): head / move / merge /
 * blockers need `Inventory.Beneficiaries.Restructure`; the history (`events`) needs `View`.
 */
@Injectable({ providedIn: 'root' })
export class FamilyRestructureApiService {
  private readonly http = inject(HttpClient);

  /** 204, or (LR-FIX-1) 200 `{ warnings }` when an old head who died or left still holds lent units - never blocked. */
  changeHead(familyId: string, request: ChangeHeadRequest) {
    return this.http.post<{ warnings?: readonly string[] } | null>(`/api/families/${familyId}/head`, request);
  }

  moveMembers(familyId: string, request: MoveMembersRequest) {
    return this.http.post<MoveResult>(`/api/families/${familyId}/members/move`, request);
  }

  merge(familyId: string, request: MergeRequest) {
    return this.http.post<void>(`/api/families/${familyId}/merge`, request);
  }

  blockers(familyId: string) {
    return this.http.get<readonly RestructureBlocker[]>(`/api/families/${familyId}/restructure-blockers`);
  }

  events(familyId: string) {
    return this.http.get<readonly FamilyEvent[]>(`/api/families/${familyId}/events`);
  }
}
