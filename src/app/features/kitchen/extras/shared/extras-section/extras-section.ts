import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { money, number } from '@core/format/format';
import { EXTRA_STATUS_TONE, hasMoney, type ExtraStatus, type ProductionExtraSummary } from '@data/kitchen/models/production-extra.model';
import { ProductionExtrasApiService } from '@data/kitchen/production-extras-api.service';
import { enumLabel } from '@util/enum-labels';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { KitExtraDrawer } from '../../drawer/kit-extra-drawer';

/** The extra's status pill tone — one table, in the model (`EXTRA_STATUS_TONE`). */
export const EXTRA_STATUS_VARIANT: Readonly<Record<ExtraStatus, PillVariant>> = EXTRA_STATUS_TONE;

/** Rows of a plan's section narrowed to the chosen meal (its production order); null = every meal. */
export function extrasForMeal(rows: readonly ProductionExtraSummary[], productionOrderId: string | null): readonly ProductionExtraSummary[] {
  return productionOrderId ? rows.filter((r) => r.productionOrderId === productionOrderId) : rows;
}

/**
 * KXW-2 (FR-017) — «مواد إضافية» on the production-order drawer and the plan drawer (the plan variant adds the meal
 * column and is narrowed by the drawer's meal select). Every status (`status=all`), paged through. Names come from the
 * row's own `*NameAr` (R1); money only when the API sends it (W-D4/K9). `highlight` marks the KXR numbers a produce /
 * close error named. The host gates it on `Kitchen.Extras.View` and calls `reload()` after a write.
 */
@Component({
  selector: 'app-kit-extras-section',
  imports: [AmsField, AmsPill, KitExtraDrawer],
  templateUrl: './extras-section.html',
  styleUrl: './extras-section.scss',
})
export class KitExtrasSection {
  private readonly api = inject(ProductionExtrasApiService);
  protected readonly number = number;
  protected readonly money = money;
  protected readonly hasMoney = hasMoney;
  protected readonly enumLabel = enumLabel;
  protected readonly statusVariant = EXTRA_STATUS_VARIANT;

  readonly productionOrderId = input<string | null>(null);
  readonly planId = input<string | null>(null);
  readonly showMeal = input(false);
  readonly highlight = input<readonly string[]>([]);

  protected readonly rows = signal<readonly ProductionExtraSummary[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal(false);
  /** Plan variant: the meal select (one production order per meal), «كل الوجبات» = ''. */
  protected readonly mealFilter = signal('');
  protected readonly mealOptions = computed<readonly FieldOption[]>(() => {
    const seen = new Map<string, string>();
    for (const r of this.rows()) if (!seen.has(r.productionOrderId)) seen.set(r.productionOrderId, `${r.mealNameAr} — ${r.productionOrderNumber}`);
    return [...seen].map(([value, label]) => ({ value, label }));
  });
  protected readonly visible = computed(() => extrasForMeal(this.rows(), this.showMeal() ? this.mealFilter() || null : null));
  /** The KXR numbers still pending approval — what `Extra.PendingOnPlan` is about. */
  readonly pendingNumbers = computed(() => this.rows().filter((r) => r.status === 'PendingApproval').map((r) => r.number));
  private seq = 0;
  /** KXW-3: a row (or a KXR link the host passes) opens the extra's drawer stacked over the host drawer. */
  protected readonly openId = signal<string | null>(null);

  constructor() {
    effect(() => {
      const orderId = this.productionOrderId();
      const planId = this.planId();
      untracked(() => {
        this.mealFilter.set('');
        void this.load(orderId, planId);
      });
    });
  }

  /** A KXR number named by an error → its drawer (the row must be loaded; it always is — the error came from them). */
  openByNumber(number: string): void {
    const row = this.rows().find((r) => r.number === number);
    if (row) this.openId.set(row.id);
  }

  protected onExtraSaved(): void {
    void this.reload();
  }

  /** After a create (or any extras write) on the host. */
  reload(): Promise<void> {
    return this.load(this.productionOrderId(), this.planId());
  }

  private async load(orderId: string | null, planId: string | null): Promise<void> {
    const seq = ++this.seq;
    if (!orderId && !planId) {
      this.rows.set([]);
      return;
    }
    this.loading.set(true);
    this.error.set(false);
    try {
      const rows = await this.api.listAll(orderId ? { status: 'all', productionOrderId: orderId } : { status: 'all', planId });
      if (seq === this.seq) this.rows.set(rows);
    } catch {
      if (seq === this.seq) this.error.set(true);
    } finally {
      if (seq === this.seq) this.loading.set(false);
    }
  }
}
