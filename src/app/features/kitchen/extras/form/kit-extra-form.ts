import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import {
  hasMoney,
  type ExtraCharge,
  type ExtraReason,
  type ProductionExtraCreated,
  type ProductionExtraPreview,
  type ProductionMealItem,
} from '@data/kitchen/models/production-extra.model';
import { ProductionExtrasApiService } from '@data/kitchen/production-extras-api.service';
import { ProductionOrdersApiService } from '@data/kitchen/production-orders-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, type FieldOption } from '@ui/field/field';
import { KITCHEN_EXTRA_ERRORS, kitchenExtraErrorMessage } from '../kitchen-extra-errors';

interface ProductChoice extends EntityPickerOption {
  readonly allowsFractions: boolean | null;
}

/** `approvalReason` in Arabic (preview card). */
const APPROVAL_REASON: Readonly<Record<string, string>> = {
  WithinLimit: 'ضمن حدود الاعتماد — تُعتمد مباشرة',
  OverLimit: 'القيمة أعلى من حد الاعتماد',
  OverPercent: 'القيمة أعلى من النسبة المسموحة من تكلفة الخامات',
  UnknownValue: 'لا يوجد سعر معروف للمادة',
};
/** Preview `warnings` in Arabic. */
export const EXTRA_WARNINGS: Readonly<Record<string, string>> = {
  DuplicateExtra: 'طُلبت هذه المادة إضافيًا على نفس الأمر من قبل.',
  OpenPurchaseOrder: 'يوجد أمر شراء مفتوح لهذه المادة.',
  InRecipe: 'المادة موجودة في الوصفة — هذا طلب زيادة على الوصفة.',
  UnknownValue: 'لا يوجد سعر معروف للمادة؛ يحتاج الطلب اعتمادًا.',
};

/** The default charge (FR-017): packaging goes to the kitchen's general expenses, everything else to the meal. */
export function defaultExtraCharge(reason: ExtraReason | ''): ExtraCharge {
  return reason === 'Packaging' ? 'KitchenOverhead' : 'Production';
}

/** The quantity rule before any call: > 0, and whole unless the unit allows fractions. */
export function extraQuantityError(quantity: number | null, allowsFractions: boolean): string | null {
  if (quantity == null) return null;
  if (quantity <= 0) return 'الكمية أكبر من صفر.';
  if (!allowsFractions && !Number.isInteger(quantity)) return 'وحدة هذه المادة لا تقبل الكسور — أدخل عددًا صحيحًا.';
  return null;
}

/** K7: the reason text is 3–500 characters after trimming (the API's `Extra.ReasonTextRequired`). Empty is "missing",
 * not an inline error. */
export const REASON_TEXT_MIN = 3;
export const REASON_TEXT_MAX = 500;
export function extraReasonTextError(text: string): string | null {
  const n = text.trim().length;
  if (n === 0) return null;
  return n < REASON_TEXT_MIN || n > REASON_TEXT_MAX ? 'شرح السبب من 3 إلى 500 حرف.' : null;
}

/** K8: only a known 4xx from the preview blocks the submit (the request itself would be refused for the same reason).
 * A 5xx, a network failure or an unknown code is "could not compute" — retry offered, submit stays enabled. */
export function isBlockingPreviewError(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse) || error.status < 400 || error.status >= 500) return false;
  const code = errorCode(error);
  return !!code && code in KITCHEN_EXTRA_ERRORS;
}

/** What still stops the submit, in the form's order (KXW-1 proof: an empty submit lists the four or five). */
export function extraMissingFields(state: {
  readonly orderId: string;
  readonly productId: string | null;
  readonly quantity: number | null;
  readonly quantityError: string | null;
  readonly reason: string;
  readonly reasonText: string;
}): string[] {
  const m: string[] = [];
  if (!state.orderId) m.push('الوجبة');
  if (!state.productId) m.push('المادة');
  if (state.quantity == null || state.quantityError) m.push('الكمية');
  if (!state.reason) m.push('السبب');
  if (state.reasonText.trim().length < REASON_TEXT_MIN || state.reasonText.trim().length > REASON_TEXT_MAX) m.push('شرح السبب');
  return m;
}

