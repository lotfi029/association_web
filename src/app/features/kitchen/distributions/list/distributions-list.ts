import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { formatDateOnly } from '@core/date/date';
import { MealDistributionsApiService } from '@data/kitchen/meal-distributions-api.service';
import type { CreateMealDistributionCommand, MealDistributionMode, MealDistributionSummary } from '@data/kitchen/models/meal-distribution.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { PagingQuery } from '@core/paging/paging-query';
import { totalCount } from '@util/server-paging';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { DistributionDrawer } from '../drawer/distribution-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'date', label: 'التاريخ' },
  { key: 'mode', label: 'النوع' },
  { key: 'status', label: 'الحالة' },
];

const MODE_LABELS: Record<MealDistributionMode, string> = { Bulk: 'جماعي', Beneficiaries: 'مستفيدون' };
export function distributionModeLabel(mode: string): string {
  return MODE_LABELS[mode as MealDistributionMode] ?? mode;
}

interface CreateFormModel {
  kitchenId: string;
  date: string;
  mode: MealDistributionMode;
  recipientNote: string;
}

/** M7 — `/kitchen/distributions` (K8). Draft (header only, lines added separately), then Confirm
 * (FEFO-by-use-by allocation, all-or-nothing) or Cancel — **Draft-only cancel** (D-KIT-19),
 * matching this module's own consistent convention. */
import { KitchenWriteGate } from '../../shared/kitchen-write-gate';
import { SeasonBanner } from '../../shared/season-banner';
import { safeHttpResource } from '@util/safe-resource';

@Component({
  selector: 'app-distributions-list-page',
  imports: [AmsQuickCreate, SeasonBanner, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsPagedTable, DistributionDrawer],
  templateUrl: './distributions-list.html',
  styleUrl: './distributions-list.scss',
})
export class DistributionsListPage {
  private readonly api = inject(MealDistributionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  /** W6 (SE-W): create buttons only while the kitchen is active and has an Active season. */
  protected readonly gate = inject(KitchenWriteGate);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly distributionModeLabel = distributionModeLabel;

  /** API RV6 (INV-F7, KIT-M3): server paging; back to page 1 when the header kitchen changes. */
  protected readonly paging = new PagingQuery(() => this.scopeStore.selectedKitchenId(), { ready: () => this.scopeStore.kitchenScopeLoaded(), total: (): number => this.total() });
  protected readonly distributions = safeHttpResource<readonly MealDistributionSummary[]>(() => {
    const kitchenId = this.scopeStore.selectedKitchenId();
    return { url: '/api/meal-distributions', params: { ...(kitchenId ? { kitchenId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.distributions.value() ?? []);
  protected readonly total = computed(() => totalCount(this.distributions.headers(), this.items().length));

  /** M9 F2/R2: the caller's own operable kitchens only — see `AdjustmentsListPage`'s identical
   * comment (Inventory side). */
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .kitchenScope()
      .kitchens.filter((k) => k.isActive && this.scopeStore.canOperateKitchen(k.id))
      .map((k) => ({ value: k.id, label: k.nameAr })),
  );
  protected readonly modeOptions: readonly FieldOption[] = [
    { value: 'Beneficiaries', label: 'مستفيدون' },
    { value: 'Bulk', label: 'جماعي' },
  ];

  protected readonly rowId = (row: MealDistributionSummary) => row.id;
  protected readonly cellText = (row: MealDistributionSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'kitchen':
        return this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—';
      case 'date':
        return formatDateOnly(row.date);
      case 'mode':
        return distributionModeLabel(row.mode);
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>({ kitchenId: '', date: todayIso(), mode: 'Beneficiaries', recipientNote: '' });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected openCreateForm(): void {
    const scopedKitchenId = this.scopeStore.selectedKitchenId();
    this.createForm.set({ kitchenId: scopedKitchenId ?? this.kitchenOptions()[0]?.value ?? '', date: todayIso(), mode: 'Beneficiaries', recipientNote: '' });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const kitchenId = f.kitchenId || this.kitchenOptions()[0]?.value;
    if (!kitchenId || !f.date) {
      this.createError.set('المطبخ والتاريخ حقلان مطلوبان.');
      return;
    }
    if (f.mode === 'Bulk' && !f.recipientNote.trim()) {
      this.createError.set('سبب أو ملاحظة المستلم مطلوبة لتوزيع جماعي.');
      return;
    }
    const command: CreateMealDistributionCommand = {
      kitchenId,
      date: f.date,
      mode: f.mode,
      recipientNote: f.mode === 'Bulk' ? f.recipientNote.trim() : null,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء التوزيع.', 'success');
      this.showCreateForm.set(false);
      this.distributions.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onDistributionSaved(): void {
    this.distributions.reload();
  }
}

function todayIso(): string {
  // M9 F16/R-Should: Cairo-local date, not toISOString's UTC one - between local midnight and
  // ~03:00 the old UTC-based version defaulted to yesterday.
  return todayCairo();
}
