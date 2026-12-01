import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import type {
  SeasonCloseBlocker,
  SeasonCloseCheck,
  SeasonDetail,
  SeasonSponsorItem,
  SeasonSponsorRole,
  SeasonSummary,
} from '@data/kitchen/models/season.model';
import { SeasonsApiService } from '@data/kitchen/seasons-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsTabs, type TabItem } from '@ui/tabs/tabs';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { safeHttpResource } from '@util/safe-resource';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';

const TABS: readonly TabItem[] = [
  { id: 'info', label: 'الموسم' },
  { id: 'sponsors', label: 'الرعاة' },
  { id: 'check', label: 'فحص الإغلاق' },
];

/** KW7: where each close blocker is resolved (`SeasonCloseCheckBuilder.cs` kinds): the page, its tab, and whether the
 * blocker's document opens there (a detail page by id, or a list's drawer by `?open=`). Shown as a button only when the
 * caller can open that tab (`canOpen`). */
interface BlockerRoute {
  readonly path: string;
  readonly tab: string | null;
  /** `page`: `<path>/<documentId>`; `drawer`: `?open=<documentId>`; `none`: the list itself. */
  readonly open: 'page' | 'drawer' | 'none';
  /** The page whose tab guards the link (a detail page's owner). */
  readonly guardPath?: string;
}

const BLOCKER_ROUTE: Readonly<Record<string, BlockerRoute>> = {
  OpenProductionLine: { path: '/kitchen/production', tab: 'lines', open: 'page' },
  PendingExtra: { path: '/kitchen/production', tab: 'extras', open: 'drawer' },
  OpenMaterialRequest: { path: '/kitchen/supply', tab: 'material-requests', open: 'drawer' },
  DraftWriteOff: { path: '/kitchen/supply', tab: 'write-offs', open: 'drawer' },
  DraftKitchenReturn: { path: '/kitchen/supply', tab: 'returns', open: 'drawer' },
  OpenMealDistribution: { path: '/kitchen/meal-distributions', tab: 'distributions', open: 'page', guardPath: '/kitchen/meals' },
  OpenPurchaseOrder: { path: '/kitchen/supply', tab: 'purchase-orders', open: 'drawer' },
  OpenStoreDocument: { path: '/inventory/documents', tab: null, open: 'page' },
  KitchenStoreStock: { path: '/kitchen/supply', tab: 'returns', open: 'none' },
  MealBatchRemaining: { path: '/kitchen/meals', tab: 'batches', open: 'drawer' },
};

/**
 * W6 / KW7 (BRD SE-4…SE-6, prototype `seaDrawer`) — one season. «الموسم»: flow مخطط ← نشط ← مغلق (or ملغى), the period, the
 * kitchen, the description, a Planned season's edit and «تفعيل الموسم», «إلغاء الموسم» (only one with no confirmed run - the
 * API refuses otherwise) and Admin's «حذف الموسم». «الرعاة»: declared supporters, enable/disable, delete (`Masters.Delete`).
 * «فحص الإغلاق»: the KV2 blockers, each with its way out on the new pages; the close optionally carries the store's stock over
 * to another Planned season of the same kitchen (then the store balance is not a blocker and the kitchen stays active).
 * «تقرير الموسم» opens `/kitchen/seasons/:id/report`.
 */
