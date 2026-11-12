import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanListItem } from '@data/finance/models/loan.model';
import type { LoanProductItem } from '@data/finance/models/loan-setup.model';
import { enumOptions } from '@util/enum-labels';
import { PagingQuery } from '@core/paging/paging-query';
import { totalCount } from '@util/server-paging';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { financeErrorMessage, safeValue } from '../../shared/finance-errors';
import { LoanDrawer } from '../drawer/loan-drawer';
import { LoanQuickStart, type LoanPreset } from '../wizard/loan-quick-start';
import { LoanWizard } from '../wizard/loan-wizard';
import { injectLoanSetupHints } from '../shared/inject-loan-setup-hints';
import { CollectDialog, CollectRequest } from '../collect-dialog/collect-dialog';
import { LOAN_FUND_INACTIVE, LOAN_READINESS_ERROR, NO_LOAN_FUND_ACCESS, displayStatusPill, loanStatusPill, percent } from '../shared/loan-view';

/** The sheet's columns (prototype `lnlist`); the first 10 are shown by default (the column chooser keeps the rest). */
const ALL_COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'رقم القرض' },
  { key: 'name', label: 'الاسم' },
  { key: 'nid', label: 'الرقم القومي' },
  { key: 'place', label: 'المركز — القرية' },
  { key: 'product', label: 'نوع التمويل' },
  { key: 'netDue', label: 'صافي المستحق', numeric: true },
  { key: 'collected', label: 'المحصل', numeric: true },
  { key: 'remaining', label: 'المتبقي', numeric: true },
  { key: 'late', label: 'متأخرة', numeric: true },
  { key: 'status', label: 'الحالة' },
  { key: 'project', label: 'المشروع' },
  { key: 'amount', label: 'القيمة', numeric: true },
  { key: 'discount', label: 'الخصم', numeric: true },
  { key: 'installment', label: 'القسط', numeric: true },
  { key: 'execution', label: 'تاريخ التنفيذ' },
  { key: 'paid', label: 'المحصلة', numeric: true },
  { key: 'due', label: 'مستحقة', numeric: true },
  { key: 'required', label: 'مطلوبة الشهر', numeric: true },
  { key: 'monthAmount', label: 'مبلغ الشهر', numeric: true },
  { key: 'firstUnpaid', label: 'أول قسط غير مدفوع' },
  { key: 'lastDate', label: 'آخر قسط' },
  { key: 'lifecycle', label: 'حالة القرض' },
];
const DEFAULT_KEYS = ALL_COLUMNS.slice(0, 10).map((c) => c.key);
const STORAGE_KEY = 'ams.loans.columns';

function storedColumns(): readonly string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const keys = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(keys) && keys.every((k) => typeof k === 'string') && keys.length ? keys : DEFAULT_KEYS;
  } catch {
    return DEFAULT_KEYS;
  }
}

/**
 * R2W2 (G1-B tab «المستفيدون والقروض», prototype `lnlist`): `GET /api/finance/loans?centerId&villageId&projectId&
 * productId&status&lifecycle&search&page&pageSize` (`Finance.Loans.View`), server paging (`PagingQuery`, 0-based,
 * `X-Total-Count`). The village filter follows the center. CSV (`?format=csv`) needs `Finance.Reports.Export`.
 * A row opens the loan page (`/finance/loans/:id`, G5-B); `?open=<id>` opens its drawer here.
 * No access to the loan fund → the access message (R3) instead of an empty list.
 */
