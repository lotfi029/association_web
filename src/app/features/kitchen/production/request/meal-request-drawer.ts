import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import type { MealAvailability } from '@data/kitchen/models/meal-availability.model';
import { ProductionRequestsApiService } from '@data/kitchen/production-requests-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { enumLabel } from '@util/enum-labels';
import { wholeNumberError } from '@util/quantity';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';

/** FW: what the quick window already chose; the drawer opens with them set and checks availability at once. */
export interface MealRequestPreset {
  mealId: string;
  servings: number;
  kitchenId: string;
}

const ACTION_LABEL = { Ready: 'إنتاج مباشرة', RequestNeeded: 'إرسال طلب للمخزن', PurchaseNeeded: 'إنشاء أمر شراء بالنواقص' } as const;

/**
 * W5 (KS-W2 W7, prototype v3.5 `mreq` + `mealProdTab`) — «طلب إنتاج وجبة» / «إنتاج هذه الوجبة»: meal (fixed when
 * opened from the meal drawer), servings (whole), production date, sponsor (the meal's by default), the kitchen (the
 * header's operable kitchens). «فحص توفر المكوّنات» → `GET /api/kitchen/meals/{id}/availability` (P6): per ingredient
 * required · in the kitchen · in transit · in the kitchen store · missing · main inventory «للعلم», with a banner by
 * status; then ONE primary action by status — «إنتاج مباشرة» / «إرسال طلب للمخزن» / «إنشاء أمر شراء بالنواقص» — all
 * `POST /api/kitchen/production-requests` (P12), then the created order's drawer (`/kitchen/production?open=`).
 */
@Component({
  selector: 'app-meal-request-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsSupplierLookupPicker],
  templateUrl: './meal-request-drawer.html',
  styleUrl: './meal-request-drawer.scss',
})
export class MealRequestDrawer {
  private readonly api = inject(ProductionRequestsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  private readonly scopeStore = inject(ScopeStore);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly actionLabel = ACTION_LABEL;

  readonly open = input(false);
  /** Fixed meal (from the meal drawer); null = choose one here. */
  readonly mealId = input<string | null>(null);
  /** FW: the quick window's choices (null when the drawer is opened directly). */
  readonly preset = input<MealRequestPreset | null>(null);
  readonly closed = output<void>();
  readonly created = output<string>();

  protected readonly chosenMealId = signal<string>('');
  protected readonly kitchenId = signal<string>('');
  protected readonly servings = signal<number | null>(null);
  protected readonly date = signal(todayCairo());
  protected readonly sponsorId = signal<string | null>(null);
  private sponsorTouched = false;

  protected readonly result = signal<MealAvailability | null>(null);
  protected readonly checking = signal(false);
  protected readonly creating = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly effectiveMealId = computed(() => this.mealId() ?? this.chosenMealId());
  protected readonly meal = computed(() => this.referenceStore.meals().get(this.effectiveMealId()) ?? null);
  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeMeals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  );
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .kitchenScope()
      .kitchens.filter((k) => k.isActive && this.scopeStore.canOperateKitchen(k.id))
      .map((k) => ({ value: k.id, label: k.nameAr })),
  );
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected readonly sponsorLabel = computed(() => {
    const id = this.sponsorId();
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? null) : null;
  });

  constructor() {
    effect(() => {
      if (!this.open()) {
        this.result.set(null);
        this.error.set(null);
        this.servings.set(null);
        this.chosenMealId.set('');
        this.sponsorId.set(null);
        this.sponsorTouched = false;
        return;
      }
      const preset = untracked(() => this.preset());
      if (preset) {
        untracked(() => {
          if (!this.mealId()) this.chosenMealId.set(preset.mealId);
          this.servings.set(preset.servings);
          this.kitchenId.set(preset.kitchenId);
          void this.check();
        });
        return;
      }
      if (!this.kitchenId()) this.kitchenId.set(this.scopeStore.selectedKitchenId() ?? this.kitchenOptions()[0]?.value ?? '');
    });
    // the sponsor defaults to the meal's (resolved through the lookup for a Kitchen role)
    effect(() => {
      const meal = this.meal() as { sponsorSupplierId?: string | null } | null;
      const sponsor = meal?.sponsorSupplierId ?? null;
      if (this.open() && !this.sponsorTouched) {
        this.sponsorId.set(sponsor);
        if (sponsor) this.referenceStore.resolveSuppliers([sponsor]);
      }
    });
  }

  protected setSponsor(id: string | null): void {
    this.sponsorTouched = true;
    this.sponsorId.set(id);
  }

  /** Any input change invalidates the last check. */
  protected change(apply: () => void): void {
    apply();
    this.result.set(null);
  }

  protected async check(): Promise<void> {
    const mealId = this.effectiveMealId();
    const kitchenId = this.kitchenId();
    const servingsError = wholeNumberError(this.servings(), { label: 'عدد الحصص' });
    if (!mealId || !kitchenId) {
      this.error.set('اختر الوجبة والمطبخ.');
      return;
    }
    if (servingsError) {
      this.error.set(servingsError);
      return;
    }
    this.checking.set(true);
    this.error.set(null);
    try {
      this.result.set(await firstValueFrom(this.api.availability(mealId, kitchenId, this.servings()!, this.date())));
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.checking.set(false);
    }
  }

  protected async submit(): Promise<void> {
    const r = this.result();
    if (!r) return;
    this.creating.set(true);
    this.error.set(null);
    try {
      const res = await firstValueFrom(
        this.api.create({
          kitchenId: r.kitchenId,
          mealId: r.mealId,
          servings: r.servings,
          productionDate: r.date,
          sponsorSupplierId: this.sponsorId(),
          storeWarehouseId: r.storeWarehouseId,
          notes: null,
        }),
      );
      const parts = [
        res.materialRequestNumber ? `طلب المواد ${res.materialRequestNumber} أُرسل للمخزن` : '',
        res.purchaseOrderId ? 'والنواقص بأمر شراء في مخزن المطبخ' : '',
      ].filter(Boolean);
      this.toast.show(`أُنشئ أمر الإنتاج ${res.productionOrderNumber}${parts.length ? ' — ' + parts.join('، ') : ''}.`, 'success');
      this.created.emit(res.productionOrderId);
      this.closed.emit();
      void this.router.navigate(['/kitchen/production'], { queryParams: { open: res.productionOrderId } });
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }
}
