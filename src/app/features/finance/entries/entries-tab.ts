import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { EntriesApiService } from '@data/finance/entries-api.service';
import type { EntryItem } from '@data/finance/models/entry.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { PagingQuery } from '@core/paging/paging-query';
import { totalCount } from '@util/server-paging';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { safeValue } from '../shared/finance-errors';
import { EntryDrawer } from './entry-drawer';
import { entryErrorMessage, entryStatusPill } from './entry-errors';
import { EntryFormDrawer } from './entry-form-drawer';
import { safeHttpResource } from '@util/safe-resource';
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';
import { AmsSavedViews, normalizeViewQuery, viewFilters, type SavedView } from '@ui/saved-views/saved-views';
import { entryNextStep, entrySettleState, type NextStep } from '../shared/next-step';
import { viewCounts } from '../shared/view-counts';
import { viewsKey } from '../shared/views-key';
import { CreatedTransaction, TransactionCreateDrawer } from '../transactions/transaction-create-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'title', label: 'التسوية' },
  { key: 'template', label: 'القالب' },
  { key: 'party', label: 'الطرف والصندوق' },
  { key: 'amount', label: 'المبلغ', numeric: true },
  { key: 'open', label: 'المتبقي', numeric: true },
  { key: 'status', label: 'الحالة' },
  { key: 'next', label: 'الخطوة التالية' },
];

/** Prototype v3 `adj` «كيف أستخدمها؟» (lines 1066-1072). */
const HOW: readonly string[] = [
  'اسأل نفسك أولًا: هل دخلت أو خرجت فلوس من خزينة أو بنك؟ نعم ← لا تستخدم تسوية؛ سجّل حركة (إيراد / مصروف / تحويل) — حتى مصاريف البنك وفوائده. لا ← كمّل.',
  'اختر القالب الأقرب لما حدث. كل قالب مكتوب تحته مثال. 9 من كل 10 حالات تُغطى بالقوالب.',
  'املأ 3–4 خانات فقط. تحت كل خانة سطر ⓘ يشرحها. المبلغ يُكتب مرة واحدة — لا مدين ولا دائن، فالتسوية متوازنة دائمًا.',
  'اقرأ الجملة الملونة «ستتغير الأرقام هكذا». إن لم تفهمها أو بدت خطأ، لا ترسل واسأل المدير المالي.',
  'أرفق صورة المستند ثم اضغط «ترحيل». بعد الترحيل لا تُعدَّل؛ الخطأ يُصلح بزر «عكس».',
];

/**
 * FRD (EntriesC): saved views above the list - «مفتوحة» = `open=true`, «كل التسويات», «مسودات» = `status=Draft`,
 * «فواتير لم تُدفع» = `open=true&template=Bill`, «مستحقات لنا» = `open=true&template=OwedToUs`, plus the user's own
 * (`ams.views.<employeeId>.ftx.entries`), each counted under the header fund like the list (`X-Total-Count`); the
 * filters behind «الفلاتر». «الخطوة التالية»: «سجّل الدفع» / «سجّل التحصيل» open the side create window here, settling
 * the entry (`settlesEntryId`); «أكمل وثبّت» opens the entry; «ترحيل» posts an entry left Pending. «مدفوع جزئيًا» /
 * «مسوّاة» come from `openAmount` against `amount`. The entries API has no search, so the list has none.
 * R2W6 (G6-A, prototype v3 `adj`) — tab «التسويات البسيطة» of `ftx`: `GET /api/finance/entries?template&status&fundId&
 * from&to&page&pageSize` (`Finance.Entries.View`; 0-based, `X-Total-Count` → `PagingQuery`), the header fund as
 * `fundId` (C2). NOAPP: «ترحيل» posts in one step; the strip «بانتظار الترحيل» lists entries left Pending from before the
 * approval step was removed, with «ترحيل» (the same submit).
 * «تسوية جديدة» (`Entries.Create` | `…Free`; `?new=1`) opens the form; `?forgive=<id>` opens E5 for that owed-to-us
 * amount (`…Free`); `?open=<id>` the entry's drawer. CSV with `Finance.Reports.Export`.
 */
