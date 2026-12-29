import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { openOnNewParam } from '@core/router/new-param';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import { LoanSetupApiService } from '@data/finance/loan-setup-api.service';
import type { LoanProductItem, LoanSettings } from '@data/finance/models/loan-setup.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsSettingsCard } from '@ui/settings-card/settings-card';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { draftOver } from '@util/draft-over';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { loanErrorMessage } from '../shared/loan-errors';
import { percent } from '../shared/loan-view';
import { LoanProductDrawer, ProductDrawerMode } from './loan-product-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'اسم التمويل', stackRole: 'main' },
  { key: 'due', label: 'المستحق', stackRole: 'wide', drops: 2 },
  { key: 'borrowers', label: 'المستفيدون والتحصيل', stackRole: 'wide', drops: 1 },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];
const ACTIONS: TableColumn = { key: 'actions', label: 'إجراءات', stackRole: 'action' };

/** The loan days as typed: a cleared field has none. */
interface LoanDays {
  readonly daysToExecution: number | null;
  readonly lateGraceDays: number | null;
}

const isDays = (value: number | null): value is number => value !== null && Number.isInteger(value) && value >= 0;

/**
 * «أنواع التمويل» of «إعدادات الحسابات» (`/finance/settings?tab=loan-types`). Reads `Finance.Loans.View`, writes
 * `Finance.Loans.Setup` (without it the buttons are hidden and the days are read only).
 * - The types: `GET /loans/products?includeInactive=true` with borrowers / collected / remaining, «🔒 مستخدم» when locked; new
 *   (also `?new=1`, from «ابدأ هنا») / edit / «نسخ كنوع جديد» in `LoanProductDrawer`; active toggle.
 * - «أيام القرض»: `GET/PUT /loans/settings` (days to execution, grace days). They are set here and nowhere else.
 */
@Component({
  selector: 'app-loan-types-section',
  imports: [
    AmsButton, AmsCard, AmsCellTemplateDirective, AmsEmpty, AmsField, AmsLeaveConfirm, AmsListFrame, AmsLoadError, AmsLoading, AmsPageFrame, AmsPill,
    AmsSettingsCard, AmsTable, LoanProductDrawer,
  ],
  templateUrl: './loan-types-section.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './setup-section.scss', './loan-types-section.scss'],
})
export class LoanTypesSection implements AsksBeforeLeaving {
  private readonly api = inject(LoanSetupApiService);
  /** C-4: a funding-type save changes the «ابدأ هنا» balance rule's smallest amount and the type count. */
  private readonly readiness = inject(LoanReadinessStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly canSetup = computed(() => this.permissions.has(FinancePermissions.Loans.Setup));

  // ─── the types ─────────────────────────────────────────────────────────────────────────────
  protected readonly products = safeHttpResource<readonly LoanProductItem[]>(() => ({ url: '/api/finance/loans/products', params: { includeInactive: true } }));
  protected readonly rows = computed(() => this.products.value() ?? []);
  protected readonly columns = computed(() => (this.canSetup() ? [...COLUMNS, ACTIONS] : COLUMNS));
  protected readonly rowId = (p: LoanProductItem): string => p.id;
  /** Every column has a cell of its own. */
  protected readonly cellText = (): string => '';
  protected readonly drawerMode = signal<ProductDrawerMode | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected onSaved(): void {
    this.drawerMode.set(null);
    this.reload();
  }

  protected async toggle(p: LoanProductItem): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.setProductActive(p.id, !p.isActive));
      this.toast.show(p.isActive ? 'أوقف النوع' : 'فُعّل النوع', 'success');
      this.reload();
    } catch (error: unknown) {
      this.error.set(loanErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  private reload(): void {
    this.products.reload();
    this.readiness.refresh();
  }

  // ─── «أيام القرض» ──────────────────────────────────────────────────────────────────────────
  protected readonly settings = safeHttpResource<LoanSettings>(() => '/api/finance/loans/settings');
  protected readonly days = draftOver<LoanDays>(() => this.settings.value() ?? null);
  protected readonly savingDays = signal(false);
  protected readonly daysError = signal('');

  protected setDays(key: keyof LoanDays, value: number | null): void {
    this.days.set(key, value);
    this.daysError.set('');
  }

  protected async saveDays(): Promise<void> {
    const form = this.days.form();
    if (!form) return;
    const { daysToExecution, lateGraceDays } = form;
    if (!isDays(daysToExecution) || !isDays(lateGraceDays)) return this.daysError.set('اكتب عدد الأيام رقمًا صحيحًا، صفرًا أو أكثر.');
    this.daysError.set('');
    this.savingDays.set(true);
    try {
      await firstValueFrom(this.api.updateSettings({ daysToExecution, lateGraceDays }));
      this.settings.value.set({ daysToExecution, lateGraceDays });
      this.days.clear();
    } catch (error: unknown) {
      this.daysError.set(loanErrorMessage(error, this.errorDisplay));
    } finally {
      this.savingDays.set(false);
    }
  }

  // ─── leaving ───────────────────────────────────────────────────────────────────────────────
  private readonly leave = viewChild.required(AmsLeaveConfirm);
  private readonly form = viewChild.required(LoanProductDrawer);

  /** The route's `leaveGuard` asks here, about the type's window and the days. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.form().busy() || this.savingDays(), changed: this.form().typed() || this.days.changed() });
  }

  constructor() {
    openOnNewParam(
      () => this.canSetup(),
      () => true,
      () => this.drawerMode.set({ kind: 'new' }),
    );
  }
}
