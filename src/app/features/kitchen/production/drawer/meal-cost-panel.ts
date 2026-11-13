import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { MealCostApiService } from '@data/kitchen/meal-cost-api.service';
import type { MealCost } from '@data/kitchen/models/meal-cost.model';
import { costSplit } from '@data/kitchen/models/production-extra.model';
import { ScopeStore } from '@data/reference/scope.store';
import { enumLabel } from '@util/enum-labels';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { safeHttpResource } from '@util/safe-resource';

const MAX_BATCH_MONEY = 10_000_000;

/**
 * W7 (meal cost, `docs/WEB-CHAIN-PLAN.md` W7; API FIX-5/FIX-6) — the production order drawer's «تكلفة الوجبة» tab
 * (`Kitchen.Costing.View`): the cost of ONE meal first, then the batch; each ingredient with its batch and per-meal
 * quantity and money, its unit value (4 dp, empty for «بلا سعر») and source flag فعلي / تقديري / بلا سعر; the basis
 * «مخطط — تقديري قبل الإنتاج» or «منتج فعلاً»; «طُلب N — يُنتج M»; a note when the estimates are live (a pre-FIX-2 order).
 * Edit (`Kitchen.Costing.Manage`, writable kitchen): the batch money by hand (≤ 2 dp, ≤ 10,000,000, a note required;
 * «إزالة التعديل» clears it) — the computed value always shows beside it, and «عُدّل قبل الإنتاج» flags an override that
 * predates the produce. The order's recorded cost («التكلفة المسجلة», on the order tab) never changes with the edit.
 */
@Component({
  selector: 'app-meal-cost-panel',
  imports: [AmsButton, AmsField, AmsPill],
  templateUrl: './meal-cost-panel.html',
  styleUrl: './meal-cost-panel.scss',
})
export class MealCostPanel {
  private readonly api = inject(MealCostApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly scopeStore = inject(ScopeStore);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly formatInstantCairo = formatInstantCairo;

  readonly orderId = input.required<string>();
  readonly kitchenId = input.required<string>();
  readonly orderStatus = input.required<string>();
  readonly changed = output<void>();

  protected readonly cost = safeHttpResource<MealCost>(() => `/api/production-orders/${this.orderId()}/meal-cost`);
  /** The value shown until the resource reloads after a save (the PUT returns the recomputed cost). */
  private readonly saved = signal<MealCost | null>(null);
  /** KXW-2 (FR-017.10, W-D5): recipe / charged extras / general extras; null on an order with no extras (hidden). */
  protected readonly split = computed(() => costSplit(this.data()));
  protected readonly data = computed(() => this.saved() ?? this.cost.value() ?? null);

  protected readonly canEdit = computed(
    () =>
      this.permissions.has(KitchenPermissions.Costing.Manage) &&
      this.scopeStore.canOperateKitchen(this.kitchenId()) &&
      this.orderStatus() !== 'Cancelled',
  );

  protected unitValue(v: number | null): string {
    return v === null ? '' : new Intl.NumberFormat('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(v);
  }

  // ─── edit ─────────────────────────────────────────────────────────────────────────────────
  protected readonly editing = signal(false);
  protected readonly amount = signal<number | null>(null);
  protected readonly note = signal('');
  protected readonly busy = signal(false);
  protected readonly amountError = signal<string | null>(null);
  protected readonly noteError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      this.orderId();
      this.saved.set(null);
      this.editing.set(false);
    });
  }

  protected startEdit(): void {
    const d = this.data();
    this.amount.set(d?.override?.amount ?? d?.computedBatchMoney ?? null);
    this.note.set(d?.override?.note ?? '');
    this.amountError.set(null);
    this.noteError.set(null);
    this.error.set(null);
    this.editing.set(true);
  }

  protected async save(clear = false): Promise<void> {
    const amount = clear ? null : this.amount();
    const note = clear ? null : this.note().trim() || null;
    this.amountError.set(null);
    this.noteError.set(null);
    if (!clear) {
      if (amount === null || Number.isNaN(amount)) return this.amountError.set('أدخل المبلغ، أو «إزالة التعديل».');
      if (amount < 0 || amount > MAX_BATCH_MONEY) return this.amountError.set('المبلغ بين 0 و10,000,000.');
      if (!isMoney(amount)) return this.amountError.set('خانتان عشريتان على الأكثر.');
      if (!note) return this.noteError.set('الملاحظة مطلوبة مع المبلغ — لماذا عُدّل؟');
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await firstValueFrom(this.api.setBatchMoney(this.orderId(), { amount, note }));
      this.saved.set(result);
      this.editing.set(false);
      this.toast.show(clear ? 'أُزيل التعديل — تُحسب تكلفة الدفعة من المكوّنات.' : `حُفظ مال الدفعة ${money(result.batchMoney)}.`, 'success');
      this.changed.emit();
    } catch (error: unknown) {
      if (error instanceof HttpErrorResponse) {
        const field = this.errorDisplay.fieldError(error, 'amount') ?? this.errorDisplay.fieldError(error, 'Amount');
        if (field) this.amountError.set(field);
        else this.error.set(this.errorDisplay.messageFor(error));
      } else {
        this.error.set('حدث خطأ.');
      }
    } finally {
      this.busy.set(false);
    }
  }
}
