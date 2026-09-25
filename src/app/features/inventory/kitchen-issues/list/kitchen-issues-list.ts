import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { KitchenIssuesApiService } from '@data/inventory/kitchen-issues-api.service';
import type { CreateKitchenIssueCommand, KitchenIssueSummary } from '@data/inventory/models/kitchen-issue.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { KitchenIssueDrawer } from '../drawer/kitchen-issue-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'request', label: 'الطلب المصدر' },
  { key: 'status', label: 'الحالة' },
];

interface CreateFormModel {
  warehouseId: string;
  kitchenId: string;
}

/** M5 — `/inventory/kitchen-issues` (prototype `dKis`, K5). Raw-material issues from Inventory to a
 * kitchen — the same Draft→Confirmed/Cancelled shape as every other N7/N8 document, except Cancel
 * is Draft-only here (nothing has moved stock yet), not Confirmed-only. */
@Component({
  selector: 'app-kitchen-issues-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsTable, KitchenIssueDrawer],
  templateUrl: './kitchen-issues-list.html',
  styleUrl: './kitchen-issues-list.scss',
})
export class KitchenIssuesListPage {
  private readonly api = inject(KitchenIssuesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;

  protected readonly issues = httpResource<readonly KitchenIssueSummary[]>(() => '/api/inventory/kitchen-issues');
  protected readonly items = computed(() => this.issues.value() ?? []);

  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeWarehouses().values()].map((w) => ({ value: w.id, label: w.nameAr })),
  );
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeKitchens().values()].map((k) => ({ value: k.id, label: k.nameAr })),
  );

  protected readonly rowId = (row: KitchenIssueSummary) => row.id;
  protected readonly cellText = (row: KitchenIssueSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'warehouse':
        return this.referenceStore.warehouses().get(row.warehouseId)?.nameAr ?? '—';
      case 'kitchen':
        return this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—';
      case 'request':
        return row.requestId ? 'مرتبط' : 'بدون';
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>({ warehouseId: '', kitchenId: '' });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);
  /** Set when this page was reached via "صرف من هذا الطلب" on `/inventory/kitchen-requests` —
   * carried through to `CreateKitchenIssueCommand.requestId`, not shown as its own field (the
   * kitchen is implied by the request and locked once one is picked this way). */
  private pendingRequestId: string | null = null;

  protected openCreateForm(): void {
    this.pendingRequestId = this.route.snapshot.queryParamMap.get('fromRequestId');
    const scopedWarehouseId = this.scopeStore.selectedWarehouseId();
    const scopedKitchenId = this.scopeStore.selectedKitchenId();
    this.createForm.set({
      warehouseId: scopedWarehouseId ?? this.warehouseOptions()[0]?.value ?? '',
      kitchenId: scopedKitchenId ?? this.kitchenOptions()[0]?.value ?? '',
    });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const warehouseId = f.warehouseId || this.warehouseOptions()[0]?.value;
    const kitchenId = f.kitchenId || this.kitchenOptions()[0]?.value;
    if (!warehouseId || !kitchenId) {
      this.createError.set('المخزن والمطبخ حقلان مطلوبان.');
      return;
    }
    const command: CreateKitchenIssueCommand = { warehouseId, kitchenId, requestId: this.pendingRequestId };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء إذن الصرف للمطبخ.', 'success');
      this.showCreateForm.set(false);
      this.pendingRequestId = null;
      this.issues.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onIssueSaved(): void {
    this.issues.reload();
  }
}
