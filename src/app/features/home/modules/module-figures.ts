import { HttpErrorResponse, type HttpResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, forkJoin, map, type Observable, of, throwError } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions, HrPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { LoansApiService } from '@data/finance/loans-api.service';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { HrCountsApiService } from '@data/hr/hr-counts-api.service';
import { KitchenHomeApiService } from '@data/kitchen/kitchen-home-api';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { TOTAL_COUNT_HEADER, totalCount } from '@util/server-paging';

/** A way to read a figure, with the permissions its call accepts (any of them). */
interface FigureRead {
  readonly anyOf: readonly string[];
  readonly read: () => Observable<number | null | undefined>;
}

/** A figure at the bottom of a module's card: a count the menu already has (`badge`), or the first of `reads` this person may
 * make. */
export interface ModuleFigure {
  readonly label: string;
  readonly badge?: string;
  readonly reads?: readonly FigureRead[];
}

/** The whole count of a one-row page. Without the header nobody knows it: never the one row on hand. */
const wholeCount = (r: HttpResponse<unknown>): number | null => (r.headers.has(TOTAL_COUNT_HEADER) ? totalCount(r.headers, 0) : null);

/** The two figures of each module's card (`IaGroup.id`), and the calls behind them. */
@Injectable({ providedIn: 'root' })
export class ModuleFigures {
  private readonly permissions = inject(PermissionService);
  private readonly kitchenHome = inject(KitchenHomeApiService);
  private readonly mealsOut = inject(KitchenMealsOutApiService);
  private readonly production = inject(KitchenProductionApiService);
  private readonly families = inject(BeneficiariesApiService);
  private readonly sponsorships = inject(SpnApiService);
  private readonly transactions = inject(TransactionsApiService);
  private readonly loans = inject(LoansApiService);
  private readonly hr = inject(HrCountsApiService);

  private readonly figures: Readonly<Record<string, readonly [ModuleFigure, ModuleFigure]>> = {
    kit: [
      {
        label: 'حصص جاهزة',
        reads: [
          {
            anyOf: [KitchenPermissions.Dashboard.View, KitchenPermissions.Production.View],
            // The ready servings are as of now; the shortest period keeps the rest of this read small.
            read: () => this.kitchenHome.home(todayCairo(), todayCairo(), 'day').pipe(map((h) => h.readyMeals?.servingsOnHand)),
          },
          {
            anyOf: [KitchenPermissions.Stock.View],
            read: () => this.mealsOut.batches({ status: 'Available' }).pipe(map((rows) => rows.reduce((sum, b) => sum + b.remaining, 0))),
          },
        ],
      },
      {
        label: 'بنود إنتاج اليوم',
        reads: [
          {
            anyOf: [KitchenPermissions.Production.View],
            read: () => this.production.linesPage({ from: todayCairo(), to: todayCairo(), page: 0, pageSize: 1 }).pipe(map(wholeCount)),
          },
        ],
      },
    ],
    bensup: [
      {
        label: 'أسر نشطة',
        reads: [
          {
            anyOf: [BeneficiariesPermissions.Beneficiaries.View],
            // A status no family has is left out of the group.
            read: () => this.families.facets({}).pipe(map(({ facets }) => (facets?.['status'] ? (facets['status']['Active'] ?? 0) : null))),
          },
        ],
      },
      {
        label: 'كفالات سارية',
        reads: [
          {
            anyOf: [BeneficiariesPermissions.Sponsorships.View],
            // Its own total counts the suspended ones too.
            read: () => this.sponsorships.dashboard({}).pipe(map((d) => d.rows?.filter((r) => r.status === 'Active').length)),
          },
        ],
      },
    ],
    fin: [
      {
        label: 'حركات اليوم',
        reads: [
          {
            anyOf: [FinancePermissions.Transactions.View],
            read: () => this.transactions.list({ from: todayCairo(), to: todayCairo(), page: 1, size: 1 }).pipe(map((p) => p.totalCount)),
          },
        ],
      },
      {
        label: 'قروض مفتوحة',
        reads: [
          {
            anyOf: [FinancePermissions.Loans.View],
            // Paid out and not finished: a loan that waits for its payout is not counted.
            read: () => this.loans.list({ lifecycle: 'Active', page: 0, pageSize: 1 }).pipe(map(wholeCount)),
          },
        ],
      },
    ],
    inv: [
      { label: 'تحويلات في الطريق', badge: 'trDoc' },
      { label: 'أوامر شراء مفتوحة', badge: 'openPo' },
    ],
    hr: [
      { label: 'موظفون نشطون', reads: [{ anyOf: [HrPermissions.Employees.View], read: () => this.hr.activeEmployees() }] },
      { label: 'الأقسام', reads: [{ anyOf: [HrPermissions.Departments.View], read: () => this.hr.departments() }] },
    ],
  };

  of(group: string): readonly ModuleFigure[] {
    return this.figures[group] ?? [];
  }

  /** One value for each figure of `of(group)`: `null` where the person may not read it, the API refuses it or does not send
   * it, or the menu has it. Any other failure fails the whole read. */
  read(group: string): Observable<readonly (number | null)[]> {
    const values = this.of(group).map(({ reads }) => {
      const allowed = reads?.find((r) => r.anyOf.some((p) => this.permissions.has(p)));
      return allowed ? allowed.read().pipe(map((v) => v ?? null), catchError(refused)) : of(null);
    });
    return values.length ? forkJoin(values) : of([]);
  }
}

const refused = (error: unknown): Observable<null> => (error instanceof HttpErrorResponse && error.status === 403 ? of(null) : throwError(() => error));