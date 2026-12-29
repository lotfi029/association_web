import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemSummary } from '@data/inventory/models/item.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { levelProblem } from '../item-rules';

/**
 * «حد الطلب» of every warehouse in one window with one save (association_docs#236, `Inventory.Products.SetStockLevel`). An empty field is no
 * level: the API keeps it as 0, which nothing is ever under. The API takes one warehouse at a time, so only what changed is sent; a refused
 * one says so beside its own field, and the others stay saved.
 */
@Component({
  selector: 'app-item-levels-dialog',
  imports: [AmsField, AmsLoadError, AmsLoading, AmsQuickCreate],
  template: `
    <ams-quick-create title="حد الطلب" [subtitle]="item().nameAr" formKey="item-levels" testId="item-levels-dialog" [showMore]="false" [(open)]="open" [busy]="saving()" [saveDisabled]="!levelsRes.hasValue()" [dirty]="changes().length > 0" (saved)="save()">
      <p class="says">حين ينزل رصيد المخزن عن هذا الحد يظهر الصنف في «تحت حد الطلب». اترك الخانة فارغة إن لم يكن له حد.</p>
      @if (item().kind === 'Template') {
        <p class="says">هذا الحد لرصيد الصنف نفسه. لكل متغير حده، ويُكتب من صفحته.</p>
      }
      @if (levelsRes.error()) {
        <ams-load-error message="تعذّر تحميل حد الطلب." [compact]="true" (retried)="levelsRes.reload()" />
      } @else if (!levelsRes.hasValue()) {
        <ams-loading [compact]="true" />
      } @else {
        <div class="formgrid">
          @for (w of warehouses(); track w.id) {
            <ams-field kind="number" [label]="w.name" [hint]="w.balance" [step]="0.001" [minValue]="0" [error]="wrong().get(w.id) ?? null" [value]="valueOf(w.id)" (valueChange)="set(w.id, $event)" />
          } @empty {
            <p class="says">لا توجد مخازن نشطة.</p>
          }
        </div>
      }
    </ams-quick-create>
  `,
  styleUrl: './item-edit.scss',
})
export class ItemLevelsDialog {
  private readonly api = inject(ItemsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly item = input.required<ItemSummary>();
  /** The name of its stock unit. */
  readonly unit = input.required<string>();
  /** Something was tried: the item is read again. */
  readonly changed = output<void>();

  /** Counts the openings: each one reads the levels again. */
  private readonly opening = signal(0);
  private readonly asked = computed(() => (this.open() && this.opening() ? { id: this.item().id, opening: this.opening() } : undefined));
  protected readonly levelsRes = safeRxResource({ params: () => this.asked(), stream: ({ params }) => this.api.reorderLevels(params.id) });
  /** What each warehouse has now, for who may see it. An item with variants counts theirs too, so there it says nothing. */
  private readonly balancesRes = safeRxResource({
    params: () => (this.item().kind !== 'Template' && this.permissions.hasAny([InventoryPermissions.Stock.View, InventoryPermissions.Reports.View]) ? this.asked() : undefined),
    stream: ({ params }) => this.api.stockLevels(params.id),
  });

  /** What was saved since the window opened. */
  private readonly done = signal<ReadonlyMap<string, number>>(new Map());
  private readonly typed = signal<ReadonlyMap<string, number | null>>(new Map());
  private readonly saved = computed(() => new Map([...(this.levelsRes.value() ?? []).map((l) => [l.warehouseId, l.minQty] as const), ...this.done()]));
  protected readonly wrong = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly saving = signal(false);

  /** The active main warehouses, and any other that has a level of this item. */
  protected readonly warehouses = computed(() => {
    const balances = this.balancesRes.value();
    const onHand = new Map((balances ?? []).map((b) => [b.warehouseId, b.onHand]));
    return [...new Set([...this.reference.activeWarehouses().keys(), ...this.saved().keys()])].map((id) => ({
      id,
      name: this.reference.warehouses().get(id)?.nameAr ?? '—',
      balance: balances ? `الرصيد الآن ${number(onHand.get(id) ?? 0)} ${this.unit()}` : `بوحدة ${this.unit()}`,
    }));
  });
  /** An empty field and a level of 0 are the same: no level. */
  protected readonly changes = computed(() =>
    [...this.typed()].map(([warehouseId, value]) => ({ warehouseId, minQty: value ?? 0 })).filter((c) => c.minQty !== (this.saved().get(c.warehouseId) ?? 0)),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.opening.update((n) => n + 1);
        this.typed.set(new Map());
        this.done.set(new Map());
        this.wrong.set(new Map());
      });
    });
  }

  protected valueOf(warehouseId: string): number | null {
    return this.typed().has(warehouseId) ? this.typed().get(warehouseId)! : this.saved().get(warehouseId) || null;
  }

  protected set(warehouseId: string, value: number | null): void {
    this.typed.update((m) => new Map(m).set(warehouseId, value));
    this.wrong.update((m) => new Map([...m].filter(([id]) => id !== warehouseId)));
  }

  protected async save(): Promise<void> {
    const changes = this.changes();
    const problems = changes.map((c) => [c.warehouseId, levelProblem(c.minQty)] as const).filter((p): p is readonly [string, string] => p[1] !== null);
    this.wrong.set(new Map(problems));
    if (problems.length) return;
    this.saving.set(true);
    for (const { warehouseId, minQty } of changes) {
      try {
        await firstValueFrom(this.api.setReorderLevel(this.item().id, warehouseId, minQty));
        this.done.update((m) => new Map(m).set(warehouseId, minQty));
      } catch (e: unknown) {
        const says = e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ.';
        this.wrong.update((m) => new Map(m).set(warehouseId, says));
      }
    }
    this.saving.set(false);
    if (changes.length) this.changed.emit();
    if (this.wrong().size) return;
    if (changes.length) this.toast.show('حُفظ حد الطلب.', 'success');
    this.open.set(false);
  }
}
