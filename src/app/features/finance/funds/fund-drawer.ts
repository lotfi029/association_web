import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { recordPageLink } from '@core/nav/record-pages';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions } from '@core/permissions/permissions';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import { FundsApiService } from '@data/finance/funds-api.service';
import type { FinanceEmployeeLookupItem } from '@data/finance/models/finance-lookup.model';
import type { FundAccessItem, FundChange, FundDocument, FundModule, FundSummary } from '@data/finance/models/fund.model';
import { useTypedWork } from '@ui/overlay/typed-work';
import { enumLabel } from '@util/enum-labels';
import { totalCount } from '@util/server-paging';
import { pocketsOf } from '@util/fund-tree';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AMS_DRAWER_PAGE, AmsDrawer, DrawerChip, DrawerTab } from '@ui/drawer/drawer';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField } from '@ui/field/field';
import { AmsKpiRow } from '@ui/kpi-row/kpi-row';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPager } from '@ui/pager/pager';
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { AmsTableCards } from '@ui/table/table-cards';
import { FinanceEmployeePicker } from '../shared/finance-employee-picker';
import { NOT_IN_SCOPE, financeErrorMessage, problemCode, safeValue } from '../shared/finance-errors';
import { ChangeFundDialog, type ChangeFundAsk } from '../transactions/change-fund-dialog';
import { TransactionCreateDrawer } from '../transactions/transaction-create-drawer';
import { TransactionDrawer } from '../transactions/transaction-drawer';
import { statusPill } from '../transactions/transaction-labels';
import { mayMoveBetweenFunds } from '../shared/may';
import { FUND_MODULES, changeText, documentAccounts, documentEffect, documentTitle, fundFigures, fundPills, fundStop, otherFund, waitingText, withPockets } from './fund-view';
import { safeHttpResource } from '@util/safe-resource';

type FundTab = 'pockets' | 'docs' | 'settings';
/** The part of «الإعدادات» a refused call belongs to: its message stands under the button that was pressed. */
type SettingsPart = 'form' | 'status' | 'module' | 'negative' | 'access';

const PAGE_SIZE = 20;
const ACCESS_COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'الموظف', stackRole: 'main', width: 180 },
  { key: 'number', label: 'الرقم' },
  { key: 'by', label: 'أُضيف بواسطة' },
  { key: 'at', label: 'التاريخ' },
  { key: 'remove', label: 'إزالة', stackRole: 'action' },
];

/**
 * One fund, the same in its side window and on its page (`AMS_DRAWER_PAGE`): its balance with the bank and the cash part and
 * what waits to post, then two tabs. A 404 reads «غير موجود أو خارج صناديقك».
 *
 * - «الجيوب»: the sponsorship programs' pockets inside this fund (association_docs#158). A pocket opens in its own window over this one: its
 *   documents and no settings, and «إغلاق البرنامج» (`Sponsorships.Manage`).
 * - «المستندات» (`Finance.Transactions.View`; without it there is no tab and no call): `GET /funds/{id}/documents`, each
 *   with what it did to this fund and the account it used. A row opens the document's own window over this one, and
 *   closing that comes back here.
 * - «الإعدادات»: the name and the notes, and active or stopped (`Funds.Manage`; `fundStop`: the general fund never stops,
 *   another only at zero, and the reason stands beside the button before anything is sent; with documents waiting it asks
 *   first, and offers to move them to another fund); the module it serves (`Funds.Manage`) and «يسمح بالسالب»
 *   (`Funds.AllowNegative`); its changes, for whoever opens the fund; who may use the fund
 *   (`Funds.AssignAccess`): every add / remove is one `PUT /funds/{id}/access` with the whole new list (it replaces the
 *   list, D-FIN-19).
 */
