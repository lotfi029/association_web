import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ChangeMemberStatusRequest, FamilyMemberDto, FamilyMemberInput, SetWaitingRequest } from './models/family-member.model';

/**
 * FAM-W1. `/api/families/{familyId}/members` (association_api `Endpoints/FamilyMemberEndpoints.cs`): GET `View`;
 * POST, PUT, status `Update`; DELETE `Inventory.Beneficiaries.Delete` (Admin, FAM-A5/F3). Order from the API: active
 * first (head, then orphans, then by number), then the others.
 */
@Injectable({ providedIn: 'root' })
export class FamilyMembersApiService {
  private readonly http = inject(HttpClient);

  list(familyId: string) {
    return this.http.get<readonly FamilyMemberDto[]>(`/api/families/${familyId}/beneficiaries`);
  }

  /** 201 `{id}`. 409 `FamilyMember.NationalIdTaken` / `Family.AlreadyMerged`. */
  add(familyId: string, member: FamilyMemberInput) {
    return this.http.post<{ id: string }>(`/api/families/${familyId}/beneficiaries`, member);
  }

  /** 204. The head's relation stays «العائل» here. */
  update(familyId: string, beneficiaryId: string, member: FamilyMemberInput) {
    return this.http.put<void>(`/api/families/${familyId}/beneficiaries/${beneficiaryId}`, member);
  }

  /** 204, or 200 `{ warnings }` (LR R1: a death or leave with open lendings - never refused for that). 409
   * `FamilyMember.HeadMustBeReplaced` / `HasLiveSponsorship` / `Family.AlreadyMerged`. */
  changeStatus(familyId: string, beneficiaryId: string, request: ChangeMemberStatusRequest) {
    return this.http.post<{ readonly warnings?: readonly string[] } | null>(`/api/families/${familyId}/beneficiaries/${beneficiaryId}/status`, request);
  }

  /** FC A1 (rule 12): set or clear the person's waiting flag (Active persons only; a reason when setting). */
  setWaiting(familyId: string, beneficiaryId: string, request: SetWaitingRequest) {
    return this.http.post<void>(`/api/families/${familyId}/beneficiaries/${beneficiaryId}/waiting`, request);
  }

  /** 204 — a member entered by mistake (BR-007 exception, Admin). 409 `FamilyMember.InUse` / `HeadCannotBeDeleted`. */
  delete(familyId: string, beneficiaryId: string) {
    return this.http.delete<void>(`/api/families/${familyId}/beneficiaries/${beneficiaryId}`);
  }
}
