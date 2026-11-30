import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { ProgramSummary } from '@data/finance/models/program.model';
import { ProgramsApiService } from '@data/finance/programs-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { todayCairo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { ProgramDrawer } from './program-drawer';
import { programKindText, programPill } from './program-shared';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'name', label: 'البرنامج' },
  { key: 'fund', label: 'الصندوق' },
  { key: 'kind', label: 'النوع' },
  { key: 'families', label: 'المستفيدون', numeric: true },
  { key: 'waiting', label: 'الانتظار', numeric: true },
  { key: 'sponsors', label: 'الكفلاء', numeric: true },
  { key: 'committed', label: 'الالتزام الشهري', numeric: true },
  { key: 'status', label: 'الحالة' },
];

const STATUS_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'كل الحالات' },
  { value: 'Draft', label: 'مسودة' },
  { value: 'Planned', label: 'مخطط' },
  { value: 'Active', label: 'نشط' },
  { value: 'Closed', label: 'مغلق' },
];

/**
 * SE-1 «البرامج» (a tab of «الكفالات»): the programs in the header fund (`Finance.Programs.View`), «برنامج جديد»
 * (`…Manage`: name, fund, start, cash / goods; the rest under «المزيد من التفاصيل») and the program drawer (`?open=`).
 */
@Component({
  selector: 'app-programs-list-page',
  imports: [AmsQuickCreate, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective, ProgramDrawer],
  templateUrl: './programs-list.html',
  styleUrl: '../shared/finance.scss',
})
export class ProgramsListPage {
  private readonly api = inject(ProgramsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly FinancePermissions = FinancePermissions;
  protected readonly columns = COLUMNS;
  protected readonly statusOptions = STATUS_OPTIONS;
  protected readonly programPill = programPill;
  protected readonly drawer = drawerParam();

  protected readonly statusFilter = signal('');
  protected readonly search = signal('');

  protected readonly programs = safeHttpResource<readonly ProgramSummary[]>(() => {
    if (!this.fundScope.ready()) return undefined;
    const params: Record<string, string> = {};
    const fundId = this.fundScope.fundIdParam();
    if (fundId) params['fundId'] = fundId;
    if (this.statusFilter()) params['status'] = this.statusFilter();
    if (this.search().trim()) params['search'] = this.search().trim();
    return { url: '/api/finance/programs', params };
  });
  protected readonly rows = computed(() => safeValue(this.programs) ?? []);
  protected readonly listError = computed(() => {
    const error = this.programs.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  protected readonly fundOptions = computed<readonly FieldOption[]>(() =>
    this.fundScope.funds().map((f) => ({ value: f.id, label: f.nameAr })),
  );

  constructor() {
    this.fundScope.ensureLoaded();
  }

  protected readonly rowId = (row: ProgramSummary) => row.id;
  protected readonly cellText = (row: ProgramSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'name':
        return row.nameAr;
      case 'fund':
        return row.fundNameAr;
      case 'kind':
        return programKindText(row);
      case 'families':
        return row.targetFamilies !== null ? `${number(row.activeEnrollments)} / ${number(row.targetFamilies)}` : number(row.activeEnrollments);
      case 'waiting':
        return number(row.waitingEnrollments);
      case 'sponsors':
        return number(row.activeSponsors);
      case 'committed':
        return money(row.monthlyCommitted);
      case 'status':
        return enumLabel('programStatus', row.status);
      default:
        return '';
    }
  };

  // ─── new program ─────────────────────────────────────────────────────────────────────────
  protected readonly showCreate = signal(false);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);
  protected readonly nameAr = signal('');
  protected readonly fundId = signal<string | null>(null);
  protected readonly startDate = signal('');
  protected readonly endDate = signal('');
  protected readonly supportsCash = signal(true);
  protected readonly supportsGoods = signal(false);
  protected readonly targetFamilies = signal<number | null>(null);
  protected readonly monthlyBudget = signal<number | null>(null);
  protected readonly description = signal('');
  protected readonly notes = signal('');

  protected toggleCreate(): void {
    if (this.showCreate()) {
      this.showCreate.set(false);
      return;
    }
    this.nameAr.set('');
    this.fundId.set(this.fundScope.fundIdParam() ?? this.fundScope.funds()[0]?.id ?? null);
    this.startDate.set(todayCairo());
    this.endDate.set('');
    this.supportsCash.set(true);
    this.supportsGoods.set(false);
    this.targetFamilies.set(null);
    this.monthlyBudget.set(null);
    this.description.set('');
    this.notes.set('');
    this.createError.set(null);
    this.showCreate.set(true);
  }

  protected setNumber(target: 'targetFamilies' | 'monthlyBudget', value: unknown): void {
    const n = value === null || value === '' || value === undefined ? null : Number(value);
    this[target].set(n === null || Number.isNaN(n) ? null : n);
  }

  protected async create(): Promise<void> {
    const fundId = this.fundId();
    if (!this.nameAr().trim() || !fundId || !this.startDate()) {
      this.createError.set('الاسم والصندوق وتاريخ البدء مطلوبة.');
      return;
    }
    if (!this.supportsCash() && !this.supportsGoods()) {
      this.createError.set('اختر نقدي أو عيني (أو الاثنين).');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.create({
          fundId,
          nameAr: this.nameAr().trim(),
          description: this.description().trim() || null,
          startDate: this.startDate(),
          endDate: this.endDate() || null,
          supportsCash: this.supportsCash(),
          supportsGoods: this.supportsGoods(),
          allowsCashSubstitution: false,
          leadTimeDays: null,
          targetFamilies: this.targetFamilies(),
          monthlyBudget: this.monthlyBudget(),
          eligibleCaseTypeIds: null,
          eligiblePriorityIds: null,
          maxMonthlyIncome: null,
          notes: this.notes().trim() || null,
        }),
      );
      this.toast.show('أُنشئ البرنامج.', 'success');
      this.showCreate.set(false);
      this.programs.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.creating.set(false);
    }
  }
}
