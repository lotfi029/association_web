import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { totalCount } from '@util/server-paging';
import type { FamilyPayments } from './models/family-payment.model';

/** Inclusive document dates (absent = no limit) and a 0-based page. */
export interface FamilyPaymentsParams {
  readonly from?: string;
  readonly to?: string;
  readonly page: number;
  readonly pageSize: number;
}

export interface FamilyPaymentsPage {
  readonly payments: FamilyPayments;
  readonly totalCount: number;
}

/**
 * `/api/finance/families/{id}/payments` — `Finance.Infrastructure/Endpoints/FamilyPaymentEndpoints.cs`. It answers
 * `Finance.Transactions.View` OR `Beneficiaries.Sponsorships.View` (amounts null without the first).
 */
@Injectable({ providedIn: 'root' })
export class FamilyPaymentsApiService {
  private readonly http = inject(HttpClient);

  /** One page of the family's documents, newest first, and the number of all of them (`X-Total-Count`). */
  list(familyId: string, p: FamilyPaymentsParams) {
    return this.http
      .get<FamilyPayments>(`/api/finance/families/${familyId}/payments`, { params: { ...p }, observe: 'response' })
      .pipe(
        map((res): FamilyPaymentsPage => {
          const payments = res.body as FamilyPayments;
          return { payments, totalCount: totalCount(res.headers, payments.items.length) };
        }),
      );
  }
}