/**
 * KXW-1 (FR-017, W-D2 / review W3, W6, W7) — «طلب مادة إضافية», the ONE extra-material form. Two hosts: stacked in
 * place from the production-order and plan drawers (`ams-drawer` stacks, traps focus and returns it), and the extras
 * tab's `?new=1&order|plan`.
 *
 * - The meal is one of the production's open orders (`/api/kitchen/lookups/production-meals`), pre-selected when there
 *   is one. Its recipe products (the order's `isExtra = false` lines, W6) are offered as «زيادة على الوصفة»; anything
 *   else is found through the product search («خارج الوصفة»). The preview's `kind` is the final word.
 * - A 300 ms debounced preview (a sequence number drops a stale answer) shows the split, value, per-meal impact and
 *   whether it needs approval. Money is shown only when the API sends it (W-D4).
 * - Submit stays disabled while it lists what is missing (meal, material, quantity, reason, text).
 */
@Component({
  selector: 'app-kit-extra-form',
  imports: [AmsButton, AmsDrawer, AmsEntityPicker, AmsField, RouterLink],
  templateUrl: './kit-extra-form.html',
  styleUrl: './kit-extra-form.scss',
})
export class KitExtraForm {
  private readonly api = inject(ProductionExtrasApiService);
  private readonly ordersApi = inject(ProductionOrdersApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly number = number;
  protected readonly money = money;
  protected readonly hasMoney = hasMoney;
  protected readonly enumLabel = enumLabel;
  protected readonly approvalReason = APPROVAL_REASON;
  protected readonly warningText = EXTRA_WARNINGS;

  readonly open = input(false);
  /** Open from an order: its one meal. */
  readonly orderId = input<string | null>(null);
  /** The plan of the production (R6: sent with preview and create). Alone (no `orderId`) its open orders are the meals;
   * with an `orderId` the meal stays fixed to that order (K10). */
  readonly planId = input<string | null>(null);
  readonly closed = output<void>();
  readonly created = output<ProductionExtraCreated>();

  protected readonly meals = signal<readonly ProductionMealItem[]>([]);
  protected readonly mealsLoading = signal(false);
  protected readonly chosenOrderId = signal('');
  private readonly recipeProductIds = signal<readonly string[]>([]);
  protected readonly productId = signal<string | null>(null);
  protected readonly productLabel = signal<string | null>(null);
  private readonly productFractions = signal<boolean | null>(null);
  protected readonly searchOptions = signal<readonly ProductChoice[]>([]);
  protected readonly searching = signal(false);
  protected readonly quantity = signal<number | null>(null);
  protected readonly reason = signal<ExtraReason | ''>('');
  protected readonly reasonText = signal('');
  protected readonly charge = signal<ExtraCharge>('Production');
  private chargeTouched = false;

  protected readonly preview = signal<ProductionExtraPreview | null>(null);
  protected readonly previewError = signal<string | null>(null);
  protected readonly previewLoading = signal(false);
  /** K8: the preview could not be computed (5xx, network, unknown code) — a retry, the submit stays enabled. */
  protected readonly previewFailed = signal(false);
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private previewSeq = 0;
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    this.meals().map((m) => ({ value: m.productionOrderId, label: `${m.mealNameAr} — ${m.orderNumber} (${m.servings} حصة)` })),
  );
  protected readonly reasonOptions = enumOptions('extraReason');
  protected readonly chargeOptions = enumOptions('extraCharge');
  protected readonly recipeChoices = computed(() =>
    this.recipeProductIds().map((id) => ({ id, label: this.referenceStore.products().get(id)?.nameAr ?? '—' })),
  );
  protected readonly isRecipeProduct = computed(() => !!this.productId() && this.recipeProductIds().includes(this.productId()!));
  /** The preview's answer when there is one, else what the picked product says. */
  protected readonly allowsFractions = computed(() => this.preview()?.allowsFractions ?? this.productFractions() ?? true);
  protected readonly reasonTextError = computed(() => extraReasonTextError(this.reasonText()));
  protected readonly quantityError = computed(() => extraQuantityError(this.quantity(), this.allowsFractions()));
  protected readonly missing = computed(() =>
    extraMissingFields({
      orderId: this.chosenOrderId(),
      productId: this.productId(),
      quantity: this.quantity(),
      quantityError: this.quantityError(),
      reason: this.reason(),
      reasonText: this.reasonText(),
    }),
  );
  protected readonly canSubmit = computed(() => this.missing().length === 0 && !this.saving() && !this.previewError());

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.previewTimer) clearTimeout(this.previewTimer);
      this.previewSeq++;
    });
    useResolvedNames(this.recipeProductIds, 'product');
    // open / close: reset, then load the meals of the current production
    effect(() => {
      const open = this.open();
      const orderId = this.orderId();
      const planId = this.planId();
      untracked(() => {
        this.reset();
        if (open) void this.loadMeals(orderId, planId);
      });
    });
    // the chosen meal's recipe products (W6) — reloaded when the meal changes (plan mode)
    effect(() => {
      const orderId = this.chosenOrderId();
      untracked(() => void this.loadRecipe(orderId));
    });
    // the default charge (FR-017): a packaging extra goes to the kitchen's general expenses, everything else to the meal
    effect(() => {
      const reason = this.reason();
      if (!this.chargeTouched) untracked(() => this.charge.set(defaultExtraCharge(reason)));
    });
    // the live preview, 300 ms after the last change
    effect(() => {
      const input = this.previewInput();
      untracked(() => this.schedulePreview(input));
    });
  }

  /** K8: «أعد المحاولة» — the same preview again. */
  protected retryPreview(): void {
    this.schedulePreview(this.previewInput());
  }

  private previewInput() {
    return {
      productionOrderId: this.chosenOrderId(),
      productId: this.productId(),
      quantity: this.quantity(),
      charge: this.charge(),
      valid: !this.quantityError(),
    };
  }

  protected chooseMeal(id: string | null): void {
    this.chosenOrderId.set(id ?? '');
  }

  protected pickRecipeProduct(id: string): void {
    this.productId.set(id);
    this.productLabel.set(this.referenceStore.products().get(id)?.nameAr ?? null);
    this.productFractions.set(null);
  }

  protected pickProduct(id: string | null): void {
    const option = this.searchOptions().find((o) => o.id === id) ?? null;
    this.productId.set(id);
    this.productLabel.set(option?.label ?? null);
    this.productFractions.set(option?.allowsFractions ?? null);
  }

  protected setCharge(value: string | null): void {
    this.chargeTouched = true;
    this.charge.set((value as ExtraCharge | null) ?? 'Production');
  }

  /** «خارج الوصفة»: the same product search the kitchen request drawer uses (M9 F1/R1). */
  protected async searchProducts(text: string): Promise<void> {
    this.searching.set(true);
    try {
      const q = text.trim();
      if (this.permissions.has(InventoryPermissions.Products.View)) {
        this.searchOptions.set(
          [...this.referenceStore.activeProducts().values()]
            .filter((p) => !q || p.nameAr.includes(q))
            .slice(0, 50)
            .map((p) => ({ id: p.id, label: p.nameAr, allowsFractions: p.allowsFractions })),
        );
      } else {
        const rows = await firstValueFrom(this.lookups.searchProducts(q));
        this.searchOptions.set(rows.map((r) => ({ id: r.id, label: r.nameAr, disabled: !r.isActive, allowsFractions: r.allowsFractions })));
      }
    } catch {
      this.searchOptions.set([]);
    } finally {
      this.searching.set(false);
    }
  }

  protected async submit(): Promise<void> {
    const orderId = this.chosenOrderId();
    const productId = this.productId();
    const quantity = this.quantity();
    if (!this.canSubmit() || !orderId || !productId || quantity == null) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      const created = await firstValueFrom(
        this.api.create({
          productionOrderId: orderId,
          productId,
          quantity,
          reasonCategory: this.reason() || null,
          reasonText: this.reasonText().trim(),
          charge: this.charge(),
          planId: this.planId(),
        }),
      );
      const state = created.status === 'Approved' ? 'معتمدة' : 'بانتظار الاعتماد';
      this.toast.show(`تم إرسال طلب المادة الإضافية ${created.number} — ${state}.`, 'success');
      this.created.emit(created);
    } catch (error: unknown) {
      this.error.set(kitchenExtraErrorMessage(error, this.errorDisplay));
    } finally {
      this.saving.set(false);
    }
  }

  private reset(): void {
    this.meals.set([]);
    this.chosenOrderId.set('');
    this.recipeProductIds.set([]);
    this.productId.set(null);
    this.productLabel.set(null);
    this.productFractions.set(null);
    this.searchOptions.set([]);
    this.quantity.set(null);
    this.reason.set('');
    this.reasonText.set('');
    this.charge.set('Production');
    this.chargeTouched = false;
    this.preview.set(null);
    this.previewError.set(null);
    this.previewFailed.set(false);
    this.error.set(null);
    if (this.previewTimer) clearTimeout(this.previewTimer);
    this.previewSeq++;
  }

  private async loadMeals(orderId: string | null, planId: string | null): Promise<void> {
    if (!orderId && !planId) return;
    this.mealsLoading.set(true);
    try {
      // K10: from an order the meal is that order's (one row); only a plan alone lists its open orders
      const meals = await firstValueFrom(this.api.productionMeals(orderId ? { productionOrderId: orderId } : { planId: planId! }));
      this.meals.set(meals);
      const preferred = meals.find((m) => m.productionOrderId === orderId) ?? (meals.length === 1 ? meals[0] : null);
      if (preferred) this.chosenOrderId.set(preferred.productionOrderId);
    } catch (error: unknown) {
      this.error.set(kitchenExtraErrorMessage(error, this.errorDisplay));
    } finally {
      this.mealsLoading.set(false);
    }
  }

  private async loadRecipe(orderId: string): Promise<void> {
    this.recipeProductIds.set([]);
    if (!orderId) return;
    try {
      const order = await firstValueFrom(this.ordersApi.get(orderId));
      if (this.chosenOrderId() !== orderId) return;
      this.recipeProductIds.set([...new Set(order.lines.filter((l) => !l.isExtra).map((l) => l.productId))]);
    } catch {
      // the recipe grouping is a convenience; the search still finds every product and the preview names the kind
    }
  }

  private schedulePreview(input: {
    productionOrderId: string;
    productId: string | null;
    quantity: number | null;
    charge: ExtraCharge;
    valid: boolean;
  }): void {
    if (this.previewTimer) clearTimeout(this.previewTimer);
    const seq = ++this.previewSeq;
    this.previewError.set(null);
    this.previewFailed.set(false);
    if (!input.productionOrderId || !input.productId || input.quantity == null || input.quantity <= 0 || !input.valid) {
      this.preview.set(null);
      this.previewLoading.set(false);
      return;
    }
    this.previewLoading.set(true);
    this.previewTimer = setTimeout(async () => {
      try {
        const result = await firstValueFrom(
          this.api.preview({
            productionOrderId: input.productionOrderId,
            productId: input.productId!,
            quantity: input.quantity!,
            charge: input.charge,
            planId: this.planId(),
          }),
        );
        if (seq !== this.previewSeq) return;
        this.preview.set(result);
      } catch (error: unknown) {
        if (seq !== this.previewSeq) return;
        this.preview.set(null);
        if (isBlockingPreviewError(error)) this.previewError.set(kitchenExtraErrorMessage(error, this.errorDisplay));
        else this.previewFailed.set(true);
      } finally {
        if (seq === this.previewSeq) this.previewLoading.set(false);
      }
    }, 300);
  }
}
