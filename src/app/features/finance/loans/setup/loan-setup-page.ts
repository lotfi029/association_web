import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { LoanSetupApiService } from '@data/finance/loan-setup-api.service';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import type { LoanProductItem, LoanSettings } from '@data/finance/models/loan-setup.model';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsTabs, TabItem } from '@ui/tabs/tabs';
import { safeValue } from '../../shared/finance-errors';
import { loanErrorMessage } from '../shared/loan-errors';
import { percent } from '../shared/loan-view';
import { LoanProductDrawer, ProductDrawerMode } from './loan-product-drawer';
import { safeHttpResource } from '@util/safe-resource';

const SECTIONS: readonly TabItem[] = [
  { id: 'types', label: 'أنواع التمويل' },
  { id: 'centers', label: 'المراكز والقرى' },
  { id: 'projects', label: 'المشروعات' },
  { id: 'settings', label: 'الإعدادات' },
];

/**
 * R2W2 (G1-B tab «أنواع التمويل والإعدادات», prototype `lnset`): the loan setup. Reads `Finance.Loans.View`; every write
 * `Finance.Loans.Setup` (the buttons are hidden without it — never a 403).
 * - «أنواع التمويل»: `GET /loans/products?includeInactive=true` with borrowers / collected / remaining, «🔒 مستخدم» when
 *   locked; new / edit / «نسخ كنوع جديد» in `LoanProductDrawer`; active toggle.
 * - «المراكز والقرى»: centers → their villages (two levels); add / rename / active toggle.
 * - «المشروعات»: the projects list, same actions.
 * - «الإعدادات»: `GET/PUT /loans/settings` (days to execution, grace days) with the prototype's hints.
 */
@Component({
  selector: 'app-loan-setup-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsTabs, LoanProductDrawer],
  templateUrl: './loan-setup-page.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss'],
})
export class LoanSetupPage {
  private readonly api = inject(LoanSetupApiService);
  private readonly store = inject(LoanSetupStore);
  /** C-4: a funding-type save changes the «ابدأ هنا» balance rule's smallest amount and the type count. */
  private readonly readiness = inject(LoanReadinessStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly sections = SECTIONS;
  protected readonly section = signal('types');
  protected readonly canSetup = computed(() => this.permissions.has(FinancePermissions.Loans.Setup));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  // ─── funding types ───────────────────────────────────────────────────────────────────────
  protected readonly products = safeHttpResource<readonly LoanProductItem[]>(() => ({ url: '/api/finance/loans/products', params: { includeInactive: true } }));
  protected readonly productRows = computed(() => safeValue(this.products) ?? []);
  protected readonly drawerMode = signal<ProductDrawerMode | null>(null);

  protected onProductSaved(): void {
    this.drawerMode.set(null);
    this.products.reload();
    this.readiness.refresh();
  }

  protected async toggleProduct(p: LoanProductItem): Promise<void> {
    await this.run(() => firstValueFrom(this.api.setProductActive(p.id, !p.isActive)), p.isActive ? 'أوقف النوع' : 'فُعّل النوع', () => {
      this.products.reload();
      this.readiness.refresh();
    });
  }

  // ─── centers and villages ──────────────────────────────────────────────────────────────────
  protected readonly centers = this.store.centers;
  protected readonly villagesOf = (centerId: string) => this.store.villagesOf(centerId);
  protected readonly newCenter = signal('');
  protected readonly newVillage = signal<Record<string, string>>({});
  protected readonly editing = signal<{ kind: 'center' | 'village' | 'project'; id: string; centerId?: string; name: string } | null>(null);

  protected async addCenter(): Promise<void> {
    const name = this.newCenter().trim();
    if (!name) return;
    await this.run(() => firstValueFrom(this.api.createCenter(name)), 'أُضيف المركز', () => {
      this.newCenter.set('');
      void this.store.reload();
    });
  }

  protected villageDraft(centerId: string): string {
    return this.newVillage()[centerId] ?? '';
  }
  protected setVillageDraft(centerId: string, value: string | null): void {
    this.newVillage.update((m) => ({ ...m, [centerId]: value ?? '' }));
  }
  protected async addVillage(centerId: string): Promise<void> {
    const name = this.villageDraft(centerId).trim();
    if (!name) return;
    await this.run(() => firstValueFrom(this.api.createVillage(centerId, name)), 'أُضيفت القرية', () => {
      this.setVillageDraft(centerId, '');
      void this.store.reload();
    });
  }

  protected async saveRename(): Promise<void> {
    const e = this.editing();
    if (!e || !e.name.trim()) return;
    const name = e.name.trim();
    const call =
      e.kind === 'center'
        ? this.api.updateCenter(e.id, name)
        : e.kind === 'village'
          ? this.api.updateVillage(e.id, e.centerId!, name)
          : this.api.updateProject(e.id, name);
    await this.run(() => firstValueFrom(call), 'حُفظ الاسم', () => {
      this.editing.set(null);
      void this.store.reload();
    });
  }

  protected setEditingName(value: string | null): void {
    this.editing.update((e) => (e ? { ...e, name: value ?? '' } : e));
  }

  protected async toggle(kind: 'center' | 'village' | 'project', id: string, isActive: boolean): Promise<void> {
    const call = kind === 'center' ? this.api.setCenterActive(id, !isActive) : kind === 'village' ? this.api.setVillageActive(id, !isActive) : this.api.setProjectActive(id, !isActive);
    await this.run(() => firstValueFrom(call), isActive ? 'أُوقف' : 'فُعّل', () => void this.store.reload());
  }

  // ─── projects ──────────────────────────────────────────────────────────────────────────────
  protected readonly projects = this.store.projects;
  protected readonly newProject = signal('');
  protected async addProject(): Promise<void> {
    const name = this.newProject().trim();
    if (!name) return;
    await this.run(() => firstValueFrom(this.api.createProject(name)), 'أُضيف المشروع', () => {
      this.newProject.set('');
      void this.store.reload();
    });
  }

  // ─── settings ──────────────────────────────────────────────────────────────────────────────
  protected readonly settings = safeHttpResource<LoanSettings>(() => '/api/finance/loans/settings');
  protected readonly daysToExecution = signal<number | null>(null);
  protected readonly lateGraceDays = signal<number | null>(null);
  protected readonly settingsValid = computed(() => {
    const d = this.daysToExecution();
    const g = this.lateGraceDays();
    return d !== null && g !== null && Number.isInteger(d) && Number.isInteger(g) && d >= 0 && g >= 0;
  });
  protected async saveSettings(): Promise<void> {
    if (!this.settingsValid()) return;
    await this.run(
      () => firstValueFrom(this.api.updateSettings({ daysToExecution: Number(this.daysToExecution()), lateGraceDays: Number(this.lateGraceDays()) })),
      'حُفظت الإعدادات',
      () => this.settings.reload(),
    );
  }

  protected readonly centerOptions = computed<readonly FieldOption[]>(() => this.centers().map((c) => ({ value: c.id, label: c.nameAr })));

  constructor() {
    void this.store.ensureLoaded();
    effect(() => {
      const s = safeValue(this.settings);
      if (!s) return;
      untracked(() => {
        this.daysToExecution.set(s.daysToExecution);
        this.lateGraceDays.set(s.lateGraceDays);
      });
    });
  }

  private async run(action: () => Promise<unknown>, success: string, after: () => void): Promise<void> {
    if (!this.canSetup()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.toast.show(success, 'success');
      after();
    } catch (error: unknown) {
      this.error.set(loanErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
