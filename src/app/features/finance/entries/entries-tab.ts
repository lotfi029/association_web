import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { NavBadgeService } from '@core/nav/nav-badge.service';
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

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'template', label: 'القالب' },
  { key: 'date', label: 'التاريخ' },
  { key: 'sentence', label: 'الأثر' },
  { key: 'amount', label: 'المبلغ', numeric: true },
  { key: 'fund', label: 'الصندوق' },
  { key: 'status', label: 'الحالة' },
];

/** Prototype v3 `adj` «كيف أستخدمها؟» (lines 1066-1072). */
const HOW: readonly string[] = [
  'اسأل نفسك أولًا: هل دخلت أو خرجت فلوس من خزينة أو بنك؟ نعم ← لا تستخدم تسوية؛ سجّل حركة (إيراد / مصروف / تحويل) — حتى مصاريف البنك وفوائده. لا ← كمّل.',
  'اختر القالب الأقرب لما حدث. كل قالب مكتوب تحته مثال. 9 من كل 10 حالات تُغطى بالقوالب.',
  'املأ 3–4 خانات فقط. تحت كل خانة سطر ⓘ يشرحها. المبلغ يُكتب مرة واحدة — لا مدين ولا دائن، فالتسوية متوازنة دائمًا.',
  'اقرأ الجملة الملونة «ستتغير الأرقام هكذا». إن لم تفهمها أو بدت خطأ، لا ترسل واسأل المدير المالي.',
  'أرسل للاعتماد وأرفق صورة المستند. يعتمدها شخص غيرك. بعد الاعتماد لا تُعدَّل؛ الخطأ يُصلح بزر «عكس».',
];

/**
 * R2W6 (G6-A, prototype v3 `adj`) — tab «التسويات البسيطة» of `ftx`: `GET /api/finance/entries?template&status&fundId&
 * from&to&page&pageSize` (`Finance.Entries.View`; 0-based, `X-Total-Count` → `PagingQuery`), the header fund as
 * `fundId` (C2). The strip «تنتظر الاعتماد» (`Entries.Approve`) lists the pending entries with «اعتماد» / «رفض».
 * «تسوية جديدة» (`Entries.Create` | `…Free`; `?new=1`) opens the form; `?forgive=<id>` opens E5 for that owed-to-us
 * amount (`…Free`); `?open=<id>` the entry's drawer. CSV with `Finance.Reports.Export`.
 */
@Component({
  selector: 'app-entries-tab',
  imports: [AmsPhoneFilters, AmsButton, AmsCard, AmsEmpty, AmsDateRange, AmsField, AmsPagedTable, AmsPill, AmsCellTemplateDirective, EntryDrawer, EntryFormDrawer],
  templateUrl: './entries-tab.html',
  styleUrls: ['../shared/finance.scss', './entries.scss'],
})
export class EntriesTab {
  private readonly api = inject(EntriesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly badges = inject(NavBadgeService);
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
  protected readonly canApprove = computed(() => this.permissions.has(FinancePermissions.Entries.Approve));
  protected readonly canFree = computed(() => this.permissions.has(FinancePermissions.Entries.Free));
  protected readonly canExport = computed(() => this.permissions.has(FinancePermissions.Reports.Export));

  protected readonly howOpen = signal(false);
  protected readonly template = signal<string | null>(null);
  protected readonly status = signal<string | null>(null);
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly paging = new PagingQuery(() => [this.template(), this.status(), this.from(), this.to(), this.fundScope.fundIdParam()], { ready: () => this.fundScope.ready(), total: (): number => this.total() });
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
    return { url: '/api/finance/entries', params };
  });
  protected readonly rows = computed(() => safeValue(this.entries) ?? []);
  protected readonly total = computed(() => totalCount(this.entries.headers(), this.rows().length));
  protected readonly listError = computed(() => {
    const e = this.entries.error();
    return e ? entryErrorMessage(e, this.errorDisplay) : null;
  });

  /** «تنتظر الاعتماد» — the first 20 pending entries in the header fund (`Entries.Approve` only). */
  protected readonly pending = safeHttpResource<readonly EntryItem[]>(() => {
    if (!this.fundScope.ready() || !this.canApprove()) return undefined;
    const params: Record<string, string> = { status: 'Pending', page: '0', pageSize: '20' };
    const fundId = this.fundScope.fundIdParam();
    if (fundId) params['fundId'] = fundId;
    return { url: '/api/finance/entries', params };
  });
  protected readonly pendingRows = computed(() => safeValue(this.pending) ?? []);
  protected readonly pendingTotal = computed(() => totalCount(this.pending.headers(), this.pendingRows().length));
  protected readonly stripBusy = signal<string | null>(null);
  protected readonly stripError = signal<string | null>(null);
  protected readonly rejecting = signal<string | null>(null);
  protected readonly rejectReason = signal('');

  // ─── the form ────────────────────────────────────────────────────────────────────────────
  protected readonly formOpen = signal(false);
  protected readonly formEntryId = signal<string | null>(null);
  protected readonly formSourceId = signal<string | null>(null);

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
  }

  protected setFilter(target: { set(value: string | null): void }, value: string | null): void {
    target.set(value || null);
  }

  protected clear(): void {
    this.template.set(null);
    this.status.set(null);
    this.from.set('');
    this.to.set('');
  }

  protected readonly rowId = (row: EntryItem) => row.id;
  protected readonly cellText = (row: EntryItem, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'template':
        return enumLabel('entryTemplate', row.template);
      case 'date':
        return formatDateOnly(row.date);
      case 'sentence':
        return row.sentence;
      case 'amount':
        return money(row.amount);
      case 'fund':
        return row.fundNameAr;
      case 'status':
        return enumLabel('entryStatus', row.status);
      default:
        return '';
    }
  };

  protected open(row: EntryItem): void {
    this.drawer.open(row.id);
  }

  protected async approve(row: EntryItem): Promise<void> {
    await this.stripAction(row.id, () => firstValueFrom(this.api.approve(row.id)), `اعتُمدت ${row.number}.`);
  }

  protected startReject(row: EntryItem): void {
    this.stripError.set(null);
    this.rejectReason.set('');
    this.rejecting.set(this.rejecting() === row.id ? null : row.id);
  }

  protected async reject(row: EntryItem): Promise<void> {
    const reason = this.rejectReason().trim();
    if (!reason) {
      this.stripError.set('اكتب سبب الرفض.');
      return;
    }
    if (this.stripBusy() === row.id) return;
    // WEBF-8: the reason box closes only when the reject succeeded — on a failure the typed reason stays.
    if (await this.stripAction(row.id, () => firstValueFrom(this.api.reject(row.id, reason)), `رُفضت ${row.number}.`)) this.rejecting.set(null);
  }

  private async stripAction(id: string, action: () => Promise<unknown>, done: string): Promise<boolean> {
    this.stripBusy.set(id);
    this.stripError.set(null);
    try {
      await action();
      this.toast.show(done, 'success');
      this.badges.invalidateMany(['lnAppr']);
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
      await this.api.exportCsv({ template: this.template(), status: this.status(), fundId: this.fundScope.fundIdParam(), from: this.from() || null, to: this.to() || null });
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
