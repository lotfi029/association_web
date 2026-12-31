import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { KitchenWarehouseItem } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsSettingsCard } from '@ui/settings-card/settings-card';
import { draftOver } from '@util/draft-over';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { FollowUpTimes } from './follow-up-times';

interface Defaults {
  readonly warehouseId: string | null;
}

/**
 * «المخازن والقيم الافتراضية» (association_docs#101): the warehouses a production line may use, which of them a new line starts
 * with. The default is chosen here only (`PUT /api/kitchen/settings`). Adding a warehouse and the times (`follow-up-times.ts`) are cards of their own; each card keeps what was
 * chosen in it, and leaving asks about all. Read with `Kitchen.Settings.View`, changed with `Kitchen.Settings.Update`.
 */
@Component({
  selector: 'app-kitchen-warehouses-and-defaults',
  imports: [AmsButton, AmsCard, AmsConfirmDialog, AmsField, AmsLeaveConfirm, AmsLoadError, AmsLoading, AmsPageFrame, AmsPill, AmsSettingsCard, FollowUpTimes],
  templateUrl: './warehouses-and-defaults.html',
  styleUrl: './warehouses-and-defaults.scss',
})
export class WarehousesAndDefaults implements AsksBeforeLeaving {
  private readonly api = inject(KitchenProductionApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toasts = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly number = number;
  protected readonly canEdit = computed(() => this.permissions.has(KitchenPermissions.Settings.Update));
  private readonly forEdit = () => this.canEdit() || undefined;

  protected readonly settings = safeRxResource({ stream: () => this.api.settings() });
  protected readonly list = safeRxResource({ stream: () => this.api.kitchenWarehouses() });
  protected readonly warehouses = safeRxResource({ params: this.forEdit, stream: () => this.lookups.warehouses('All') });

  // ─── the defaults ────────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly saved = computed<Defaults | null>(() => {
    const [settings, rows] = [this.settings.value(), this.list.value()];
    return settings && rows ? { warehouseId: rows.find((r) => r.isDefault)?.warehouseId ?? null } : null;
  });
  protected readonly edit = draftOver<Defaults>(() => this.saved());
  protected readonly saving = signal(false);
  protected readonly refusal = signal('');

  protected choose(warehouseId: string): void {
    this.edit.set('warehouseId', warehouseId);
    this.refusal.set('');
  }

  protected async save(): Promise<void> {
    const form = this.edit.form();
    if (!form) return;
    this.refusal.set('');
    this.saving.set(true);
    try {
      const now = await firstValueFrom(this.api.updateSettings({ defaultWarehouseId: form.warehouseId }));
      this.settings.value.set(now);
      this.list.value.update((rows) => rows?.map((r) => ({ ...r, isDefault: r.warehouseId === now.defaultWarehouseId })));
      this.edit.clear();
    } catch (e) {
      this.refusal.set(this.text(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected retry(): void {
    for (const read of [this.settings, this.list]) if (read.error()) read.reload();
  }

  // ─── adding and removing a warehouse ─────────────────────────────────────────────────────────────────────────────────
  protected readonly adding = signal<string | null>(null);
  protected readonly addBusy = signal(false);
  protected readonly addRefusal = signal('');
  protected readonly addOptions = computed<readonly FieldOption[]>(() => {
    const taken = new Set((this.list.value() ?? []).map((r) => r.warehouseId));
    return (this.warehouses.value() ?? []).filter((w) => w.isActive && !taken.has(w.id)).map((w) => ({ value: w.id, label: w.nameAr }));
  });

  protected pick(id: string | null): void {
    this.adding.set(id || null);
    this.addRefusal.set('');
  }

  protected async add(): Promise<void> {
    const warehouseId = this.adding();
    if (!warehouseId) return;
    this.addRefusal.set('');
    this.addBusy.set(true);
    try {
      // The API makes the first one the default by itself.
      await firstValueFrom(this.api.addKitchenWarehouse({ warehouseId, makeDefault: false }));
      this.adding.set(null);
      this.list.reload();
    } catch (e) {
      this.addRefusal.set(this.text(e));
    } finally {
      this.addBusy.set(false);
    }
  }

  protected readonly removing = signal<KitchenWarehouseItem | null>(null);
  protected readonly removeBusy = signal(false);
  protected readonly removeRefusal = signal('');

  protected askRemove(row: KitchenWarehouseItem | null): void {
    this.removeRefusal.set('');
    this.removing.set(row);
  }

  protected async remove(): Promise<void> {
    const row = this.removing();
    if (!row) return;
    this.removeRefusal.set('');
    this.removeBusy.set(true);
    try {
      await firstValueFrom(this.api.removeKitchenWarehouse(row.id));
      if (this.edit.form()?.warehouseId === row.warehouseId) this.edit.set('warehouseId', this.saved()?.warehouseId ?? null);
      this.removing.set(null);
      this.toasts.show('أُزيل المخزن من مخازن المطبخ.', 'success');
      this.list.reload();
    } catch (e) {
      this.removeRefusal.set(this.text(e));
    } finally {
      this.removeBusy.set(false);
    }
  }

  // ─── the old hidden store ────────────────────────────────────────────────────────────────────────────────────────────
  /** KLF: its move into the default kitchen warehouse runs at start-up; an unfinished one is run again from here. */
  private readonly retirement = safeRxResource({ stream: () => this.api.storeRetirement() });
  protected readonly retirementNote = computed<{ readonly text: string; readonly failed: boolean } | null>(() => {
    const move = this.retirement.value();
    if (move?.status === 'Failed') return { text: `لم يكتمل نقل رصيد المخزن القديم: ${move.message ?? 'خطأ غير معروف'}`, failed: true };
    if (move?.status === 'Pending') return { text: 'لم يُنقل رصيد المخزن القديم إلى المخزن الافتراضي بعد.', failed: false };
    return null;
  });
  protected readonly moving = signal(false);

  protected async runRetirement(): Promise<void> {
    this.moving.set(true);
    try {
      await firstValueFrom(this.api.runStoreRetirement());
      this.toasts.show('اكتمل نقل المخزن القديم.', 'success');
      this.list.reload();
    } catch (e) {
      this.toasts.show(this.text(e), 'danger');
    } finally {
      this.retirement.reload();
      this.moving.set(false);
    }
  }

  // ─── leaving ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly leave = viewChild.required(AmsLeaveConfirm);
  private readonly times = viewChild(FollowUpTimes);

  /** The route's `leaveGuard` asks here, about every card. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.saving() || this.addBusy() || !!this.times()?.saving(), changed: this.edit.changed() || !!this.adding() || !!this.times()?.changed() });
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'حدث خطأ.';
  }
}
