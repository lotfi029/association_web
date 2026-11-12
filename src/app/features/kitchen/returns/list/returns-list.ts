import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { MaterialReturnsApiService } from '@data/kitchen/material-returns-api.service';
import type { MaterialReturnSummary } from '@data/kitchen/models/material-return.model';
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
import { MaterialReturnDrawer } from '../drawer/return-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'status', label: 'الحالة' },
];

/** M6 — `/kitchen/returns` (prototype `vKret`, K6b). Confirming one creates the `KitchenReturnReceipt`
 * M5's own `inventory/kitchen-returns` screen reads and receives — the M6→M5 close of that loop.
 * Draft then Confirm or Cancel, both Draft-only. */
import { KitchenWriteGate } from '../../shared/kitchen-write-gate';
import { SeasonBanner } from '../../shared/season-banner';
import { safeHttpResource } from '@util/safe-resource';

@Component({
  selector: 'app-returns-list-page',
  imports: [AmsQuickCreate, SeasonBanner, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsPagedTable, MaterialReturnDrawer],
  templateUrl: './returns-list.html',
  styleUrl: './returns-list.scss',
})
export class MaterialReturnsListPage {
  private readonly api = inject(MaterialReturnsApiService);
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
  protected readonly returns = safeHttpResource<readonly MaterialReturnSummary[]>(() => {
    const kitchenId = this.scopeStore.selectedKitchenId();
    return { url: '/api/material-returns', params: { ...(kitchenId ? { kitchenId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.returns.value() ?? []);
  protected readonly total = computed(() => totalCount(this.returns.headers(), this.items().length));

  /** M9 F2/R2: the caller's own operable kitchens only — see `AdjustmentsListPage`'s identical
   * comment (Inventory side). */
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .kitchenScope()
      .kitchens.filter((k) => k.isActive && this.scopeStore.canOperateKitchen(k.id))
      .map((k) => ({ value: k.id, label: k.nameAr })),
  );

  protected readonly rowId = (row: MaterialReturnSummary) => row.id;
  protected readonly cellText = (row: MaterialReturnSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'kitchen':
        return this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—';
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createKitchenId = signal('');
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected openCreateForm(): void {
    const scopedKitchenId = this.scopeStore.selectedKitchenId();
    this.createKitchenId.set(scopedKitchenId ?? this.kitchenOptions()[0]?.value ?? '');
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected async submitCreate(): Promise<void> {
    const kitchenId = this.createKitchenId() || this.kitchenOptions()[0]?.value;
    if (!kitchenId) {
      this.createError.set('المطبخ حقل مطلوب.');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create({ kitchenId }));
      this.toast.show('تم إنشاء المرتجع.', 'success');
      this.showCreateForm.set(false);
      this.returns.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onReturnSaved(): void {
    this.returns.reload();
  }
}