@Component({
  selector: 'app-fund-drawer',
  imports: [AmsTableCards, 
    AmsButton, AmsCellTemplateDirective, AmsDateRange, AmsDialog, AmsDrawer, AmsEmpty, AmsField, AmsKpiRow, AmsLeaveConfirm, AmsLoadError, AmsLoading, AmsOpener, AmsPager, AmsPhoneFilters, AmsPill, AmsTable,
    ChangeFundDialog, FinanceEmployeePicker, NgTemplateOutlet, TransactionCreateDrawer, TransactionDrawer,
  ],
  templateUrl: './fund-drawer.html',
  styleUrls: ['../shared/finance.scss', './fund.scss'],
})
export class FundDrawer {
  private readonly api = inject(FundsApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  /** SFW «فتح كصفحة»: the record's page, for a caller who may open it - the same list tab guard as its route (R2, SFW-FIX-4).
   * Not while something is typed: the way there does not ask. */
  protected readonly pageLink = computed(() => (this.dirty() ? null : recordPageLink('fund', this.fundId(), (p) => this.permissions.has(p))));
  /** On the record's page there is no window header: the content says all of it. */
  protected readonly onPage = inject(AMS_DRAWER_PAGE, { optional: true }) !== null;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly statusPill = statusPill;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly fundPills = fundPills;
  protected readonly fundFigures = fundFigures;
  protected readonly fundStop = fundStop;
  protected readonly waitingText = waitingText;
  protected readonly documentTitle = documentTitle;
  protected readonly documentAccounts = documentAccounts;
  protected readonly documentEffect = documentEffect;
  protected readonly otherFund = otherFund;
  protected readonly changeText = changeText;
  protected readonly modules = FUND_MODULES;

  readonly fundId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Funds.Manage));
  protected readonly canAllowNegative = computed(() => this.permissions.has(FinancePermissions.Funds.AllowNegative));
  protected readonly canAssign = computed(() => this.permissions.has(FinancePermissions.Funds.AssignAccess));
  /** «تحويل بين الصناديق»: from this fund, or into it when it is a program's pocket or below zero. */
  protected readonly canMove = computed(() => mayMoveBetweenFunds((p) => this.permissions.has(p)));
  protected readonly transferring = signal(false);
  protected readonly feeds = computed(() => this.isPocket() || (this.d()?.balance ?? 0) < 0);
  protected readonly money = money;
  private readonly canReadDocuments = computed(() => this.permissions.has(FinancePermissions.Transactions.View));
  private readonly tabs = computed<readonly DrawerTab[]>(() => [
    ...(this.d()?.pockets ? [{ id: 'pockets', label: 'الجيوب' }] : []),
    ...(this.canReadDocuments() ? [{ id: 'docs', label: 'المستندات' }] : []),
    ...(this.isPocket() ? [] : [{ id: 'settings', label: 'الإعدادات' }]),
  ]);
  /** What the window's tabs offer: none for a single one, or before the fund is read. */
  protected readonly strip = computed(() => (this.d() && this.tabs().length > 1 ? this.tabs() : []));
  /** The one asked for; empty: the first there is. */
  protected readonly activeTab = signal('');
  /** Null: a pocket for a caller who may not see documents. Its figures are all there is. */
  protected readonly tab = computed<FundTab | null>(() => {
    const tabs = this.tabs();
    return ((tabs.find((t) => t.id === this.activeTab()) ?? tabs[0])?.id as FundTab | undefined) ?? null;
  });
  /** «حفظ» of the name and the notes is the window's main button while they show. */
  protected readonly saves = computed(() => this.tab() === 'settings' && this.canManage());
  protected readonly isPocket = computed(() => !!this.d()?.parentFundId);
  protected readonly busy = signal(false);
  protected readonly error = signal<{ readonly part: SettingsPart; readonly message: string } | null>(null);

  protected readonly detail = safeHttpResource<FundSummary>(() => {
    const id = this.fundId();
    return id ? `/api/finance/funds/${id}` : undefined;
  });
  protected readonly detailError = computed(() => {
    const error = this.detail.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  /** Its figures with its pockets' in them. */
  protected readonly d = computed(() => {
    const d = safeValue(this.detail);
    return d ? withPockets(d) : d;
  });
  /** The fund once read: a refused one asks for nothing more. */
  private readonly loadedId = computed(() => this.d()?.id ?? null);
  protected readonly title = computed(() => this.d()?.nameAr ?? (this.detail.error() ? NOT_IN_SCOPE : ''));
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const d = this.d();
    return d ? fundPills(d).map((p) => ({ label: p.label, tone: p.variant })) : [];
  });
  protected readonly meta = computed(() => {
    const d = this.d();
    return d ? this.kindText(d) : null;
  });

  protected kindText(d: FundSummary): string {
    return d.parentFundId ? 'جيب برنامج داخل صندوق الكفالات' : enumLabel('fundKind', d.kind);
  }

  // ─── «الجيوب»: one for each sponsorship program ───────────────────────────────────────────
  protected readonly pockets = safeHttpResource<readonly FundSummary[]>(() => (this.loadedId() && this.tab() === 'pockets' ? '/api/finance/funds?includeInactive=true' : undefined));
  protected readonly pocketRows = computed(() => pocketsOf(safeValue(this.pockets) ?? [], this.loadedId()));
  protected readonly pocketsError = computed(() => {
    const error = this.pockets.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  /** The pocket whose window is open over the fund. */
  protected readonly pocketId = signal<string | null>(null);
  protected onPocketChanged(): void {
    this.pockets.reload();
    this.onDocumentChanged();
  }

  private readonly program = inject(CLOSE_PROGRAM);
  /** «إغلاق البرنامج», of an open pocket. */
  protected readonly canCloseProgram = computed(() => this.isPocket() && !!this.d()?.isActive && this.permissions.has(BeneficiariesPermissions.Sponsorships.Manage));
  protected closeProgram(): void {
    const id = this.loadedId();
    if (id) this.program.open({ fundId: id }, () => this.onDocumentChanged());
  }

  constructor() {
    useTypedWork(() => this.dirty());
    effect(() => {
      this.fundId();
      untracked(() => {
        this.activeTab.set('');
        this.pocketId.set(null);
        this.stopSearchTimer();
        for (const filter of [this.searchText, this.search, this.from, this.to]) filter.set('');
        this.page.set(1);
        this.documentId.set(null);
        this.error.set(null);
        this.stopping.set(null);
        this.moving.set(null);
        this.newEmployee.set(null);
        this.formFor = null;
      });
    });
    effect(() => {
      const d = this.d();
      untracked(() => {
        if (!d || (d.id === this.formFor && !this.refillForm)) return;
        this.form.set({ nameAr: d.nameAr, notes: d.notes ?? '' });
        this.formFor = d.id;
        this.refillForm = false;
      });
    });
    effect(() => {
      const rows = safeValue(this.access);
      if (!rows || rows.length === 0) return;
      const known = untracked(this.grantors);
      const ids = [...new Set(rows.map((r) => r.grantedBy))].filter((id) => !known.has(id));
      if (ids.length === 0) return;
      firstValueFrom(this.lookups.employees({ ids }))
        .then((found) => {
          const next = new Map(this.grantors());
          for (const e of found) next.set(e.id, e);
          this.grantors.set(next);
        })
        .catch(() => undefined);
    });
    inject(DestroyRef).onDestroy(() => this.stopSearchTimer());
  }

  // ─── «المستندات» ─────────────────────────────────────────────────────────────────────────
  protected readonly searchText = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = PAGE_SIZE;
  protected readonly filtered = computed(() => !!(this.search() || this.from() || this.to()));
  /** The document whose window is open over the fund. */
  protected readonly documentId = signal<string | null>(null);

  protected readonly documents = safeHttpResource<readonly FundDocument[]>(() => {
    const id = this.loadedId();
    if (!id || this.tab() !== 'docs') return undefined;
    return {
      url: `/api/finance/funds/${id}/documents`,
      params: FundsApiService.documentParams({ search: this.search(), from: this.from(), to: this.to(), page: this.page(), size: PAGE_SIZE }),
    };
  });
  protected readonly documentRows = computed(() => safeValue(this.documents) ?? []);
  protected readonly documentsTotal = computed(() => totalCount(this.documents.headers(), this.documentRows().length));
  protected readonly documentsError = computed(() => {
    const error = this.documents.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  protected onSearch(value: string | null): void {
    this.searchText.set(value ?? '');
    this.stopSearchTimer();
    this.searchTimer = setTimeout(() => {
      this.search.set(this.searchText().trim());
      this.page.set(1);
    }, 300);
  }

  private stopSearchTimer(): void {
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = null;
  }

  protected setDate(target: { set(value: string): void }, value: string): void {
    target.set(value);
    this.page.set(1);
  }

  /** The line under the title: what the title does not say. A waiting document has no effect yet, so its amount is here. */
  protected documentNote(r: FundDocument): string {
    const title = documentTitle(r);
    const amount = documentEffect(r).tone === 'waiting' && r.amount > 0 ? `المبلغ ${money(r.amount)}` : null;
    return [r.pocketNameAr ? `جيب ${r.pocketNameAr}` : null, amount, r.categoryNameAr, r.notes?.trim(), r.source ? enumLabel('transactionSource', r.source) : null].filter((part) => part && part !== title).join(' · ');
  }

  /** Something was done in the document's window: the fund's figures and its documents may differ. */
  protected onDocumentChanged(): void {
    this.detail.reload();
    this.documents.reload();
    this.changed.emit();
  }

  // ─── «الإعدادات»: the name and the notes ─────────────────────────────────────────────────
  protected readonly form = signal({ nameAr: '', notes: '' });
  /** The form is filled when another fund opens and after its own save, never by another part's reload: it may hold edits. */
  private formFor: string | null = null;
  private refillForm = false;
  protected readonly dirty = computed(() => {
    const d = this.d();
    const f = this.form();
    return !!d && (f.nameAr.trim() !== d.nameAr || f.notes.trim() !== (d.notes ?? ''));
  });

  protected setField(key: 'nameAr' | 'notes', value: string): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  protected async save(): Promise<void> {
    const d = this.d();
    const f = this.form();
    if (!d) return;
    if (!f.nameAr.trim()) {
      this.error.set({ part: 'form', message: 'الاسم مطلوب.' });
      return;
    }
    await this.run('form', async () => {
      await firstValueFrom(this.api.update(d.id, { nameAr: f.nameAr.trim(), notes: f.notes.trim() || null }));
      this.refillForm = true;
      // What was saved is what the form is compared with from now on, not only once the fund is read again.
      if (this.loadedId() === d.id) this.detail.value.update((now) => now && { ...now, nameAr: f.nameAr.trim(), notes: f.notes.trim() || null });
      this.toast.show('حُفظ الصندوق.', 'success');
    });
  }

  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** Asks about a typed name or notes; on the fund's page the route's `leaveGuard` asks here. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.busy(), changed: this.dirty() });
  }

  protected async close(): Promise<void> {
    if (await this.mayLeave()) this.closed.emit();
  }

  // ─── «الإعدادات»: active or stopped ──────────────────────────────────────────────────────
  protected async start(): Promise<void> {
    const d = this.d();
    if (d) await this.setActive(d.id, true);
  }

  /** What the stop asks about first; null while it asks nothing. */
  protected readonly stopping = signal<{ readonly waiting: number; readonly loans: boolean } | null>(null);
  protected readonly moving = signal<ChangeFundAsk | null>(null);

  protected async askStop(): Promise<void> {
    const d = this.d();
    const stop = d ? fundStop(d) : null;
    if (!d || !stop || stop.kind === 'never' || stop.kind === 'blocked') return;
    if (stop.kind === 'ask') this.stopping.set(stop);
    else await this.setActive(d.id, false);
  }

  protected async confirmStop(): Promise<void> {
    const d = this.d();
    if (!d || !this.stopping()) return;
    await this.setActive(d.id, false, true);
    this.stopping.set(null);
  }

  /** «انقلها إلى صندوق آخر»: from the question, instead of stopping with them on it. */
  protected moveWaiting(): void {
    const d = this.d();
    const count = this.stopping()?.waiting ?? 0;
    if (!d || !count) return;
    this.stopping.set(null);
    this.moving.set({ what: { fromFundId: d.id }, count, leaving: d.id });
  }

  /** A document that began to wait after the window was read: the API says so, and the window reads the fund again and asks. */
  private async setActive(id: string, isActive: boolean, confirmed = false): Promise<void> {
    await this.run('status', async () => {
      try {
        await firstValueFrom(this.api.setActive(id, isActive, confirmed));
      } catch (error: unknown) {
        if (problemCode(error) !== 'Finance.FundHasWaiting') throw error;
        const waiting = Number((error as { error?: { waiting?: unknown } }).error?.waiting) || 1;
        this.stopping.set({ waiting, loans: this.d()?.kind === 'Loan' });
        return;
      }
      this.toast.show(isActive ? 'شُغّل الصندوق.' : 'أُوقف الصندوق.', 'success');
    });
  }

  // ─── «الإعدادات»: the module it serves, «يسمح بالسالب», and its changes ───────────────────
  /** What the select shows: the fund's own, or the pick on its way to the API. A refused pick goes back. */
  private readonly picked = signal<{ readonly module: FundModule | null } | null>(null);
  protected readonly module = computed(() => (this.picked() ?? { module: this.d()?.servesModule ?? null }).module ?? '');

  protected async setModule(value: string | null): Promise<void> {
    const d = this.d();
    const module = (value || null) as FundModule | null;
    if (!d || module === (d.servesModule ?? null)) return;
    this.picked.set({ module });
    await this.run('module', async () => {
      await firstValueFrom(this.api.setModule(d.id, module));
      if (this.loadedId() === d.id) this.detail.value.update((now) => now && { ...now, servesModule: module });
      this.toast.show('حُفظت الوحدة التي يخدمها الصندوق.', 'success');
    });
    this.picked.set(null);
  }

  protected async setAllowNegative(allowNegative: boolean): Promise<void> {
    const d = this.d();
    if (!d) return;
    await this.run('negative', async () => {
      await firstValueFrom(this.api.setAllowNegative(d.id, allowNegative));
      this.toast.show('حُفظ الإعداد.', 'success');
    });
  }

  protected readonly changes = safeHttpResource<readonly FundChange[]>(() => {
    const id = this.loadedId();
    return id && this.tab() === 'settings' ? `/api/finance/funds/${id}/changes` : undefined;
  });
  protected readonly changeRows = computed(() => safeValue(this.changes) ?? []);
  protected readonly changesError = computed(() => {
    const error = this.changes.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  // ─── «الإعدادات»: who may use the fund ───────────────────────────────────────────────────
  protected readonly access = safeHttpResource<readonly FundAccessItem[]>(() => {
    const id = this.loadedId();
    return id && this.canAssign() && this.tab() === 'settings' ? `/api/finance/funds/${id}/access` : undefined;
  });
  protected readonly accessError = computed(() => {
    const error = this.access.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  /** `grantedBy` ids → names, through the same employee lookup (`?ids=` resolves inactive employees too). */
  private readonly grantors = signal<ReadonlyMap<string, FinanceEmployeeLookupItem>>(new Map());
  protected readonly newEmployee = signal<FinanceEmployeeLookupItem | null>(null);
  protected readonly accessRows = computed(() => safeValue(this.access) ?? []);
  protected readonly accessIds = computed(() => this.accessRows().map((a) => a.employeeId));
  /** Every change sends the whole list, so none is made until the list the last one left has been read. */
  protected readonly accessHeld = computed(() => this.busy() || this.access.isLoading());

  protected readonly accessColumns = ACCESS_COLUMNS;
  protected readonly accessId = (a: FundAccessItem): string => a.employeeId;
  protected readonly accessText = (a: FundAccessItem, key: string): string => {
    switch (key) {
      case 'number':
        return a.employeeNumber;
      case 'by':
        return this.grantorName(a.grantedBy);
      case 'at':
        return formatInstantCairo(a.grantedAtUtc);
      default:
        return '';
    }
  };

  private grantorName(id: string): string {
    return this.grantors().get(id)?.fullNameAr ?? '—';
  }

  protected async addAccess(): Promise<void> {
    const d = this.d();
    const employee = this.newEmployee();
    if (!d || !employee) {
      this.error.set({ part: 'access', message: 'اختر الموظف.' });
      return;
    }
    await this.putAccess(d.id, [...this.accessIds(), employee.id], `أُضيف ${employee.fullNameAr} إلى المصرّح لهم.`);
    this.newEmployee.set(null);
  }

  protected async removeAccess(item: FundAccessItem): Promise<void> {
    const d = this.d();
    if (!d) return;
    await this.putAccess(
      d.id,
      this.accessIds().filter((id) => id !== item.employeeId),
      `أُزيل ${item.fullNameAr} من المصرّح لهم.`,
    );
  }

  private async putAccess(fundId: string, employeeIds: readonly string[], message: string): Promise<void> {
    if (this.accessHeld()) return;
    await this.run('access', async () => {
      await firstValueFrom(this.api.setAccess(fundId, [...new Set(employeeIds)]));
      this.toast.show(message, 'success');
      if (this.loadedId() !== fundId) return;
      // Setting the rows also drops a read asked for before the save, which would bring the old list back.
      this.access.value.update((rows) => rows?.filter((r) => employeeIds.includes(r.employeeId)));
      this.access.reload();
    });
  }

  private async run(part: SettingsPart, action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.detail.reload();
      this.changes.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set({ part, message: financeErrorMessage(error, this.errorDisplay) });
    } finally {
      this.busy.set(false);
    }
  }
}
