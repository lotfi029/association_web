import { AmsDate } from '@ui/date/date';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { MealDistributionsApiService } from '@data/kitchen/meal-distributions-api.service';
import type { MealBatchPage } from '@data/kitchen/models/meal-batch.model';
import type {
  MealDistributionAllocationItem,
  MealDistributionDetail,
  MealDistributionLineDetail,
} from '@data/kitchen/models/meal-distribution.model';
import { formatInstantCairo } from '@core/date/date';
import { MealBatchCache } from '@data/reference/meal-batch-cache';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { distributionModeLabel } from '../list/distributions-list';
import { wholeNumberError } from '@util/quantity';
import { safeHttpResource } from '@util/safe-resource';

interface LineFormModel {
  mealId: string;
  qty: number | null;
  familyId: string | null;
}

/** M7 — the meal-distribution drawer (K8). Bulk mode has one implicit recipient (the header's own
 * `recipientNote`); Beneficiaries mode adds one beneficiary per line via
 * `GET /api/kitchen/lookups/beneficiaries` (a debounced `ams-entity-picker`, mirroring M6's staff
 * picker). Draft-only cancel (D-KIT-19).
 *
 * W1 (M9.5 G1): a Confirmed distribution shows its FEFO allocation table — line (meal and beneficiary) → meal batch
 * (produced date + use-by, through `MealBatchCache`, since `batchNumber` is always null) → quantity — from
 * `GET /api/meal-distributions/{id}/allocations`. The batch dates need `Kitchen.Stock.View`; without it the column
 * reads «دفعة n» (never an id). */
