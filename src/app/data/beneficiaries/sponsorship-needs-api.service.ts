import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { AddSponsorshipNeedRequest, FamilySponsorshipNeed } from './models/sponsorship-need.model';

/**
 * SPM (plan §3.1, §4.4): the household's «بنود كفالة». Read `Inventory.Beneficiaries.View`; add and status change
 * `Inventory.Beneficiaries.Update` (the status change is the existing `POST /api/need-lines/{id}/status`).
 */
@Injectable({ providedIn: 'root' })
export class SponsorshipNeedsApiService {
  private readonly http = inject(HttpClient);

  forFamily(familyId: string): Observable<readonly FamilySponsorshipNeed[]> {
    return this.http.get<readonly FamilySponsorshipNeed[]>(`/api/families/${familyId}/sponsorship-needs`);
  }

  /** Saved «انتظار». Returns the existing add-line result (`lineId`). */
  add(familyId: string, body: AddSponsorshipNeedRequest): Observable<{ needId: string; needNumber: string; created: boolean; lineId: string }> {
    return this.http.post<{ needId: string; needNumber: string; created: boolean; lineId: string }>(`/api/families/${familyId}/sponsorship-needs`, body);
  }

  /** «تغيير الحالة»: Waiting / Cancelled need a note on the API (≥ 3 chars) - the caller passes a fixed one (D-26). */
  changeStatus(lineId: string, status: 'Open' | 'Waiting' | 'InProgress' | 'Cancelled', note: string | null): Observable<void> {
    return this.http.post<void>(`/api/need-lines/${lineId}/status`, { status, note, markBeneficiaryWaiting: false, markFamilyWaiting: false });
  }
}
