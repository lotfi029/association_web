import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { recordPageLink } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import type { UpdateWarehouseRequest, WarehouseCategorySummary, WarehouseSummary, WarehouseType } from '@data/inventory/models/inventory.model';
import { WarehousesApiService } from '@data/inventory/warehouses-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { WAREHOUSE_TYPE_OPTIONS, warehouseTypeLabel } from '../warehouse-types';

interface WarehouseForm {
  readonly nameAr: string;
  readonly warehouseType: WarehouseType;
  readonly categoryId: string;
  readonly address: string;
  readonly notes: string;
}
const formOf = (w: WarehouseSummary | null): WarehouseForm => ({
  nameAr: w?.nameAr ?? '',
  warehouseType: (w?.warehouseType ?? 'Main') as WarehouseType,
  categoryId: w?.categoryId ?? '',
  address: w?.address ?? '',
  notes: w?.notes ?? '',
});

/** INV2-S8 (D2): a transfer into it waits in transit until it is received, or is in its balance at once. */
const RECEIVING = [
  { value: false, label: 'تُضاف إلى رصيده فور التحويل' },
  { value: true, label: 'تنتظر أن يؤكد استلامها' },
] as const;

/** A warehouse: what it is and how a transfer into it is received, in its window and on its page. Read with `Warehouses.View`;
 * changed with `Warehouses.Update`, stopped with `Warehouses.ChangeStatus`. */
@Component({
  selector: 'app-warehouse-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsLeaveConfirm, AmsLoading, AmsPill],
  templateUrl: './warehouse-drawer.html',
  styleUrl: './warehouse-drawer.scss',
})
export class WarehouseDrawer implements AsksBeforeLeaving {
  private readonly api = inject(WarehousesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly warehouseTypeOptions = WAREHOUSE_TYPE_OPTIONS;
  protected readonly warehouseTypeLabel = warehouseTypeLabel;
  protected readonly receivingWays = RECEIVING;
  /** SFW «فتح كصفحة»: the record's page, for a caller who may open it - the same list tab guard as its route (R2, SFW-FIX-4). */
  protected readonly pageLink = computed(() => recordPageLink('warehouse', this.warehouseId(), (p) => this.permissions.has(p)));
  protected readonly canEdit = computed(() => this.permissions.has(InventoryPermissions.Warehouses.Update));

  readonly warehouseId = input.required<string | null>();
  /** The row, from the list that opens the window: the API has no read of one warehouse. */
  readonly warehouse = input.required<WarehouseSummary | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  // ─── its data ────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly editing = signal(false);
  protected readonly form = signal<WarehouseForm>(formOf(null));
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly togglingActive = signal(false);

  /** PNK (D12): the warehouse categories - the active ones, plus the current one if it's inactive. */
  private readonly categories = safeHttpResource<readonly WarehouseCategorySummary[]>(() => (this.editing() ? '/api/inventory/warehouse-categories?includeInactive=true' : undefined));
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => {
    const current = this.warehouse()?.categoryId;
    return (this.categories.value() ?? []).filter((c) => c.isActive || c.id === current).map((c) => ({ value: c.id, label: c.nameAr }));
  });

  protected startEdit(): void {
    this.form.set(formOf(this.warehouse()));
    this.formError.set(null);
    this.editing.set(true);
  }

  protected patch(change: Partial<WarehouseForm>): void {
    this.form.update((f) => ({ ...f, ...change }));
  }

  protected async save(): Promise<void> {
    const id = this.warehouseId();
    if (!id) return;
    const f = this.form();
    if (!f.nameAr.trim()) {
      this.formError.set('الاسم مطلوب.');
      return;
    }
    const request: UpdateWarehouseRequest = {
      nameAr: f.nameAr.trim(),
      warehouseType: f.warehouseType,
      categoryId: f.categoryId,
      address: f.address.trim() || null,
      notes: f.notes.trim() || null,
    };
    this.saving.set(true);
    this.formError.set(null);
    try {
      await firstValueFrom(this.api.update(id, request));
      this.toast.show('تم الحفظ.', 'success');
      this.editing.set(false);
      this.saved.emit();
    } catch (error: unknown) {
      this.formError.set(this.text(error));
    } finally {
      this.saving.set(false);
    }
  }

  protected async toggleActive(): Promise<void> {
    const w = this.warehouse();
    if (!w) return;
    this.togglingActive.set(true);
    try {
      await firstValueFrom(this.api.setActive(w.id, !w.isActive));
      this.toast.show(w.isActive ? 'تم إلغاء تفعيل المخزن.' : 'تم تفعيل المخزن.', 'success');
      this.saved.emit();
    } catch (error: unknown) {
      this.toast.show(this.text(error), 'danger');
    } finally {
      this.togglingActive.set(false);
    }
  }

  // ─── incoming transfers ──────────────────────────────────────────────────────────────────────────────────────────────
  /** What was chosen here, until the list is read again. */
  private readonly choice = signal<{ readonly id: string; readonly value: boolean } | null>(null);
  protected readonly requireReceiving = computed(() => {
    const choice = this.choice();
    return choice && choice.id === this.warehouseId() ? choice.value : (this.warehouse()?.requireReceiving ?? null);
  });
  protected readonly receivingText = computed(() => RECEIVING.find((r) => r.value === this.requireReceiving())?.label ?? '—');
  protected readonly savingReceiving = signal(false);

  protected async setRequireReceiving(value: boolean): Promise<void> {
    const id = this.warehouseId();
    if (!id) return;
    const before = this.choice();
    this.choice.set({ id, value });
    this.savingReceiving.set(true);
    try {
      await firstValueFrom(this.api.setRequireReceiving(id, value));
      this.toast.show(value ? 'التحويلات الواردة إلى هذا المخزن تنتظر تأكيد الاستلام.' : 'التحويلات الواردة تُضاف إلى رصيد هذا المخزن فور التحويل.', 'success');
    } catch (error: unknown) {
      this.choice.set(before);
      this.toast.show(this.text(error), 'danger');
    } finally {
      this.savingReceiving.set(false);
    }
  }

  // ─── leaving ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly leave = viewChild.required(AmsLeaveConfirm);
  protected readonly changed = computed(() => {
    const [now, saved] = [this.form(), formOf(this.warehouse())];
    return this.editing() && (Object.keys(saved) as (keyof WarehouseForm)[]).some((k) => now[k] !== saved[k]);
  });

  /** Asks about an edit that is not saved: before the window closes, and on every way out of its page or its list. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.saving(), changed: this.changed() });
  }

  protected async close(): Promise<void> {
    if (!(await this.mayLeave())) return;
    this.editing.set(false); // answered: the way out is not asked about again
    this.closed.emit();
  }

  private text(error: unknown): string {
    return error instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(error) : 'حدث خطأ.';
  }
}
