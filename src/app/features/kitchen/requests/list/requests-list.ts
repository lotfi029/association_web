import { formatDateOnly } from '@core/date/date';
import { openOnNewParam } from '@core/router/new-param';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { MaterialRequestsApiService } from '@data/kitchen/material-requests-api.service';
import type { CreateMaterialRequestCommand, MaterialRequestSummary } from '@data/kitchen/models/material-request.model';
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
import { extraPurposeText } from '@util/extra-purpose';
import { RequestDrawer } from '../drawer/request-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'neededBy', label: 'مطلوب بحلول' },
  { key: 'status', label: 'الحالة' },
];

interface CreateFormModel {
  kitchenId: string;
  neededBy: string;
}

/** M6 — `/kitchen/requests` (prototype `vKreq`, K4). The Kitchen-side counterpart to M5's read-only
 * `/inventory/kitchen-requests` — this screen creates and manages the exact rows that screen reads. */
import { KitchenWriteGate } from '../../shared/kitchen-write-gate';
import { SeasonBanner } from '../../shared/season-banner';
import { safeHttpResource } from '@util/safe-resource';

@Component({
  selector: 'app-requests-list-page',
  imports: [AmsQuickCreate, SeasonBanner, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsPagedTable, RequestDrawer],
  templateUrl: './requests-list.html',
  styleUrl: './requests-list.scss',
})
export class RequestsListPage {
  private readonly api = inject(MaterialRequestsApiService);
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
  protected readonly extraText = extraPurposeText;

  /** API RV6 (INV-F7, KIT-M3): server paging; back to page 1 when the header kitchen changes. */
  protected readonly paging = new PagingQuery(() => this.scopeStore.selectedKitchenId(), { ready: () => this.scopeStore.kitchenScopeLoaded(), total: (): number => this.total() });
  protected readonly requests = safeHttpResource<readonly MaterialRequestSummary[]>(() => {
    const kitchenId = this.scopeStore.selectedKitchenId();
    return { url: '/api/material-requests', params: { ...(kitchenId ? { kitchenId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.requests.value() ?? []);
  protected readonly total = computed(() => totalCount(this.requests.headers(), this.items().length));

  /** M9 F2/R2: the caller's own operable kitchens only — see `AdjustmentsListPage`'s identical
   * comment (Inventory side). */
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .kitchenScope()
      .kitchens.filter((k) => k.isActive && this.scopeStore.canOperateKitchen(k.id))
      .map((k) => ({ value: k.id, label: k.nameAr })),
  );

  protected readonly rowId = (row: MaterialRequestSummary) => row.id;
  protected readonly cellText = (row: MaterialRequestSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'kitchen':
        return this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—';
      case 'neededBy':
        return formatDateOnly(row.neededBy);
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>({ kitchenId: '', neededBy: todayIso() });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  constructor() {
    // D6 (header «جديد»): `?new=1` opens the create form once the kitchens are loaded (and the season gate allows it).
    openOnNewParam(() => this.permissions.has(KitchenPermissions.MaterialRequests.Create) && this.gate.canCreate(), () => this.kitchenOptions().length > 0, () => this.openCreateForm());
  }

  protected openCreateForm(): void {
    const scopedKitchenId = this.scopeStore.selectedKitchenId();
    this.createForm.set({ kitchenId: scopedKitchenId ?? this.kitchenOptions()[0]?.value ?? '', neededBy: todayIso() });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const kitchenId = f.kitchenId || this.kitchenOptions()[0]?.value;
    if (!kitchenId || !f.neededBy) {
      this.createError.set('المطبخ وتاريخ الاحتياج حقلان مطلوبان.');
      return;
    }
    const command: CreateMaterialRequestCommand = { kitchenId, neededBy: f.neededBy };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء الطلب.', 'success');
      this.showCreateForm.set(false);
      this.requests.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onRequestSaved(): void {
    this.requests.reload();
  }
}

function todayIso(): string {
  // M9 F16/R-Should: Cairo-local date, not toISOString's UTC one - between local midnight and
  // ~03:00 the old UTC-based version defaulted to yesterday.
  return todayCairo();
}