@Component({
  selector: 'app-entries-tab',
  imports: [AmsPhoneFilters, AmsSavedViews, TransactionCreateDrawer, AmsButton, AmsCard, AmsEmpty, AmsDateRange, AmsField, AmsPagedTable, AmsPill, AmsCellTemplateDirective, EntryDrawer, EntryFormDrawer],
  templateUrl: './entries-tab.html',
  styleUrls: ['../shared/finance.scss', './entries.scss'],
})
export class EntriesTab {
  private readonly api = inject(EntriesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly how = HOW;
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly entryStatusPill = entryStatusPill;

  protected readonly canWrite = computed(() => this.permissions.hasAny([FinancePermissions.Entries.Create, FinancePermissions.Entries.Free]));
  protected readonly canFree = computed(() => this.permissions.has(FinancePermissions.Entries.Free));
  protected readonly canExport = computed(() => this.permissions.has(FinancePermissions.Reports.Export));

  protected readonly howOpen = signal(false);
  protected readonly showFilters = signal(false);
  protected readonly openOnly = signal(false);
  protected readonly template = signal<string | null>(null);
  protected readonly status = signal<string | null>(null);
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly paging = new PagingQuery(() => [this.template(), this.status(), this.from(), this.to(), this.openOnly(), this.fundScope.fundIdParam()], { ready: () => this.fundScope.ready(), total: (): number => this.total() });
  protected readonly templateOptions: readonly FieldOption[] = [{ value: '', label: 'كل القوالب' }, ...enumOptions('entryTemplate')];
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...enumOptions('entryStatus')];

  protected readonly entries = safeHttpResource<readonly EntryItem[]>(() => {
    if (!this.fundScope.ready()) return undefined;
    const params: Record<string, string> = { ...this.paging.params() };
    const fundId = this.fundScope.fundIdParam();
    if (fundId) params['fundId'] = fundId;
    if (this.template()) params['template'] = this.template()!;
    if (this.status()) params['status'] = this.status()!;
    if (this.from()) params['from'] = this.from();
    if (this.to()) params['to'] = this.to();
    if (this.openOnly()) params['open'] = 'true';
    return { url: '/api/finance/entries', params };
  });
  protected readonly rows = computed(() => safeValue(this.entries) ?? []);
  protected readonly total = computed(() => totalCount(this.entries.headers(), this.rows().length));
  protected readonly listError = computed(() => {
    const e = this.entries.error();
    return e ? entryErrorMessage(e, this.errorDisplay) : null;
  });

  /** «بانتظار الترحيل» — the first 20 entries left Pending (NOAPP) in the header fund. */
  protected readonly pending = safeHttpResource<readonly EntryItem[]>(() => {
    if (!this.fundScope.ready() || !this.canWrite()) return undefined;
    const params: Record<string, string> = { status: 'Pending', page: '0', pageSize: '20' };
    const fundId = this.fundScope.fundIdParam();
    if (fundId) params['fundId'] = fundId;
    return { url: '/api/finance/entries', params };
  });
  protected readonly pendingRows = computed(() => safeValue(this.pending) ?? []);
  protected readonly pendingTotal = computed(() => totalCount(this.pending.headers(), this.pendingRows().length));
  protected readonly stripBusy = signal<string | null>(null);
  protected readonly stripError = signal<string | null>(null);

  // ─── the form ────────────────────────────────────────────────────────────────────────────
  protected readonly formOpen = signal(false);
  protected readonly formEntryId = signal<string | null>(null);
  protected readonly formSourceId = signal<string | null>(null);

  // ─── saved views (FRD) ───────────────────────────────────────────────────────────────────
  protected readonly views: readonly SavedView[] = [
    { id: 'open', label: 'مفتوحة', query: 'open=true' },
    { id: 'all', label: 'كل التسويات', query: '' },
    { id: 'drafts', label: 'مسودات', query: 'status=Draft' },
    { id: 'bills', label: 'فواتير لم تُدفع', query: 'open=true&template=Bill' },
    { id: 'owed', label: 'مستحقات لنا', query: 'open=true&template=OwedToUs' },
  ];
  protected readonly viewsStorage = computed(() => viewsKey(this.permissions.employeeId(), 'ftx', 'entries'));
  protected readonly currentQuery = computed(() =>
    normalizeViewQuery(
      new URLSearchParams({
        open: this.openOnly() ? 'true' : '',
        template: this.template() ?? '',
        status: this.status() ?? '',
        from: this.from(),
        to: this.to(),
      }).toString(),
    ),
  );
  private readonly allViews = signal<readonly SavedView[]>(this.views);
  protected onViewsChanged(views: readonly SavedView[]): void {
    this.allViews.set(views);
  }
  private readonly counter = viewCounts(() =>
    this.fundScope.ready()
      ? { url: '/api/finance/entries', base: { fundId: this.fundScope.fundIdParam() }, onePage: { page: 0, pageSize: 1 }, views: this.allViews() }
      : undefined,
  );
  protected readonly viewCountsMap = computed(() => this.counter.counts());
  protected pickView(query: string): void {
    const f = viewFilters(query);
    const pick = (k: string) => (typeof f[k] === 'string' ? (f[k] as string) : '');
    this.openOnly.set(pick('open') === 'true');
    this.template.set(pick('template') || null);
    this.status.set(pick('status') || null);
    this.from.set(pick('from'));
    this.to.set(pick('to'));
  }

