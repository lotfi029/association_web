import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import type { SeasonCloseBlocker, SeasonCloseCheck, SeasonDetail, SeasonSponsorItem, SeasonSponsorRole } from '@data/kitchen/models/season.model';
import { SeasonsApiService } from '@data/kitchen/seasons-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { safeHttpResource } from '@util/safe-resource';

const TABS: readonly DrawerTab[] = [
  { id: 'info', label: 'الموسم' },
  { id: 'sponsors', label: 'الرعاة' },
  { id: 'check', label: 'فحص الإغلاق' },
];

/** Where each close blocker is resolved: the route (a document's drawer by `?open=` when it names one) and the permission to reach it. */
const BLOCKER_ROUTE: Record<string, { readonly path: string; readonly permission: string; readonly openDoc: boolean }> = {
  OpenProductionOrder: { path: '/kitchen/production', permission: KitchenPermissions.Production.View, openDoc: true },
  ApprovedPlan: { path: '/kitchen/plans', permission: KitchenPermissions.Plans.View, openDoc: true },
  OpenMaterialRequest: { path: '/kitchen/requests', permission: KitchenPermissions.MaterialRequests.View, openDoc: true },
  PendingDelivery: { path: '/kitchen/deliveries', permission: KitchenPermissions.Deliveries.View, openDoc: true },
  DraftWriteOff: { path: '/kitchen/write-offs', permission: KitchenPermissions.MaterialWriteOffs.View, openDoc: true },
  DraftMaterialReturn: { path: '/kitchen/returns', permission: KitchenPermissions.MaterialReturns.View, openDoc: true },
  DraftMealDistribution: { path: '/kitchen/distributions', permission: KitchenPermissions.MealDistributions.View, openDoc: true },
  OpenPurchaseOrder: { path: '/kitchen/purchase-orders', permission: KitchenPermissions.Store.View, openDoc: true },
  // INV2-S8: a kitchen return waiting at the store is a Draft `KitchenReturn` stock entry (the list's `?open=` opens it).
  PendingReturnReceipt: { path: '/inventory/stock-entries', permission: InventoryPermissions.StockEntries.View, openDoc: true },
  KitchenStock: { path: '/kitchen/returns', permission: KitchenPermissions.MaterialReturns.View, openDoc: false },
  KitchenStoreStock: { path: '/inventory/stock-entries', permission: InventoryPermissions.StockEntries.View, openDoc: false },
  MealBatchRemaining: { path: '/kitchen/meal-batches', permission: KitchenPermissions.Stock.View, openDoc: true },
};

/**
 * W6 (SE-W W1/W2, prototype v3.5 `seaDrawer`) — one season. «الموسم»: flow مخطط ← نشط ← مغلق, the period, the kitchen
 * (with «المطبخ غير نشط»), a Planned season's edit and «تفعيل الموسم»; closed: when, by whom, notes. «الرعاة»: declared
 * supporters (supplier lookup, role, contribution text, optional pledge), enable/disable (never delete, BR-007).
 * «فحص الإغلاق»: `close-check` blockers, each with its way out (FIX-4: an Approved plan → the plan's «إغلاق الخطة»),
 * then «إغلاق الموسم وتجميد التقرير» with optional notes. «تقرير الموسم للرعاة» opens R2.
 */
