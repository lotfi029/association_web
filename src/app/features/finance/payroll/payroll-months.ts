import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import type { PayrollItem } from '@data/finance/models/payroll.model';
import { PayrollApiService } from '@data/finance/payroll-api.service';
import { enumLabel } from '@util/enum-labels';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { safeValue } from '../shared/finance-errors';
import { MONTHS_AR, payrollErrorMessage } from './payroll-errors';
import { safeHttpResource } from '@util/safe-resource';

interface MonthCard {
  readonly month: number;
  readonly label: string;
  /** The live sheet (Draft / Posted), else the latest reversed one, else none. */
  readonly sheet: PayrollItem | null;
  readonly reversedCount: number;
}

/**
 * R2W8 (G8-B «خط زمني للشهور + معالج ترحيل», prototype v3 `payroll`) — tab `fpay.months`: a year switcher and the 12 months
 * from `GET /api/finance/payroll?year` (`Finance.Payroll.View`; no `fundId` — a sheet spans funds, C3). A month shows its
 * live sheet's status and net; a click opens the sheet's page (`/finance/payroll/:id`). An empty month offers «إنشاء
 * المسير» (`Finance.Payroll.Post` → `POST /payroll {year, month}` — departments and headcounts from HR, last month's
 * amounts and funds copied) and then opens it. Department totals only — never an employee name.
 */
@Component({
  selector: 'app-payroll-months',
  imports: [AmsEmpty, AmsPill],
  templateUrl: './payroll-months.html',
  styleUrls: ['../shared/finance.scss', './payroll.scss'],
})
export class PayrollMonthsPage {
  private readonly api = inject(PayrollApiService);
  private readonly router = inject(Router);
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly canPost = computed(() => this.permissions.has(FinancePermissions.Payroll.Post));

  private readonly today = todayCairo().split('-').map(Number);
  /** `?year=` opens that year (a link from elsewhere); else this year. */
  protected readonly year = signal(Number(inject(ActivatedRoute).snapshot.queryParamMap.get('year')) || this.today[0]);
  protected readonly highlight = signal<number | null>(null);
  protected readonly busy = signal<number | null>(null);
  protected readonly error = signal<string | null>(null);

  protected readonly sheets = safeHttpResource<readonly PayrollItem[]>(() => ({ url: '/api/finance/payroll', params: { year: this.year() } }));
  protected readonly cards = computed<readonly MonthCard[]>(() => {
    const all = safeValue(this.sheets) ?? [];
    return MONTHS_AR.map((label, i) => {
      const month = i + 1;
      const of = all.filter((s) => s.month === month);
      const live = of.find((s) => s.status !== 'Reversed') ?? null;
      return { month, label, sheet: live ?? of.at(-1) ?? null, reversedCount: of.filter((s) => s.status === 'Reversed').length };
    });
  });
  protected readonly listError = computed(() => {
    const e = this.sheets.error();
    return e ? payrollErrorMessage(e, this.errorDisplay) : null;
  });

  constructor() {
    // «مسير جديد» (`?new=1`): this year, the current month highlighted with its «إنشاء المسير».
    openOnNewParam(
      () => this.canPost(),
      () => true,
      () => {
        this.year.set(this.today[0]);
        this.highlight.set(this.today[1]);
      },
    );
  }

  protected pill(status: string, noPayroll: boolean): PillVariant {
    if (noPayroll) return 'neutral';
    return status === 'Posted' ? 'success' : status === 'Draft' ? 'warning' : 'archived';
  }

  protected statusText(sheet: PayrollItem): string {
    return sheet.noPayroll ? 'لا رواتب' : enumLabel('payrollStatus', sheet.status);
  }

  protected open(sheet: PayrollItem): void {
    void this.router.navigate(['/finance/payroll', sheet.id]);
  }

  protected async create(month: number): Promise<void> {
    this.busy.set(month);
    this.error.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(this.year(), month));
      void this.router.navigate(['/finance/payroll', id]);
    } catch (error: unknown) {
      this.error.set(payrollErrorMessage(error, this.errorDisplay));
      this.sheets.reload();
    } finally {
      this.busy.set(null);
    }
  }

  protected canCreate(card: MonthCard): boolean {
    return this.canPost() && (!card.sheet || card.sheet.status === 'Reversed');
  }
}