@Component({
  selector: 'app-season-drawer',
  imports: [AmsButton, AmsDialog, AmsTabs, AmsField, AmsPill, AmsReasonDialog, AmsStatusFlow, AmsSupplierLookupPicker, KitchenDeleteDialog],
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
  /** The kitchen's other Planned seasons - the carry-over targets. */
  private readonly kitchenSeasons = safeHttpResource<readonly SeasonSummary[]>(() => {
    const d = this.detail.hasValue() ? this.detail.value() : undefined;
    return d && d.status === 'Active' && this.activeTabId() === 'check' ? `/api/kitchen/seasons?kitchenId=${d.kitchenId}&status=Planned` : undefined;
  });
  protected readonly carryOverId = signal('');
  protected readonly check = safeHttpResource<SeasonCloseCheck>(() => {
    const id = this.seasonId();
    const d = this.detail.hasValue() ? this.detail.value() : undefined;
    if (!id || this.activeTabId() !== 'check' || !d || (d.status !== 'Active' && d.status !== 'Planned')) return undefined;
    const params: Record<string, string> = this.carryOverId() ? { carryOver: 'true' } : {};
    return { url: `/api/kitchen/seasons/${id}/close-check`, params };
  });

  protected readonly canManage = computed(() => this.permissions.has(KitchenPermissions.Seasons.Manage));
  protected readonly canReport = computed(() => this.permissions.has(KitchenPermissions.Reports.View));
  protected readonly canDeleteSeason = computed(() => KitchenDeleteDialog.allowed(this.permissions, 'season'));
  protected readonly canDeleteSponsor = computed(() => KitchenDeleteDialog.allowed(this.permissions, 'sponsor'));

  protected readonly flowSteps = computed(() =>
    this.detail.value()?.status === 'Cancelled' ? ['Planned', 'Cancelled'] : ['Planned', 'Active', 'Closed'],
  );
  protected readonly carryOverOptions = computed<readonly FieldOption[]>(() => {
    const id = this.seasonId();
    const rows = this.kitchenSeasons.hasValue() ? this.kitchenSeasons.value() : [];
    return [
      { value: '', label: 'بدون ترحيل — يُغلق المطبخ ومخزنه' },
      ...rows.filter((s) => s.id !== id && s.status === 'Planned').map((s) => ({ value: s.id, label: `${s.nameAr} (${s.code})` })),
    ];
  });

  constructor() {
    effect(() => {
      this.seasonId();
      this.activeTabId.set('info');
      this.error.set(null);
      this.editing.set(false);
      this.carryOverId.set('');
    });
  }

  protected statusPill(status: string | null | undefined) {
    return kitchenPill('kitchenSeasonStatus', status);
  }

  // ─── info: edit + activate (Planned), cancel, delete ─────────────────────────────────────
  protected readonly editing = signal(false);
  protected readonly form = signal({ nameAr: '', startDate: '', endDate: '', description: '' });

  protected startEdit(): void {
    const d = this.detail.value();
    if (!d) return;
    this.form.set({ nameAr: d.nameAr, startDate: d.startDate, endDate: d.endDate, description: d.description ?? '' });
    this.editing.set(true);
  }

  protected setField(key: 'nameAr' | 'startDate' | 'endDate' | 'description', value: string): void {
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
      await firstValueFrom(
        this.api.update(d.id, { nameAr: f.nameAr.trim(), startDate: f.startDate, endDate: f.endDate, description: f.description.trim() || null }),
      );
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

  protected readonly cancelOpen = signal(false);

  protected async cancelSeason(reason: string): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.cancel(d.id, reason.trim()));
      this.toast.show(`أُلغي الموسم «${d.nameAr}» وأُلغيت خططه وبنوده المفتوحة.`, 'success');
    });
  }

  private readonly seasonDelete = viewChild<KitchenDeleteDialog>('seasonDelete');
  protected deleteSeason(): void {
    void this.seasonDelete()?.start();
  }
  protected onSeasonDeleted(): void {
    this.changed.emit();
    this.closed.emit();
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

  protected readonly deletingSponsor = signal<SeasonSponsorItem | null>(null);
  private readonly sponsorDelete = viewChild<KitchenDeleteDialog>('sponsorDelete');
  protected deleteSponsor(sponsor: SeasonSponsorItem): void {
    this.deletingSponsor.set(sponsor);
    // The dialog reads its id input on start - let the binding settle first.
    setTimeout(() => void this.sponsorDelete()?.start());
  }

  // ─── close check + close ──────────────────────────────────────────────────────────────────
  protected readonly closeNotes = signal('');

  protected blockerText(b: SeasonCloseBlocker): string {
    const what = b.number ?? '';
    const product = b.productNameAr ? ` ${b.productNameAr}` : '';
    const qty = b.quantity !== null ? ` — ${number(b.quantity)}` : '';
    return `${what}${product}${qty}`.trim() || '—';
  }

  protected blockerStatus(b: SeasonCloseBlocker): string {
    if (!b.status) return '—';
    switch (b.kind) {
      case 'OpenProductionLine':
        return enumLabel('kitchenLineStatus', b.status);
      case 'OpenMaterialRequest':
        return enumLabel('kitchenMaterialRequestStatus', b.status);
      case 'OpenMealDistribution':
        return enumLabel('mealDistributionStatus', b.status);
      case 'PendingExtra':
        return enumLabel('extraStatus', b.status);
      case 'DraftWriteOff':
      case 'DraftKitchenReturn':
        return enumLabel('kitchenDocumentStatus', b.status);
      case 'OpenStoreDocument':
        return 'مفتوح';
      default:
        return docStatusPill(b.status).label;
    }
  }

  protected canResolve(b: SeasonCloseBlocker): boolean {
    const route = BLOCKER_ROUTE[b.kind];
    if (!route) return false;
    if (route.open === 'page' && !b.documentId) return false;
    return canOpen(route.guardPath ?? route.path, (p) => this.permissions.has(p), route.tab);
  }

  protected resolve(b: SeasonCloseBlocker): void {
    const route = BLOCKER_ROUTE[b.kind];
    if (!route) return;
    const tab = route.tab ? { tab: route.tab } : {};
    if (route.open === 'page' && b.documentId) {
      void this.router.navigate([route.path, b.documentId]);
    } else if (route.open === 'drawer' && b.documentId) {
      void this.router.navigate([route.path], { queryParams: { ...tab, open: b.documentId } });
    } else {
      void this.router.navigate([route.path], { queryParams: tab });
    }
  }

  protected actionLabel(b: SeasonCloseBlocker): string {
    return enumLabel('seasonCloseAction', b.action);
  }

  protected async closeSeason(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    const carryOver = this.carryOverId() || null;
    await this.run(async () => {
      await firstValueFrom(this.api.close(d.id, this.closeNotes().trim() || null, carryOver));
      this.toast.show(
        carryOver
          ? `أُغلق الموسم «${d.nameAr}» ورُحِّل رصيد المخزن — المطبخ ومخزنه ما زالا نشطين.`
          : `أُغلق الموسم «${d.nameAr}» وجُمِّد تقريره — المطبخ غير نشط حتى يُفعَّل موسم جديد.`,
        'success',
      );
      this.activeTabId.set('info');
    });
  }

  protected carryOverName(id: string | null): string {
    if (!id) return '—';
    const rows = this.kitchenSeasons.hasValue() ? this.kitchenSeasons.value() : [];
    return rows.find((s) => s.id === id)?.nameAr ?? 'موسم آخر';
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
