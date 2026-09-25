import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { MealDistributionsApiService } from '@data/kitchen/meal-distributions-api.service';
import type { MealBatchPage } from '@data/kitchen/models/meal-batch.model';
import type { MealDistributionDetail, MealDistributionLineDetail } from '@data/kitchen/models/meal-distribution.model';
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

interface LineFormModel {
  mealId: string;
  qty: number | null;
  beneficiaryId: string | null;
}

/** M7 — the meal-distribution drawer (K8). Bulk mode has one implicit recipient (the header's own
 * `recipientNote`); Beneficiaries mode adds one beneficiary per line via
 * `GET /api/kitchen/lookups/beneficiaries` (a debounced `ams-entity-picker`, mirroring M6's staff
 * picker). Draft-only cancel (D-KIT-19).
 *
 * **No FEFO allocation table** — see `models/meal-distribution.model.ts`'s own doc comment: neither
 * `MealDistributionDetail` nor any other endpoint exposes `MealDistributionAllocation` rows, so a
 * per-batch breakdown cannot be shown after confirm. Recorded under Blocked in PROGRESS.md. */
@Component({
  selector: 'app-distribution-drawer',
  imports: [AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsStatusFlow],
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

  protected readonly detail = httpResource<MealDistributionDetail>(() => {
    const id = this.distributionId();
    return id ? `/api/meal-distributions/${id}` : undefined;
  });

  constructor() {
    useResolvedNames(
      computed(() => [...new Set((this.detail.value()?.lines ?? []).map((l) => l.beneficiaryId).filter((id): id is string => !!id))]),
      'beneficiary',
    );
  }

  protected mealName(mealId: string): string {
    return this.referenceStore.meals().get(mealId)?.nameAr ?? mealId;
  }

  protected beneficiaryName(beneficiaryId: string | null): string {
    if (!beneficiaryId) return '—';
    return this.referenceStore.beneficiaries().get(beneficiaryId)?.fullNameAr ?? this.beneficiaryLabelCache().get(beneficiaryId) ?? beneficiaryId;
  }

  // ─── lines (Draft only) ──────────────────────────────────────────────────────────────────
  protected readonly showLineForm = signal(false);
  protected readonly lineForm = signal<LineFormModel>({ mealId: '', qty: null, beneficiaryId: null });
  protected readonly addingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);
  protected readonly removingLineId = signal<string | null>(null);

  /** Sourced from this kitchen's own available meal batches (`onlyAvailable=true`), not
   * `ReferenceStore.activeMeals()` — a meal with real stock on hand must stay distributable even
   * after its recipe is deactivated (`AddMealDistributionLineHandler`'s own doc comment, KFIX-1/F7:
   * deliberately no `IsActive` check there), and a meal with zero batches *in this kitchen* would
   * otherwise 409 with `MealDistribution.InsufficientStock` on confirm — better to never offer it
   * as a pick in the first place. */
  protected readonly availableBatches = httpResource<MealBatchPage>(() => {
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
    this.lineForm.set({ mealId: this.mealOptions()[0]?.value ?? '', qty: null, beneficiaryId: null });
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
        this.beneficiaryOptions.set(rows.map((r) => ({ id: r.id, label: `${r.fullNameAr} (${r.number})`, disabled: !r.isActive })));
        this.beneficiarySearching.set(false);
      },
      () => this.beneficiarySearching.set(false),
    );
  }

  protected onBeneficiaryPicked(id: string | null): void {
    const label = id ? (this.beneficiaryOptions().find((o) => o.id === id)?.label ?? null) : null;
    this.updateLineField('beneficiaryId', id);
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
    if (d.mode === 'Beneficiaries' && !f.beneficiaryId) {
      this.lineError.set('اختر مستفيدًا لهذا السطر.');
      return;
    }
    this.addingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(
        this.api.addLine(distributionId, { mealId, qty: f.qty, beneficiaryId: d.mode === 'Beneficiaries' ? f.beneficiaryId : null }),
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