@Component({
  selector: 'app-distribution-drawer',
  imports: [AmsDate, AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsStatusFlow],
  templateUrl: './distribution-drawer.html',
  styleUrl: './distribution-drawer.scss',
})
export class DistributionDrawer {
  private readonly api = inject(MealDistributionsApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;
  protected readonly distributionModeLabel = distributionModeLabel;

  readonly distributionId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = safeHttpResource<MealDistributionDetail>(() => {
    const id = this.distributionId();
    return id ? `/api/meal-distributions/${id}` : undefined;
  });

  // ─── W1 (G1): FEFO allocation table of a Confirmed distribution ───────────────────────────
  private readonly batchCache = inject(MealBatchCache);

  protected readonly allocations = safeHttpResource<readonly MealDistributionAllocationItem[]>(() => {
    const d = this.detail.value();
    return d && d.status === 'Confirmed' ? `/api/meal-distributions/${d.id}/allocations` : undefined;
  });

  /** One row per allocation, ordered as the lines are, with the line's meal/beneficiary and the batch's dates. */
  protected readonly allocationRows = computed(() => {
    const d = this.detail.value();
    const rows = this.allocations.value() ?? [];
    if (!d) return [];
    const lineIndex = new Map(d.lines.map((l, i) => [l.id, i]));
    const batchOrder = new Map<string, number>();
    const batches = this.batchCache.byId();
    return [...rows]
      .sort((a, b) => (lineIndex.get(a.lineId) ?? 0) - (lineIndex.get(b.lineId) ?? 0))
      .map((a) => {
        if (!batchOrder.has(a.mealBatchId)) batchOrder.set(a.mealBatchId, batchOrder.size + 1);
        const line = d.lines.find((l) => l.id === a.lineId);
        const batch = batches.get(a.mealBatchId);
        return {
          key: `${a.lineId}:${a.mealBatchId}`,
          meal: line ? this.mealName(line.mealId) : '—',
          beneficiary: line ? this.beneficiaryName(line.familyId) : '—',
          // «دفعة n» first: two batches produced in the same minute would otherwise read alike.
          batch: batch
            ? `دفعة ${batchOrder.get(a.mealBatchId)} — إنتاج ${formatInstantCairo(batch.producedAtUtc)} — صالحة حتى ${formatInstantCairo(batch.useByUtc)}`
            : (a.batchNumber ?? `دفعة ${batchOrder.get(a.mealBatchId)}`),
          qty: a.qty,
        };
      });
  });

  constructor() {
    effect(() => {
      const rows = this.allocations.value() ?? [];
      if (rows.length && this.permissions.has(KitchenPermissions.Stock.View)) {
        this.batchCache.resolve(rows.map((r) => r.mealBatchId));
      }
    });
    useResolvedNames(
      computed(() => [...new Set((this.detail.value()?.lines ?? []).map((l) => l.familyId).filter((id): id is string => !!id))]),
      'beneficiary',
    );
  }

  protected mealName(mealId: string): string {
    return this.referenceStore.meals().get(mealId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  protected beneficiaryName(familyId: string | null): string {
    if (!familyId) return '—';
    return this.referenceStore.beneficiaries().get(familyId)?.fullNameAr ?? this.beneficiaryLabelCache().get(familyId) ?? familyId;
  }

  // ─── lines (Draft only) ──────────────────────────────────────────────────────────────────
  protected readonly showLineForm = signal(false);
  protected readonly lineForm = signal<LineFormModel>({ mealId: '', qty: null, familyId: null });
  protected readonly addingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);
  protected readonly removingLineId = signal<string | null>(null);

  /** Sourced from this kitchen's own available meal batches (`onlyAvailable=true`), not
   * `ReferenceStore.activeMeals()` — a meal with real stock on hand must stay distributable even
   * after its recipe is deactivated (`AddMealDistributionLineHandler`'s own doc comment, KFIX-1/F7:
   * deliberately no `IsActive` check there), and a meal with zero batches *in this kitchen* would
   * otherwise 409 with `MealDistribution.InsufficientStock` on confirm — better to never offer it
   * as a pick in the first place. */
  protected readonly availableBatches = safeHttpResource<MealBatchPage>(() => {
    const kitchenId = this.detail.value()?.kitchenId;
    return kitchenId ? `/api/meal-batches?kitchenId=${kitchenId}&onlyAvailable=true&pageSize=200` : undefined;
  });

  protected readonly mealOptions = computed<readonly FieldOption[]>(() => {
    const batches = this.availableBatches.value()?.items ?? [];
    const seen = new Map<string, FieldOption>();
    for (const b of batches) {
      if (!seen.has(b.mealId)) {
        seen.set(b.mealId, { value: b.mealId, label: this.mealName(b.mealId) });
      }
    }
    return [...seen.values()];
  });

  protected readonly beneficiaryOptions = signal<readonly EntityPickerOption[]>([]);
  protected readonly beneficiarySearching = signal(false);
  protected readonly beneficiaryLabel = signal<string | null>(null);
  private readonly beneficiaryLabelCache = signal<ReadonlyMap<string, string>>(new Map());

  protected openLineForm(): void {
    this.lineForm.set({ mealId: this.mealOptions()[0]?.value ?? '', qty: null, familyId: null });
    this.beneficiaryLabel.set(null);
    this.beneficiaryOptions.set([]);
    this.lineError.set(null);
    this.showLineForm.set(true);
  }

  protected updateLineField<K extends keyof LineFormModel>(key: K, value: LineFormModel[K]): void {
    this.lineForm.set({ ...this.lineForm(), [key]: value });
  }

  protected onBeneficiarySearch(search: string): void {
    this.beneficiarySearching.set(true);
    firstValueFrom(this.lookups.searchBeneficiaries(search)).then(
      (rows) => {
        this.beneficiaryOptions.set(rows.map((r) => ({ id: r.id, label: `مستفيد ${r.fullNameAr} (${r.number})${r.isSuspended ? ' — موقوفة (تنبيه)' : ''}`, disabled: !r.isActive })));
        this.beneficiarySearching.set(false);
      },
      () => this.beneficiarySearching.set(false),
    );
  }

  protected onBeneficiaryPicked(id: string | null): void {
    const label = id ? (this.beneficiaryOptions().find((o) => o.id === id)?.label ?? null) : null;
    this.updateLineField('familyId', id);
    this.beneficiaryLabel.set(label);
    if (id && label) {
      const next = new Map(this.beneficiaryLabelCache());
      next.set(id, label);
      this.beneficiaryLabelCache.set(next);
    }
  }

  protected async submitLine(): Promise<void> {
    const distributionId = this.distributionId();
    const d = this.detail.value();
    const f = this.lineForm();
    // `openLineForm()` seeds `mealId` from `mealOptionsFor()[0]` at click time, which can still be
    // `[]` on a cold `ReferenceStore.activeMeals()` cache (the same race M4's Transfer create form
    // hit) — the select then visually shows its first option via `[selected]` without ever having
    // written that id back to the model. Re-resolve from the current options list at submit time,
    // the same fallback `write-off-drawer.ts`'s own `submitLine()` already applies.
    const mealId = f.mealId || this.mealOptions()[0]?.value;
    if (!distributionId || !d || !mealId || !f.qty || f.qty <= 0) {
      this.lineError.set('الوجبة والكمية حقلان مطلوبان.');
      return;
    }
    const qtyError = wholeNumberError(f.qty, { label: 'عدد الوجبات' }); // W1 (M9.5 G5): whole servings
    if (qtyError) {
      this.lineError.set(qtyError);
      return;
    }
    if (d.mode === 'Beneficiaries' && !f.familyId) {
      this.lineError.set('اختر مستفيدًا لهذا السطر.');
      return;
    }
    this.addingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(
        this.api.addLine(distributionId, { mealId, qty: f.qty, familyId: d.mode === 'Beneficiaries' ? f.familyId : null }),
      );
      this.toast.show('تمت إضافة السطر.', 'success');
      this.showLineForm.set(false);
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.addingLine.set(false);
    }
  }

  protected async removeLine(line: MealDistributionLineDetail): Promise<void> {
    this.removingLineId.set(line.id);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.removeLine(line.id));
      this.toast.show('تم حذف السطر.', 'success');
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.removingLineId.set(null);
    }
  }

  // ─── confirm / cancel (cancel Draft-only) ────────────────────────────────────────────────
  protected readonly confirming = signal(false);
  protected readonly cancelling = signal(false);
  protected readonly actionError = signal<string | null>(null);

  protected async confirmDistribution(): Promise<void> {
    const id = this.distributionId();
    if (!id) return;
    this.confirming.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.confirm(id));
      this.toast.show('تم تأكيد الصرف.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.confirming.set(false);
    }
  }

  protected async cancelDistribution(): Promise<void> {
    const id = this.distributionId();
    if (!id) return;
    this.cancelling.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id));
      this.toast.show('تم إلغاء التوزيع.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.cancelling.set(false);
    }
  }

  protected onClose(): void {
    this.showLineForm.set(false);
    this.closed.emit();
  }
}
