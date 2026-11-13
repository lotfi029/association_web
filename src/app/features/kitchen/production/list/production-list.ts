import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { openOnNewParam } from '@core/router/new-param';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { formatDateOnly } from '@core/date/date';
import { ProductionOrdersApiService } from '@data/kitchen/production-orders-api.service';
import type { CreateProductionOrderCommand, ProductionOrderSummary } from '@data/kitchen/models/production-order.model';
import type { MaterialRequestSummary } from '@data/kitchen/models/material-request.model';
import type { ProductionPlanDetail } from '@data/kitchen/models/production-plan.model';
import { KitchenPlanIndex } from '@data/kitchen/kitchen-plan-index';
import { AmsMetric } from '@ui/metric/metric';
import { ReleaseDrawer } from '../release/release-drawer';
import { MealRequestDrawer, type MealRequestPreset } from '../request/meal-request-drawer';
import { MealRequestQuickStart } from '../request/meal-request-quick-start';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { ProductionDrawer } from '../drawer/production-drawer';
import { wholeNumberError } from '@util/quantity';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'meal', label: 'الوجبة' },
  { key: 'servings', label: 'الحصص المطلوبة', numeric: true },
  { key: 'plan', label: 'الخطة' },
  { key: 'request', label: 'طلب المواد' },
  { key: 'purchase', label: 'أمر الشراء' },
  { key: 'sponsor', label: 'الراعي' },
  { key: 'productionDate', label: 'تاريخ الإنتاج' },
  { key: 'status', label: 'الحالة' },
];

/** W3 (KW-W W2): the status filter (prototype v3.5 order). */
const STATUS_FILTER = ['', 'AwaitingMaterials', 'Ready', 'MaterialsRejected', 'Draft', 'Produced', 'Cancelled'] as const;

interface CreateFormModel {
  kitchenId: string;
  mealId: string;
  servings: number | null;
}

/** M7 — `/kitchen/production` (K7). W3 (KW-W W2, prototype v3.5 `kpo`): «من خطة إنتاج» (`Kitchen.Plans.Approve`,
 * the release drawer) and «أمر يدوي» (`Production.Create`); three metrics (بانتظار المواد / جاهز للإنتاج / المواد
 * مرفوضة); columns number, meal, servings, **plan** (from `KitchenPlanIndex` — a summary carries no plan), **material
 * request + its status** (`/api/material-requests?kitchenId`), production date, status; a status filter; the kitchen
 * from the header scope. The cost column of the prototype is left to the drawer (a summary carries no cost; one
 * detail read per row would be an N+1 the list doesn't need). */
import { KitchenWriteGate } from '../../shared/kitchen-write-gate';
import { SeasonBanner } from '../../shared/season-banner';
import { safeHttpResource } from '@util/safe-resource';

@Component({
  selector: 'app-production-list-page',
  imports: [AmsQuickCreate, SeasonBanner, AmsButton, AmsCard, AmsEmpty, AmsField, AmsMetric, AmsPill, AmsCellTemplateDirective, AmsPagedTable, MealRequestDrawer, MealRequestQuickStart, ProductionDrawer, ReleaseDrawer],
  templateUrl: './production-list.html',
  styleUrl: './production-list.scss',
})
export class ProductionListPage {
  private readonly api = inject(ProductionOrdersApiService);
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

  protected readonly statusFilter = signal('');
  protected readonly statusOptions: readonly FieldOption[] = STATUS_FILTER.map((s) => ({
    value: s,
    label: s ? docStatusPill(s).label : 'كل الحالات',
  }));

  /** Every order in scope (the metrics count from it); the table shows the filtered rows. */
  protected readonly orders = safeHttpResource<readonly ProductionOrderSummary[]>(() => {
    const kitchenId = this.scopeStore.selectedKitchenId();
    return kitchenId ? `/api/production-orders?kitchenId=${kitchenId}` : '/api/production-orders';
  });
  protected readonly allOrders = computed(() => this.orders.value() ?? []);
  protected readonly items = computed(() => {
    const status = this.statusFilter();
    return status ? this.allOrders().filter((o) => o.status === status) : this.allOrders();
  });
  /** UIA-P: the API answers the whole list, so it pages here (search and filters first) — server paging later. */
  protected readonly paging = new PagingQuery(() => [this.scopeStore.selectedKitchenId(), this.statusFilter()], { ready: () => this.scopeStore.kitchenScopeLoaded(), total: (): number => this.items().length });
  protected readonly pageRows = computed(() => clientPage(this.items(), this.paging.page(), this.paging.pageSize()));
  protected readonly metrics = computed(() => {
    const rows = this.allOrders();
    return {
      awaiting: rows.filter((o) => o.status === 'AwaitingMaterials').length,
      ready: rows.filter((o) => o.status === 'Ready' || o.status === 'Draft').length,
      rejected: rows.filter((o) => o.status === 'MaterialsRejected').length,
      purchase: rows.filter((o) => o.status === 'AwaitingPurchase').length,
    };
  });

