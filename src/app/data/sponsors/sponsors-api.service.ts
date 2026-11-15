import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, type Observable } from 'rxjs';
import { totalCount } from '@util/server-paging';

/**
 * RD2-R1 (M2): the sponsors' reads for «الكفلاء والمتبرعون» - `GET /api/finance/sponsors` (+ `/facets`, `/{id}/dues`) and
 * Kitchen's `GET /api/kitchen/reports/sponsors/{id}` (KW0). The list is gated `Inventory.Suppliers.View` OR
 * `Finance.Sponsorships.View`; without the latter every money field is null and the `money` facet group is absent
 * (decided on the server, never in the web). One data path - no `/api/suppliers` fallback.
 */
@Injectable({ providedIn: 'root' })
export class SponsorsApiService {
  private readonly http = inject(HttpClient);

  page(params: Readonly<Record<string, string | number | boolean>>): Observable<{ items: readonly SponsorListItem[]; totalCount: number }> {
    return this.http
      .get<readonly SponsorListItem[]>('/api/finance/sponsors', { params: { ...params }, observe: 'response' })
      .pipe(map((res) => ({ items: res.body ?? [], totalCount: totalCount(res.headers, res.body?.length ?? 0) })));
  }

  /** SPM F1: one sponsor - `GET /api/finance/sponsors/{id}` (`Inventory.Suppliers.View` OR `Finance.Sponsorships.View`), the
   *  list's row shape and redaction (money null without `Finance.Sponsorships.View`); 404 for an unknown id or a vendor. */
  get(supplierId: string): Observable<SponsorListItem> {
    return this.http.get<SponsorListItem>(`/api/finance/sponsors/${supplierId}`);
  }

  facets(params: Readonly<Record<string, string | number | boolean>>): Observable<SponsorFacets> {
    return this.http.get<SponsorFacets>('/api/finance/sponsors/facets', { params: { ...params } });
  }

  /** `Finance.Sponsorships.View`, fund-scoped: the open installments due up to the end of next month. */
  dues(supplierId: string): Observable<SponsorDues> {
    return this.http.get<SponsorDues>(`/api/finance/sponsors/${supplierId}/dues`);
  }

  /** KW0 (API AF-K1): `Kitchen.Production.View` OR `Kitchen.Seasons.View`; lines + totals null without the first, seasons
   * null without the second; a pledge null without `Kitchen.Costing.View`. */
  kitchen(supplierId: string): Observable<SponsorKitchenSummary> {
    return this.http.get<SponsorKitchenSummary>(`/api/kitchen/reports/sponsors/${supplierId}`);
  }
}

/** `SponsorListItem`. The money fields are null without `Finance.Sponsorships.View`; `sponsorsKitchen` null without a
 * Kitchen view. */
export interface SponsorListItem {
  readonly id: string;
  readonly nameAr: string;
  readonly supplierType: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly contactPerson: string | null;
  readonly isActive: boolean;
  readonly createdAtUtc: string;
  readonly activeSponsorships: number | null;
  readonly monthlyCommitment: number | null;
  readonly requiredThisMonth: number | null;
  readonly paidThisMonth: number | null;
  readonly remainingThisMonth: number | null;
  readonly lateEarlierMonths: number | null;
  readonly totalDue: number | null;
  readonly advance: number | null;
  readonly lastPaymentDate: string | null;
  readonly isLate: boolean | null;
  readonly sponsorsKitchen: boolean | null;
  /** SPM (F1): the supplier's remaining editable fields, so the sponsor dialog edits from this one row. */
  readonly address?: string | null;
  readonly taxNumber?: string | null;
  readonly notes?: string | null;
}

export interface SponsorFacets {
  readonly total: number;
  readonly facets: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

export interface SponsorDueItem {
  readonly sponsorshipId: string;
  readonly sponsorshipNumber: string;
  readonly familyId: string;
  readonly familyNameAr: string;
  readonly familyNumber: string;
  readonly member: { readonly id: string; readonly number: string; readonly fullNameAr: string } | null;
  readonly installmentId: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly dueDate: string;
  readonly expectedAmount: number;
  readonly paidAmount: number;
  readonly remaining: number;
  readonly isOverdue: boolean;
}

export interface SponsorDues {
  readonly graceDays: number;
  readonly until: string;
  readonly items: readonly SponsorDueItem[];
}

/** KW0 (API AF-K1) - `Kitchen.Contracts` `SponsorKitchenSummary`, re-declared here (a `data` module never imports another
 * module's `data`). */
export interface SponsorKitchenSummary {
  readonly supplierId: string;
  readonly totals: {
    readonly lineCount: number;
    readonly plannedServings: number;
    readonly producedServings: number;
    readonly servingsDistributed: number;
  } | null;
  readonly lines:
    | readonly {
        readonly lineId: string;
        readonly number: string;
        readonly kitchenId: string;
        readonly kitchenNameAr: string | null;
        readonly mealId: string;
        readonly mealNameAr: string | null;
        readonly plannedServings: number;
        readonly producedServings: number;
        readonly status: string;
        readonly plannedDate: string;
      }[]
    | null;
  readonly seasons:
    | readonly {
        readonly sponsorId: string;
        readonly seasonId: string;
        readonly seasonCode: string;
        readonly seasonNameAr: string;
        readonly kitchenId: string;
        readonly kitchenNameAr: string | null;
        readonly seasonStatus: string;
        readonly role: string;
        readonly contributionAr: string | null;
        readonly pledgedAmount: number | null;
        readonly isActive: boolean;
      }[]
    | null;
}
