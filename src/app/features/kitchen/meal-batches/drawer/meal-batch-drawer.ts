import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { formatInstantCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import { MealWasteApiService } from '@data/kitchen/meal-waste-api.service';
import type { MealBatchSummary } from '@data/kitchen/models/meal-batch.model';
import type { CreateMealWasteCommand, MealWasteReason } from '@data/kitchen/models/meal-waste.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsUseBy } from '@ui/use-by/use-by';
import { safeHttpResource } from '@util/safe-resource';

/** M7's own waste-reason vocabulary — read verbatim from `Kitchen.Domain/Enums/MealWasteReason.cs`,
 * a fixed enum with no free-text companion for `Other`, mirroring M6's `MaterialWriteOffReason`. */
const REASON_LABELS: Record<MealWasteReason, string> = {
  Expired: 'منتهي الصلاحية',
  Spoiled: 'فاسد',
  Leftover: 'فائض غير مستهلك',
  Other: 'غير ذلك',
};

export function mealWasteReasonLabel(reason: string): string {
  return REASON_LABELS[reason as MealWasteReason] ?? reason;
}

interface WasteFormModel {
  quantity: number | null;
  reason: MealWasteReason;
  notes: string;
}

/** M7 — the meal-batch drawer (KFIX-1/F2). Read-only batch detail plus a whole-servings waste form
 * (KFIX-1/F5 — the server rejects a fractional quantity with `MealWaste.QuantityMustBeWhole`). */
@Component({
  selector: 'app-meal-batch-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, AmsUseBy],
  templateUrl: './meal-batch-drawer.html',
  styleUrl: './meal-batch-drawer.scss',
})
export class MealBatchDrawer {
  private readonly wasteApi = inject(MealWasteApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly money = money;
  protected readonly number = number;

  readonly batchId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = safeHttpResource<MealBatchSummary>(() => {
    const id = this.batchId();
    return id ? `/api/meal-batches/${id}` : undefined;
  });

  protected readonly reasonOptions: readonly FieldOption[] = (Object.keys(REASON_LABELS) as MealWasteReason[]).map((r) => ({
    value: r,
    label: REASON_LABELS[r],
  }));
  // ─── waste form ───────────────────────────────────────────────────────────────────────────
  protected readonly showWasteForm = signal(false);
  protected readonly wasteForm = signal<WasteFormModel>({ quantity: null, reason: 'Leftover', notes: '' });
  protected readonly submittingWaste = signal(false);
  protected readonly wasteError = signal<string | null>(null);

  protected readonly canWaste = computed(() => {
    const d = this.detail.value();
    // W1 (M9.5 G10): an expired batch can be wasted too (CreateMealWaste has no expiry rule) — that is the usual
    // reason to waste it; only the remaining quantity matters.
    return !!d && d.remainingQty > 0;
  });

  protected openWasteForm(): void {
    // W1 (G10): an expired batch defaults the reason to Expired.
    this.wasteForm.set({ quantity: null, reason: this.detail.value()?.isExpired ? 'Expired' : 'Leftover', notes: '' });
    this.wasteError.set(null);
    this.showWasteForm.set(true);
  }

  protected updateWasteField<K extends keyof WasteFormModel>(key: K, value: WasteFormModel[K]): void {
    this.wasteForm.set({ ...this.wasteForm(), [key]: value });
  }

  protected async submitWaste(): Promise<void> {
    const id = this.batchId();
    const f = this.wasteForm();
    if (!id || !f.quantity || f.quantity <= 0 || f.quantity !== Math.floor(f.quantity)) {
      this.wasteError.set('الكمية يجب أن تكون عددًا صحيحًا موجبًا (حصص كاملة).');
      return;
    }
    const command: CreateMealWasteCommand = { mealBatchId: id, quantity: f.quantity, reason: f.reason, notes: f.notes.trim() || null };
    this.submittingWaste.set(true);
    this.wasteError.set(null);
    try {
      await firstValueFrom(this.wasteApi.create(command));
      this.toast.show('تم تسجيل الهدر.', 'success');
      this.showWasteForm.set(false);
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.wasteError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.submittingWaste.set(false);
    }
  }

  protected onClose(): void {
    this.showWasteForm.set(false);
    this.closed.emit();
  }
}