  // ─── W3: plan + request columns ────────────────────────────────────────────────────────────
  private readonly planIndex = inject(KitchenPlanIndex);
  private readonly plans = signal<readonly ProductionPlanDetail[]>([]);
  protected readonly planOfOrder = computed(() => KitchenPlanIndex.planOfOrder(this.plans()));
  protected readonly requests = safeHttpResource<readonly MaterialRequestSummary[]>(() => {
    if (!this.permissions.has(KitchenPermissions.MaterialRequests.View)) return undefined;
    const kitchenId = this.scopeStore.selectedKitchenId();
    return kitchenId ? `/api/material-requests?kitchenId=${kitchenId}` : '/api/material-requests';
  });
  private readonly requestStatus = computed(() => new Map((this.requests.value() ?? []).map((r) => [r.id, r.status])));

  /** The open drawer's order's plan ({ id, number }). */
  protected readonly openPlan = computed(() => {
    const id = this.drawer.id();
    const plan = id ? this.planOfOrder().get(id) : undefined;
    return plan ? { id: plan.id, number: plan.number } : null;
  });

  // ─── W3 (KW-W W3): «من خطة إنتاج» ───────────────────────────────────────────────────────────
  protected readonly releaseOpen = signal(false);
  /** W5 (KS-W2 W7): «طلب إنتاج وجبة». */
  protected readonly mealRequestOpen = signal(false);
  /** FW: «طلب إنتاج وجبة» opens the small window first; «متابعة» opens the drawer with its choices. */
  protected readonly mealQuickOpen = signal(false);
  protected readonly mealPreset = signal<MealRequestPreset | null>(null);

  protected openMealRequest(preset: MealRequestPreset): void {
    this.mealPreset.set(preset);
    this.mealRequestOpen.set(true);
  }

  constructor() {
    // D6 (header «جديد»): `?new=1` opens the create form once the kitchens are loaded (and the season gate allows it).
    openOnNewParam(() => this.permissions.has(KitchenPermissions.Production.Create) && this.gate.canCreate(), () => this.kitchenOptions().length > 0, () => this.openCreateForm());
    effect(() => {
      const kitchenId = this.scopeStore.selectedKitchenId();
      this.orders.value(); // reload the plan index with the orders (a release adds lines' orders)
      if (this.permissions.has(KitchenPermissions.Plans.View)) {
        void this.planIndex.load(kitchenId).then((plans) => this.plans.set(plans), () => this.plans.set([]));
      }
    });
  }

  protected onReleased(): void {
    this.orders.reload();
    this.requests.reload();
  }

  /** M9 F2/R2: the caller's own operable kitchens only — see `AdjustmentsListPage`'s identical
   * comment (Inventory side). */
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .kitchenScope()
      .kitchens.filter((k) => k.isActive && this.scopeStore.canOperateKitchen(k.id))
      .map((k) => ({ value: k.id, label: k.nameAr })),
  );
  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeMeals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  );

  protected readonly rowId = (row: ProductionOrderSummary) => row.id;
  protected readonly cellText = (row: ProductionOrderSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'plan':
        return this.planOfOrder().get(row.id)?.number ?? 'يدوي';
      case 'request':
        return row.materialRequestNumber
          ? `${row.materialRequestNumber} · ${docStatusPill(this.requestStatus().get(row.materialRequestId ?? '') ?? '').label}`
          : '—';
      case 'purchase':
        return row.purchaseOrderNumber ?? '—';
      case 'sponsor':
        return row.sponsorNameAr ?? '—';
      case 'meal':
        return this.referenceStore.meals().get(row.mealId)?.nameAr ?? '—';
      case 'servings':
        return String(row.servings);
      case 'productionDate':
        return formatDateOnly(row.productionDate);
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>({ kitchenId: '', mealId: '', servings: null });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected openCreateForm(): void {
    const scopedKitchenId = this.scopeStore.selectedKitchenId();
    this.createForm.set({ kitchenId: scopedKitchenId ?? this.kitchenOptions()[0]?.value ?? '', mealId: '', servings: null });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const kitchenId = f.kitchenId || this.kitchenOptions()[0]?.value;
    if (!kitchenId || !f.mealId || !f.servings) {
      this.createError.set('المطبخ والوجبة وعدد الحصص حقول مطلوبة.');
      return;
    }
    const servingsError = wholeNumberError(f.servings, { label: 'عدد الحصص' }); // W1 (M9.5 G5)
    if (servingsError) {
      this.createError.set(servingsError);
      return;
    }
    const command: CreateProductionOrderCommand = { kitchenId, mealId: f.mealId, servings: f.servings };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء أمر الإنتاج.', 'success');
      this.showCreateForm.set(false);
      this.orders.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onOrderSaved(): void {
    this.orders.reload();
  }
}
