import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { recordPageLink } from '@core/nav/record-pages';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import { FundsApiService } from '@data/finance/funds-api.service';
import type { FinanceEmployeeLookupItem } from '@data/finance/models/finance-lookup.model';
import type { FundAccessItem, FundSummary } from '@data/finance/models/fund.model';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { FinanceEmployeePicker } from '../shared/finance-employee-picker';
import { NOT_IN_SCOPE, activePill, financeErrorMessage, safeValue } from '../shared/finance-errors';
import { safeHttpResource } from '@util/safe-resource';

/**
 * W8 (prototype v3.5 `ffund` drawer) — one fund. «الصندوق»: code, kind, balances, notes, status; edit (`Funds.Manage`: name
 * and notes) and «تعطيل الصندوق» / «تفعيل الصندوق» (never for a system fund).
 * «صلاحية الوصول» (`Funds.AssignAccess` only): `GET /funds/{id}/access`, and every add / remove is one
 * `PUT /funds/{id}/access` with the whole new list (it replaces the list, D-FIN-19). A 404 reads «غير موجود أو خارج صناديقك».
 */
@Component({
  selector: 'app-fund-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, FinanceEmployeePicker],
  templateUrl: './fund-drawer.html',
  styleUrl: '../shared/finance.scss',
})
export class FundDrawer {
  private readonly api = inject(FundsApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  /** SFW «فتح كصفحة»: the record's page, for a caller who may open it - the same list tab guard as its route (R2, SFW-FIX-4). */
  protected readonly pageLink = computed(() => recordPageLink('fund', this.fundId(), (p) => this.permissions.has(p)));
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly activePill = activePill;
  protected readonly formatInstantCairo = formatInstantCairo;

  readonly fundId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Funds.Manage));
  protected readonly canAssign = computed(() => this.permissions.has(FinancePermissions.Funds.AssignAccess));
  protected readonly tabs = computed<readonly DrawerTab[]>(() =>
    this.canAssign()
      ? [
          { id: 'info', label: 'الصندوق' },
          { id: 'access', label: 'صلاحية الوصول' },
        ]
      : [{ id: 'info', label: 'الصندوق' }],
  );
  protected readonly activeTabId = signal('info');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly detail = safeHttpResource<FundSummary>(() => {
    const id = this.fundId();
    return id ? `/api/finance/funds/${id}` : undefined;
  });
  protected readonly detailError = computed(() => {
    const error = this.detail.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly title = computed(() => safeValue(this.detail)?.nameAr ?? (this.detail.error() ? NOT_IN_SCOPE : ''));

  protected readonly access = safeHttpResource<readonly FundAccessItem[]>(() => {
    const id = this.fundId();
    return id && this.canAssign() && this.activeTabId() === 'access' ? `/api/finance/funds/${id}/access` : undefined;
  });
  /** `grantedBy` ids → names, through the same employee lookup (`?ids=` resolves inactive employees too). */
  private readonly grantors = signal<ReadonlyMap<string, FinanceEmployeeLookupItem>>(new Map());

  constructor() {
    effect(() => {
      this.fundId();
      untracked(() => {
        this.activeTabId.set('info');
        this.error.set(null);
        this.editing.set(false);
        this.newEmployee.set(null);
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
  }

  protected grantorName(id: string): string {
    return this.grantors().get(id)?.fullNameAr ?? '—';
  }

  // ─── info: edit + status ──────────────────────────────────────────────────────────────────
  protected readonly editing = signal(false);
  protected readonly form = signal({ nameAr: '', notes: '' });

  protected startEdit(): void {
    const d = safeValue(this.detail);
    if (!d) return;
    this.form.set({ nameAr: d.nameAr, notes: d.notes ?? '' });
    this.error.set(null);
    this.editing.set(true);
  }

  protected setField(key: 'nameAr' | 'notes', value: string): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  protected async save(): Promise<void> {
    const d = safeValue(this.detail);
    const f = this.form();
    if (!d) return;
    if (!f.nameAr.trim()) {
      this.error.set('الاسم مطلوب.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.update(d.id, { nameAr: f.nameAr.trim(), notes: f.notes.trim() || null }));
      this.toast.show('حُفظ الصندوق.', 'success');
      this.editing.set(false);
    });
  }

  protected async toggleActive(): Promise<void> {
    const d = safeValue(this.detail);
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.setActive(d.id, !d.isActive));
      this.toast.show(d.isActive ? 'عُطّل الصندوق.' : 'فُعّل الصندوق.', 'success');
    });
  }

  // ─── access ───────────────────────────────────────────────────────────────────────────────
  protected readonly newEmployee = signal<FinanceEmployeeLookupItem | null>(null);
  protected readonly accessRows = computed(() => safeValue(this.access) ?? []);
  protected readonly accessIds = computed(() => this.accessRows().map((a) => a.employeeId));

  protected async addAccess(): Promise<void> {
    const d = safeValue(this.detail);
    const employee = this.newEmployee();
    if (!d || !employee) {
      this.error.set('اختر الموظف.');
      return;
    }
    await this.putAccess(d.id, [...this.accessIds(), employee.id], `أُضيف ${employee.fullNameAr} إلى المصرّح لهم.`);
    this.newEmployee.set(null);
  }

  protected async removeAccess(item: FundAccessItem): Promise<void> {
    const d = safeValue(this.detail);
    if (!d) return;
    await this.putAccess(
      d.id,
      this.accessIds().filter((id) => id !== item.employeeId),
      `أُزيل ${item.fullNameAr} من المصرّح لهم.`,
    );
  }

  private async putAccess(fundId: string, employeeIds: readonly string[], message: string): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.api.setAccess(fundId, [...new Set(employeeIds)]));
      this.toast.show(message, 'success');
      this.access.reload();
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.detail.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
