import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ChangeMemberStatusRequest, FamilyMemberDto, FamilyMemberInput } from './models/family-member.model';

/**
 * FAM-W1. `/api/beneficiaries/{familyId}/members` (association_api `Endpoints/FamilyMemberEndpoints.cs`): GET `View`;
 * POST, PUT, status `Update`; DELETE `Inventory.Beneficiaries.Delete` (Admin, FAM-A5/F3). Order from the API: active
 * first (head, then orphans, then by number), then the others.
 */
@Injectable({ providedIn: 'root' })
export class FamilyMembersApiService {
  private readonly http = inject(HttpClient);

  list(familyId: string) {
    return this.http.get<readonly FamilyMemberDto[]>(`/api/beneficiaries/${familyId}/members`);
  }

  /** 201 `{id}`. 409 `FamilyMember.NationalIdTaken` / `Family.AlreadyMerged`. */
  add(familyId: string, member: FamilyMemberInput) {
    return this.http.post<{ id: string }>(`/api/beneficiaries/${familyId}/members`, member);
  }

  /** 204. The head's relation stays «رب الأسرة» here. */
  update(familyId: string, memberId: string, member: FamilyMemberInput) {
    return this.http.put<void>(`/api/beneficiaries/${familyId}/members/${memberId}`, member);
  }

  /** 204. 409 `FamilyMember.HeadMustBeReplaced` / `HasLiveSponsorship` / `Family.AlreadyMerged`. */
  changeStatus(familyId: string, memberId: string, request: ChangeMemberStatusRequest) {
    return this.http.post<void>(`/api/beneficiaries/${familyId}/members/${memberId}/status`, request);
  }

  /** 204 — a member entered by mistake (BR-007 exception, Admin). 409 `FamilyMember.InUse` / `HeadCannotBeDeleted`. */
  delete(familyId: string, memberId: string) {
    return this.http.delete<void>(`/api/beneficiaries/${familyId}/members/${memberId}`);
  }
}
