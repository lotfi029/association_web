import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { KitchenIssuesApiService } from '@data/inventory/kitchen-issues-api.service';
import { KitchenRequestsApiService } from '@data/inventory/kitchen-requests-api.service';
import type { CreateKitchenIssueCommand, KitchenIssueSummary } from '@data/inventory/models/kitchen-issue.model';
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
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsPagedTable, KitchenIssueDrawer],
  templateUrl: './kitchen-issues-list.html',
  styleUrl: './kitchen-issues-list.scss',
})
export class KitchenIssuesListPage {
  private readonly api = inject(KitchenIssuesApiService);
  private readonly requestsApi = inject(KitchenRequestsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;

  /** API RV6 (INV-F7, KIT-M3): server paging; back to page 1 when the header warehouse changes. */
  protected readonly paging = new PagingQuery(() => this.scopeStore.selectedWarehouseId(), { ready: () => this.scopeStore.warehouseScopeLoaded(), total: (): number => this.total() });
  protected readonly issues = httpResource<readonly KitchenIssueSummary[]>(() => {
    const warehouseId = this.scopeStore.selectedWarehouseId();
    return { url: '/api/inventory/kitchen-issues', params: { ...(warehouseId ? { warehouseId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.issues.value() ?? []);
  protected readonly total = computed(() => totalCount(this.issues.headers(), this.items().length));

  /** M9 F2/R2: the ISSUING warehouse must be one the caller operates (see `AdjustmentsListPage`'s
   * identical comment) — the RECEIVING kitchen stays unscoped, any active kitchen can be issued to,
   * matching a transfer's destination warehouse. */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && this.scopeStore.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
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
   * carried through to `CreateKitchenIssueCommand.requestId`, and (M9 F7/R10) the kitchen field
   * is locked to that request's own kitchen instead of falling back to the header scope / first
   * option, since the server rejects a mismatched kitchen (`RequestKitchenMismatch`). */
  private pendingRequestId: string | null = null;
  protected readonly lockedRequestNumber = signal<string | null>(null);
  /** W1 (M9.5 G4): true while a bare `fromRequestId` (no kitchen/number in the URL) is still being resolved — Save
   * stays disabled until then, so an issue is never created against the header-scope kitchen by accident. */
  protected readonly resolvingRequest = signal(false);

  constructor() {
    // W1 (G4): arriving from «صرف من هذا الطلب» opens the form straight away.
    if (this.route.snapshot.queryParamMap.get('fromRequestId') && this.permissions.has(InventoryPermissions.KitchenIssues.Create)) {
      void this.openCreateForm();
    }
  }

  protected async openCreateForm(): Promise<void> {
    const query = this.route.snapshot.queryParamMap;
    const fromRequestId = query.get('fromRequestId');
    const fromKitchenId = query.get('kitchenId');
    const fromRequestNumber = query.get('requestNumber');
    this.pendingRequestId = fromRequestId;
    this.lockedRequestNumber.set(null);
    const scopedWarehouseId = this.scopeStore.selectedWarehouseId();
    this.createForm.set({
      warehouseId: scopedWarehouseId ?? this.warehouseOptions()[0]?.value ?? '',
      kitchenId: this.scopeStore.selectedKitchenId() ?? this.kitchenOptions()[0]?.value ?? '',
    });
    this.createError.set(null);
    this.showCreateForm.set(true);
    if (!fromRequestId) return;
    // M9 F7/R10 + W1 (G4): clear all three once read, so a later «صرف جديد» from this same page (without a fresh
    // navigation) isn't silently linked to a stale request.
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { fromRequestId: null, kitchenId: null, requestNumber: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    if (fromKitchenId && fromRequestNumber) {
      // Synchronous: the kitchen is locked before any network call.
      this.createForm.set({ ...this.createForm(), kitchenId: fromKitchenId });
      this.lockedRequestNumber.set(fromRequestNumber);
      return;
    }
    // Fallback for a bare id (an old link): resolve it, Save disabled meanwhile.
    this.resolvingRequest.set(true);
    try {
      const page = await firstValueFrom(this.requestsApi.list({ pageSize: 200 }));
      const request = page.items.find((r) => r.id === fromRequestId);
      if (request) {
        this.createForm.set({ ...this.createForm(), kitchenId: request.kitchenId });
        this.lockedRequestNumber.set(request.number);
      } else {
        this.pendingRequestId = null;
        this.createError.set('تعذّر العثور على الطلب — أنشئ إذن الصرف دون ربطه بطلب، أو افتحه من صفحة طلبات المطابخ.');
      }
    } catch {
      this.pendingRequestId = null;
      this.createError.set('تعذّر تحميل الطلب — حاول مرة أخرى من صفحة طلبات المطابخ.');
    } finally {
      this.resolvingRequest.set(false);
    }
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