  // ─── «الخطوة التالية» ──────────────────────────────────────────────────────────────────────
  private readonly has = (p: string): boolean => this.permissions.has(p);
  protected nextStep(row: EntryItem): NextStep | null {
    return entryNextStep(row, this.has);
  }
  protected settleState = entrySettleState;
  protected act(row: EntryItem, step: NextStep, event: Event): void {
    event.stopPropagation();
    if (step.action === 'pay' || step.action === 'collect') this.settle(row.id, step.action === 'pay' ? 'Expense' : 'Income');
    else if (step.action === 'post') void this.post(row);
    else if (step.action === 'open' && this.canEditRow(row)) this.openForm(row.id);
    else this.open(row);
  }
  private canEditRow(row: EntryItem): boolean {
    return ['Forgive', 'Free'].includes(row.template) ? this.canFree() : this.canWrite();
  }

  // ─── settling in place (the side create window, settles mode) ──────────────────────────────────
  protected readonly settleType = signal<'Expense' | 'Income' | null>(null);
  protected readonly settleEntryId = signal<string | null>(null);
  protected settle(entryId: string, type: 'Expense' | 'Income'): void {
    this.drawer.close();
    this.settleEntryId.set(entryId);
    this.settleType.set(type);
  }
  protected closeSettle(): void {
    this.settleType.set(null);
    this.settleEntryId.set(null);
  }
  protected onSettled(created: CreatedTransaction): void {
    this.closeSettle();
    this.reload();
    // A post that failed leaves a Draft: its record window (on the register) shows why.
    if (created.postError) void this.router.navigate(['/finance/transactions'], { queryParams: { tab: 'register', open: created.id } });
  }

  constructor() {
    const forgive = this.route.snapshot.queryParamMap.get('forgive');
    openOnNewParam(
      () => (forgive ? this.canFree() : this.canWrite()),
      () => true,
      () => this.openForm(null, forgive),
      ['forgive'],
    );
  }

  protected openForm(entryId: string | null, sourceId: string | null = null): void {
    this.drawer.close();
    this.formEntryId.set(entryId);
    this.formSourceId.set(sourceId);
    this.formOpen.set(true);
  }

  protected closeForm(): void {
    this.formOpen.set(false);
    this.formEntryId.set(null);
    this.formSourceId.set(null);
  }

  protected onSaved(id: string): void {
    this.closeForm();
    this.reload();
    this.drawer.open(id);
  }

  protected reload(): void {
    this.entries.reload();
    this.pending.reload();
    this.counter.reload();
  }

  protected setFilter(target: { set(value: string | null): void }, value: string | null): void {
    target.set(value || null);
  }

  protected clear(): void {
    this.openOnly.set(false);
    this.template.set(null);
    this.status.set(null);
    this.from.set('');
    this.to.set('');
  }

  protected readonly rowId = (row: EntryItem) => row.id;
  protected readonly cellText = (row: EntryItem, key: string): string => {
    switch (key) {
      case 'title':
        return `${row.description} ${row.number}`;
      case 'template':
        return enumLabel('entryTemplate', row.template);
      case 'party':
        return `${row.partyName ?? '—'} ${row.fundNameAr}`;
      case 'amount':
        return money(row.amount);
      case 'open':
        return row.openAmount === null ? '—' : money(row.openAmount);
      case 'status':
        return entrySettleState(row)?.label ?? enumLabel('entryStatus', row.status);
      case 'next':
        return this.nextStep(row)?.label ?? '';
      default:
        return '';
    }
  };

  protected open(row: EntryItem): void {
    this.drawer.open(row.id);
  }

  protected async post(row: EntryItem): Promise<void> {
    await this.stripAction(row.id, () => firstValueFrom(this.api.submit(row.id)), `رُحّلت ${row.number}.`);
  }

  private async stripAction(id: string, action: () => Promise<unknown>, done: string): Promise<boolean> {
    this.stripBusy.set(id);
    this.stripError.set(null);
    try {
      await action();
      this.toast.show(done, 'success');
      this.reload();
      return true;
    } catch (error: unknown) {
      this.stripError.set(entryErrorMessage(error, this.errorDisplay));
      return false;
    } finally {
      this.stripBusy.set(null);
    }
  }

  protected readonly exporting = signal(false);
  protected async exportCsv(): Promise<void> {
    this.exporting.set(true);
    try {
      // The file carries the list's own filters, «مفتوحة» (`open`) included, so it matches the screen (FRD review R4).
      await this.api.exportCsv({ template: this.template(), status: this.status(), fundId: this.fundScope.fundIdParam(), from: this.from() || null, to: this.to() || null, open: this.openOnly() || null });
    } catch (error: unknown) {
      this.toast.show(entryErrorMessage(error, this.errorDisplay), 'danger');
    } finally {
      this.exporting.set(false);
    }
  }

  protected onForgive(id: string): void {
    this.openForm(null, id);
  }

  protected goOpen(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { tab: 'open' }, queryParamsHandling: 'merge' });
  }
}
