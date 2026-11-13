import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { MaterialWriteOffsApiService } from '@data/kitchen/material-write-offs-api.service';
import type { CreateMaterialWriteOffCommand, MaterialWriteOffReason, MaterialWriteOffSummary } from '@data/kitchen/models/material-write-off.model';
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
import { WriteOffDrawer } from '../drawer/write-off-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'reason', label: 'السبب' },
  { key: 'status', label: 'الحالة' },
];

interface CreateFormModel {
  kitchenId: string;
  reason: MaterialWriteOffReason;
}

/** M0/M6's write-off reason vocabulary — read verbatim from
 * `Kitchen.Domain/Enums/MaterialWriteOffReason.cs`. */
const REASON_LABELS: Record<MaterialWriteOffReason, string> = {
  Expired: 'منتهي الصلاحية',
  Spoiled: 'فاسد',
  Damaged: 'تالف',
  Other: 'غير ذلك',
};

export function writeOffReasonLabel(reason: string): string {
  return REASON_LABELS[reason as MaterialWriteOffReason] ?? reason;
}

/** M6 — `/kitchen/write-offs` (prototype `vKwo`, K6). Draft then Confirm; Draft-only cancel gated
 * on `.Create` (no dedicated `.Cancel` permission — N8's own asymmetry, ported). */
import { KitchenWriteGate } from '../../shared/kitchen-write-gate';
import { SeasonBanner } from '../../shared/season-banner';
import { safeHttpResource } from '@util/safe-resource';

@Component({
  selector: 'app-write-offs-list-page',
  imports: [AmsQuickCreate, SeasonBanner, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsPagedTable, WriteOffDrawer],
  templateUrl: './write-offs-list.html',
  styleUrl: './write-offs-list.scss',
})
export class WriteOffsListPage {
  private readonly api = inject(MaterialWriteOffsApiService);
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

  /** API RV6 (INV-F7, KIT-M3): server paging; back to page 1 when the header kitchen changes. */
  protected readonly paging = new PagingQuery(() => this.scopeStore.selectedKitchenId(), { ready: () => this.scopeStore.kitchenScopeLoaded(), total: (): number => this.total() });
  protected readonly writeOffs = safeHttpResource<readonly MaterialWriteOffSummary[]>(() => {
    const kitchenId = this.scopeStore.selectedKitchenId();
    return { url: '/api/material-write-offs', params: { ...(kitchenId ? { kitchenId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.writeOffs.value() ?? []);
  protected readonly total = computed(() => totalCount(this.writeOffs.headers(), this.items().length));

  /** M9 F2/R2: the caller's own operable kitchens only — see `AdjustmentsListPage`'s identical
   * comment (Inventory side). */
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .kitchenScope()
      .kitchens.filter((k) => k.isActive && this.scopeStore.canOperateKitchen(k.id))
      .map((k) => ({ value: k.id, label: k.nameAr })),
  );
  protected readonly reasonOptions: readonly FieldOption[] = (Object.keys(REASON_LABELS) as MaterialWriteOffReason[]).map((r) => ({
    value: r,
    label: REASON_LABELS[r],
  }));
  protected readonly reasonLabel = writeOffReasonLabel;

  protected readonly rowId = (row: MaterialWriteOffSummary) => row.id;
  protected readonly cellText = (row: MaterialWriteOffSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'kitchen':
        return this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—';
      case 'reason':
        return writeOffReasonLabel(row.reason);
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>({ kitchenId: '', reason: 'Damaged' });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected openCreateForm(): void {
    const scopedKitchenId = this.scopeStore.selectedKitchenId();
    this.createForm.set({ kitchenId: scopedKitchenId ?? this.kitchenOptions()[0]?.value ?? '', reason: 'Damaged' });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const kitchenId = f.kitchenId || this.kitchenOptions()[0]?.value;
    if (!kitchenId) {
      this.createError.set('المطبخ حقل مطلوب.');
      return;
    }
    const command: CreateMaterialWriteOffCommand = { kitchenId, reason: f.reason };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء إذن الإتلاف.', 'success');
      this.showCreateForm.set(false);
      this.writeOffs.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onWriteOffSaved(): void {
    this.writeOffs.reload();
  }
}