@Component({
  selector: 'app-loans-list',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPagedTable, AmsPill, AmsCellTemplateDirective, LoanDrawer, LoanWizard, LoanQuickStart, CollectDialog, RouterLink],
  templateUrl: './loans-list.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss'],
})
export class LoansListPage {
  private readonly api = inject(LoansApiService);
  private readonly router = inject(Router);
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly store = inject(LoanSetupStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly drawer = drawerParam();
  protected readonly money = money;
  protected readonly displayStatusPill = displayStatusPill;
  protected readonly loanStatusPill = loanStatusPill;
  protected readonly allColumns = ALL_COLUMNS;
  protected readonly canExport = computed(() => this.permissions.has(FinancePermissions.Reports.Export));
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Loans.Manage));
  protected readonly canCollect = computed(() => this.permissions.has(FinancePermissions.Loans.Collect));
  /** R2W4: the collection dialog (G4-B) — a row's «تحصيل», or the page action with the borrower picker. */
  protected readonly collect = signal<CollectRequest | null>(null);
  /** R2W3: the register wizard (G3-B); R2W-FU4: `opening` = «قرض قائم» (I-1, Loans.Setup). */
  protected readonly wizardOpen = signal(false);
  protected readonly wizardMode = signal<'new' | 'opening'>('new');
  protected readonly canSetup = computed(() =>
    this.permissions.has(FinancePermissions.Loans.Setup),
  );

  // ─── filters ─────────────────────────────────────────────────────────────────────────────
  protected readonly centerId = signal<string | null>(null);
  protected readonly villageId = signal<string | null>(null);
  protected readonly projectId = signal<string | null>(null);
  protected readonly productId = signal<string | null>(null);
  protected readonly status = signal<string | null>(null);
  protected readonly lifecycle = signal<string | null>(null);
  protected readonly searchText = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly paging = new PagingQuery(() => [this.centerId(), this.villageId(), this.projectId(), this.productId(), this.status(), this.lifecycle(), this.search()], { total: (): number => this.total() });

  private readonly products = httpResource<readonly LoanProductItem[]>(() => ({ url: '/api/finance/loans/products', params: { includeInactive: true } }));
  protected readonly centerOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...this.store.centers().map((c) => ({ value: c.id, label: c.nameAr }))]);
  protected readonly villageOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...this.store.villagesOf(this.centerId()).map((v) => ({ value: v.id, label: v.nameAr }))]);
  protected readonly projectOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...this.store.projects().map((p) => ({ value: p.id, label: p.nameAr }))]);
  protected readonly productOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الكل' }, ...(safeValue(this.products) ?? []).map((p) => ({ value: p.id, label: p.nameAr }))]);
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...enumOptions('loanDisplayStatus')];
  protected readonly lifecycleOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...enumOptions('loanStatus')];

  private readonly filters = computed(() => ({
    centerId: this.centerId(),
    villageId: this.villageId(),
    projectId: this.projectId(),
    productId: this.productId(),
    status: this.status(),
    lifecycle: this.lifecycle(),
    search: this.search(),
  }));

  protected readonly loans = httpResource<readonly LoanListItem[]>(() => {
    const f = this.filters();
    const params: Record<string, string> = { ...this.paging.params() };
    for (const [k, v] of Object.entries(f)) if (v) params[k] = v;
    return { url: '/api/finance/loans', params };
  });
  protected readonly rows = computed(() => safeValue(this.loans) ?? []);
  protected readonly total = computed(() => totalCount(this.loans.headers(), this.rows().length));
  /** W-1 / C-5 (R3): the readiness read decides — the access message only when the loan fund exists and the caller
   * is out of its scope; never an inference from an empty account lookup. Re-read on entry (C-4). */
  protected readonly readiness = inject(LoanReadinessStore);
  protected readonly readinessError = LOAN_READINESS_ERROR;
  /** LD-4: one-line banner when a «ابدأ هنا» line is ⚠️ (links to the dashboard tab, C-8). */
  protected readonly hints = injectLoanSetupHints();
  protected readonly blocked = computed(() => {
    const s = this.readiness.state();
    return s === 'fundInactive' ? { testId: 'loan-fund-inactive', text: LOAN_FUND_INACTIVE } : s === 'noAccess' ? { testId: 'no-loan-access', text: NO_LOAN_FUND_ACCESS } : null;
  });
  protected readonly listError = computed(() => {
    const e = this.loans.error();
    return e ? financeErrorMessage(e, this.errorDisplay) : null;
  });

  // ─── columns ─────────────────────────────────────────────────────────────────────────────
  protected readonly shown = signal<readonly string[]>(storedColumns());
  protected readonly columns = computed(() => [
    ...ALL_COLUMNS.filter((c) => this.shown().includes(c.key)),
    ...(this.canCollect() ? [{ key: 'act', label: 'تحصيل' } as TableColumn] : []),
  ]);
  protected readonly chooserOpen = signal(false);
  protected toggleColumn(key: string): void {
    const next = this.shown().includes(key) ? this.shown().filter((k) => k !== key) : [...this.shown(), key];
    if (next.length === 0) return;
    this.shown.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // per-viewer convenience only
    }
  }

  constructor() {
    void this.store.ensureLoaded();
    this.readiness.refresh();
    // «قرض جديد» (`?new=1`) opens the wizard; `kind=collect` is the collection dialog (R2W4).
    // R2W-FU4: `mode=opening` is «قرض قائم» (Loans.Setup).
    const query = inject(ActivatedRoute).snapshot.queryParamMap;
    const kind = query.get('kind');
    if (kind === 'collect')
      openOnNewParam(
        () => this.canCollect(),
        () => true,
        () => this.collect.set({ loanId: null }),
        ['kind'],
      );
    else if (query.get('mode') === 'opening')
      openOnNewParam(
        () => this.canSetup(),
        () => true,
        () => this.openWizard('opening'),
        ['mode'],
      );
    else
      openOnNewParam(
        () => this.canManage(),
        () => true,
        () => this.openWizard('new'),
        ['kind'],
      );
  }

  /** FW: «قرض جديد» / «قرض قائم» opens the small window first; «متابعة» opens the wizard with its choices. */
  protected readonly quickOpen = signal(false);
  protected readonly wizardPreset = signal<LoanPreset | null>(null);

  protected openWizard(mode: 'new' | 'opening'): void {
    this.wizardMode.set(mode);
    this.quickOpen.set(true);
  }

  protected startWizard(preset: LoanPreset): void {
    this.wizardPreset.set(preset);
    this.wizardOpen.set(true);
  }

  protected onWizardSaved(): void {
    this.loans.reload();
    this.readiness.refresh();
  }

  protected openCollect(row: LoanListItem, event: Event): void {
    event.stopPropagation();
    if (this.canCollect() && row.status === 'Active') this.collect.set({ loanId: row.id, prefillAmount: row.figures.amountThisMonth || null });
  }

  protected onCollected(): void {
    this.collect.set(null);
    this.loans.reload();
    this.readiness.refresh();
  }

  protected setCenter(value: string | null): void {
    this.centerId.set(value || null);
    this.villageId.set(null);
  }

  protected onSearch(value: string | null): void {
    this.searchText.set(value ?? '');
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(this.searchText().trim()), 300);
  }

  protected clear(): void {
    for (const s of [this.centerId, this.villageId, this.projectId, this.productId, this.status, this.lifecycle]) s.set(null);
    this.searchText.set('');
    this.search.set('');
  }

  protected readonly exporting = signal(false);
  protected async exportCsv(): Promise<void> {
    if (!this.canExport()) return;
    this.exporting.set(true);
    try {
      await this.api.exportCsv(this.filters());
    } catch (error: unknown) {
      this.errorDisplay.toastFor(error as HttpErrorResponse);
    } finally {
      this.exporting.set(false);
    }
  }

  protected open(row: LoanListItem): void {
    void this.router.navigate(['/finance/loans', row.id]);
  }

  protected readonly rowId = (row: LoanListItem) => row.id;
  protected readonly cellText = (row: LoanListItem, key: string): string => {
    const f = row.figures;
    switch (key) {
      case 'number':
        return row.number;
      case 'name':
        return row.borrowerName;
      case 'nid':
        return row.nationalId;
      case 'place':
        return `${row.centerNameAr} — ${row.villageNameAr}`;
      case 'product':
        return row.productNameAr;
      case 'netDue':
        return money(row.netDue);
      case 'collected':
        return money(f.collected);
      case 'remaining':
        return money(f.remaining);
      case 'late':
        return String(f.late);
      case 'status':
        return displayStatusPill(f.displayStatus).label;
      case 'project':
        return row.projectNameAr;
      case 'amount':
        return money(row.amount);
      case 'discount':
        return percent(row.discountRate);
      case 'installment':
        return money(row.installmentAmount);
      case 'execution':
        return formatDateOnly(row.executionDate) + (row.executionDateOverride ? ' ✎' : '');
      case 'paid':
        return `${f.paidCount} / ${row.installmentCount}`;
      case 'due':
        return String(f.dueToDate);
      case 'required':
        return String(f.requiredThisMonth);
      case 'monthAmount':
        return money(f.amountThisMonth);
      case 'firstUnpaid':
        return formatDateOnly(f.firstUnpaid);
      case 'lastDate':
        return formatDateOnly(f.lastInstallmentDate);
      case 'lifecycle':
        return loanStatusPill(row.status).label;
      case 'act':
        return '';
      default:
        return '';
    }
  };
}