@Component({
  selector: 'app-season-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, AmsStatusFlow, AmsSupplierLookupPicker],
  templateUrl: './season-drawer.html',
  styleUrl: './season-drawer.scss',
})
export class SeasonDrawer {
  private readonly api = inject(SeasonsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly tabs = TABS;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly docStatusPill = docStatusPill;
  protected readonly roleOptions = enumOptions('seasonSponsorRole');

  readonly seasonId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly activeTabId = signal('info');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly detail = safeHttpResource<SeasonDetail>(() => {
    const id = this.seasonId();
    return id ? `/api/kitchen/seasons/${id}` : undefined;
  });
  protected readonly sponsors = safeHttpResource<readonly SeasonSponsorItem[]>(() => {
    const id = this.seasonId();
    return id && this.activeTabId() === 'sponsors' ? `/api/kitchen/seasons/${id}/sponsors` : undefined;
  });
  protected readonly check = safeHttpResource<SeasonCloseCheck>(() => {
    const id = this.seasonId();
    return id && this.activeTabId() === 'check' && this.detail.value()?.status !== 'Closed' ? `/api/kitchen/seasons/${id}/close-check` : undefined;
  });

  protected readonly canManage = computed(() => this.permissions.has(KitchenPermissions.Seasons.Manage));
  protected readonly canReport = computed(() => this.permissions.has(KitchenPermissions.Reports.View));

  constructor() {
    effect(() => {
      this.seasonId();
      this.activeTabId.set('info');
      this.error.set(null);
      this.editing.set(false);
    });
  }

  // ─── info: edit + activate (Planned) ──────────────────────────────────────────────────────
  protected readonly editing = signal(false);
  protected readonly form = signal({ nameAr: '', startDate: '', endDate: '' });

  protected startEdit(): void {
    const d = this.detail.value();
    if (!d) return;
    this.form.set({ nameAr: d.nameAr, startDate: d.startDate, endDate: d.endDate });
    this.editing.set(true);
  }

  protected setField(key: 'nameAr' | 'startDate' | 'endDate', value: string): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  protected async save(): Promise<void> {
    const d = this.detail.value();
    const f = this.form();
    if (!d) return;
    if (!f.nameAr.trim() || !f.startDate || !f.endDate || f.endDate < f.startDate) {
      this.error.set('الاسم مطلوب، وتاريخ النهاية في تاريخ البداية أو بعده.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.update(d.id, { nameAr: f.nameAr.trim(), startDate: f.startDate, endDate: f.endDate }));
      this.toast.show('حُفظ الموسم.', 'success');
      this.editing.set(false);
    });
  }

  protected async activate(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.activate(d.id));
      this.toast.show(`فُعّل الموسم «${d.nameAr}» — المطبخ ومخزنه يعملان.`, 'success');
    });
  }

  // ─── sponsors ─────────────────────────────────────────────────────────────────────────────
  protected readonly newSponsorId = signal<string | null>(null);
  protected readonly newRole = signal<SeasonSponsorRole>('Main');
  protected readonly newContribution = signal('');
  protected readonly newPledge = signal<number | null>(null);
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected readonly newSponsorLabel = computed(() => {
    const id = this.newSponsorId();
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? null) : null;
  });

  protected async addSponsor(): Promise<void> {
    const d = this.detail.value();
    const supplierId = this.newSponsorId();
    if (!d || !supplierId) {
      this.error.set('اختر الراعي.');
      return;
    }
    const pledge = this.newPledge();
    if (pledge !== null && !isMoney(pledge)) {
      this.error.set('التعهد مبلغ موجب بخانتين عشريتين على الأكثر.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(
        this.api.addSponsor(d.id, { supplierId, role: this.newRole(), contributionAr: this.newContribution().trim() || null, pledgedAmount: pledge, notes: null }),
      );
      this.toast.show('أُضيف الراعي للموسم.', 'success');
      this.newSponsorId.set(null);
      this.newContribution.set('');
      this.newPledge.set(null);
      this.sponsors.reload();
    });
  }

  protected async toggleSponsor(sponsor: SeasonSponsorItem): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.api.setSponsorActive(sponsor.id, !sponsor.isActive));
      this.sponsors.reload();
    });
  }

  // ─── close check + close ──────────────────────────────────────────────────────────────────
  protected readonly closeNotes = signal('');

  protected blockerText(b: SeasonCloseBlocker): string {
    const what = b.number ?? '';
    const product = b.productNameAr ? ` ${b.productNameAr}` : '';
    const qty = b.quantity !== null ? ` — ${number(b.quantity)}` : '';
    return `${what}${product}${qty}`.trim() || '—';
  }

  protected canResolve(b: SeasonCloseBlocker): boolean {
    const route = BLOCKER_ROUTE[b.kind];
    return !!route && this.permissions.has(route.permission);
  }

  protected resolve(b: SeasonCloseBlocker): void {
    const route = BLOCKER_ROUTE[b.kind];
    if (!route) return;
    void this.router.navigate([route.path], route.openDoc && b.documentId ? { queryParams: { open: b.documentId } } : {});
  }

  protected actionLabel(b: SeasonCloseBlocker): string {
    return b.kind === 'ApprovedPlan' ? 'إغلاق الخطة' : enumLabel('seasonCloseAction', b.action);
  }

  protected async closeSeason(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.close(d.id, this.closeNotes().trim() || null));
      this.toast.show(`أُغلق الموسم «${d.nameAr}» وجُمِّد تقريره — المطبخ غير نشط حتى يُفعَّل موسم جديد.`, 'success');
      this.activeTabId.set('info');
    });
  }

  protected openReport(): void {
    const id = this.seasonId();
    if (id) void this.router.navigate(['/kitchen/seasons', id, 'report']);
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.detail.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
      this.check.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
